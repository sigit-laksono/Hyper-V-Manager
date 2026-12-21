#requires -Version 5.1
# HyperV Web Manager - one-shot operations that may take a while or need atomic handling.
# Invoked as: powershell.exe -File ops.ps1 -PayloadBase64 <base64(json)>
# JSON payload: { "op": "...", ...fields }
# Output: single-line JSON { "ok": true, "data": {...} } or { "ok": false, "code": "...", "error": "..." }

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

# Batas validasi mengikuti src/limits.js.
$Limits = @{
  VmNameMax        = 100
  CheckpointNameMax = 100
  CheckpointIdMax  = 80
  CpuMin           = 1
  CpuMax           = 240
  MemoryMinMB      = 32
  MemoryMaxMB      = 4194304
  DiskMinGB        = 1
  DiskMaxGB        = 65536
  StoragePathMax   = 500
  SwitchNameMax    = 100
  IsoPathMax       = 500
}

function New-OpsError {
  param(
    [Parameter(Mandatory = $true)][string]$Code,
    [Parameter(Mandatory = $true)][string]$Message
  )
  $exception = New-Object System.Exception -ArgumentList $Message
  $exception.Data['OpsCode'] = $Code
  return $exception
}

function Get-OpsErrorCode {
  param(
    $ErrorRecord,
    [string]$Default = 'INTERNAL'
  )
  $exception = $null
  if ($ErrorRecord -is [System.Management.Automation.ErrorRecord]) {
    $exception = $ErrorRecord.Exception
  } elseif ($ErrorRecord -is [System.Exception]) {
    $exception = $ErrorRecord
  }
  while ($null -ne $exception) {
    try {
      if ($null -ne $exception.Data) {
        $raw = $exception.Data['OpsCode']
        if (-not [string]::IsNullOrWhiteSpace([string]$raw)) { return [string]$raw }
      }
    } catch {}
    $exception = $exception.InnerException
  }
  $message = ''
  try {
    if ($ErrorRecord -is [System.Management.Automation.ErrorRecord]) {
      $message = [string]$ErrorRecord.Exception.Message
    } elseif ($ErrorRecord -is [System.Exception]) {
      $message = [string]$ErrorRecord.Message
    } else {
      $message = [string]$ErrorRecord
    }
  } catch {}
  if ([string]::IsNullOrWhiteSpace($message)) { return $Default }
  if ($message -match '(?i)required permission|access is denied|akses ditolak|0x80070005|unauthorized|not authorized|permission denied') { return 'PERMISSION' }
  if ($message -match '(?i)timeout|timed out|waktu habis|took too long|exceeded') { return 'TIMEOUT' }
  if ($message -match '(?i)already exists|sudah ada|is in use|being used|sedang digunakan|invalid state|cannot be performed|tidak dapat dilakukan|must be in|harus dalam keadaan|not in a state') { return 'CONFLICT' }
  if ($message -match '(?i)not found|tidak ditemukan|cannot find|does not exist|no such|0x80070002') { return 'NOT_FOUND' }
  return $Default
}

function Find-Vm([string]$Name) {
  if ([string]::IsNullOrWhiteSpace($Name)) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama VM wajib diisi.')
  }
  $all = @(Get-VM -ErrorAction Stop)
  $match = $all | Where-Object { $_.Name -eq $Name } | Select-Object -First 1
  if (-not $match) {
    $match = $all | Where-Object { $_.Name -ieq $Name } | Select-Object -First 1
  }
  if (-not $match) {
    throw (New-OpsError -Code 'NOT_FOUND' -Message "VM '$Name' tidak ditemukan.")
  }
  return $match
}

function Get-VmSnapshotById($vm, [string]$Id) {
  if ([string]::IsNullOrWhiteSpace($Id)) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'ID checkpoint wajib diisi.')
  }
  if ($Id.Length -gt $Limits.CheckpointIdMax) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message "ID checkpoint tidak valid.")
  }
  $snap = Get-VMSnapshot -VM $vm -ErrorAction Stop | Where-Object { $_.Id.ToString() -eq $Id } | Select-Object -First 1
  if (-not $snap) {
    throw (New-OpsError -Code 'NOT_FOUND' -Message 'Checkpoint tidak ditemukan (mungkin sudah dihapus oleh pengguna lain).')
  }
  return $snap
}

