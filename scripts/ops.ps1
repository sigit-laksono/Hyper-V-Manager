#requires -Version 5.1
# HyperV Web Manager - one-shot operations that may take a while or need atomic handling.
# Invoked as: powershell.exe -File ops.ps1 -PayloadBase64 <base64(json)>
# JSON payload: { "op": "...", ...fields }
# Output: single-line JSON { "ok": true, "data": {...} } or { "ok": false, "error": "..." }

param(
  [Parameter(Mandatory = $true)]
  [string]$PayloadBase64
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$WarningPreference = 'SilentlyContinue'
$VerbosePreference = 'SilentlyContinue'
$InformationPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

function Find-Vm([string]$Name) {
  if ([string]::IsNullOrWhiteSpace($Name)) { throw 'Nama VM wajib diisi.' }
  $all = @(Get-VM -ErrorAction Stop)
  $match = $all | Where-Object { $_.Name -eq $Name } | Select-Object -First 1
  if (-not $match) {
    $match = $all | Where-Object { $_.Name -ieq $Name } | Select-Object -First 1
  }
  if (-not $match) { throw "VM '$Name' tidak ditemukan." }
  return $match
}

function Get-VmSnapshotById($vm, [string]$Id) {
  if ([string]::IsNullOrWhiteSpace($Id)) { throw 'ID checkpoint wajib diisi.' }
  $snap = Get-VMSnapshot -VM $vm -ErrorAction Stop | Where-Object { $_.Id.ToString() -eq $Id } | Select-Object -First 1
  if (-not $snap) { throw 'Checkpoint tidak ditemukan (mungkin sudah dihapus oleh pengguna lain).' }
  return $snap
}

$result = $null
try {
  $json = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($PayloadBase64))
  $p = $json | ConvertFrom-Json
  Import-Module Hyper-V -ErrorAction Stop

  $op = [string]$p.op
  $data = $null

  switch ($op) {
    'restart' {
      $vm = Find-Vm -Name ([string]$p.vmName)
      $state = $vm.State.ToString()
      if ($state -ne 'Running') { throw "VM '$($vm.Name)' tidak sedang berjalan (status: $state)." }
      $timeoutSec = 120
      if ($p.timeoutSec) { $timeoutSec = [int]$p.timeoutSec }
      if ($timeoutSec -lt 10) { $timeoutSec = 10 }
      if ($timeoutSec -gt 600) { $timeoutSec = 600 }
      $vmId = $vm.Id
      $vmName = $vm.Name
      Stop-VM -VM $vm -Shutdown -Force -ErrorAction Stop
      $deadline = (Get-Date).AddSeconds($timeoutSec)
      $current = 'Running'
      while ($true) {
        Start-Sleep -Milliseconds 800
        $fresh = Get-VM -ErrorAction Stop | Where-Object { $_.Id -eq $vmId } | Select-Object -First 1
        if (-not $fresh) { throw "VM '$vmName' tidak ditemukan lagi saat menunggu shutdown." }
        $current = $fresh.State.ToString()
        if ($current -eq 'Off') { break }
        if ($current -eq 'Saved') { throw "VM '$vmName' berubah menjadi Saved, bukan Off. Restart dibatalkan." }
        if ((Get-Date) -ge $deadline) {
          throw "Timeout: VM '$vmName' belum selesai shutdown dalam $timeoutSec detik (status terakhir: $current)."
        }
      }
      Start-VM -VM $fresh -ErrorAction Stop
      $data = [ordered]@{ message = "VM '$vmName' di-restart." }
    }

    'checkpoint-create' {
      $vm = Find-Vm -Name ([string]$p.vmName)
      $snapName = [string]$p.name
      if (-not [string]::IsNullOrWhiteSpace($snapName)) {
        $snapName = $snapName.Trim()
        if ($snapName.Length -gt 100) { throw 'Nama checkpoint maksimal 100 karakter.' }
        Checkpoint-VM -VM $vm -SnapshotName $snapName -Confirm:$false -ErrorAction Stop
        $data = [ordered]@{ message = "Checkpoint '$snapName' dibuat untuk VM '$($vm.Name)'." }
      } else {
        Checkpoint-VM -VM $vm -Confirm:$false -ErrorAction Stop
        $data = [ordered]@{ message = "Checkpoint dibuat untuk VM '$($vm.Name)'." }
      }
    }

    'checkpoint-apply' {
      $vm = Find-Vm -Name ([string]$p.vmName)
      $snap = Get-VmSnapshotById -vm $vm -Id ([string]$p.id)
      $snapName = $snap.Name
      Restore-VMSnapshot -VMSnapshot $snap -Confirm:$false -ErrorAction Stop
      $data = [ordered]@{ message = "Checkpoint '$snapName' diterapkan ke VM '$($vm.Name)'." }
    }

    'checkpoint-delete' {
      $vm = Find-Vm -Name ([string]$p.vmName)
      $snap = Get-VmSnapshotById -vm $vm -Id ([string]$p.id)
      $snapName = $snap.Name
      Remove-VMSnapshot -VMSnapshot $snap -Confirm:$false -ErrorAction Stop
      $data = [ordered]@{ message = "Checkpoint '$snapName' dihapus dari VM '$($vm.Name)'." }
    }

    'create-vm' {
      $spec = $p.spec
      if (-not $spec) { throw 'Spesifikasi VM tidak boleh kosong.' }

      $name = ([string]$spec.name).Trim()
      if ([string]::IsNullOrWhiteSpace($name)) { throw 'Nama VM wajib diisi.' }
      if ($name.Length -gt 100) { throw 'Nama VM maksimal 100 karakter.' }
      if ($name -match '[\\/:*?"<>|]') { throw 'Nama VM mengandung karakter yang tidak diizinkan (\\ / : * ? " < > |).' }
      if ($name -match '^\s|\s$') { throw 'Nama VM tidak boleh diawali atau diakhiri spasi.' }

      $existing = @(Get-VM -ErrorAction Stop | Where-Object { $_.Name -ieq $name })
      if ($existing.Count -gt 0) { throw "VM dengan nama '$name' sudah ada." }

      $gen = [int]$spec.generation
      if ($gen -notin @(1, 2)) { throw 'Generasi VM harus 1 atau 2.' }

      $cpu = [int]$spec.cpuCount
      if ($cpu -lt 1 -or $cpu -gt 240) { throw 'Jumlah CPU virtual harus antara 1 dan 240.' }

      $memMB = [int64]$spec.memoryMB
      if ($memMB -lt 32) { throw 'Memori startup minimal 32 MB.' }
      if ($memMB -gt 16777216) { throw 'Memori startup terlalu besar.' }

      $diskGB = [int]$spec.diskGB
      if ($diskGB -lt 1 -or $diskGB -gt 65536) { throw 'Ukuran disk harus antara 1 dan 65536 GB.' }

      $dynamic = [bool]$spec.dynamicMemory
      $minMB = $memMB
      $maxMB = $memMB
      if ($dynamic) {
        $minMB = [int64]$spec.memoryMinMB
        $maxMB = [int64]$spec.memoryMaxMB
        if ($minMB -lt 32) { throw 'Memori minimum dinamis minimal 32 MB.' }
        if ($maxMB -lt $minMB) { throw 'Memori maksimum harus lebih besar atau sama dengan memori minimum.' }
        if ($memMB -lt $minMB -or $memMB -gt $maxMB) { throw 'Memori startup harus berada di antara memori minimum dan maksimum.' }
      }

      $switchName = ([string]$spec.switchName).Trim()
      if ($switchName) {
        $sw = Get-VMSwitch -ErrorAction Stop | Where-Object { $_.Name -eq $switchName } | Select-Object -First 1
        if (-not $sw) { throw "Virtual switch '$switchName' tidak ditemukan." }
      }

      $isoPath = ([string]$spec.isoPath).Trim()
      if ($isoPath -and -not (Test-Path -LiteralPath $isoPath -PathType Leaf)) {
        throw "File ISO tidak ditemukan di host: $isoPath"
      }

      $vmHost = Get-VMHost -ErrorAction Stop
      $dir = ([string]$spec.storagePath).Trim()
      if (-not $dir) { $dir = [string]$vmHost.VirtualHardDiskPath }
      if (-not (Test-Path -LiteralPath $dir -PathType Container)) {
        throw "Folder penyimpanan VHD tidak ditemukan di host: $dir"
      }
      $vhdFile = Join-Path $dir ($name + '.vhdx')
      if (Test-Path -LiteralPath $vhdFile) {
        throw "File VHDX sudah ada: $vhdFile"
      }

      $sizeBytes = [uint64]$diskGB * 1GB
      $startupBytes = [int64]$memMB * 1MB

      $vm = $null
      try {
        $vm = New-VM -Name $name -MemoryStartupBytes $startupBytes -Generation ([int16]$gen) `
          -NewVHDPath $vhdFile -NewVHDSizeBytes $sizeBytes -ErrorAction Stop

        Set-VMProcessor -VM $vm -Count ([int64]$cpu) -ErrorAction Stop

        if ($dynamic) {
          Set-VMMemory -VM $vm -DynamicMemoryEnabled $true -StartupBytes $startupBytes `
            -MinimumBytes ([int64]$minMB * 1MB) -MaximumBytes ([int64]$maxMB * 1MB) -ErrorAction Stop
        }

        if ($switchName) {
          $adapter = Get-VMNetworkAdapter -VM $vm -ErrorAction Stop | Select-Object -First 1
          if (-not $adapter) { throw 'VM tidak memiliki adaptor jaringan untuk dihubungkan ke switch.' }
          Connect-VMNetworkAdapter -VMNetworkAdapter $adapter -VMSwitch $sw -ErrorAction Stop
        }

        if ($isoPath) {
          Add-VMDvdDrive -VM $vm -Path $isoPath -ErrorAction Stop
          $dvd = Get-VMDvdDrive -VM $vm -ErrorAction Stop | Select-Object -First 1
          if ($gen -eq 2 -and $dvd) {
            try { Set-VMFirmware -VM $vm -FirstBootDevice $dvd -ErrorAction Stop } catch {}
          }
        }

        if ([bool]$spec.startAfterCreate) {
          Start-VM -VM $vm -ErrorAction Stop
        }
      } catch {
        $original = $_.Exception.Message
        try {
          $leftover = Get-VM -ErrorAction SilentlyContinue | Where-Object { $_.Name -ieq $name } | Select-Object -First 1
          if ($leftover) {
            if ($leftover.State.ToString() -ne 'Off') {
              Stop-VM -VM $leftover -TurnOff -Force -ErrorAction SilentlyContinue
            }
            Remove-VM -VM $leftover -Force -Confirm:$false -ErrorAction SilentlyContinue
          }
        } catch {}
        try {
          if (Test-Path -LiteralPath $vhdFile) { Remove-Item -LiteralPath $vhdFile -Force -ErrorAction SilentlyContinue }
        } catch {}
        throw "Gagal membuat VM: $original"
      }

      $data = [ordered]@{
        message  = "VM '$name' berhasil dibuat."
        vmName   = $name
        vhdPath  = $vhdFile
      }
    }

    'delete-vm' {
      $vm = Find-Vm -Name ([string]$p.vmName)
      $state = $vm.State.ToString()
      if ($state -ne 'Off') {
        throw "VM '$($vm.Name)' harus dalam keadaan Off sebelum dihapus (status: $state)."
      }
      $vmName = $vm.Name
      $files = [System.Collections.Generic.List[string]]::new()
      try {
        foreach ($d in @(Get-VMHardDiskDrive -VM $vm -ErrorAction SilentlyContinue)) {
          if ($d.Path) { $files.Add([string]$d.Path) }
        }
        foreach ($s in @(Get-VMSnapshot -VM $vm -ErrorAction SilentlyContinue)) {
          foreach ($d in @(Get-VMHardDiskDrive -VMSnapshot $s -ErrorAction SilentlyContinue)) {
            if ($d.Path) { $files.Add([string]$d.Path) }
          }
        }
      } catch {}
      Remove-VM -VM $vm -Force -Confirm:$false -ErrorAction Stop

      $deletedFiles = 0
      $failedFiles = @()
      if ([bool]$p.deleteVhds) {
        $seen = @{}
        foreach ($f in $files) {
          $key = $f.ToLowerInvariant()
          if ($seen.ContainsKey($key)) { continue }
          $seen[$key] = $true
          try {
            if ((Test-Path -LiteralPath $f -PathType Leaf) -and ($f -match '\.(vhd|vhdx|avhd|avhdx)$')) {
              Remove-Item -LiteralPath $f -Force -ErrorAction Stop
              $deletedFiles++
            }
          } catch {
            $failedFiles += $f
          }
        }
      }

      $msg = "VM '$vmName' dihapus."
      if ([bool]$p.deleteVhds) {
        $msg += " $deletedFiles file VHD dihapus."
        if ($failedFiles.Count -gt 0) { $msg += " Gagal menghapus $($failedFiles.Count) file (mungkin masih terkunci)." }
      }
      $data = [ordered]@{
        message      = $msg
        vmName       = $vmName
        deletedFiles = $deletedFiles
        failedFiles  = @($failedFiles)
      }
    }

    default {
      throw "Operasi '$op' tidak dikenal."
    }
  }

  $result = [ordered]@{ ok = $true; data = $data }
} catch {
  $message = $_.Exception.Message
  if ([string]::IsNullOrWhiteSpace($message)) { $message = 'Terjadi kesalahan tidak diketahui.' }
  $result = [ordered]@{ ok = $false; error = $message }
}

$result | ConvertTo-Json -Depth 10 -Compress
