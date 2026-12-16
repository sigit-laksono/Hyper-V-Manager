#requires -Version 5.1
# HyperV Web Manager - persistent PowerShell agent.
# Reads one JSON request per line from stdin and writes one JSON response per line to stdout.
# Protocol:
#   --> {"id": 1, "cmd": "snapshot", "args": {}}
#   <-- {"id": 1, "ok": true, "data": { ... }}
#   <-- {"id": 1, "ok": false, "error": "message"}

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$WarningPreference = 'SilentlyContinue'
$VerbosePreference = 'SilentlyContinue'
$InformationPreference = 'SilentlyContinue'

try { [Console]::InputEncoding = [System.Text.Encoding]::UTF8 } catch {}
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
try { [Console]::Out.AutoFlush = $true } catch {}

function Write-Response($obj) {
  $json = $obj | ConvertTo-Json -Depth 10 -Compress
  [Console]::Out.WriteLine($json)
  [Console]::Out.Flush()
}

function Get-Capabilities {
  $isAdmin = $false
  $isHyperVAdmin = $false
  try {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    $isAdmin = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    foreach ($group in $identity.Groups) {
      if ($group.Value -eq 'S-1-5-32-578') { $isHyperVAdmin = $true }
    }
  } catch {}
  return [ordered]@{
    psVersion = $PSVersionTable.PSVersion.ToString()
    elevated = $isAdmin
    hyperVAdminGroup = $isHyperVAdmin
    canManage = ($isAdmin -or $isHyperVAdmin)
    user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  }
}

$script:ModuleLoaded = $false
$script:ModuleError = $null

try {
  Import-Module Hyper-V -ErrorAction Stop
  $script:ModuleLoaded = $true
} catch {
  $script:ModuleError = $_.Exception.Message
}

function Assert-Module {
  if (-not $script:ModuleLoaded) {
    throw "Modul Hyper-V tidak dapat dimuat: $($script:ModuleError)"
  }
}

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

function Get-HostSummary {
  $os = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop
  $cs = Get-CimInstance -ClassName Win32_ComputerSystem -ErrorAction Stop
  $cpuLoad = $null
  try {
    $loads = @(Get-CimInstance -ClassName Win32_Processor -ErrorAction Stop | ForEach-Object { [double]$_.LoadPercentage })
    if ($loads.Count -gt 0) {
      $cpuLoad = [int][math]::Round((($loads | Measure-Object -Average).Average), 0)
    }
  } catch {}
  $vmms = 'Unknown'
  try { $vmms = (Get-Service -Name vmms -ErrorAction Stop).Status.ToString() } catch {}
  return [ordered]@{
    computerName      = $env:COMPUTERNAME
    osCaption         = [string]$os.Caption
    osVersion         = [string]$os.Version
    logicalProcessors = [int]$cs.NumberOfLogicalProcessors
    cpuLoad           = $cpuLoad
    memoryTotal       = [int64]$cs.TotalPhysicalMemory
    memoryFree        = [int64]$os.FreePhysicalMemory * 1024
    lastBootUpTime    = $os.LastBootUpTime.ToString('o')
    vmmsStatus        = $vmms
  }
}

function Convert-VmToObject($vm, [switch]$WithAdapters) {
  $adapters = @()
  if ($WithAdapters) {
    $adapterList = @(Get-VMNetworkAdapter -VM $vm -ErrorAction SilentlyContinue | ForEach-Object {
      [ordered]@{
        name        = [string]$_.Name
        switchName  = [string]$_.SwitchName
        macAddress  = [string]$_.MacAddress
        status      = [string]$_.Status
        isConnected = [bool]$_.IsConnected
        ipAddresses = @($_.IPAddresses | Where-Object { $_ })
      }
    })
    $adapters = @($adapterList)
  }
  return [ordered]@{
    id                     = $vm.Id.ToString()
    name                   = [string]$vm.Name
    state                  = $vm.State.ToString()
    status                 = [string]$vm.Status
    cpuUsage               = if ($null -ne $vm.CPUUsage) { [int]$vm.CPUUsage } else { 0 }
    memoryAssigned         = [int64]$vm.MemoryAssigned
    memoryDemand           = [int64]$vm.MemoryDemand
    memoryStartup          = [int64]$vm.MemoryStartup
    memoryMinimum          = [int64]$vm.MemoryMinimum
    memoryMaximum          = [int64]$vm.MemoryMaximum
    dynamicMemoryEnabled   = [bool]$vm.DynamicMemoryEnabled
    processorCount         = [int]$vm.ProcessorCount
    uptimeMs               = if ($vm.Uptime) { [int64]$vm.Uptime.TotalMilliseconds } else { [int64]0 }
    generation             = [int]$vm.Generation
    version                = [string]$vm.Version
    notes                  = [string]$vm.Notes
    adapters               = $adapters
  }
}

