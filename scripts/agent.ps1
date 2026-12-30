#requires -Version 5.1
# HyperV Web Manager - persistent PowerShell agent.
# Reads one JSON request per line from stdin and writes one JSON response per line to stdout.
# Protocol:
#   --> {"id": 1, "cmd": "snapshot", "args": {}}
#   <-- {"id": 1, "ok": true, "data": { ... }}
#   <-- {"id": 1, "ok": false, "code": "...", "error": "message"}

param(
  [Parameter(Position = 0)][string]$PayloadBase64 = ''
)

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

function New-AgentError {
  param(
    [Parameter(Mandatory = $true)][string]$Code,
    [Parameter(Mandatory = $true)][string]$Message
  )
  $exception = New-Object System.Exception -ArgumentList $Message
  $exception.Data['OpsCode'] = $Code
  return $exception
}

function Get-AgentErrorCode {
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
$script:ModuleErrorCode = 'INTERNAL'

try {
  Import-Module Hyper-V -ErrorAction Stop
  $script:ModuleLoaded = $true
} catch {
  $script:ModuleError = $_.Exception.Message
  $script:ModuleErrorCode = Get-AgentErrorCode -ErrorRecord $_ -Default 'INTERNAL'
}

function Assert-Module {
  if (-not $script:ModuleLoaded) {
    throw (New-AgentError -Code $script:ModuleErrorCode -Message "Modul Hyper-V tidak dapat dimuat: $($script:ModuleError)")
  }
}

function Find-Vm([string]$Name) {
  if ([string]::IsNullOrWhiteSpace($Name)) { throw (New-AgentError -Code 'INVALID_INPUT' -Message 'Nama VM wajib diisi.') }
  $all = @(Get-VM -ErrorAction Stop)
  $match = $all | Where-Object { $_.Name -eq $Name } | Select-Object -First 1
  if (-not $match) {
    $match = $all | Where-Object { $_.Name -ieq $Name } | Select-Object -First 1
  }
  if (-not $match) { throw (New-AgentError -Code 'NOT_FOUND' -Message "VM '$Name' tidak ditemukan.") }
  return $match
}

$script:HostStaticCache = $null
$script:HostStaticCacheAt = [DateTime]::MinValue
$script:HostStaticPollCount = 0
$script:HostStaticTtlSeconds = 30
$script:HostStaticRefreshPolls = 10

# Ringkasan storage host di-cache terpisah karena Get-Volume/CIM relatif berat;
# TTL 60 dtk dan fallback array kosong bila cmdlet tidak tersedia.
$script:StorageCache = $null
$script:StorageCacheAt = [DateTime]::MinValue
$script:StorageTtlSeconds = 60

function Get-StorageSummary {
  $now = Get-Date
  if ($null -ne $script:StorageCache -and (($now - $script:StorageCacheAt).TotalSeconds -lt $script:StorageTtlSeconds)) {
    return @($script:StorageCache)
  }
  $volumes = @()
  try {
    $volumes = @(Get-CimInstance -ClassName Win32_LogicalDisk -Filter 'DriveType = 3' -ErrorAction Stop | ForEach-Object {
      $total = [int64]$_.Size
      $free = [int64]$_.FreeSpace
      if ($total -le 0) { return }
      [ordered]@{
        name  = [string]$_.DeviceID
        label = [string]$_.VolumeName
        total = $total
        free  = $free
      }
    })
  } catch {
    try {
      $volumes = @(Get-Volume -ErrorAction Stop | Where-Object { $_.DriveType -eq 'Fixed' -and $_.Size -gt 0 } | ForEach-Object {
        [ordered]@{
          name  = if ($_.DriveLetter) { "$($_.DriveLetter):" } else { [string]$_.UniqueId }
          label = [string]$_.FileSystemLabel
          total = [int64]$_.Size
          free  = [int64]$_.SizeRemaining
        }
      })
    } catch {
      $volumes = @()
    }
  }
  $script:StorageCache = @($volumes)
  $script:StorageCacheAt = $now
  return @($volumes)
}

function Get-HostSummary {
  $now = Get-Date
  $staticExpired = $false
  if ($null -eq $script:HostStaticCache) {
    $staticExpired = $true
  } elseif ((($now - $script:HostStaticCacheAt).TotalSeconds -ge $script:HostStaticTtlSeconds) -or ($script:HostStaticPollCount -ge $script:HostStaticRefreshPolls)) {
    $staticExpired = $true
  }
  if ($staticExpired) {
    $osStatic = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop
    $cs = Get-CimInstance -ClassName Win32_ComputerSystem -ErrorAction Stop
    $script:HostStaticCache = @{
      osCaption         = [string]$osStatic.Caption
      osVersion         = [string]$osStatic.Version
      logicalProcessors = [int]$cs.NumberOfLogicalProcessors
      memoryTotal       = [int64]$cs.TotalPhysicalMemory
      lastBootUpTime    = $osStatic.LastBootUpTime.ToString('o')
    }
    $script:HostStaticCacheAt = $now
    $script:HostStaticPollCount = 0
    $freeKb = [int64]$osStatic.FreePhysicalMemory
  } else {
    $osDynamic = Get-CimInstance -ClassName Win32_OperatingSystem -Property FreePhysicalMemory -ErrorAction Stop
    $freeKb = [int64]$osDynamic.FreePhysicalMemory
  }
  $script:HostStaticPollCount += 1
  $static = $script:HostStaticCache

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
    osCaption         = $static.osCaption
    osVersion         = $static.osVersion
    logicalProcessors = $static.logicalProcessors
    cpuLoad           = $cpuLoad
    memoryTotal       = $static.memoryTotal
    memoryFree        = $freeKb * 1024
    lastBootUpTime    = $static.lastBootUpTime
    vmmsStatus        = $vmms
    storage           = @(Get-StorageSummary)
  }
}