$result = $null
try {
  try {
    $json = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($PayloadBase64))
    $p = $json | ConvertFrom-Json
  } catch {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message "Payload tidak valid: $($_.Exception.Message)")
  }
  if ($null -eq $p) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Payload tidak boleh kosong.')
  }
  Import-Module Hyper-V -ErrorAction Stop

  $op = [string]$p.op
  $data = $null

  switch ($op) {
    'restart' {
      $vm = Find-Vm -Name ([string]$p.vmName)
      $state = $vm.State.ToString()
      if ($state -ne 'Running') {
        throw (New-OpsError -Code 'CONFLICT' -Message "VM '$($vm.Name)' tidak sedang berjalan (status: $state).")
      }
      $timeoutSec = 120
      if ($p.timeoutSec) { $timeoutSec = [int]$p.timeoutSec }
      if ($timeoutSec -lt 10) { $timeoutSec = 10 }
      if ($timeoutSec -gt 600) { $timeoutSec = 600 }
      $vmId = $vm.Id
      $vmName = $vm.Name
      Stop-VM -VM $vm -Force -ErrorAction Stop
      $deadline = (Get-Date).AddSeconds($timeoutSec)
      $current = 'Running'
      while ($true) {
        Start-Sleep -Milliseconds 800
        $fresh = Get-VM -ErrorAction Stop | Where-Object { $_.Id -eq $vmId } | Select-Object -First 1
        if (-not $fresh) {
          throw (New-OpsError -Code 'NOT_FOUND' -Message "VM '$vmName' tidak ditemukan lagi saat menunggu shutdown.")
        }
        $current = $fresh.State.ToString()
        if ($current -eq 'Off') { break }
        if ($current -eq 'Saved') {
          throw (New-OpsError -Code 'CONFLICT' -Message "VM '$vmName' berubah menjadi Saved, bukan Off. Restart dibatalkan.")
        }
        if ((Get-Date) -ge $deadline) {
          throw (New-OpsError -Code 'TIMEOUT' -Message "Timeout: VM '$vmName' belum selesai shutdown dalam $timeoutSec detik (status terakhir: $current).")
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
        if ($snapName.Length -gt $Limits.CheckpointNameMax) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Nama checkpoint maksimal $($Limits.CheckpointNameMax) karakter.")
        }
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
      if (-not $spec) { throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Spesifikasi VM tidak boleh kosong.') }

      $name = ([string]$spec.name).Trim()
      if ([string]::IsNullOrWhiteSpace($name)) { throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama VM wajib diisi.') }
      if ($name.Length -gt $Limits.VmNameMax) { throw (New-OpsError -Code 'INVALID_INPUT' -Message "Nama VM maksimal $($Limits.VmNameMax) karakter.") }
      if ($name -match '[\\/:*?"<>|]') { throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama VM mengandung karakter yang tidak diizinkan (\\ / : * ? " < > |).') }
      if ($name -match '^\.+$') { throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama VM tidak boleh hanya berisi titik.') }
      if ($name -match '^\s|\s$') { throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama VM tidak boleh diawali atau diakhiri spasi.') }

      $existing = @(Get-VM -ErrorAction Stop | Where-Object { $_.Name -ieq $name })
      if ($existing.Count -gt 0) { throw (New-OpsError -Code 'CONFLICT' -Message "VM dengan nama '$name' sudah ada.") }

      $gen = [int]$spec.generation
      if ($gen -notin @(1, 2)) { throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Generasi VM harus 1 atau 2.') }

      $cpu = [int]$spec.cpuCount
      if ($cpu -lt $Limits.CpuMin -or $cpu -gt $Limits.CpuMax) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Jumlah CPU virtual harus antara $($Limits.CpuMin) dan $($Limits.CpuMax).")
      }

      $memMB = [int64]$spec.memoryMB
      if ($memMB -lt $Limits.MemoryMinMB) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Memori startup minimal $($Limits.MemoryMinMB) MB.")
      }
      if ($memMB -gt $Limits.MemoryMaxMB) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Memori startup terlalu besar (maksimal $($Limits.MemoryMaxMB) MB).")
      }

      $diskGB = [int]$spec.diskGB
      if ($diskGB -lt $Limits.DiskMinGB -or $diskGB -gt $Limits.DiskMaxGB) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Ukuran disk harus antara $($Limits.DiskMinGB) dan $($Limits.DiskMaxGB) GB.")
      }

      $dynamic = [bool]$spec.dynamicMemory
      $minMB = $memMB
      $maxMB = $memMB
      if ($dynamic) {
        $minMB = [int64]$spec.memoryMinMB
        $maxMB = [int64]$spec.memoryMaxMB
        if ($minMB -lt $Limits.MemoryMinMB) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Memori minimum dinamis minimal $($Limits.MemoryMinMB) MB.")
        }
        if ($maxMB -gt $Limits.MemoryMaxMB) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Memori maksimum dinamis maksimal $($Limits.MemoryMaxMB) MB.")
        }
        if ($maxMB -lt $minMB) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Memori maksimum harus lebih besar atau sama dengan memori minimum.')
        }
        if ($memMB -lt $minMB -or $memMB -gt $maxMB) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Memori startup harus berada di antara memori minimum dan maksimum.')
        }
      }

      $switchName = ([string]$spec.switchName).Trim()
      if ($switchName.Length -gt $Limits.SwitchNameMax) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Nama switch maksimal $($Limits.SwitchNameMax) karakter.")
      }
      $sw = $null
      if ($switchName) {
        $sw = Get-VMSwitch -ErrorAction Stop | Where-Object { $_.Name -eq $switchName } | Select-Object -First 1
        if (-not $sw) { throw (New-OpsError -Code 'NOT_FOUND' -Message "Virtual switch '$switchName' tidak ditemukan.") }
      }

      $isoPath = ([string]$spec.isoPath).Trim()
      if ($isoPath.Length -gt $Limits.IsoPathMax) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Lokasi ISO terlalu panjang (maksimal $($Limits.IsoPathMax) karakter).")
      }
      if ($isoPath -and -not (Test-Path -LiteralPath $isoPath -PathType Leaf)) {
        throw (New-OpsError -Code 'NOT_FOUND' -Message "File ISO tidak ditemukan di host: $isoPath")
      }

      $vmHost = Get-VMHost -ErrorAction Stop
      $dir = ([string]$spec.storagePath).Trim()
      if ($dir.Length -gt $Limits.StoragePathMax) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Lokasi penyimpanan terlalu panjang (maksimal $($Limits.StoragePathMax) karakter).")
      }
      if (-not $dir) { $dir = [string]$vmHost.VirtualHardDiskPath }
      if (-not (Test-Path -LiteralPath $dir -PathType Container)) {
        throw (New-OpsError -Code 'NOT_FOUND' -Message "Folder penyimpanan VHD tidak ditemukan di host: $dir")
      }
      $vhdFile = Join-Path $dir ($name + '.vhdx')
      if (Test-Path -LiteralPath $vhdFile) {
        throw (New-OpsError -Code 'CONFLICT' -Message "File VHDX sudah ada: $vhdFile")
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
          if (-not $adapter) { throw (New-OpsError -Code 'CONFLICT' -Message 'VM tidak memiliki adaptor jaringan untuk dihubungkan ke switch.') }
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
        $failureCode = Get-OpsErrorCode -ErrorRecord $_ -Default 'INTERNAL'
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
        throw (New-OpsError -Code $failureCode -Message "Gagal membuat VM: $original")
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
        throw (New-OpsError -Code 'CONFLICT' -Message "VM '$($vm.Name)' harus dalam keadaan Off sebelum dihapus (status: $state).")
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
      throw (New-OpsError -Code 'INVALID_INPUT' -Message "Operasi '$op' tidak dikenal.")
    }
  }

  $result = [ordered]@{ ok = $true; data = $data }
} catch {
  $message = $_.Exception.Message
  if ([string]::IsNullOrWhiteSpace($message)) { $message = 'Terjadi kesalahan tidak diketahui.' }
  $code = Get-OpsErrorCode -ErrorRecord $_ -Default 'INTERNAL'
  $result = [ordered]@{ ok = $false; code = $code; error = $message }
}

$result | ConvertTo-Json -Depth 10 -Compress