function Get-SnapshotData {
  $hostInfo = Get-HostSummary
  $vmList = @(Get-VM -ErrorAction Stop | Sort-Object Name)
  $vms = [System.Collections.Generic.List[object]]::new()
  foreach ($vm in $vmList) {
    $vms.Add((Convert-VmToObject -vm $vm -WithAdapters))
  }
  return [ordered]@{
    host = $hostInfo
    vms  = @($vms)
  }
}

function Get-VmDetails([string]$Name) {
  $vm = Find-Vm -Name $Name
  $disks = @(Get-VMHardDiskDrive -VM $vm -ErrorAction SilentlyContinue | ForEach-Object {
    $d = $_
    $size = $null
    $fileSize = $null
    $vhdType = $null
    $exists = $false
    if ($d.Path -and (Test-Path -LiteralPath $d.Path)) {
      $exists = $true
      try {
        $vhd = Get-VHD -Path $d.Path -ErrorAction Stop
        $size = [int64]$vhd.Size
        $fileSize = [int64]$vhd.FileSize
        $vhdType = $vhd.VhdType.ToString()
      } catch {
        $vhdType = 'unknown'
      }
    }
    [ordered]@{
      controllerType     = $d.ControllerType.ToString()
      controllerNumber   = [int]$d.ControllerNumber
      controllerLocation = [int]$d.ControllerLocation
      path               = [string]$d.Path
      exists             = $exists
      size               = $size
      fileSize           = $fileSize
      vhdType            = $vhdType
    }
  })

  $dvds = @(Get-VMDvdDrive -VM $vm -ErrorAction SilentlyContinue | ForEach-Object {
    [ordered]@{
      controllerNumber   = [int]$_.ControllerNumber
      controllerLocation = [int]$_.ControllerLocation
      path               = if ($_.Path) { [string]$_.Path } else { $null }
    }
  })

  $checkpoints = @(Get-VMSnapshot -VM $vm -ErrorAction SilentlyContinue | Sort-Object CreationTime -Descending | ForEach-Object {
    [ordered]@{
      id            = $_.Id.ToString()
      name          = [string]$_.Name
      snapshotType  = $_.SnapshotType.ToString()
      creationTime  = $_.CreationTime.ToString('o')
      parentId      = if ($_.ParentSnapshotId) { $_.ParentSnapshotId.ToString() } else { $null }
    }
  })

  $obj = Convert-VmToObject -vm $vm -WithAdapters
  $obj['disks'] = @($disks)
  $obj['dvdDrives'] = @($dvds)
  $obj['checkpoints'] = @($checkpoints)
  $obj['automaticCheckpointsEnabled'] = [bool]$vm.AutomaticCheckpointsEnabled
  $obj['checkpointType'] = [string]$vm.CheckpointType
  $obj['automaticStartAction'] = [string]$vm.AutomaticStartAction
  $obj['automaticStopAction'] = [string]$vm.AutomaticStopAction
  return $obj
}