function Convert-AdapterToObject($adapter) {
  return [ordered]@{
    name        = [string]$adapter.Name
    switchName  = [string]$adapter.SwitchName
    macAddress  = [string]$adapter.MacAddress
    status      = [string]$adapter.Status
    isConnected = [bool]$adapter.Connected
    ipAddresses = @($adapter.IPAddresses | Where-Object { $_ })
  }
}

function Get-VMAdapterMap {
  $byId = @{}
  $byName = @{}
  try {
    $all = @(Get-VMNetworkAdapter -VMName '*' -ErrorAction SilentlyContinue)
    foreach ($adapter in $all) {
      $obj = Convert-AdapterToObject $adapter
      $id = ''
      try {
        if ($adapter.VMId) { $id = $adapter.VMId.ToString() }
      } catch {}
      if ($id) {
        if (-not $byId.ContainsKey($id)) { $byId[$id] = [System.Collections.Generic.List[object]]::new() }
        [void]$byId[$id].Add($obj)
      }
      $name = ([string]$adapter.VMName).ToLowerInvariant()
      if ($name) {
        if (-not $byName.ContainsKey($name)) { $byName[$name] = [System.Collections.Generic.List[object]]::new() }
        [void]$byName[$name].Add($obj)
      }
    }
  } catch {}
  return @{ ById = $byId; ByName = $byName }
}

# Nama sistem operasi guest dibagikan lewat KVP Exchange. Dibaca sekali per snapshot
# dengan kunci id VM (SystemName), lalu VM Off atau tanpa Integration Services
# dibiarkan tanpa data guestOs.
function Get-VmGuestOsMap {
  $map = @{}
  try {
    $components = @(Get-CimInstance -Namespace 'root\virtualization\v2' -ClassName 'Msvm_KvpExchangeComponent' -ErrorAction Stop)
  } catch {
    return $map
  }
  foreach ($component in $components) {
    $vmId = ([string]$component.SystemName).Trim().ToLowerInvariant()
    if (-not $vmId) { continue }
    $items = @{}
    $rawItems = @($component.GuestIntrinsicExchangeItems) + @($component.GuestExchangeItems) + @($component.GuestIntrinsicExchangeItemsHypervisorOnly)
    foreach ($raw in $rawItems) {
      $xmlText = [string]$raw
      if ([string]::IsNullOrWhiteSpace($xmlText)) { continue }
      try {
        $doc = New-Object System.Xml.XmlDocument
        $doc.XmlResolver = $null
        $doc.LoadXml($xmlText)
        $name = ''
        $data = ''
        foreach ($node in @($doc.DocumentElement.SelectNodes('PROPERTY'))) {
          $propName = [string]$node.GetAttribute('NAME')
          if ($propName -eq 'Name') { $name = [string]$node.InnerText }
          elseif ($propName -eq 'Data') { $data = [string]$node.InnerText }
        }
        if ($name -and -not $items.ContainsKey($name)) { $items[$name] = $data }
      } catch {}
    }
    if ($items.Count -gt 0) { $map[$vmId] = $items }
  }
  return $map
}

function Resolve-GuestOsInfo($items) {
  $info = [ordered]@{ guestOs = ''; guestOsType = '' }
  if ($null -eq $items) { return $info }

  $osName = ([string]$items['OSName']).Trim()
  $osMajor = ([string]$items['OSMajorVersion']).Trim()
  $osVersion = ([string]$items['OSVersion']).Trim()
  $platformId = ([string]$items['OSPlatformId']).Trim()
  $kernelRaw = ([string]$items['OSKernelVersion']).Trim()
  $distroName = ([string]$items['OSDistributionName']).Trim()

  if ($osName) {
    if ($osName -match '(?i)windows' -or $platformId -eq '2') {
      $info.guestOsType = 'windows'
      $info.guestOs = $osName
      return $info
    }
    if ($platformId -eq '129' -or $osName -match '(?i)linux|ubuntu|debian|centos|red hat|rhel|fedora|suse|arch|alma|rocky|oracle|alpine|proxmox|mint|manjaro|kali|gentoo|nixos|elementary|zorin|pop!_os|deepin|void') {
      $info.guestOsType = 'linux'
      $label = $osName
      if ($osMajor -and ($label -notmatch ('(?<!\d)' + [regex]::Escape($osMajor) + '(?!\d)'))) {
        $label = "$label $osMajor"
      } elseif (-not $osMajor -and $osVersion -and $osVersion -match '^\d+(\.\d+){1,2}$') {
        $label = "$label $osVersion"
      }
      $info.guestOs = $label
      return $info
    }
    $info.guestOsType = 'other'
    $info.guestOs = $osName
    return $info
  }

  # Guest Linux dengan hv_kvp_daemon versi baru hanya mengirim field kernel/distribusi.
  if ($platformId -eq '129' -or $kernelRaw -or ($distroName -and $distroName -notmatch '^\d+$')) {
    $info.guestOsType = 'linux'
    $label = if ($distroName -and $distroName -notmatch '^\d+$') { $distroName } else { 'Linux' }
    $kernel = 0
    if ([int]::TryParse($kernelRaw, [ref]$kernel) -and $kernel -gt 0) {
      $major = [int]($kernel / 65536)
      $minor = [int](($kernel % 65536) / 256)
      $patch = [int]($kernel % 256)
      if ($major -gt 0) { $label = "$label $major.$minor.$patch" }
    }
    $info.guestOs = $label
    return $info
  }
  return $info
}

# Hyper-V hanya tahu IP guest lewat KVP (Key-Value Pair Exchange). Bila KVP tidak
# aktif di guest, cocokkan MAC adapter dengan tabel tetangga/ARP host sebagai
# cadangan untuk switch eksternal. Hasilnya di-cache agar polling tetap ringan.
$script:NeighborIpCache = $null
$script:NeighborIpCacheAt = [DateTime]::MinValue
$script:NeighborIpTtlSeconds = 10