function Invoke-VmAction([string]$Name, [string]$Action) {
  $vm = Find-Vm -Name $Name
  $state = $vm.State.ToString()
  $label = $vm.Name
  switch ($Action) {
    'start' {
      if ($state -notin @('Off', 'Saved')) {
        throw "VM '$label' tidak dapat dijalankan saat berstatus $state."
      }
      Start-VM -VM $vm -ErrorAction Stop
      return [ordered]@{ message = "VM '$label' sedang dijalankan." }
    }
    'shutdown' {
      if ($state -ne 'Running') {
        throw "VM '$label' tidak sedang berjalan (status: $state)."
      }
      Stop-VM -VM $vm -Shutdown -Force -ErrorAction Stop
      return [ordered]@{ message = "Perintah shutdown dikirim ke '$label'." }
    }
    'turnoff' {
      if ($state -notin @('Running', 'Paused', 'Saved', 'Starting', 'PausedCritical', 'SavedCritical')) {
        throw "VM '$label' tidak dapat dimatikan paksa saat berstatus $state."
      }
      Stop-VM -VM $vm -TurnOff -Force -ErrorAction Stop
      return [ordered]@{ message = "VM '$label' dimatikan paksa." }
    }
    'reset' {
      if ($state -notin @('Running', 'Paused')) {
        throw "VM '$label' tidak dapat di-reset saat berstatus $state."
      }
      Restart-VM -VM $vm -Type Reset -Force -ErrorAction Stop
      return [ordered]@{ message = "VM '$label' di-reset." }
    }
    'pause' {
      if ($state -ne 'Running') {
        throw "VM '$label' tidak dapat dijeda saat berstatus $state."
      }
      Suspend-VM -VM $vm -ErrorAction Stop
      return [ordered]@{ message = "VM '$label' dijeda." }
    }
    'resume' {
      if ($state -ne 'Paused') {
        throw "VM '$label' tidak dapat dilanjutkan saat berstatus $state."
      }
      Resume-VM -VM $vm -ErrorAction Stop
      return [ordered]@{ message = "VM '$label' dilanjutkan." }
    }
    'save' {
      if ($state -notin @('Running', 'Paused')) {
        throw "VM '$label' tidak dapat disimpan state-nya saat berstatus $state."
      }
      Save-VM -VM $vm -ErrorAction Stop
      return [ordered]@{ message = "State VM '$label' disimpan." }
    }
    default {
      throw "Aksi '$Action' tidak dikenal."
    }
  }
}

function Get-SwitchList {
  $switches = @(Get-VMSwitch -ErrorAction Stop | Sort-Object Name | ForEach-Object {
    [ordered]@{
      name        = [string]$_.Name
      switchType  = $_.SwitchType.ToString()
      netAdapter  = [string]$_.NetAdapterInterfaceDescription
      allowManagementOS = [bool]$_.AllowManagementOS
    }
  })
  return @($switches)
}

while ($true) {
  $line = $null
  try {
    $line = [Console]::In.ReadLine()
  } catch {
    break
  }
  if ($null -eq $line) { break }
  $line = $line.Trim()
  if ($line.Length -eq 0) { continue }

  $req = $null
  try {
    $req = $line | ConvertFrom-Json
  } catch {
    Write-Response ([ordered]@{ id = $null; ok = $false; error = "Permintaan JSON tidak valid: $($_.Exception.Message)" })
    continue
  }

  $id = $req.id
  try {
    $cmd = [string]$req.cmd
    $reqArgs = $req.args
    $data = $null

    switch ($cmd) {
      'ping' {
        $caps = Get-Capabilities
        $data = [ordered]@{
          moduleLoaded = $script:ModuleLoaded
          moduleError  = $script:ModuleError
          capabilities = $caps
        }
      }
      'snapshot' {
        Assert-Module
        $data = Get-SnapshotData
      }
      'details' {
        Assert-Module
        $data = Get-VmDetails -Name ([string]$reqArgs.vmName)
      }
      'switches' {
        Assert-Module
        $data = Get-SwitchList
      }
      'action' {
        Assert-Module
        $data = Invoke-VmAction -Name ([string]$reqArgs.vmName) -Action ([string]$reqArgs.action)
      }
      default {
        throw "Perintah agent tidak dikenal: $cmd"
      }
    }

    Write-Response ([ordered]@{ id = $id; ok = $true; data = $data })
  } catch {
    $message = $_.Exception.Message
    if ([string]::IsNullOrWhiteSpace($message)) { $message = 'Terjadi kesalahan tidak diketahui.' }
    Write-Response ([ordered]@{ id = $id; ok = $false; error = $message })
  }
}