function Get-NeighborIpMap {
  $now = Get-Date
  if ($null -ne $script:NeighborIpCache -and (($now - $script:NeighborIpCacheAt).TotalSeconds -lt $script:NeighborIpTtlSeconds)) {
    return $script:NeighborIpCache
  }
  $byMac = @{}
  $neighbors = @()
  try {
    $neighbors = @(Get-NetNeighbor -AddressFamily IPv4 -State @('Reachable', 'Stale', 'Delay', 'Probe') -ErrorAction Stop)
  } catch {
    $byMac = @{}
  }
  foreach ($n in $neighbors) {
    $mac = ([string]$n.LinkLayerAddress).Replace('-', '').Replace(':', '').ToUpperInvariant()
    if ($mac.Length -ne 12 -or $mac -eq '000000000000' -or $mac -eq 'FFFFFFFFFFFF') { continue }
    $ip = ([string]$n.IPAddress).Trim()
    if (-not $ip -or $ip -eq '0.0.0.0' -or $ip -eq '255.255.255.255') { continue }
    if ($ip -match '^(22[4-9]|23[0-9])\.') { continue }
    $state = [string]$n.State
    if ($state -eq 'Unreachable') { continue }
    if (-not $byMac.ContainsKey($mac)) { $byMac[$mac] = [System.Collections.Generic.List[object]]::new() }
    [void]$byMac[$mac].Add([pscustomobject]@{
      ip    = $ip
      fresh = ($state -in @('Reachable', 'Delay', 'Probe'))
    })
  }
  $result = @{}
  foreach ($key in $byMac.Keys) {
    $entries = @($byMac[$key])
    $fresh = @($entries | Where-Object { $_.fresh })
    $chosen = if ($fresh.Count -gt 0) { $fresh } else { $entries }
    $ips = @($chosen | ForEach-Object { $_.ip } | Select-Object -Unique)
    if ($ips.Count -gt 0) { $result[$key] = $ips }
  }
  $script:NeighborIpCache = $result
  $script:NeighborIpCacheAt = $now
  return $result
}

function Add-FallbackIpAddresses($adapters, $NeighborMap) {
  if ($null -eq $NeighborMap -or $NeighborMap.Count -eq 0) { return }
  foreach ($adapter in @($adapters)) {
    if ($null -eq $adapter) { continue }
    if (@($adapter.ipAddresses).Count -gt 0) { continue }
    $mac = ([string]$adapter.macAddress).Replace('-', '').Replace(':', '').ToUpperInvariant()
    if ($mac -and $NeighborMap.ContainsKey($mac)) {
      $adapter.ipAddresses = @($NeighborMap[$mac])
    }
  }
}

function Convert-VmToObject($vm, [switch]$WithAdapters, $AdapterList = $null, $GuestOsMap = $null) {
  $adapters = @()
  if ($WithAdapters) {
    if ($PSBoundParameters.ContainsKey('AdapterList')) {
      $adapters = @($AdapterList | Where-Object { $null -ne $_ })
    } else {
      $adapterList = @(Get-VMNetworkAdapter -VM $vm -ErrorAction SilentlyContinue | ForEach-Object {
        Convert-AdapterToObject $_
      })
      $adapters = @($adapterList)
    }
  }
  $guestOsInfo = Resolve-GuestOsInfo $null
  if ($null -ne $GuestOsMap) {
    $vmKey = ([string]$vm.Id).ToLowerInvariant()
    if ($GuestOsMap.ContainsKey($vmKey)) {
      $guestOsInfo = Resolve-GuestOsInfo $GuestOsMap[$vmKey]
    }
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
    guestOs                = [string]$guestOsInfo.guestOs
    guestOsType            = [string]$guestOsInfo.guestOsType
    adapters               = $adapters
  }
}

function Get-SnapshotData {
  $hostInfo = Get-HostSummary
  $vmList = @(Get-VM -ErrorAction Stop | Sort-Object Name)
  $adapterMap = Get-VMAdapterMap
  $guestOsMap = Get-VmGuestOsMap
  $neighborMap = $null
  $vms = [System.Collections.Generic.List[object]]::new()
  foreach ($vm in $vmList) {
    $vmId = $vm.Id.ToString()
    $vmAdapters = @()
    if ($adapterMap.ById.ContainsKey($vmId)) {
      $vmAdapters = @($adapterMap.ById[$vmId].ToArray())
    } else {
      $vmNameKey = ([string]$vm.Name).ToLowerInvariant()
      if ($adapterMap.ByName.ContainsKey($vmNameKey)) {
        $vmAdapters = @($adapterMap.ByName[$vmNameKey].ToArray())
      }
    }
    $state = $vm.State.ToString()
    if ($state -in @('Running', 'Paused', 'PausedCritical') -and @($vmAdapters | Where-Object { @($_.ipAddresses).Count -eq 0 }).Count -gt 0) {
      if ($null -eq $neighborMap) { $neighborMap = Get-NeighborIpMap }
      Add-FallbackIpAddresses $vmAdapters $neighborMap
    }
    $vms.Add((Convert-VmToObject -vm $vm -WithAdapters -AdapterList $vmAdapters -GuestOsMap $guestOsMap))
  }
  return [ordered]@{
    host = $hostInfo
    vms  = @($vms)
  }
}

function Convert-FirmwareBootOrder($firmware) {
  $order = @()
  foreach ($dev in @($firmware.BootOrder)) {
    if ($null -eq $dev) { continue }
    $typeName = ''
    try { $typeName = [string]$dev.GetType().Name } catch {}
    $text = ''
    try { $text = [string]$dev } catch {}
    $probe = ($typeName + ' ' + $text).ToLowerInvariant()
    if ($probe -match 'dvd') { $order += 'DvdDrive' }
    elseif ($probe -match 'harddisk|hard drive|harddrive') { $order += 'HardDrive' }
    elseif ($probe -match 'network') { $order += 'Network' }
  }
  return @($order)
}

function Get-VmDetails([string]$Name) {
  $vm = Find-Vm -Name $Name
  $disks = @(Get-VMHardDiskDrive -VM $vm -ErrorAction SilentlyContinue | ForEach-Object {
    $d = $_
    $size = $null
    $fileSize = $null
    $vhdType = $null
    $parentPath = $null
    $exists = $false
    if ($d.Path -and (Test-Path -LiteralPath $d.Path)) {
      $exists = $true
      try {
        $vhd = Get-VHD -Path $d.Path -ErrorAction Stop
        $size = [int64]$vhd.Size
        $fileSize = [int64]$vhd.FileSize
        $vhdType = $vhd.VhdType.ToString()
        if ($vhd.ParentPath) { $parentPath = [string]$vhd.ParentPath }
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
      parentPath         = $parentPath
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

  $secureBoot = $false
  $secureBootTemplate = ''
  $bootOrder = @()
  if ([int]$vm.Generation -eq 2) {
    try {
      $firmware = Get-VMFirmware -VM $vm -ErrorAction Stop
      $secureBoot = ([string]$firmware.EnableSecureBoot -eq 'On')
      $secureBootTemplate = [string]$firmware.SecureBootTemplate
      $bootOrder = @(Convert-FirmwareBootOrder $firmware)
    } catch {}
  }

  $obj = Convert-VmToObject -vm $vm -WithAdapters -GuestOsMap (Get-VmGuestOsMap)
  $state = $vm.State.ToString()
  if ($state -in @('Running', 'Paused', 'PausedCritical') -and @($obj['adapters'] | Where-Object { @($_.ipAddresses).Count -eq 0 }).Count -gt 0) {
    Add-FallbackIpAddresses $obj['adapters'] (Get-NeighborIpMap)
  }
  $obj['disks'] = @($disks)
  $obj['dvdDrives'] = @($dvds)
  $obj['checkpoints'] = @($checkpoints)
  $obj['automaticCheckpointsEnabled'] = [bool]$vm.AutomaticCheckpointsEnabled
  $obj['checkpointType'] = [string]$vm.CheckpointType
  $obj['automaticStartAction'] = [string]$vm.AutomaticStartAction
  $obj['automaticStopAction'] = [string]$vm.AutomaticStopAction
  $obj['secureBoot'] = $secureBoot
  $obj['secureBootTemplate'] = $secureBootTemplate
  $obj['bootOrder'] = @($bootOrder)
  return $obj
}

function Invoke-VmAction([string]$Name, [string]$Action) {
  $vm = Find-Vm -Name $Name
  $state = $vm.State.ToString()
  $label = $vm.Name
  switch ($Action) {
    'start' {
      if ($state -notin @('Off', 'Saved')) {
        throw (New-AgentError -Code 'CONFLICT' -Message "VM '$label' tidak dapat dijalankan saat berstatus $state.")
      }
      Start-VM -VM $vm -ErrorAction Stop
      return [ordered]@{ message = "VM '$label' sedang dijalankan." }
    }
    'shutdown' {
      if ($state -ne 'Running') {
        throw (New-AgentError -Code 'CONFLICT' -Message "VM '$label' tidak sedang berjalan (status: $state).")
      }
      Stop-VM -VM $vm -Force -ErrorAction Stop
      return [ordered]@{ message = "Perintah shutdown dikirim ke '$label'." }
    }
    'turnoff' {
      if ($state -notin @('Running', 'Paused', 'Saved', 'Starting', 'PausedCritical', 'SavedCritical')) {
        throw (New-AgentError -Code 'CONFLICT' -Message "VM '$label' tidak dapat dimatikan paksa saat berstatus $state.")
      }
      Stop-VM -VM $vm -TurnOff -Force -ErrorAction Stop
      return [ordered]@{ message = "VM '$label' dimatikan paksa." }
    }
    'reset' {
      if ($state -notin @('Running', 'Paused')) {
        throw (New-AgentError -Code 'CONFLICT' -Message "VM '$label' tidak dapat di-reset saat berstatus $state.")
      }
      Restart-VM -VM $vm -Type Reset -Force -ErrorAction Stop
      return [ordered]@{ message = "VM '$label' di-reset." }
    }
    'pause' {
      if ($state -ne 'Running') {
        throw (New-AgentError -Code 'CONFLICT' -Message "VM '$label' tidak dapat dijeda saat berstatus $state.")
      }
      Suspend-VM -VM $vm -ErrorAction Stop
      return [ordered]@{ message = "VM '$label' dijeda." }
    }
    'resume' {
      if ($state -ne 'Paused') {
        throw (New-AgentError -Code 'CONFLICT' -Message "VM '$label' tidak dapat dilanjutkan saat berstatus $state.")
      }
      Resume-VM -VM $vm -ErrorAction Stop
      return [ordered]@{ message = "VM '$label' dilanjutkan." }
    }
    'save' {
      if ($state -notin @('Running', 'Paused')) {
        throw (New-AgentError -Code 'CONFLICT' -Message "VM '$label' tidak dapat disimpan state-nya saat berstatus $state.")
      }
      Save-VM -VM $vm -ErrorAction Stop
      return [ordered]@{ message = "State VM '$label' disimpan." }
    }
    default {
      throw (New-AgentError -Code 'INVALID_INPUT' -Message "Aksi '$Action' tidak dikenal.")
    }
  }
}

function Get-SwitchHostAdapters {
  $map = @{}
  try {
    foreach ($item in @(Get-VMNetworkAdapter -ManagementOS -ErrorAction Stop)) {
      $key = ([string]$item.SwitchName).Trim().ToLowerInvariant()
      if (-not $key) { continue }
      if (-not $map.ContainsKey($key)) {
        $map[$key] = @{
          macAddress = [string]$item.MacAddress
          name = [string]$item.Name
        }
      }
    }
  } catch {}
  return $map
}

function Get-SwitchList {
  $rawSwitches = @(Get-VMSwitch -ErrorAction Stop | Sort-Object Name)
  $netAdapters = @()
  try { $netAdapters = @(Get-NetAdapter -ErrorAction SilentlyContinue) } catch { $netAdapters = @() }
  $mgmtMap = Get-SwitchHostAdapters

  $ipByIndex = @{}
  try {
    foreach ($ip in @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue)) {
      $idx = [int]$ip.InterfaceIndex
      if (-not $ipByIndex.ContainsKey($idx)) { $ipByIndex[$idx] = New-Object System.Collections.Generic.List[object] }
      [void]$ipByIndex[$idx].Add([ordered]@{
        address = [string]$ip.IPAddress
        prefixLength = [int]$ip.PrefixLength
        origin = [string]$ip.PrefixOrigin
      })
    }
  } catch {}

  $gatewayByIndex = @{}
  try {
    foreach ($route in @(Get-NetRoute -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue)) {
      $idx = [int]$route.InterfaceIndex
      $metric = 0
      try { $metric = [int]$route.RouteMetric } catch {}
      if (-not $gatewayByIndex.ContainsKey($idx) -or $metric -lt [int]$gatewayByIndex[$idx].metric) {
        $gatewayByIndex[$idx] = @{ nextHop = [string]$route.NextHop; metric = $metric }
      }
    }
  } catch {}

  $dnsByIndex = @{}
  try {
    foreach ($entry in @(Get-DnsClientServerAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue)) {
      $idx = [int]$entry.InterfaceIndex
      $dnsByIndex[$idx] = @($entry.ServerAddresses | Where-Object { $_ } | ForEach-Object { [string]$_ })
    }
  } catch {}

  $dhcpByIndex = @{}
  try {
    foreach ($entry in @(Get-NetIPInterface -AddressFamily IPv4 -ErrorAction SilentlyContinue)) {
      $dhcpByIndex[[int]$entry.InterfaceIndex] = [string]$entry.Dhcp
    }
  } catch {}

  $udp67 = @()
  try {
    foreach ($ep in @(Get-NetUDPEndpoint -LocalPort 67 -ErrorAction SilentlyContinue)) {
      $udp67 += [ordered]@{ address = [string]$ep.LocalAddress; pid = [int]$ep.OwningProcess }
    }
  } catch {}

  $switches = @($rawSwitches | ForEach-Object {
    $swName = [string]$_.Name
    $swType = $_.SwitchType.ToString()
    $hostAdapter = $null
    if ($swType -ne 'Private') {
      $adapter = $null
      $key = $swName.ToLowerInvariant()
      if ($mgmtMap.ContainsKey($key) -and [string]$mgmtMap[$key].macAddress) {
        $mac = ([string]$mgmtMap[$key].macAddress).Replace(':', '').Replace('-', '').ToUpperInvariant()
        $adapter = $netAdapters | Where-Object { ([string]$_.MacAddress).Replace(':', '').Replace('-', '').ToUpperInvariant() -eq $mac } | Select-Object -First 1
      }
      if (-not $adapter) {
        $vEthernetName = "vEthernet ($swName)"
        $adapter = $netAdapters | Where-Object { [string]$_.Name -eq $vEthernetName } | Select-Object -First 1
        if (-not $adapter) {
          $adapter = $netAdapters | Where-Object { [string]$_.Name -ieq $vEthernetName } | Select-Object -First 1
        }
      }
      if ($adapter) {
        $idx = [int]$adapter.ifIndex
        $addresses = @()
        if ($ipByIndex.ContainsKey($idx)) { $addresses = @($ipByIndex[$idx].ToArray()) }
        $primary = $addresses | Where-Object { -not ([string]$_.address).StartsWith('169.254.') } | Select-Object -First 1
        if (-not $primary) { $primary = $addresses | Select-Object -First 1 }
        $ipAddr = ''
        $prefixLen = 0
        if ($primary) {
          $ipAddr = [string]$primary.address
          $prefixLen = [int]$primary.prefixLength
        }
        $gw = ''
        if ($gatewayByIndex.ContainsKey($idx)) { $gw = [string]$gatewayByIndex[$idx].nextHop }
        $dns = @()
        if ($dnsByIndex.ContainsKey($idx)) { $dns = @($dnsByIndex[$idx]) }
        $hostAdapter = [ordered]@{
          name = [string]$adapter.Name
          interfaceIndex = $idx
          status = [string]$adapter.Status
          macAddress = [string]$adapter.MacAddress
          ipAddress = $ipAddr
          prefixLength = $prefixLen
          isApipa = ([bool]($ipAddr -like '169.254.*'))
          addresses = $addresses
          gateway = $gw
          dnsServers = $dns
          dhcpEnabled = ([string]$dhcpByIndex[$idx] -ieq 'Enabled')
          udp67Listeners = $udp67
        }
      }
    }
    [ordered]@{
      name        = $swName
      switchType  = $swType
      netAdapter  = [string]$_.NetAdapterInterfaceDescription
      allowManagementOS = [bool]$_.AllowManagementOS
      notes       = [string]$_.Notes
      hostAdapter = $hostAdapter
    }
  })
  return @($switches)
}

function Get-VmAdapterSwitchMap {
  $items = @(Get-VMNetworkAdapter -VMName '*' -ErrorAction Stop | ForEach-Object {
    [ordered]@{
      vmName = [string]$_.VMName
      name = [string]$_.Name
      macAddress = [string]$_.MacAddress
      switchName = [string]$_.SwitchName
    }
  })
  return @($items)
}

function Get-NetNatRuleList {
  $items = @()
  try {
    $items = @(Get-NetNat -ErrorAction Stop | ForEach-Object {
      [ordered]@{
        name   = [string]$_.Name
        active = [bool]$_.Active
        prefix = [string]$_.InternalIPInterfaceAddressPrefix
      }
    })
  } catch {
    $items = @()
  }
  return @($items)
}

function Get-NetAdapterList {
  $adapters = @(Get-NetAdapter -ErrorAction Stop | Where-Object {
    [string]$_.Name -notlike 'vEthernet*' -and [string]$_.Status -ne 'Not Present'
  } | Sort-Object Name | ForEach-Object {
    [ordered]@{
      name                 = [string]$_.Name
      interfaceDescription = [string]$_.InterfaceDescription
      status               = [string]$_.Status
      linkSpeed            = [string]$_.LinkSpeed
      macAddress           = [string]$_.MacAddress
    }
  })
  return @($adapters)
}

function Invoke-AgentRequest($req) {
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
      'adaptermap' {
        Assert-Module
        $data = Get-VmAdapterSwitchMap
      }
      'netadapters' {
        Assert-Module
        $data = Get-NetAdapterList
      }
      'natrules' {
        Assert-Module
        $data = Get-NetNatRuleList
      }
      'action' {
        Assert-Module
        $data = Invoke-VmAction -Name ([string]$reqArgs.vmName) -Action ([string]$reqArgs.action)
      }
      default {
        throw (New-AgentError -Code 'INVALID_INPUT' -Message "Perintah agent tidak dikenal: $cmd")
      }
    }

    return [ordered]@{ id = $id; ok = $true; data = $data }
  } catch {
    $message = $_.Exception.Message
    if ([string]::IsNullOrWhiteSpace($message)) { $message = 'Terjadi kesalahan tidak diketahui.' }
    $code = Get-AgentErrorCode -ErrorRecord $_ -Default 'INTERNAL'
    return [ordered]@{ id = $id; ok = $false; code = $code; error = $message }
  }
}

function ConvertTo-AgentRequest([string]$jsonLine) {
  try {
    return ($jsonLine | ConvertFrom-Json)
  } catch {
    return $null
  }
}

if (-not [string]::IsNullOrWhiteSpace($PayloadBase64)) {
  $payloadJson = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($PayloadBase64))
  $reqOnce = ConvertTo-AgentRequest $payloadJson
  if ($null -eq $reqOnce) {
    Write-Response ([ordered]@{ id = $null; ok = $false; code = 'INVALID_INPUT'; error = 'Permintaan JSON tidak valid.' })
    exit 1
  }
  Write-Response (Invoke-AgentRequest $reqOnce)
  exit 0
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

  $req = ConvertTo-AgentRequest $line
  if ($null -eq $req) {
    Write-Response ([ordered]@{ id = $null; ok = $false; code = 'INVALID_INPUT'; error = "Permintaan JSON tidak valid." })
    continue
  }
  Write-Response (Invoke-AgentRequest $req)
}
