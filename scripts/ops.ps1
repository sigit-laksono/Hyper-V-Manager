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
  StorageRootMax   = 400
  StorageLocationMinBytes = 10GB
  ImageIdMax       = 160
  SwitchNameMax    = 100
  AdapterNameMax   = 100
  MaxNetworkAdapters = 8
  DhcpPrefixMin    = 8
  DhcpPrefixMax    = 30
  ReservedSwitchNames = @('default switch', 'wsl (hyper-v firewall)')
  IsoPathMax       = 500
  NotesMax         = 1000
  BootOrderMax     = 4
  SecureBootTemplates = @('MicrosoftWindows', 'MicrosoftUEFICertificateAuthority', 'OpenSourceShieldedVM')
  BootDevices      = @('HardDrive', 'DvdDrive', 'Network')
  AutomaticStartActions = @('None', 'StartIfRunning', 'Start')
  AutomaticStopActions = @('TurnOff', 'Save', 'ShutDown')
  CheckpointTypes  = @('Disabled', 'Production', 'ProductionOnly', 'Standard')
  SwitchTypes      = @('External', 'Internal', 'Private')
}

function Assert-SwitchName([string]$Name, [string]$Label = 'Nama switch') {
  $value = ([string]$Name).Trim()
  if ([string]::IsNullOrWhiteSpace($value)) { throw (New-OpsError -Code 'INVALID_INPUT' -Message "$Label wajib diisi.") }
  if ($value.Length -gt $Limits.SwitchNameMax) { throw (New-OpsError -Code 'INVALID_INPUT' -Message "$Label maksimal $($Limits.SwitchNameMax) karakter.") }
  if ($value -match '[\\/:*?"<>|]') { throw (New-OpsError -Code 'INVALID_INPUT' -Message "$Label mengandung karakter yang tidak diizinkan (\\ / : * ? < > |).") }
  if ($value -match '^\.+$') { throw (New-OpsError -Code 'INVALID_INPUT' -Message "$Label tidak boleh hanya berisi titik.") }
  if ($value -match '^\s|\s$') { throw (New-OpsError -Code 'INVALID_INPUT' -Message "$Label tidak boleh diawali atau diakhiri spasi.") }
  return $value
}

function Find-VMSwitchByName([string]$Name) {
  $all = @(Get-VMSwitch -ErrorAction Stop)
  $match = $all | Where-Object { $_.Name -eq $Name } | Select-Object -First 1
  if (-not $match) { $match = $all | Where-Object { $_.Name -ieq $Name } | Select-Object -First 1 }
  if (-not $match) { throw (New-OpsError -Code 'NOT_FOUND' -Message "Virtual switch '$Name' tidak ditemukan.") }
  return $match
}

function Find-NetAdapterByName([string]$Name) {
  $all = @(Get-NetAdapter -ErrorAction SilentlyContinue)
  $match = $all | Where-Object { $_.Name -eq $Name } | Select-Object -First 1
  if (-not $match) { $match = $all | Where-Object { $_.Name -ieq $Name } | Select-Object -First 1 }
  return $match
}

function ConvertTo-WildcardLiteral([string]$Value) {
  return [System.Management.Automation.WildcardPattern]::Escape($Value)
}

function ConvertTo-HostNetworkRequest($Obj, [string[]]$Ignored = @()) {
  if ($null -eq $Obj -or $Obj -is [string] -or $Obj -is [ValueType]) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Konfigurasi jaringan host tidak valid.')
  }
  $allowed = @('ipAddress', 'prefixLength', 'dhcpEnabled', 'natEnabled', 'natRuleName', 'dnsForwarderEnabled')
  foreach ($prop in @($Obj.PSObject.Properties)) {
    if ($Ignored -contains [string]$prop.Name) { continue }
    if ($allowed -notcontains [string]$prop.Name) {
      throw (New-OpsError -Code 'INVALID_INPUT' -Message "Field konfigurasi jaringan host tidak dikenal: $($prop.Name).")
    }
  }
  $ipAddress = ([string]$Obj.ipAddress).Trim()
  if ([string]::IsNullOrWhiteSpace($ipAddress)) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Alamat IP host wajib diisi.')
  }
  $prefix = 0
  if (-not [int]::TryParse([string]$Obj.prefixLength, [ref]$prefix)) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Prefix length host harus berupa angka.')
  }
  if ($prefix -lt $Limits.DhcpPrefixMin -or $prefix -gt $Limits.DhcpPrefixMax) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message "Prefix length host harus antara $($Limits.DhcpPrefixMin) dan $($Limits.DhcpPrefixMax).")
  }
  $dhcpEnabled = $false
  if (Test-HasField $Obj 'dhcpEnabled') {
    $dhcpEnabled = Get-StrictBool $Obj 'dhcpEnabled'
  }
  $natEnabled = $false
  if (Test-HasField $Obj 'natEnabled') {
    $natEnabled = Get-StrictBool $Obj 'natEnabled'
  }
  $dnsForwarderEnabled = $false
  if (Test-HasField $Obj 'dnsForwarderEnabled') {
    $dnsForwarderEnabled = Get-StrictBool $Obj 'dnsForwarderEnabled'
  }
  $natRuleName = ''
  if (Test-HasField $Obj 'natRuleName') {
    $natRuleName = ([string]$Obj.natRuleName).Trim()
  }
  if ($natRuleName -and $natRuleName -cnotmatch '^HVWM-[0-9a-f]{12}$') {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama aturan NAT harus berformat HVWM-<12 karakter hex huruf kecil>.')
  }
  if ($natEnabled -and -not $natRuleName) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama aturan NAT wajib diisi bila NAT diaktifkan.')
  }
  if (-not $natEnabled -and $dnsForwarderEnabled) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'DNS forwarder hanya bisa diaktifkan bersama NAT.')
  }
  return [ordered]@{
    ipAddress = $ipAddress
    prefixLength = $prefix
    dhcpEnabled = $dhcpEnabled
    natEnabled = $natEnabled
    natRuleName = $natRuleName
    dnsForwarderEnabled = $dnsForwarderEnabled
  }
}

function Resolve-SwitchHostAdapter([string]$SwitchName) {
  $mac = ''
  try {
    $mgmt = @(Get-VMNetworkAdapter -ManagementOS -ErrorAction SilentlyContinue | Where-Object { [string]$_.SwitchName -ieq $SwitchName } | Select-Object -First 1)
    if ($mgmt.Count -gt 0) { $mac = [string]$mgmt[0].MacAddress }
  } catch {}
  $all = @(Get-NetAdapter -ErrorAction Stop)
  $adapter = $null
  if ($mac) {
    $normMac = $mac.Replace(':', '').Replace('-', '').ToUpperInvariant()
    $adapter = $all | Where-Object { ([string]$_.MacAddress).Replace(':', '').Replace('-', '').ToUpperInvariant() -eq $normMac } | Select-Object -First 1
  }
  if (-not $adapter) {
    $vName = "vEthernet ($SwitchName)"
    $adapter = $all | Where-Object { [string]$_.Name -eq $vName } | Select-Object -First 1
    if (-not $adapter) {
      $adapter = $all | Where-Object { [string]$_.Name -ieq $vName } | Select-Object -First 1
    }
  }
  if (-not $adapter) {
    throw (New-OpsError -Code 'NOT_FOUND' -Message "Adapter host (vEthernet) untuk switch '$SwitchName' tidak ditemukan.")
  }
  return $adapter
}

function Test-IsPermissionError([string]$Message) {
  return ($Message -match '(?i)access is denied|required permission|0x80070005|permission denied')
}

function Get-Ipv4NetworkPrefix([string]$IpAddress, [int]$PrefixLength) {
  $addr = $null
  if (-not [System.Net.IPAddress]::TryParse($IpAddress, [ref]$addr) -or $addr.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message "Alamat IP '$IpAddress' tidak valid.")
  }
  if ($PrefixLength -lt 0 -or $PrefixLength -gt 32) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message "Prefix length '$PrefixLength' tidak valid.")
  }
  $bytes = $addr.GetAddressBytes()
  $net = New-Object byte[] 4
  for ($i = 0; $i -lt 4; $i++) {
    $bits = [Math]::Max(0, [Math]::Min(8, $PrefixLength - ($i * 8)))
    $mask = [int](256 - [Math]::Pow(2, 8 - $bits))
    $net[$i] = [byte]([int]$bytes[$i] -band $mask)
  }
  return "$($net[0]).$($net[1]).$($net[2]).$($net[3])/$PrefixLength"
}

function ConvertTo-Ipv4Cidr([string]$Cidr) {
  if ([string]::IsNullOrWhiteSpace($Cidr)) { return $null }
  $parts = $Cidr.Trim().Split('/')
  if ($parts.Count -ne 2) { return $null }
  $addr = $null
  if (-not [System.Net.IPAddress]::TryParse($parts[0], [ref]$addr) -or $addr.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) {
    return $null
  }
  $prefix = 0
  if (-not [int]::TryParse($parts[1], [ref]$prefix) -or $prefix -lt 0 -or $prefix -gt 32) {
    return $null
  }
  return @{ bytes = $addr.GetAddressBytes(); prefix = $prefix }
}

function Test-Ipv4PrefixOverlap([string]$A, [string]$B) {
  $left = ConvertTo-Ipv4Cidr -Cidr $A
  $right = ConvertTo-Ipv4Cidr -Cidr $B
  if ($null -eq $left -or $null -eq $right) { return $false }
  $minPrefix = [Math]::Min([int]$left.prefix, [int]$right.prefix)
  for ($bit = 0; $bit -lt $minPrefix; $bit++) {
    $byteIndex = [int][Math]::Floor($bit / 8)
    $bitOffset = 7 - ($bit % 8)
    $leftBit = ([int]$left.bytes[$byteIndex] -shr $bitOffset) -band 1
    $rightBit = ([int]$right.bytes[$byteIndex] -shr $bitOffset) -band 1
    if ($leftBit -ne $rightBit) { return $false }
  }
  return $true
}

function Ensure-UdpFirewallRule([string]$DisplayName, [int]$Port, [string]$Description, [string]$Label) {
  try {
    $existing = @(Get-NetFirewallRule -DisplayName $DisplayName -ErrorAction SilentlyContinue)
    if ($existing.Count -eq 0) {
      New-NetFirewallRule -DisplayName $DisplayName -Direction Inbound -Action Allow -Protocol UDP -LocalPort $Port -Profile Any -Description $Description -ErrorAction Stop | Out-Null
    }
  } catch {
    $message = $_.Exception.Message
    if (Test-IsPermissionError -Message $message) {
      throw (New-OpsError -Code 'PERMISSION' -Message "Membuat aturan firewall $Label memerlukan hak Administrator. Jalankan server melalui start.ps1 atau PowerShell sebagai Administrator.")
    }
    throw (New-OpsError -Code 'INTERNAL' -Message "Gagal membuat aturan firewall ${Label}: $message")
  }
}

function Ensure-DhcpFirewallRule {
  Ensure-UdpFirewallRule -DisplayName 'HyperV Web Manager DHCP' -Port 67 -Description 'Izin DHCP server bawaan HyperV Web Manager untuk VM pada switch Internal.' -Label 'DHCP'
}

function Ensure-DnsFirewallRule {
  Ensure-UdpFirewallRule -DisplayName 'HyperV Web Manager DNS' -Port 53 -Description 'Izin DNS forwarder bawaan HyperV Web Manager untuk VM pada switch Internal.' -Label 'DNS'
}

function Set-HostSwitchNat([string]$IpAddress, [int]$PrefixLength, [bool]$NatEnabled, [string]$NatRuleName, [bool]$EnsureDnsFirewall) {
  $networkPrefix = Get-Ipv4NetworkPrefix -IpAddress $IpAddress -PrefixLength $PrefixLength
  if ($NatRuleName -and $NatRuleName -cnotmatch '^HVWM-[0-9a-f]{12}$') {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama aturan NAT harus berformat HVWM-<12 karakter hex huruf kecil>.')
  }
  if ($NatEnabled) {
    if (-not $NatRuleName) {
      throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama aturan NAT wajib diisi bila NAT diaktifkan.')
    }
    $existing = @()
    try {
      $existing = @(Get-NetNat -ErrorAction Stop)
    } catch {
      $message = $_.Exception.Message
      if (Test-IsPermissionError -Message $message) {
        throw (New-OpsError -Code 'PERMISSION' -Message 'Mengatur NAT host memerlukan hak Administrator. Jalankan server melalui start.ps1 atau PowerShell sebagai Administrator.')
      }
      throw (New-OpsError -Code 'INTERNAL' -Message "Gagal membaca aturan NAT host: $message")
    }
    foreach ($rule in $existing) {
      $ruleName = [string]$rule.Name
      if ($ruleName -ieq $NatRuleName) { continue }
      $otherPrefix = [string]$rule.InternalIPInterfaceAddressPrefix
      if (Test-Ipv4PrefixOverlap -A $networkPrefix -B $otherPrefix) {
        throw (New-OpsError -Code 'CONFLICT' -Message "Subnet NAT $networkPrefix sudah dipakai oleh aturan NetNat '$ruleName'.")
      }
    }
    $current = $existing | Where-Object { [string]$_.Name -ieq $NatRuleName } | Select-Object -First 1
    $changed = $false
    try {
      if ($current) {
        $currentPrefix = [string]$current.InternalIPInterfaceAddressPrefix
        if ($currentPrefix -ine $networkPrefix) {
          Remove-NetNat -Name ([string]$current.Name) -Confirm:$false -ErrorAction Stop
          New-NetNat -Name $NatRuleName -InternalIPInterfaceAddressPrefix $networkPrefix -ErrorAction Stop | Out-Null
          $changed = $true
        }
      } else {
        New-NetNat -Name $NatRuleName -InternalIPInterfaceAddressPrefix $networkPrefix -ErrorAction Stop | Out-Null
        $changed = $true
      }
    } catch {
      $message = $_.Exception.Message
      if (Test-IsPermissionError -Message $message) {
        throw (New-OpsError -Code 'PERMISSION' -Message 'Mengatur NAT host memerlukan hak Administrator. Jalankan server melalui start.ps1 atau PowerShell sebagai Administrator.')
      }
      throw (New-OpsError -Code 'INTERNAL' -Message "Gagal mengatur NAT: $message")
    }
    if ($EnsureDnsFirewall) {
      Ensure-DnsFirewallRule
    }
    return [ordered]@{
      enabled = $true
      ruleName = $NatRuleName
      network = $networkPrefix
      changed = $changed
      removed = $false
    }
  }

  $removed = $false
  if ($NatRuleName) {
    try {
      $found = @(Get-NetNat -Name $NatRuleName -ErrorAction SilentlyContinue)
      if ($found.Count -gt 0) {
        Remove-NetNat -Name $NatRuleName -Confirm:$false -ErrorAction Stop
        $removed = $true
      }
    } catch {
      $message = $_.Exception.Message
      if (Test-IsPermissionError -Message $message) {
        throw (New-OpsError -Code 'PERMISSION' -Message 'Menghapus NAT host memerlukan hak Administrator. Jalankan server melalui start.ps1 atau PowerShell sebagai Administrator.')
      }
      throw (New-OpsError -Code 'INTERNAL' -Message "Gagal menghapus NAT: $message")
    }
  }
  return [ordered]@{
    enabled = $false
    ruleName = $NatRuleName
    network = $networkPrefix
    changed = $false
    removed = $removed
  }
}

function Set-HostSwitchIpAddress([string]$SwitchName, [string]$IpAddress, [int]$PrefixLength, [bool]$EnsureDhcpFirewall, [bool]$NatEnabled = $false, [string]$NatRuleName = '', [bool]$EnsureDnsFirewall = $false) {
  $sw = Find-VMSwitchByName -Name $SwitchName
  $canonicalName = [string]$sw.Name
  $switchType = $sw.SwitchType.ToString()
  if ($switchType -ne 'Internal') {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Konfigurasi IP adapter host hanya tersedia untuk switch Internal.')
  }
  $key = $canonicalName.ToLowerInvariant()
  if ($Limits.ReservedSwitchNames -contains $key) {
    throw (New-OpsError -Code 'CONFLICT' -Message "Switch '$canonicalName' dikelola oleh Windows dan tidak dapat diatur dari sini.")
  }
  $adapter = Resolve-SwitchHostAdapter -SwitchName $canonicalName
  $ifIndex = [int]$adapter.ifIndex
  $current = @(Get-NetIPAddress -InterfaceIndex $ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue)
  $old = @($current | ForEach-Object { [pscustomobject]@{ IPAddress = [string]$_.IPAddress; PrefixLength = [int]$_.PrefixLength } })
  $alreadySet = $false
  if ($current.Count -eq 1 -and [string]$current[0].IPAddress -eq $IpAddress -and [int]$current[0].PrefixLength -eq $PrefixLength) {
    $alreadySet = $true
  }
  if (-not $alreadySet) {
    try {
      Set-NetIPInterface -InterfaceIndex $ifIndex -AddressFamily IPv4 -Dhcp Disabled -ErrorAction Stop
      if ($current.Count -gt 0) {
        $current | Remove-NetIPAddress -Confirm:$false -ErrorAction Stop
      }
      New-NetIPAddress -InterfaceIndex $ifIndex -IPAddress $IpAddress -PrefixLength $PrefixLength -ErrorAction Stop | Out-Null
    } catch {
      $message = $_.Exception.Message
      try {
        $now = @(Get-NetIPAddress -InterfaceIndex $ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue)
        if ($now.Count -gt 0) { $now | Remove-NetIPAddress -Confirm:$false -ErrorAction SilentlyContinue }
        foreach ($item in $old) {
          if ($item.IPAddress -and $item.PrefixLength -gt 0) {
            New-NetIPAddress -InterfaceIndex $ifIndex -IPAddress $item.IPAddress -PrefixLength $item.PrefixLength -ErrorAction SilentlyContinue | Out-Null
          }
        }
      } catch {}
      if (Test-IsPermissionError -Message $message) {
        throw (New-OpsError -Code 'PERMISSION' -Message 'Konfigurasi IP adapter host memerlukan hak Administrator. Jalankan server melalui start.ps1 atau PowerShell sebagai Administrator.')
      }
      throw (New-OpsError -Code 'INTERNAL' -Message "Gagal mengatur IP adapter host: $message")
    }
  }

  $oldNat = $null
  if ($NatRuleName) {
    try {
      $existingNat = @(Get-NetNat -Name $NatRuleName -ErrorAction SilentlyContinue) | Select-Object -First 1
      if ($existingNat) {
        $oldNat = @{
          name = [string]$existingNat.Name
          prefix = [string]$existingNat.InternalIPInterfaceAddressPrefix
        }
      }
    } catch {}
  }

  $natResult = $null
  try {
    if ($EnsureDhcpFirewall) {
      Ensure-DhcpFirewallRule
    }
    $natResult = Set-HostSwitchNat -IpAddress $IpAddress -PrefixLength $PrefixLength -NatEnabled $NatEnabled -NatRuleName $NatRuleName -EnsureDnsFirewall $EnsureDnsFirewall
  } catch {
    $originalError = $_
    if (-not $alreadySet) {
      try {
        $now = @(Get-NetIPAddress -InterfaceIndex $ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue)
        if ($now.Count -gt 0) { $now | Remove-NetIPAddress -Confirm:$false -ErrorAction SilentlyContinue }
        foreach ($item in $old) {
          if ($item.IPAddress -and $item.PrefixLength -gt 0) {
            New-NetIPAddress -InterfaceIndex $ifIndex -IPAddress $item.IPAddress -PrefixLength $item.PrefixLength -ErrorAction SilentlyContinue | Out-Null
          }
        }
      } catch {}
    }
    if ($NatRuleName) {
      try {
        $nowNat = @(Get-NetNat -Name $NatRuleName -ErrorAction SilentlyContinue) | Select-Object -First 1
        if ($oldNat) {
          if (-not $nowNat -or [string]$nowNat.InternalIPInterfaceAddressPrefix -ine $oldNat.prefix) {
            if ($nowNat) { Remove-NetNat -Name ([string]$nowNat.Name) -Confirm:$false -ErrorAction SilentlyContinue }
            New-NetNat -Name $oldNat.name -InternalIPInterfaceAddressPrefix $oldNat.prefix -ErrorAction SilentlyContinue | Out-Null
          }
        } elseif ($nowNat) {
          Remove-NetNat -Name ([string]$nowNat.Name) -Confirm:$false -ErrorAction SilentlyContinue
        }
      } catch {}
    }
    throw $originalError
  }

  return [ordered]@{
    adapterName = [string]$adapter.Name
    switchName = $canonicalName
    ipAddress = $IpAddress
    prefixLength = $PrefixLength
    changed = (-not $alreadySet)
    nat = $natResult
  }
}

function Test-HasField($obj, [string]$Name) {
  if ($null -eq $obj) { return $false }
  return (@($obj.PSObject.Properties | ForEach-Object { $_.Name }) -contains $Name)
}

function ConvertTo-NetworkAdapterRequests($Items, [bool]$AllowName) {
  $list = New-Object System.Collections.Generic.List[object]
  $seen = @{}
  $index = 0
  foreach ($item in @($Items)) {
    $index++
    if ($null -eq $item -or $item -is [string] -or $item -is [ValueType]) {
      throw (New-OpsError -Code 'INVALID_INPUT' -Message "Adapter jaringan ke-$index tidak valid.")
    }
    $allowed = @('switchName')
    if ($AllowName) { $allowed = @('name', 'switchName') }
    foreach ($prop in @($item.PSObject.Properties)) {
      if ($allowed -notcontains [string]$prop.Name) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Field adapter jaringan tidak dikenal: $($prop.Name).")
      }
    }
    if (-not (Test-HasField $item 'switchName')) {
      throw (New-OpsError -Code 'INVALID_INPUT' -Message "Adapter jaringan ke-$index tidak memiliki switchName.")
    }
    if ($null -eq $item.switchName -or -not ($item.switchName -is [string])) {
      throw (New-OpsError -Code 'INVALID_INPUT' -Message "Nama switch adapter jaringan ke-$index harus berupa teks.")
    }
    $switchName = ([string]$item.switchName).Trim()
    if ($switchName.Length -gt $Limits.SwitchNameMax) {
      throw (New-OpsError -Code 'INVALID_INPUT' -Message "Nama switch adapter jaringan ke-$index maksimal $($Limits.SwitchNameMax) karakter.")
    }
    $adapterName = ''
    if ($AllowName -and (Test-HasField $item 'name')) {
      if ($null -eq $item.name -or -not ($item.name -is [string])) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Nama adapter jaringan ke-$index harus berupa teks.")
      }
      $adapterName = ([string]$item.name).Trim()
      if (-not $adapterName) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Nama adapter jaringan ke-$index wajib diisi bila field name dikirim.")
      }
      if ($adapterName.Length -gt $Limits.AdapterNameMax) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Nama adapter jaringan maksimal $($Limits.AdapterNameMax) karakter.")
      }
      $key = $adapterName.ToLowerInvariant()
      if ($seen.ContainsKey($key)) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Nama adapter jaringan '$adapterName' duplikat.")
      }
      $seen[$key] = $true
    }
    $entry = [ordered]@{ name = $adapterName; switchName = $switchName }
    [void]$list.Add($entry)
  }
  if ($list.Count -lt 1 -or $list.Count -gt $Limits.MaxNetworkAdapters) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message "Jumlah adapter jaringan harus antara 1 dan $($Limits.MaxNetworkAdapters).")
  }
  return $list.ToArray()
}

function Get-NextNetworkAdapterName([string[]]$UsedNames) {
  $used = @{}
  foreach ($n in @($UsedNames)) {
    if (-not [string]::IsNullOrWhiteSpace([string]$n)) {
      $used[([string]$n).ToLowerInvariant()] = $true
    }
  }
  $i = 2
  while ($true) {
    $candidate = "Network Adapter $i"
    if (-not $used.ContainsKey($candidate.ToLowerInvariant())) { return $candidate }
    $i++
  }
}

function Get-BootOrderNames($firmware) {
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

function Resolve-VmBootComponents($vm, [string[]]$Order) {
  $components = @()
  foreach ($name in $Order) {
    switch ($name) {
      'HardDrive' {
        $dev = @(Get-VMHardDiskDrive -VM $vm -ErrorAction Stop | Select-Object -First 1)
        if ($dev.Count -eq 0) { throw (New-OpsError -Code 'INVALID_INPUT' -Message 'VM tidak memiliki hard disk virtual untuk urutan boot.') }
        $components += $dev[0]
      }
      'DvdDrive' {
        $dev = @(Get-VMDvdDrive -VM $vm -ErrorAction Stop | Select-Object -First 1)
        if ($dev.Count -eq 0) { throw (New-OpsError -Code 'INVALID_INPUT' -Message 'VM tidak memiliki drive DVD untuk urutan boot.') }
        $components += $dev[0]
      }
      'Network' {
        $dev = @(Get-VMNetworkAdapter -VM $vm -ErrorAction Stop | Select-Object -First 1)
        if ($dev.Count -eq 0) { throw (New-OpsError -Code 'INVALID_INPUT' -Message 'VM tidak memiliki adapter jaringan untuk urutan boot.') }
        $components += $dev[0]
      }
      default {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Perangkat boot '$name' tidak dikenal.")
      }
    }
  }
  return @($components)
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

function Get-StrictBool($obj, [string]$Name, [bool]$Default = $false) {
  if (-not (Test-HasField $obj $Name)) { return $Default }
  $value = $obj.$Name
  if ($value -is [bool]) { return [bool]$value }
  throw (New-OpsError -Code 'INVALID_INPUT' -Message "$Name harus berupa boolean.")
}

function Normalize-DiskPath([string]$Path) {
  if ([string]::IsNullOrWhiteSpace($Path)) { return '' }
  $value = $Path.Trim()
  try { $value = [System.IO.Path]::GetFullPath($value) } catch {}
  return $value.TrimEnd('\').ToLowerInvariant()
}

function Normalize-StorageRoot([string]$Path) {
  $value = ([string]$Path).Trim()
  if ([string]::IsNullOrWhiteSpace($value)) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Folder root penyimpanan wajib diisi.')
  }
  if ($value.Length -gt $Limits.StorageRootMax) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message "Folder root penyimpanan maksimal $($Limits.StorageRootMax) karakter.")
  }
  if ($value -match '[\x00-\x1F]') {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Folder root penyimpanan mengandung karakter kontrol.')
  }
  if ($value.StartsWith('\\')) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Folder root harus berupa path lokal pada volume tetap, bukan path jaringan.')
  }
  if ($value -notmatch '^[A-Za-z]:[\\/]') {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message "Folder root harus berupa path absolut, misalnya D:\Hyper-V.")
  }

  $fullPath = ''
  try { $fullPath = [System.IO.Path]::GetFullPath($value) } catch {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message "Folder root penyimpanan tidak valid: $($_.Exception.Message)")
  }
  $driveRoot = [System.IO.Path]::GetPathRoot($fullPath)
  if ([string]::IsNullOrWhiteSpace($driveRoot) -or $driveRoot -notmatch '^[A-Za-z]:\\$') {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Folder root harus berada pada drive lokal Windows.')
  }
  $tail = $fullPath.Substring($driveRoot.Length)
  if ($tail -match '[:*?"<>|]') {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Folder root mengandung karakter yang tidak diizinkan.')
  }
  foreach ($segment in @($tail -split '\\')) {
    if ($segment.EndsWith(' ') -or $segment.EndsWith('.')) {
      throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Folder root tidak boleh memiliki segmen yang diakhiri spasi atau titik.')
    }
  }
  if ($fullPath.Length -gt $Limits.StorageRootMax) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message "Folder root penyimpanan maksimal $($Limits.StorageRootMax) karakter.")
  }
  if ($fullPath -eq $driveRoot) { return $driveRoot }
  return $fullPath.TrimEnd('\')
}

function Get-StorageDriveFacts([string]$Path) {
  $driveRoot = ''
  try { $driveRoot = [System.IO.Path]::GetPathRoot($Path) } catch {}
  if ($driveRoot -notmatch '^([A-Za-z]):\\$') {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Lokasi penyimpanan harus berada pada drive lokal Windows.')
  }
  $letter = $Matches[1].ToUpperInvariant()
  $disk = $null
  try {
    $disk = Get-CimInstance -ClassName Win32_LogicalDisk -Filter "DeviceID='${letter}:'" -ErrorAction Stop
  } catch {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message "Drive ${letter}: tidak dapat dibaca: $($_.Exception.Message)")
  }
  if ($null -eq $disk) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message "Drive ${letter}: tidak ditemukan di host.")
  }
  if ([int]$disk.DriveType -ne 3) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message "Drive ${letter}: bukan volume lokal tetap.")
  }
  return [ordered]@{
    name  = "${letter}:"
    label = [string]$disk.VolumeName
    total = [int64]$disk.Size
    free  = [int64]$disk.FreeSpace
  }
}

function Resolve-StorageDirectory([string]$Path) {
  if (Test-Path -LiteralPath $Path -PathType Container) { return }
  if (Test-Path -LiteralPath $Path) {
    throw (New-OpsError -Code 'CONFLICT' -Message "Path penyimpanan sudah ada sebagai file: $Path")
  }
  try {
    New-Item -ItemType Directory -Path $Path -Force -ErrorAction Stop | Out-Null
  } catch {
    $code = Get-OpsErrorCode -ErrorRecord $_ -Default 'INVALID_INPUT'
    throw (New-OpsError -Code $code -Message "Folder penyimpanan tidak dapat dibuat: $Path. $($_.Exception.Message)")
  }
}

function Get-ManagedStorageRoot([string]$VmPath, [string]$VhdPath) {
  if ([string]::IsNullOrWhiteSpace($VmPath) -or [string]::IsNullOrWhiteSpace($VhdPath)) { return '' }
  $vmTrim = $VmPath.Trim().TrimEnd('\')
  $vhdTrim = $VhdPath.Trim().TrimEnd('\')
  if ($vmTrim.Length -lt 3 -or $vhdTrim.Length -lt 3) { return '' }
  $vmLeaf = ''
  $vhdLeaf = ''
  $vmParent = ''
  $vhdParent = ''
  try {
    $vmLeaf = [System.IO.Path]::GetFileName($vmTrim)
    $vhdLeaf = [System.IO.Path]::GetFileName($vhdTrim)
    $vmParent = [System.IO.Path]::GetDirectoryName($vmTrim)
    $vhdParent = [System.IO.Path]::GetDirectoryName($vhdTrim)
  } catch {
    return ''
  }
  if ($vmLeaf -ine 'VMs' -or $vhdLeaf -ine 'Virtual Hard Disks') { return '' }
  if ([string]::IsNullOrWhiteSpace($vmParent) -or [string]::IsNullOrWhiteSpace($vhdParent)) { return '' }
  if ($vmParent.TrimEnd('\') -ine $vhdParent.TrimEnd('\')) { return '' }
  return $vmParent
}

function Get-StorageSettingsData {
  $vmHost = Get-VMHost -ErrorAction Stop
  $vmPath = [string]$vmHost.VirtualMachinePath
  $vhdPath = [string]$vmHost.VirtualHardDiskPath
  $rootPath = Get-ManagedStorageRoot -VmPath $vmPath -VhdPath $vhdPath
  $volumePath = if ($rootPath) { $rootPath } else { $vmPath }
  $volume = $null
  try { $volume = Get-StorageDriveFacts -Path $volumePath } catch {}
  $result = [ordered]@{
    rootPath             = $rootPath
    virtualMachinePath   = $vmPath
    virtualHardDiskPath  = $vhdPath
    imagePath            = $(if ($rootPath) { Join-Path -Path $rootPath -ChildPath 'Images' } else { '' })
    isManagedRoot        = -not [string]::IsNullOrWhiteSpace($rootPath)
  }
  if ($null -ne $volume) { $result['volume'] = $volume }
  return $result
}

function Get-VmAndSnapshotDiskPaths($vm, [bool]$Strict = $false) {
  $paths = [System.Collections.Generic.List[string]]::new()
  $errorAction = if ($Strict) { 'Stop' } else { 'SilentlyContinue' }
  foreach ($d in @(Get-VMHardDiskDrive -VM $vm -ErrorAction $errorAction)) {
    if ($d.Path) { $paths.Add([string]$d.Path) }
  }
  foreach ($s in @(Get-VMSnapshot -VM $vm -ErrorAction $errorAction)) {
    foreach ($d in @(Get-VMHardDiskDrive -VMSnapshot $s -ErrorAction $errorAction)) {
      if ($d.Path) { $paths.Add([string]$d.Path) }
    }
  }
  return $paths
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
  if ($message -match '(?i)already exists|sudah ada|is in use|being used|sedang digunakan|already bound|is bound|invalid state|cannot be performed|tidak dapat dilakukan|must be in|harus dalam keadaan|not in a state|is attached|still connected') { return 'CONFLICT' }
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

function Get-VhdParentChain([string]$Path) {
  # Menelusuri rantai parent differencing disk (disk VM -> checkpoint/child -> image).
  # Mengembalikan daftar path parent; berhenti bila path kosong, tidak terbaca, atau siklus.
  $chain = @()
  $seen = @{}
  $current = $Path
  for ($depth = 0; $depth -lt 16; $depth++) {
    if ([string]::IsNullOrWhiteSpace($current)) { break }
    $key = $current.ToLowerInvariant()
    if ($seen.ContainsKey($key)) { break }
    $seen[$key] = $true
    try {
      $info = Get-VHD -Path $current -ErrorAction Stop
    } catch {
      break
    }
    $parent = [string]$info.ParentPath
    if ([string]::IsNullOrWhiteSpace($parent)) { break }
    $chain += $parent
    $current = $parent
  }
  return @($chain)
}

function Get-ImageUsageMap {
  # Peta path-image (huruf kecil) -> daftar nama VM yang disknya merujuk image tersebut sebagai parent.
  $usage = @{}
  try {
    foreach ($vm in @(Get-VM -ErrorAction Stop)) {
      $drives = @(Get-VMHardDiskDrive -VM $vm -ErrorAction SilentlyContinue)
      foreach ($drive in $drives) {
        $drivePath = [string]$drive.Path
        if ([string]::IsNullOrWhiteSpace($drivePath)) { continue }
        foreach ($parent in @(Get-VhdParentChain -Path $drivePath)) {
          $key = $parent.ToLowerInvariant()
          if (-not $usage.ContainsKey($key)) { $usage[$key] = @() }
          if ($usage[$key] -notcontains [string]$vm.Name) { $usage[$key] += [string]$vm.Name }
        }
      }
    }
  } catch {}
  return $usage
}

function Get-ImageCatalogData([switch]$IncludeUsage, [string]$RootPath = '') {
  if ([string]::IsNullOrWhiteSpace($RootPath)) {
    $settings = Get-StorageSettingsData
    $imagePath = [string]$settings.imagePath
  } else {
    $imagePath = Join-Path -Path (Normalize-StorageRoot -Path $RootPath) -ChildPath 'Images'
  }
  $result = [ordered]@{
    imagePath = $imagePath
    images    = @()
  }
  if ([string]::IsNullOrWhiteSpace($imagePath) -or -not (Test-Path -LiteralPath $imagePath -PathType Container)) {
    return $result
  }

  $rootFull = [System.IO.Path]::GetFullPath($imagePath).TrimEnd('\')
  $files = @(
    Get-ChildItem -LiteralPath $rootFull -Filter '*.vhdx' -File -Recurse -Depth 2 -ErrorAction SilentlyContinue |
      Sort-Object FullName
  )
  $images = @()
  $usageMap = @{}
  if ($IncludeUsage -and $files.Count -gt 0) { $usageMap = Get-ImageUsageMap }
  foreach ($file in $files) {
    try {
      $full = [System.IO.Path]::GetFullPath([string]$file.FullName)
      if (-not $full.StartsWith($rootFull + '\', [System.StringComparison]::OrdinalIgnoreCase)) { continue }
      $relative = $full.Substring($rootFull.Length + 1)
      $id = $relative.Replace('\', '/')
      $baseName = [System.IO.Path]::GetFileNameWithoutExtension($file.Name)
      $name = $baseName
      if ($baseName -ieq 'disk') {
        $parent = Split-Path -Path (Split-Path -Path $full -Parent) -Leaf
        if ($parent) { $name = $parent }
      }
      $vhdSize = 0
      try {
        $vhdInfo = Get-VHD -Path $full -ErrorAction Stop
        $vhdSize = [int64]$vhdInfo.Size
      } catch {}
      $usedBy = @()
      if ($usageMap.ContainsKey($full.ToLowerInvariant())) { $usedBy = @($usageMap[$full.ToLowerInvariant()] | Sort-Object) }
      $images += [ordered]@{
        id         = $id
        name       = [string]$name
        path       = $full
        sizeBytes  = [int64]$file.Length
        diskSizeGB = $(if ($vhdSize -gt 0) { [int][math]::Ceiling($vhdSize / 1GB) } else { 0 })
        updatedAt  = $file.LastWriteTimeUtc.ToString('o')
        isReadOnly = [bool]$file.IsReadOnly
        usedBy     = @($usedBy)
      }
    } catch {}
  }
  $result.images = @($images)
  return $result
}

function Resolve-ImageById([string]$Id, [string]$RootPath = '') {
  $id = ([string]$Id).Trim()
  if ([string]::IsNullOrWhiteSpace($id)) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Image wajib dipilih.')
  }
  if ($id.Length -gt $Limits.ImageIdMax) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message "ID image maksimal $($Limits.ImageIdMax) karakter.")
  }
  if ($id -match '[\x00-\x1F]') {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'ID image mengandung karakter yang tidak diizinkan.')
  }
  if ($id.StartsWith('/') -or $id.StartsWith('\') -or $id -match '(^|/)\.\.(/|$)' -or $id -notmatch '\.vhdx$') {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'ID image tidak valid.')
  }
  $catalog = Get-ImageCatalogData -RootPath $RootPath
  $match = @($catalog.images | Where-Object { [string]$_.id -ieq $id } | Select-Object -First 1)
  if ($match.Count -eq 0) {
    throw (New-OpsError -Code 'NOT_FOUND' -Message "Image '$id' tidak ditemukan di folder Images.")
  }
  return $match[0]
}

function Get-ManagedCloudInitRoot {
  $vmHost = Get-VMHost -ErrorAction Stop
  $root = Get-ManagedStorageRoot -VmPath ([string]$vmHost.VirtualMachinePath) -VhdPath ([string]$vmHost.VirtualHardDiskPath)
  if ([string]::IsNullOrWhiteSpace($root)) { return '' }
  return (Join-Path -Path $root -ChildPath 'CloudInit')
}

function Initialize-CloudInitIsoWriter {
  if ('HyperVWebManager.CloudInitIsoWriter' -as [type]) { return }
  $source = @'
using System;
using System.IO;
using System.Runtime.InteropServices;

namespace HyperVWebManager {
  [ComImport, Guid("0000000c-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface ICloudInitStream {
    void Read(IntPtr pv, int cb, IntPtr pcbRead);
    void Write(IntPtr pv, int cb, IntPtr pcbWritten);
    void Seek(long dlibMove, int dwOrigin, IntPtr plibNewPosition);
    void SetSize(long libNewSize);
    void CopyTo(ICloudInitStream pstm, long cb, IntPtr pcbRead, IntPtr pcbWritten);
    void Commit(int grfCommitFlags);
    void Revert();
    void LockRegion(long libOffset, long cb, int dwLockType);
    void UnlockRegion(long libOffset, long cb, int dwLockType);
    void Stat(IntPtr pstatstg, int grfStatFlag);
    void Clone(out ICloudInitStream ppstm);
  }

  public static class CloudInitIsoWriter {
    public static void Save(object comStream, string path) {
      IntPtr unk = Marshal.GetIUnknownForObject(comStream);
      try {
        ICloudInitStream stream = (ICloudInitStream)Marshal.GetTypedObjectForIUnknown(unk, typeof(ICloudInitStream));
        using (FileStream output = File.Create(path)) {
          const int size = 65536;
          IntPtr buffer = Marshal.AllocHGlobal(size);
          IntPtr p = Marshal.AllocHGlobal(4);
          try {
            byte[] managed = new byte[size];
            while (true) {
              stream.Read(buffer, size, p);
              int read = Marshal.ReadInt32(p);
              if (read <= 0) break;
              Marshal.Copy(buffer, managed, 0, read);
              output.Write(managed, 0, read);
            }
          } finally {
            Marshal.FreeHGlobal(p);
            Marshal.FreeHGlobal(buffer);
          }
        }
      } finally {
        Marshal.Release(unk);
      }
    }
  }
}
'@
  try {
    Add-Type -TypeDefinition $source -Language CSharp -ErrorAction Stop
  } catch {
    throw (New-OpsError -Code 'INTERNAL' -Message "Komponen pembuat ISO cloud-init tidak dapat dimuat: $($_.Exception.Message)")
  }
}

function Remove-CloudInitSeedArtifacts([string]$Directory, [string]$IsoPath) {
  if (-not [string]::IsNullOrWhiteSpace($IsoPath) -and (Test-Path -LiteralPath $IsoPath -PathType Leaf)) {
    try { Remove-Item -LiteralPath $IsoPath -Force -ErrorAction Stop } catch {}
  }
  if (-not [string]::IsNullOrWhiteSpace($Directory) -and (Test-Path -LiteralPath $Directory -PathType Container)) {
    try { Remove-Item -LiteralPath $Directory -Force -ErrorAction Stop } catch {}
  }
}

function New-CloudInitSeedIso([string]$CloudInitRoot, [string]$VmName, $Seed) {
  if ([string]::IsNullOrWhiteSpace($CloudInitRoot)) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Root penyimpanan terkelola wajib diisi untuk membuat seed cloud-init.')
  }
  if ($null -eq $Seed) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Data seed cloud-init wajib diisi.')
  }
  foreach ($field in @('metaData', 'userData', 'networkConfig')) {
    if (-not (Test-HasField $Seed $field)) {
      throw (New-OpsError -Code 'INVALID_INPUT' -Message "Seed cloud-init tidak memiliki field '$field'.")
    }
  }
  $metaData = [string]$Seed.metaData
  $userData = [string]$Seed.userData
  $networkConfig = [string]$Seed.networkConfig
  if ([string]::IsNullOrWhiteSpace($userData) -or -not $userData.StartsWith('#cloud-config')) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'User-data cloud-init tidak valid.')
  }
  if ($metaData.Length -gt 8192 -or $networkConfig.Length -gt 8192 -or $userData.Length -gt 65536) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Data seed cloud-init terlalu besar.')
  }

  $rootFull = [System.IO.Path]::GetFullPath($CloudInitRoot).TrimEnd('\')
  $seedDir = [System.IO.Path]::GetFullPath((Join-Path -Path $rootFull -ChildPath $VmName))
  if (-not $seedDir.StartsWith($rootFull + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Lokasi seed cloud-init tidak valid.')
  }
  if ($seedDir.Length -gt $Limits.StoragePathMax) {
    throw (New-OpsError -Code 'INVALID_INPUT' -Message "Lokasi seed cloud-init terlalu panjang (maksimal $($Limits.StoragePathMax) karakter).")
  }
  $seedFile = Join-Path -Path $seedDir -ChildPath 'seed.iso'
  $sourceDir = Join-Path -Path $seedDir -ChildPath ('.cidata-' + [guid]::NewGuid().ToString('N'))
  $tempIso = Join-Path -Path $seedDir -ChildPath ('.seed-' + [guid]::NewGuid().ToString('N') + '.iso')
  $seedExistedBefore = Test-Path -LiteralPath $seedFile -PathType Leaf

  Resolve-StorageDirectory -Path $rootFull
  Resolve-StorageDirectory -Path $seedDir
  try {
    New-Item -ItemType Directory -Path $sourceDir -Force -ErrorAction Stop | Out-Null
    $utf8 = [System.Text.UTF8Encoding]::new($false)
    [System.IO.File]::WriteAllText((Join-Path -Path $sourceDir -ChildPath 'meta-data'), $metaData, $utf8)
    [System.IO.File]::WriteAllText((Join-Path -Path $sourceDir -ChildPath 'user-data'), $userData, $utf8)
    [System.IO.File]::WriteAllText((Join-Path -Path $sourceDir -ChildPath 'network-config'), $networkConfig, $utf8)

    Initialize-CloudInitIsoWriter
    $fsi = $null
    try {
      $fsi = New-Object -ComObject IMAPI2FS.MsftFileSystemImage
      $fsi.FileSystemsToCreate = 3
      $fsi.VolumeName = 'cidata'
      $fsi.Root.AddTree($sourceDir, $false)
      $resultImage = $fsi.CreateResultImage()
      [HyperVWebManager.CloudInitIsoWriter]::Save($resultImage.ImageStream, $tempIso)
    } catch {
      throw (New-OpsError -Code 'INTERNAL' -Message "Seed ISO cloud-init tidak dapat dibuat: $($_.Exception.Message)")
    } finally {
      if ($null -ne $fsi) {
        try { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($fsi) | Out-Null } catch {}
      }
    }
    if (-not (Test-Path -LiteralPath $tempIso -PathType Leaf)) {
      throw (New-OpsError -Code 'INTERNAL' -Message 'Seed ISO cloud-init tidak terbentuk.')
    }
    Move-Item -LiteralPath $tempIso -Destination $seedFile -Force -ErrorAction Stop
  } catch {
    if ($_.Exception.Data['OpsCode']) { throw }
    throw (New-OpsError -Code 'INTERNAL' -Message "Seed cloud-init tidak dapat disiapkan: $($_.Exception.Message)")
  } finally {
    if (Test-Path -LiteralPath $sourceDir -PathType Container) {
      try { Remove-Item -LiteralPath $sourceDir -Recurse -Force -ErrorAction Stop } catch {}
    }
    if (Test-Path -LiteralPath $tempIso -PathType Leaf) {
      try { Remove-Item -LiteralPath $tempIso -Force -ErrorAction Stop } catch {}
    }
  }

  return [ordered]@{
    directory     = $seedDir
    isoPath       = $seedFile
    existedBefore = [bool]$seedExistedBefore
  }
}

function Get-CloudInitSeedLocations($Vm, [string]$VmName) {
  $cloudInitRoot = ''
  try { $cloudInitRoot = Get-ManagedCloudInitRoot } catch { return @() }
  if ([string]::IsNullOrWhiteSpace($cloudInitRoot)) { return @() }
  $rootFull = [System.IO.Path]::GetFullPath($cloudInitRoot).TrimEnd('\')
  $directories = [System.Collections.Generic.List[string]]::new()

  if ($null -ne $Vm) {
    try {
      foreach ($dvd in @(Get-VMDvdDrive -VM $Vm -ErrorAction Stop)) {
        if (-not $dvd.Path) { continue }
        $dvdPath = [string]$dvd.Path
        if ([System.IO.Path]::GetFileName($dvdPath) -ine 'seed.iso') { continue }
        $candidate = [System.IO.Path]::GetFullPath((Split-Path -Path $dvdPath -Parent))
        if ($candidate.StartsWith($rootFull + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
          $directories.Add($candidate)
        }
      }
    } catch {}
  }

  $namedDir = [System.IO.Path]::GetFullPath((Join-Path -Path $rootFull -ChildPath $VmName))
  if ($namedDir.StartsWith($rootFull + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
    $directories.Add($namedDir)
  }

  $seen = @{}
  $result = @()
  foreach ($directory in $directories) {
    $key = $directory.ToLowerInvariant()
    if ($seen.ContainsKey($key)) { continue }
    $seen[$key] = $true
    $result += $directory
  }
  return @($result)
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

    'storage-settings-get' {
      $data = Get-StorageSettingsData
    }

    'image-list' {
      $data = Get-ImageCatalogData -IncludeUsage -RootPath ([string]$p.rootPath)
    }

    'storage-location-prepare' {
      $rootPath = Normalize-StorageRoot -Path ([string]$p.rootPath)
      $vmPath = Join-Path -Path $rootPath -ChildPath 'VMs'
      $vhdPath = Join-Path -Path $rootPath -ChildPath 'Virtual Hard Disks'
      $imagePath = Join-Path -Path $rootPath -ChildPath 'Images'
      if ($vmPath.Length -gt $Limits.StoragePathMax -or $vhdPath.Length -gt $Limits.StoragePathMax -or $imagePath.Length -gt $Limits.StoragePathMax) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Path turunan folder root terlalu panjang (maksimal $($Limits.StoragePathMax) karakter).")
      }
      $volume = Get-StorageDriveFacts -Path $rootPath
      if ([int64]$volume.total -lt [int64]$Limits.StorageLocationMinBytes) {
        $minGB = [int]([int64]$Limits.StorageLocationMinBytes / 1GB)
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Drive $($volume.name) terlalu kecil untuk lokasi VM (minimal $minGB GB).")
      }
      Resolve-StorageDirectory -Path $rootPath
      Resolve-StorageDirectory -Path $vmPath
      Resolve-StorageDirectory -Path $vhdPath
      Resolve-StorageDirectory -Path $imagePath
      $data = [ordered]@{
        rootPath = $rootPath
        volume   = $volume
      }
    }

    'storage-location-facts' {
      $items = @()
      foreach ($candidate in @($p.rootPaths)) {
        $raw = [string]$candidate
        $exists = $false
        $volume = $null
        try {
          $full = Normalize-StorageRoot -Path $raw
          $exists = [bool](Test-Path -LiteralPath $full -PathType Container)
          $volume = Get-StorageDriveFacts -Path $full
        } catch {}
        $item = [ordered]@{ rootPath = $raw; exists = $exists }
        if ($null -ne $volume) { $item['volume'] = $volume }
        $items += $item
      }
      $data = [ordered]@{ locations = @($items) }
    }

    'storage-location-usage' {
      $rootPath = Normalize-StorageRoot -Path ([string]$p.rootPath)
      $prefix = $rootPath.TrimEnd('\') + '\'
      $names = @()
      foreach ($vm in @(Get-VM -ErrorAction Stop)) {
        $paths = @([string]$vm.Path)
        $paths += @(Get-VmAndSnapshotDiskPaths -vm $vm -Strict $true)
        $inside = $false
        foreach ($candidate in $paths) {
          if ([string]::IsNullOrWhiteSpace($candidate)) { continue }
          $normalized = $candidate.TrimEnd('\') + '\'
          if ($normalized.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) { $inside = $true; break }
        }
        if ($inside) { $names += [string]$vm.Name }
      }
      $data = [ordered]@{ vmNames = @($names | Sort-Object) }
    }

    'image-replicate' {
      $sourceRoot = Normalize-StorageRoot -Path ([string]$p.sourceRoot)
      $targetRoot = Normalize-StorageRoot -Path ([string]$p.targetRoot)
      if ($sourceRoot -ieq $targetRoot) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Lokasi sumber dan tujuan harus berbeda.')
      }
      $image = Resolve-ImageById -Id ([string]$p.imageId) -RootPath $sourceRoot
      $targetImages = Join-Path -Path $targetRoot -ChildPath 'Images'
      $targetFull = [System.IO.Path]::GetFullPath((Join-Path -Path $targetImages -ChildPath ([string]$image.id).Replace('/', '\')))
      $targetPrefix = $targetImages.TrimEnd('\') + '\'
      if (-not $targetFull.StartsWith($targetPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message 'ID image tidak valid.')
      }
      if (($targetFull.Length + 5) -gt $Limits.StoragePathMax) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Path image tujuan terlalu panjang (maksimal $($Limits.StoragePathMax) karakter).")
      }
      if (Test-Path -LiteralPath $targetFull) {
        throw (New-OpsError -Code 'CONFLICT' -Message "Image '$($image.name)' sudah ada di lokasi tujuan: $targetFull")
      }
      $facts = Get-StorageDriveFacts -Path $targetRoot
      if ([int64]$facts.free -lt [int64]$image.sizeBytes) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Ruang kosong di drive $($facts.name) tidak cukup untuk menyalin image ini.")
      }
      Resolve-StorageDirectory -Path (Split-Path -Path $targetFull -Parent)
      # Salin ke nama sementara agar image setengah jadi tidak muncul di katalog atau terpakai.
      $partFile = $targetFull + '.part'
      if (Test-Path -LiteralPath $partFile) { Remove-Item -LiteralPath $partFile -Force -ErrorAction Stop }
      try {
        Copy-Item -LiteralPath ([string]$image.path) -Destination $partFile -ErrorAction Stop
        Set-ItemProperty -LiteralPath $partFile -Name IsReadOnly -Value $false -ErrorAction Stop
        Move-Item -LiteralPath $partFile -Destination $targetFull -ErrorAction Stop
      } catch {
        try {
          if (Test-Path -LiteralPath $partFile) { Remove-Item -LiteralPath $partFile -Force -ErrorAction Stop }
        } catch {}
        throw
      }
      $data = [ordered]@{
        message = "Image '$($image.name)' disalin ke '$targetRoot'."
        path    = $targetFull
      }
    }

    'storage-settings-set' {
      $rootPath = Normalize-StorageRoot -Path ([string]$p.rootPath)
      $vmPath = Join-Path -Path $rootPath -ChildPath 'VMs'
      $vhdPath = Join-Path -Path $rootPath -ChildPath 'Virtual Hard Disks'
      $imagePath = Join-Path -Path $rootPath -ChildPath 'Images'
      if ($vmPath.Length -gt $Limits.StoragePathMax -or $vhdPath.Length -gt $Limits.StoragePathMax -or $imagePath.Length -gt $Limits.StoragePathMax) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Path turunan folder root terlalu panjang (maksimal $($Limits.StoragePathMax) karakter).")
      }

      # Validasi drive sebelum membuat folder supaya root di volume jaringan/removable ditolak.
      $null = Get-StorageDriveFacts -Path $rootPath
      Resolve-StorageDirectory -Path $rootPath
      Resolve-StorageDirectory -Path $vmPath
      Resolve-StorageDirectory -Path $vhdPath
      Resolve-StorageDirectory -Path $imagePath
      Set-VMHost -VirtualMachinePath $vmPath -VirtualHardDiskPath $vhdPath -ErrorAction Stop
      $settings = Get-StorageSettingsData
      $data = [ordered]@{
        message  = "Lokasi default VM dan VHD diperbarui ke '$rootPath'."
        settings = $settings
      }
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

      $locationRoot = ''
      if ((Test-HasField $spec 'locationRoot') -and -not [string]::IsNullOrWhiteSpace([string]$spec.locationRoot)) {
        $locationRoot = Normalize-StorageRoot -Path ([string]$spec.locationRoot)
        $null = Get-StorageDriveFacts -Path $locationRoot
      }

      $imageId = ([string]$spec.imageId).Trim()
      $image = $null
      if ($imageId) {
        $image = Resolve-ImageById -Id $imageId -RootPath $locationRoot
      }

      $cloneMode = 'copy'
      if ((Test-HasField $spec 'cloneMode') -and -not [string]::IsNullOrWhiteSpace([string]$spec.cloneMode)) {
        $cloneMode = ([string]$spec.cloneMode).Trim().ToLowerInvariant()
        if ($cloneMode -notin @('copy', 'linked')) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Mode deploy harus 'copy' atau 'linked'.")
        }
      }
      if ($cloneMode -eq 'linked' -and -not $image) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Mode linked clone hanya dapat digunakan untuk deployment dari image.')
      }
      $gen = [int]$spec.generation
      if ($image -and $gen -ne 2) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Deployment dari image saat ini hanya mendukung VM Generasi 2.')
      }
      if ($gen -notin @(1, 2)) { throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Generasi VM harus 1 atau 2.') }

      $hasSecureBoot = Test-HasField $spec 'secureBoot'
      $hasSecureBootTemplate = (Test-HasField $spec 'secureBootTemplate') -and -not [string]::IsNullOrWhiteSpace([string]$spec.secureBootTemplate)
      if ($gen -eq 1 -and ($hasSecureBoot -or $hasSecureBootTemplate)) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Pengaturan Secure Boot hanya berlaku untuk VM Generasi 2.')
      }
      $createSecureBoot = $true
      $createSecureBootTemplate = $(if ($image) { 'MicrosoftUEFICertificateAuthority' } else { 'MicrosoftWindows' })
      if ($gen -eq 2) {
        if ($hasSecureBoot) { $createSecureBoot = Get-StrictBool $spec 'secureBoot' }
        if ($hasSecureBootTemplate) {
          $tpl = ([string]$spec.secureBootTemplate).Trim()
          if ($Limits.SecureBootTemplates -notcontains $tpl) {
            throw (New-OpsError -Code 'INVALID_INPUT' -Message "Template Secure Boot harus salah satu dari: $($Limits.SecureBootTemplates -join ', ').")
          }
          $createSecureBootTemplate = $tpl
        }
      }
      if ($image) {
        $createSecureBoot = $true
        $createSecureBootTemplate = 'MicrosoftUEFICertificateAuthority'
      }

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

      $dynamic = Get-StrictBool $spec 'dynamicMemory'
      $startAfterCreate = Get-StrictBool $spec 'startAfterCreate'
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

      $adapterRequests = @()
      if (Test-HasField $spec 'networkAdapters') {
        $adapterRequests = @(ConvertTo-NetworkAdapterRequests $spec.networkAdapters $false)
      } else {
        $switchName = ([string]$spec.switchName).Trim()
        if ($switchName.Length -gt $Limits.SwitchNameMax) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Nama switch maksimal $($Limits.SwitchNameMax) karakter.")
        }
        $adapterRequests = @([ordered]@{ name = ''; switchName = $switchName })
      }
      foreach ($req in $adapterRequests) {
        if ([string]$req.switchName) { $null = Find-VMSwitchByName -Name ([string]$req.switchName) }
      }

      $isoPath = ([string]$spec.isoPath).Trim()
      if ($isoPath.Length -gt $Limits.IsoPathMax) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Lokasi ISO terlalu panjang (maksimal $($Limits.IsoPathMax) karakter).")
      }
      if ($isoPath -and -not (Test-Path -LiteralPath $isoPath -PathType Leaf)) {
        throw (New-OpsError -Code 'NOT_FOUND' -Message "File ISO tidak ditemukan di host: $isoPath")
      }
      if ($image -and $isoPath) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message 'ISO tidak dapat digabung dengan deployment dari image.')
      }
      if ($image -and $createSecureBoot -and -not $hasSecureBootTemplate) {
        $createSecureBootTemplate = 'MicrosoftUEFICertificateAuthority'
      }

      $cloudSeed = $null
      if (Test-HasField $spec 'cloudInit') {
        if (-not $image) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Cloud-init hanya dapat digunakan untuk deployment dari image.')
        }
        if ($null -eq $spec.cloudInit) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Konfigurasi cloud-init tidak valid.')
        }
        $cloudSeed = $spec.cloudInit.seed
        if ($null -eq $cloudSeed) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Seed cloud-init tidak valid.')
        }
        foreach ($seedField in @('metaData', 'userData', 'networkConfig')) {
          if (-not (Test-HasField $cloudSeed $seedField)) {
            throw (New-OpsError -Code 'INVALID_INPUT' -Message "Seed cloud-init tidak memiliki field '$seedField'.")
          }
        }
        if (([string]$cloudSeed.metaData).Length -gt 8192 -or ([string]$cloudSeed.networkConfig).Length -gt 8192 -or ([string]$cloudSeed.userData).Length -gt 65536) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Data seed cloud-init terlalu besar.')
        }
      }

      $vmHost = Get-VMHost -ErrorAction Stop
      $dir = ([string]$spec.storagePath).Trim()
      if ($dir.Length -gt $Limits.StoragePathMax) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Lokasi penyimpanan terlalu panjang (maksimal $($Limits.StoragePathMax) karakter).")
      }
      $locationVmDir = ''
      if ($locationRoot) {
        $locationVmDir = Join-Path -Path $locationRoot -ChildPath 'VMs'
        $dir = Join-Path -Path $locationRoot -ChildPath 'Virtual Hard Disks'
        Resolve-StorageDirectory -Path $locationVmDir
        Resolve-StorageDirectory -Path $dir
      }
      if (-not $dir) { $dir = [string]$vmHost.VirtualHardDiskPath }
      if (-not (Test-Path -LiteralPath $dir -PathType Container)) {
        throw (New-OpsError -Code 'NOT_FOUND' -Message "Folder penyimpanan VHD tidak ditemukan di host: $dir")
      }
      $vhdFile = Join-Path $dir ($name + '.vhdx')
      if (Test-Path -LiteralPath $vhdFile) {
        throw (New-OpsError -Code 'CONFLICT' -Message "File VHDX sudah ada: $vhdFile")
      }
      $vhdExistedBefore = $false

      $sizeBytes = [uint64]$diskGB * 1GB
      $startupBytes = [int64]$memMB * 1MB
      $sourceVhdSize = 0
      if ($image) {
        try {
          $sourceVhd = Get-VHD -Path ([string]$image.path) -ErrorAction Stop
          $sourceVhdSize = [int64]$sourceVhd.Size
        } catch {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Ukuran disk image tidak dapat dibaca: $($_.Exception.Message)")
        }
        if ($sizeBytes -lt [uint64]$sourceVhdSize) {
          $minimumGB = [math]::Ceiling($sourceVhdSize / 1GB)
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Disk untuk image ini minimal $minimumGB GB.")
        }
        if ($cloneMode -ne 'linked') {
          $targetFacts = $null
          try { $targetFacts = Get-StorageDriveFacts -Path $dir } catch {}
          if ($null -ne $targetFacts -and [int64]$targetFacts.free -lt [int64]$image.sizeBytes) {
            throw (New-OpsError -Code 'INVALID_INPUT' -Message "Ruang kosong di drive $($targetFacts.name) tidak cukup untuk menyalin image ini.")
          }
        }
      }

      $vm = $null
      $vhdCreatedByOperation = $false
      $seedInfo = $null
      $newVmExtra = @{}
      if ($locationVmDir) { $newVmExtra['Path'] = $locationVmDir }
      try {
        if ($cloudSeed) {
          $cloudInitRoot = Get-ManagedCloudInitRoot
          $seedInfo = New-CloudInitSeedIso -CloudInitRoot $cloudInitRoot -VmName $name -Seed $cloudSeed
        }

        if ($image) {
          $vhdCreatedByOperation = $true
          if ($cloneMode -eq 'linked') {
            # Parent dijadikan Read-Only agar tidak berubah tanpa sengaja; child hanya menyimpan perubahan.
            Set-ItemProperty -LiteralPath ([string]$image.path) -Name IsReadOnly -Value $true -ErrorAction Stop
            New-VHD -Path $vhdFile -ParentPath ([string]$image.path) -Differencing -ErrorAction Stop | Out-Null
          } else {
            Copy-Item -LiteralPath ([string]$image.path) -Destination $vhdFile -ErrorAction Stop
            # Image bisa bertanda Read-Only (parent linked clone); salinan penuh harus dapat ditulis.
            Set-ItemProperty -LiteralPath $vhdFile -Name IsReadOnly -Value $false -ErrorAction Stop
          }
          if ($sizeBytes -gt [uint64]$sourceVhdSize) {
            Resize-VHD -Path $vhdFile -SizeBytes $sizeBytes -ErrorAction Stop
          }
          $vm = New-VM -Name $name -MemoryStartupBytes $startupBytes -Generation ([int16]$gen) `
            -VHDPath $vhdFile @newVmExtra -ErrorAction Stop
        } else {
          $vm = New-VM -Name $name -MemoryStartupBytes $startupBytes -Generation ([int16]$gen) `
            -NewVHDPath $vhdFile -NewVHDSizeBytes $sizeBytes @newVmExtra -ErrorAction Stop
        }
        $vhdCreatedByOperation = $true

        if ($gen -eq 2) {
          $fwCreate = @{ VM = $vm; EnableSecureBoot = $(if ($createSecureBoot) { 'On' } else { 'Off' }) }
          if ($createSecureBoot) { $fwCreate['SecureBootTemplate'] = $createSecureBootTemplate }
          Set-VMFirmware @fwCreate -ErrorAction Stop
        }

        Set-VMProcessor -VM $vm -Count ([int64]$cpu) -ErrorAction Stop

        if ($dynamic) {
          Set-VMMemory -VM $vm -DynamicMemoryEnabled $true -StartupBytes $startupBytes `
            -MinimumBytes ([int64]$minMB * 1MB) -MaximumBytes ([int64]$maxMB * 1MB) -ErrorAction Stop
        } else {
          # Default New-VM bisa DynamicMemoryEnabled=True di host tertentu; paksa off.
          Set-VMMemory -VM $vm -DynamicMemoryEnabled $false -StartupBytes $startupBytes -ErrorAction Stop
        }

        $vmAdapters = @(Get-VMNetworkAdapter -VM $vm -ErrorAction Stop)
        for ($i = 0; $i -lt $adapterRequests.Count; $i++) {
          $req = $adapterRequests[$i]
          if ($i -eq 0) {
            $adapter = $vmAdapters | Select-Object -First 1
            if (-not $adapter) { throw (New-OpsError -Code 'CONFLICT' -Message 'VM tidak memiliki adaptor jaringan untuk dihubungkan ke switch.') }
          } else {
            $newName = Get-NextNetworkAdapterName -UsedNames @($vmAdapters | ForEach-Object { [string]$_.Name })
            Add-VMNetworkAdapter -VM $vm -Name $newName -ErrorAction Stop
            $adapter = @(Get-VMNetworkAdapter -VM $vm -ErrorAction Stop) | Where-Object { [string]$_.Name -ieq $newName } | Select-Object -First 1
            if (-not $adapter) { throw (New-OpsError -Code 'CONFLICT' -Message "Adapter jaringan '$newName' tidak ditemukan setelah ditambahkan.") }
            $vmAdapters += $adapter
          }
          if ([string]$req.switchName) {
            $sw = Find-VMSwitchByName -Name ([string]$req.switchName)
            Connect-VMNetworkAdapter -VMNetworkAdapter $adapter -VMSwitch $sw -ErrorAction Stop
          }
        }

        if ($isoPath) {
          Add-VMDvdDrive -VM $vm -Path $isoPath -ErrorAction Stop
          $dvd = Get-VMDvdDrive -VM $vm -ErrorAction Stop | Select-Object -First 1
          if ($gen -eq 2 -and $dvd) {
            try { Set-VMFirmware -VM $vm -FirstBootDevice $dvd -ErrorAction Stop } catch {}
          }
        }

        if ($seedInfo) {
          Add-VMDvdDrive -VM $vm -Path ([string]$seedInfo.isoPath) -ErrorAction Stop
        }

        if ($startAfterCreate) {
          Start-VM -VM $vm -ErrorAction Stop
        }
      } catch {
        $original = $_.Exception.Message
        $failureCode = Get-OpsErrorCode -ErrorRecord $_ -Default 'INTERNAL'
        $cleanupNote = ''
        $cleanupUncertain = $false
        try {
          $leftover = Get-VM -ErrorAction SilentlyContinue | Where-Object { $_.Name -ieq $name } | Select-Object -First 1
          if ($leftover) {
            $vhdCreatedByOperation = $true
            if ($leftover.State.ToString() -ne 'Off') {
              Stop-VM -VM $leftover -TurnOff -Force -ErrorAction SilentlyContinue
            }
            Remove-VM -VM $leftover -Force -Confirm:$false -ErrorAction SilentlyContinue
          }
        } catch {
          $cleanupUncertain = $true
        }
        $vmStillExists = $false
        try {
          $remaining = @(Get-VM -ErrorAction Stop | Where-Object { $_.Name -ieq $name })
          $vmStillExists = $remaining.Count -gt 0
        } catch {
          $cleanupUncertain = $true
        }
        if ($cleanupUncertain -or $vmStillExists) {
          $cleanupNote = " VM '$name' atau statusnya belum dapat dipastikan hilang; file VHD dipertahankan. Periksa VM dan file disk secara manual."
        } elseif ($vhdExistedBefore) {
          $cleanupNote = ' File VHD sudah ada sebelum operasi dan dipertahankan.'
        } elseif (-not (Test-Path -LiteralPath $vhdFile)) {
          $cleanupNote = ''
        } elseif (-not $vhdCreatedByOperation) {
          $cleanupNote = ' File VHD tidak dapat dipastikan dibuat oleh operasi ini; file dipertahankan. Periksa dan hapus secara manual.'
        } else {
          try {
            if (Test-Path -LiteralPath $vhdFile) {
              Remove-Item -LiteralPath $vhdFile -Force -ErrorAction Stop
            }
          } catch {
            $cleanupNote = ' File VHD tidak dapat dihapus; periksa dan hapus secara manual.'
          }
        }
        if ($seedInfo -and -not [bool]$seedInfo.existedBefore) {
          Remove-CloudInitSeedArtifacts -Directory ([string]$seedInfo.directory) -IsoPath ([string]$seedInfo.isoPath)
        }
        throw (New-OpsError -Code $failureCode -Message "Gagal membuat VM: $original$cleanupNote")
      }

      $data = [ordered]@{
        message  = $(if ($cloneMode -eq 'linked') { "VM '$name' berhasil dibuat sebagai linked clone dari image '$($image.name)'." } else { "VM '$name' berhasil dibuat." })
        vmName   = $name
        vhdPath  = $vhdFile
      }
    }

    'config-vm' {
      $vm = Find-Vm -Name ([string]$p.vmName)
      $cfg = $p.config
      if ($null -eq $cfg) { throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Konfigurasi tidak boleh kosong.') }
      $fields = @($cfg.PSObject.Properties | ForEach-Object { $_.Name })
      if ($fields.Count -eq 0) { throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Tidak ada perubahan yang diminta.') }
      $allowedFields = @(
        'cpuCount', 'memoryMB', 'dynamicMemory', 'memoryMinMB', 'memoryMaxMB',
        'notes', 'automaticStartAction', 'automaticStopAction', 'automaticCheckpointsEnabled',
        'checkpointType', 'adapterName', 'switchName', 'networkAdapters', 'isoPath', 'renameTo',
        'secureBoot', 'secureBootTemplate', 'bootOrder'
      )
      foreach ($f in $fields) {
        if ($allowedFields -notcontains $f) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Field konfigurasi tidak dikenal: $f.")
        }
      }
      $hasNetworkAdaptersField = Test-HasField $cfg 'networkAdapters'
      $hasLegacyNetworkField = (Test-HasField $cfg 'adapterName') -or (Test-HasField $cfg 'switchName')
      if ($hasNetworkAdaptersField -and $hasLegacyNetworkField) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message 'networkAdapters tidak dapat digabung dengan adapterName atau switchName.')
      }

      $originalName = [string]$vm.Name
      $vmState = $vm.State.ToString()
      $gen = [int]$vm.Generation
      $requiresOff = @(
        'cpuCount', 'memoryMB', 'dynamicMemory', 'memoryMinMB', 'memoryMaxMB',
        'renameTo', 'secureBoot', 'secureBootTemplate', 'bootOrder'
      )
      if ($vmState -ne 'Off') {
        foreach ($f in $fields) {
          if ($requiresOff -contains $f) {
            throw (New-OpsError -Code 'CONFLICT' -Message "Perubahan '$f' hanya dapat dilakukan saat VM Off (status: $vmState).")
          }
        }
      }
      $firmwareFields = @('secureBoot', 'secureBootTemplate', 'bootOrder')
      if ($gen -ne 2) {
        foreach ($f in $fields) {
          if ($firmwareFields -contains $f) {
            throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Pengaturan firmware/boot hanya berlaku untuk VM Generasi 2.')
          }
        }
      }

      # ---- validasi seluruh field sebelum mengubah apa pun ----
      if (Test-HasField $cfg 'cpuCount') {
        $cpuVal = [int]$cfg.cpuCount
        if ($cpuVal -lt $Limits.CpuMin -or $cpuVal -gt $Limits.CpuMax) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Jumlah CPU virtual harus antara $($Limits.CpuMin) dan $($Limits.CpuMax).")
        }
      }

      $hasMem = (Test-HasField $cfg 'memoryMB') -or (Test-HasField $cfg 'dynamicMemory') -or (Test-HasField $cfg 'memoryMinMB') -or (Test-HasField $cfg 'memoryMaxMB')
      $targetDynamic = [bool]$vm.DynamicMemoryEnabled
      $targetStartupMB = [int64]($vm.MemoryStartup / 1MB)
      $targetMinMB = [int64]($vm.MemoryMinimum / 1MB)
      $targetMaxMB = [int64]($vm.MemoryMaximum / 1MB)
      if ($hasMem) {
        if (Test-HasField $cfg 'dynamicMemory') { $targetDynamic = [bool]$cfg.dynamicMemory }
        if (Test-HasField $cfg 'memoryMB') { $targetStartupMB = [int64]$cfg.memoryMB }
        if ($targetStartupMB -lt $Limits.MemoryMinMB -or $targetStartupMB -gt $Limits.MemoryMaxMB) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Memori startup tidak valid (minimal $($Limits.MemoryMinMB) MB, maksimal $($Limits.MemoryMaxMB) MB).")
        }
        if ($targetDynamic) {
          if (Test-HasField $cfg 'memoryMinMB') { $targetMinMB = [int64]$cfg.memoryMinMB }
          elseif (-not [bool]$vm.DynamicMemoryEnabled) { $targetMinMB = $targetStartupMB }
          if (Test-HasField $cfg 'memoryMaxMB') { $targetMaxMB = [int64]$cfg.memoryMaxMB }
          elseif (-not [bool]$vm.DynamicMemoryEnabled) { $targetMaxMB = $targetStartupMB }
          if ($targetMinMB -lt $Limits.MemoryMinMB) {
            throw (New-OpsError -Code 'INVALID_INPUT' -Message "Memori minimum dinamis minimal $($Limits.MemoryMinMB) MB.")
          }
          if ($targetMaxMB -gt $Limits.MemoryMaxMB) {
            throw (New-OpsError -Code 'INVALID_INPUT' -Message "Memori maksimum dinamis maksimal $($Limits.MemoryMaxMB) MB.")
          }
          if ($targetMaxMB -lt $targetMinMB) {
            throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Memori maksimum harus lebih besar atau sama dengan memori minimum.')
          }
          if ($targetStartupMB -lt $targetMinMB -or $targetStartupMB -gt $targetMaxMB) {
            throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Memori startup harus berada di antara memori minimum dan maksimum.')
          }
        } else {
          $targetMinMB = $targetStartupMB
          $targetMaxMB = $targetStartupMB
        }
      }

      if (Test-HasField $cfg 'notes') {
        $notesVal = [string]$cfg.notes
        if ($notesVal.Length -gt $Limits.NotesMax) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Catatan maksimal $($Limits.NotesMax) karakter.")
        }
      }
      if (Test-HasField $cfg 'automaticStartAction') {
        $startAct = ([string]$cfg.automaticStartAction).Trim()
        if ($Limits.AutomaticStartActions -notcontains $startAct) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Aksi start otomatis harus salah satu dari: $($Limits.AutomaticStartActions -join ', ').")
        }
      }
      if (Test-HasField $cfg 'automaticStopAction') {
        $stopAct = ([string]$cfg.automaticStopAction).Trim()
        if ($Limits.AutomaticStopActions -notcontains $stopAct) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Aksi stop otomatis harus salah satu dari: $($Limits.AutomaticStopActions -join ', ').")
        }
      }
      if (Test-HasField $cfg 'checkpointType') {
        $cpType = ([string]$cfg.checkpointType).Trim()
        if ($Limits.CheckpointTypes -notcontains $cpType) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Jenis checkpoint harus salah satu dari: $($Limits.CheckpointTypes -join ', ').")
        }
      }

      $hasSwitchField = Test-HasField $cfg 'switchName'
      $adapterName = ''
      if (Test-HasField $cfg 'adapterName') {
        $adapterName = ([string]$cfg.adapterName).Trim()
        if ($adapterName.Length -gt $Limits.AdapterNameMax) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Nama adapter maksimal $($Limits.AdapterNameMax) karakter.")
        }
      }
      if ($adapterName -and -not $hasSwitchField) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message 'switchName wajib diisi saat memilih adapterName.')
      }
      $targetAdapter = $null
      $targetSwitch = $null
      if ($hasSwitchField) {
        $switchName = ([string]$cfg.switchName).Trim()
        if ($switchName.Length -gt $Limits.SwitchNameMax) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Nama switch maksimal $($Limits.SwitchNameMax) karakter.")
        }
        if ($switchName) {
          $targetSwitch = Get-VMSwitch -ErrorAction Stop | Where-Object { $_.Name -eq $switchName } | Select-Object -First 1
          if (-not $targetSwitch) { throw (New-OpsError -Code 'NOT_FOUND' -Message "Virtual switch '$switchName' tidak ditemukan.") }
        }
        $adapters = @(Get-VMNetworkAdapter -VM $vm -ErrorAction Stop)
        if ($adapterName) {
          $targetAdapter = $adapters | Where-Object { $_.Name -eq $adapterName } | Select-Object -First 1
          if (-not $targetAdapter) { $targetAdapter = $adapters | Where-Object { $_.Name -ieq $adapterName } | Select-Object -First 1 }
          if (-not $targetAdapter) { throw (New-OpsError -Code 'NOT_FOUND' -Message "Adapter jaringan '$adapterName' tidak ditemukan pada VM '$originalName'.") }
        } elseif ($adapters.Count -gt 0) {
          $targetAdapter = $adapters[0]
        }
        if (-not $targetAdapter) {
          throw (New-OpsError -Code 'CONFLICT' -Message "VM '$originalName' tidak memiliki adapter jaringan.")
        }
      }

      $adapterDesired = @()
      $currentAdapters = @()
      $adaptersToAdd = @()
      $adaptersToRemove = @()
      $adapterSwitchChanges = @()
      if ($hasNetworkAdaptersField) {
        $adapterDesired = @(ConvertTo-NetworkAdapterRequests $cfg.networkAdapters $true)
        $currentAdapters = @(Get-VMNetworkAdapter -VM $vm -ErrorAction Stop)
        $byName = @{}
        foreach ($adapter in $currentAdapters) {
          $existingName = ([string]$adapter.Name).Trim()
          if (-not $existingName) { continue }
          $key = $existingName.ToLowerInvariant()
          if ($byName.ContainsKey($key)) {
            throw (New-OpsError -Code 'CONFLICT' -Message "VM '$originalName' memiliki lebih dari satu adapter jaringan bernama '$existingName'; ganti nama salah satunya terlebih dahulu.")
          }
          $byName[$key] = $adapter
        }
        $desiredExisting = @{}
        foreach ($req in $adapterDesired) {
          $reqName = [string]$req.name
          if ($reqName) {
            $key = $reqName.ToLowerInvariant()
            if (-not $byName.ContainsKey($key)) {
              throw (New-OpsError -Code 'NOT_FOUND' -Message "Adapter jaringan '$reqName' tidak ditemukan pada VM '$originalName'.")
            }
            $desiredExisting[$key] = $true
            $adapter = $byName[$key]
            if ([string]$req.switchName -ne [string]$adapter.SwitchName) {
              $adapterSwitchChanges += [ordered]@{ adapter = $adapter; switchName = [string]$req.switchName }
            }
          } else {
            $adaptersToAdd += $req
          }
        }
        foreach ($key in @($byName.Keys)) {
          if (-not $desiredExisting.ContainsKey($key)) { $adaptersToRemove += $byName[$key] }
        }
        $finalCount = @($currentAdapters).Count - @($adaptersToRemove).Count + @($adaptersToAdd).Count
        if ($finalCount -gt $Limits.MaxNetworkAdapters) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Jumlah adapter jaringan maksimal $($Limits.MaxNetworkAdapters) per VM.")
        }
        if ((@($adaptersToAdd).Count -gt 0 -or @($adaptersToRemove).Count -gt 0) -and $vmState -ne 'Off') {
          throw (New-OpsError -Code 'CONFLICT' -Message "VM '$originalName' harus dalam keadaan Off untuk menambah atau menghapus adapter jaringan (status: $vmState).")
        }
        foreach ($req in $adapterDesired) {
          if ([string]$req.switchName) { $null = Find-VMSwitchByName -Name ([string]$req.switchName) }
        }
      }

      $hasIsoField = Test-HasField $cfg 'isoPath'
      $targetIso = ''
      if ($hasIsoField) {
        $targetIso = ([string]$cfg.isoPath).Trim()
        if ($targetIso.Length -gt $Limits.IsoPathMax) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Lokasi ISO terlalu panjang (maksimal $($Limits.IsoPathMax) karakter).")
        }
        if ($targetIso -and -not (Test-Path -LiteralPath $targetIso -PathType Leaf)) {
          throw (New-OpsError -Code 'NOT_FOUND' -Message "File ISO tidak ditemukan di host: $targetIso")
        }
      }

      $hasFirmwareField = (Test-HasField $cfg 'secureBoot') -or (Test-HasField $cfg 'secureBootTemplate') -or (Test-HasField $cfg 'bootOrder')
      $targetSecureBoot = $false
      $targetSecureBootTemplate = ''
      $hasBootOrder = Test-HasField $cfg 'bootOrder'
      $bootOrderNames = @()
      if ($gen -eq 2 -and $hasFirmwareField) {
        $currentFirmware = Get-VMFirmware -VM $vm -ErrorAction Stop
        $targetSecureBoot = ([string]$currentFirmware.EnableSecureBoot -eq 'On')
        $targetSecureBootTemplate = [string]$currentFirmware.SecureBootTemplate
        if (Test-HasField $cfg 'secureBoot') { $targetSecureBoot = [bool]$cfg.secureBoot }
        if (Test-HasField $cfg 'secureBootTemplate') {
          $tpl = ([string]$cfg.secureBootTemplate).Trim()
          if ($Limits.SecureBootTemplates -notcontains $tpl) {
            throw (New-OpsError -Code 'INVALID_INPUT' -Message "Template Secure Boot harus salah satu dari: $($Limits.SecureBootTemplates -join ', ').")
          }
          if (-not $targetSecureBoot) {
            throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Template Secure Boot hanya dapat diubah saat Secure Boot aktif.')
          }
          $targetSecureBootTemplate = $tpl
        }
        if ($hasBootOrder) {
          $bootOrderNames = @($cfg.bootOrder | ForEach-Object { [string]$_ })
          if ($bootOrderNames.Count -lt 1 -or $bootOrderNames.Count -gt $Limits.BootOrderMax) {
            throw (New-OpsError -Code 'INVALID_INPUT' -Message "Urutan boot harus berisi 1 sampai $($Limits.BootOrderMax) perangkat.")
          }
          $seenBoot = @{}
          foreach ($devName in $bootOrderNames) {
            if ($Limits.BootDevices -notcontains $devName) {
              throw (New-OpsError -Code 'INVALID_INPUT' -Message "Perangkat boot harus salah satu dari: $($Limits.BootDevices -join ', ').")
            }
            $bootKey = $devName.ToLowerInvariant()
            if ($seenBoot.ContainsKey($bootKey)) {
              throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Perangkat boot tidak boleh duplikat.')
            }
            $seenBoot[$bootKey] = $true
          }
          if ($bootOrderNames -contains 'HardDrive') {
            $bootHd = @(Get-VMHardDiskDrive -VM $vm -ErrorAction Stop | Select-Object -First 1)
            if ($bootHd.Count -eq 0) {
              throw (New-OpsError -Code 'INVALID_INPUT' -Message 'VM tidak memiliki hard disk virtual untuk urutan boot.')
            }
          }
          if ($bootOrderNames -contains 'Network') {
            $bootNic = @(Get-VMNetworkAdapter -VM $vm -ErrorAction Stop | Select-Object -First 1)
            if ($bootNic.Count -eq 0) {
              throw (New-OpsError -Code 'INVALID_INPUT' -Message 'VM tidak memiliki adapter jaringan untuk urutan boot.')
            }
          }
          if ($bootOrderNames -contains 'DvdDrive') {
            $bootDvd = @(Get-VMDvdDrive -VM $vm -ErrorAction Stop | Select-Object -First 1)
            if ($bootDvd.Count -eq 0 -and (-not $hasIsoField -or -not $targetIso)) {
              throw (New-OpsError -Code 'INVALID_INPUT' -Message 'VM tidak memiliki drive DVD untuk urutan boot.')
            }
          }
        }
      }

      $renameTo = ''
      if (Test-HasField $cfg 'renameTo') {
        $renameTo = ([string]$cfg.renameTo).Trim()
        if (-not $renameTo) { throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama VM baru wajib diisi.') }
        if ($renameTo.Length -gt $Limits.VmNameMax) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Nama VM maksimal $($Limits.VmNameMax) karakter.")
        }
        if ($renameTo -match '[\\/:*?"<>|]') {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama VM mengandung karakter yang tidak diizinkan (\\ / : * ? " < > |).')
        }
        if ($renameTo -match '^\.+$') {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama VM tidak boleh hanya berisi titik.')
        }
        if ($renameTo -ieq $originalName) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama VM baru harus berbeda dari nama saat ini.')
        }
        $existingName = @(Get-VM -ErrorAction Stop | Where-Object { $_.Name -ieq $renameTo })
        if ($existingName.Count -gt 0) {
          throw (New-OpsError -Code 'CONFLICT' -Message "VM dengan nama '$renameTo' sudah ada.")
        }
      }

      # ---- eksekusi perubahan (rename paling akhir) ----
      $changes = [ordered]@{}
      foreach ($f in $fields) { $changes[$f] = $cfg.$f }

      if (Test-HasField $cfg 'cpuCount') {
        Set-VMProcessor -VM $vm -Count ([int64]$cfg.cpuCount) -ErrorAction Stop
      }

      if ($hasMem) {
        $startupBytesCfg = [int64]$targetStartupMB * 1MB
        if ($targetDynamic) {
          Set-VMMemory -VM $vm -DynamicMemoryEnabled $true -StartupBytes $startupBytesCfg `
            -MinimumBytes ([int64]$targetMinMB * 1MB) -MaximumBytes ([int64]$targetMaxMB * 1MB) -ErrorAction Stop
        } else {
          Set-VMMemory -VM $vm -DynamicMemoryEnabled $false -StartupBytes $startupBytesCfg -ErrorAction Stop
        }
      }

      $vmParams = @{}
      if (Test-HasField $cfg 'notes') { $vmParams['Notes'] = [string]$cfg.notes }
      if (Test-HasField $cfg 'automaticStartAction') { $vmParams['AutomaticStartAction'] = ([string]$cfg.automaticStartAction).Trim() }
      if (Test-HasField $cfg 'automaticStopAction') { $vmParams['AutomaticStopAction'] = ([string]$cfg.automaticStopAction).Trim() }
      if (Test-HasField $cfg 'automaticCheckpointsEnabled') { $vmParams['AutomaticCheckpointsEnabled'] = [bool]$cfg.automaticCheckpointsEnabled }
      if (Test-HasField $cfg 'checkpointType') { $vmParams['CheckpointType'] = ([string]$cfg.checkpointType).Trim() }
      if ($vmParams.Count -gt 0) {
        Set-VM -VM $vm @vmParams -ErrorAction Stop
      }

      if ($hasSwitchField) {
        if ($targetSwitch) {
          Connect-VMNetworkAdapter -VMNetworkAdapter $targetAdapter -VMSwitch $targetSwitch -ErrorAction Stop
        } else {
          Disconnect-VMNetworkAdapter -VMNetworkAdapter $targetAdapter -ErrorAction Stop
        }
      }

      if ($hasNetworkAdaptersField) {
        foreach ($change in $adapterSwitchChanges) {
          if ([string]$change.switchName) {
            $sw = Find-VMSwitchByName -Name ([string]$change.switchName)
            Connect-VMNetworkAdapter -VMNetworkAdapter $change.adapter -VMSwitch $sw -ErrorAction Stop
          } else {
            Disconnect-VMNetworkAdapter -VMNetworkAdapter $change.adapter -ErrorAction Stop
          }
        }
        $usedAdapterNames = @($currentAdapters | ForEach-Object { [string]$_.Name })
        foreach ($req in $adaptersToAdd) {
          $newName = Get-NextNetworkAdapterName -UsedNames $usedAdapterNames
          Add-VMNetworkAdapter -VM $vm -Name $newName -ErrorAction Stop
          $newAdapter = @(Get-VMNetworkAdapter -VM $vm -ErrorAction Stop) | Where-Object { [string]$_.Name -ieq $newName } | Select-Object -First 1
          if (-not $newAdapter) { throw (New-OpsError -Code 'CONFLICT' -Message "Adapter jaringan '$newName' tidak ditemukan setelah ditambahkan.") }
          $usedAdapterNames += $newName
          if ([string]$req.switchName) {
            $sw = Find-VMSwitchByName -Name ([string]$req.switchName)
            Connect-VMNetworkAdapter -VMNetworkAdapter $newAdapter -VMSwitch $sw -ErrorAction Stop
          }
        }
        foreach ($oldAdapter in $adaptersToRemove) {
          Remove-VMNetworkAdapter -VMNetworkAdapter $oldAdapter -ErrorAction Stop
        }
      }

      if ($hasIsoField) {
        $dvdList = @(Get-VMDvdDrive -VM $vm -ErrorAction Stop)
        if ($targetIso) {
          if ($dvdList.Count -gt 0) {
            Set-VMDvdDrive -VMDvdDrive $dvdList[0] -Path $targetIso -ErrorAction Stop
          } else {
            Add-VMDvdDrive -VM $vm -Path $targetIso -ErrorAction Stop
          }
        } else {
          $withPath = @($dvdList | Where-Object { $_.Path } | Select-Object -First 1)
          $toDetach = $null
          if ($withPath.Count -gt 0) { $toDetach = $withPath[0] }
          elseif ($dvdList.Count -gt 0) { $toDetach = $dvdList[0] }
          if ($null -ne $toDetach) {
            try {
              Set-VMDvdDrive -VMDvdDrive $toDetach -Path $null -ErrorAction Stop
            } catch {
              Remove-VMDvdDrive -VMDvdDrive $toDetach -ErrorAction Stop
            }
          }
        }
      }

      if ($gen -eq 2 -and $hasFirmwareField) {
        $fwParams = @{}
        if ((Test-HasField $cfg 'secureBoot') -or (Test-HasField $cfg 'secureBootTemplate')) {
          $fwParams['EnableSecureBoot'] = $(if ($targetSecureBoot) { 'On' } else { 'Off' })
          if ($targetSecureBoot) { $fwParams['SecureBootTemplate'] = $targetSecureBootTemplate }
        }
        if ($fwParams.Count -gt 0) {
          Set-VMFirmware -VM $vm @fwParams -ErrorAction Stop
        }
        if ($hasBootOrder) {
          $components = @(Resolve-VmBootComponents -vm $vm -order $bootOrderNames)
          Set-VMFirmware -VM $vm -BootOrder $components -ErrorAction Stop
        }
      }

      if ($gen -eq 2 -and -not $hasBootOrder -and $hasIsoField -and $targetIso) {
        $dvdBoot = @(Get-VMDvdDrive -VM $vm -ErrorAction Stop | Select-Object -First 1)
        if ($dvdBoot.Count -gt 0) {
          $fwNow = Get-VMFirmware -VM $vm -ErrorAction Stop
          $newBootOrder = @($dvdBoot[0])
          foreach ($dev in @($fwNow.BootOrder)) {
            $probe = ''
            try { $probe = ([string]$dev.GetType().Name + ' ' + [string]$dev).ToLowerInvariant() } catch {}
            if ($probe -match 'dvd') { continue }
            $newBootOrder += $dev
          }
          try { Set-VMFirmware -VM $vm -BootOrder $newBootOrder -ErrorAction Stop } catch {}
        }
      }

      $finalName = $originalName
      if ($renameTo) {
        Rename-VM -VM $vm -NewName $renameTo -ErrorAction Stop
        $finalName = $renameTo
      }

      $msg = "Konfigurasi VM '$originalName' diperbarui."
      if ($renameTo) { $msg = "Konfigurasi VM '$originalName' diperbarui; VM di-rename menjadi '$finalName'." }
      $data = [ordered]@{
        message = $msg
        vmName  = $finalName
        changes = $changes
      }
    }

    'delete-vm' {
      $vm = Find-Vm -Name ([string]$p.vmName)
      $state = $vm.State.ToString()
      if ($state -ne 'Off') {
        throw (New-OpsError -Code 'CONFLICT' -Message "VM '$($vm.Name)' harus dalam keadaan Off sebelum dihapus (status: $state).")
      }
      $vmName = $vm.Name
      $deleteVhds = Get-StrictBool $p 'deleteVhds'
      $files = [System.Collections.Generic.List[string]]::new()
      if ($deleteVhds) {
        try {
          foreach ($path in @(Get-VmAndSnapshotDiskPaths $vm $true)) { $files.Add($path) }
        } catch {
          throw (New-OpsError -Code 'CONFLICT' -Message "Tidak dapat memverifikasi disk VM '$vmName'; penghapusan dengan opsi hapus file disk dibatalkan. Coba lagi atau hapus VM tanpa opsi hapus file disk.")
        }

        $targetPaths = @{}
        foreach ($f in $files) {
          $key = Normalize-DiskPath $f
          if ($key) { $targetPaths[$key] = $true }
        }
        if ($targetPaths.Count -gt 0) {
          $otherPaths = [System.Collections.Generic.List[string]]::new()
          try {
            foreach ($other in @(Get-VM -ErrorAction Stop | Where-Object { $_.Name -ine $vmName })) {
              foreach ($path in @(Get-VmAndSnapshotDiskPaths $other $true)) { $otherPaths.Add($path) }
            }
          } catch {
            throw (New-OpsError -Code 'CONFLICT' -Message "Tidak dapat memverifikasi kepemilikan disk pada host; penghapusan VM '$vmName' dengan opsi hapus file disk dibatalkan. Coba lagi atau hapus VM tanpa opsi hapus file disk.")
          }
          $shared = $false
          foreach ($path in $otherPaths) {
            $key = Normalize-DiskPath $path
            if ($key -and $targetPaths.ContainsKey($key)) { $shared = $true; break }
          }
          if ($shared) {
            throw (New-OpsError -Code 'CONFLICT' -Message "Disk VM '$vmName' masih direferensikan oleh VM atau snapshot lain. Lepaskan disk dari VM/snapshot lain terlebih dahulu, atau hapus VM tanpa opsi hapus file disk.")
          }
        }
      } else {
        try {
          foreach ($path in @(Get-VmAndSnapshotDiskPaths $vm $false)) { $files.Add($path) }
        } catch {}
      }
      $seedLocations = @(Get-CloudInitSeedLocations -Vm $vm -VmName $vmName)
      Remove-VM -VM $vm -Force -Confirm:$false -ErrorAction Stop
      foreach ($seedDir in @($seedLocations)) {
        Remove-CloudInitSeedArtifacts -Directory $seedDir -IsoPath (Join-Path -Path $seedDir -ChildPath 'seed.iso')
      }

      $deletedFiles = 0
      $failedFiles = @()
      if ($deleteVhds) {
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
      if ($deleteVhds) {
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

    'resize-disk' {
      $vm = Find-Vm -Name ([string]$p.vmName)
      $state = $vm.State.ToString()
      if ($state -ne 'Off') {
        throw (New-OpsError -Code 'CONFLICT' -Message "Disk VM '$($vm.Name)' hanya dapat di-resize saat VM Off (status: $state).")
      }
      $sizeGB = [int]$p.sizeGB
      if ($sizeGB -lt $Limits.DiskMinGB -or $sizeGB -gt $Limits.DiskMaxGB) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Ukuran disk harus antara $($Limits.DiskMinGB) dan $($Limits.DiskMaxGB) GB.")
      }
      $ctrlType = ([string]$p.controllerType).Trim()
      $ctrlNum = [int]$p.controllerNumber
      $ctrlLoc = [int]$p.controllerLocation
      if ($ctrlType -notin @('IDE', 'SCSI') -or $ctrlNum -lt 0 -or $ctrlLoc -lt 0) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Lokasi controller disk tidak valid.')
      }
      $disk = @(Get-VMHardDiskDrive -VM $vm -ErrorAction Stop | Where-Object {
        $_.ControllerType.ToString() -ieq $ctrlType -and [int]$_.ControllerNumber -eq $ctrlNum -and [int]$_.ControllerLocation -eq $ctrlLoc
      } | Select-Object -First 1)
      if ($disk.Count -eq 0) {
        throw (New-OpsError -Code 'NOT_FOUND' -Message "Disk di $ctrlType ${ctrlNum}:${ctrlLoc} tidak ditemukan pada VM '$($vm.Name)'.")
      }
      $diskPath = [string]$disk[0].Path
      if ([string]::IsNullOrWhiteSpace($diskPath) -or -not (Test-Path -LiteralPath $diskPath -PathType Leaf)) {
        throw (New-OpsError -Code 'NOT_FOUND' -Message 'File disk virtual tidak ditemukan di host.')
      }
      $vhd = Get-VHD -Path $diskPath -ErrorAction Stop
      $currentBytes = [int64]$vhd.Size
      $newBytes = [int64]$sizeGB * 1GB
      if ($newBytes -le $currentBytes) {
        $currentGB = [math]::Round($currentBytes / 1GB, 2)
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Ukuran baru ($sizeGB GB) harus lebih besar dari ukuran saat ini ($currentGB GB). Hyper-V tidak mendukung shrink disk.")
      }
      Resize-VHD -Path $diskPath -SizeBytes $newBytes -ErrorAction Stop
      $data = [ordered]@{
        message  = "Disk $ctrlType $ctrlNum`:$ctrlLoc pada VM '$($vm.Name)' di-resize menjadi $sizeGB GB. Perluas partisi/filesystem di dalam guest agar ruang baru terpakai."
        vmName   = [string]$vm.Name
        size     = $newBytes
        diskPath = $diskPath
      }
    }

    'disk-make-standalone' {
      $vm = Find-Vm -Name ([string]$p.vmName)
      $state = $vm.State.ToString()
      if ($state -ne 'Off') {
        throw (New-OpsError -Code 'CONFLICT' -Message "Disk VM '$($vm.Name)' hanya dapat dijadikan standalone saat VM Off (status: $state).")
      }
      $ctrlType = ([string]$p.controllerType).Trim()
      $ctrlNum = [int]$p.controllerNumber
      $ctrlLoc = [int]$p.controllerLocation
      if ($ctrlType -notin @('IDE', 'SCSI') -or $ctrlNum -lt 0 -or $ctrlLoc -lt 0) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Lokasi controller disk tidak valid.')
      }
      if (@(Get-VMSnapshot -VM $vm -ErrorAction Stop).Count -gt 0) {
        throw (New-OpsError -Code 'CONFLICT' -Message "VM '$($vm.Name)' masih memiliki checkpoint. Hapus checkpoint terlebih dahulu sebelum menjadikan disk standalone.")
      }
      $disk = @(Get-VMHardDiskDrive -VM $vm -ErrorAction Stop | Where-Object {
        $_.ControllerType.ToString() -ieq $ctrlType -and [int]$_.ControllerNumber -eq $ctrlNum -and [int]$_.ControllerLocation -eq $ctrlLoc
      } | Select-Object -First 1)
      if ($disk.Count -eq 0) {
        throw (New-OpsError -Code 'NOT_FOUND' -Message "Disk di $ctrlType ${ctrlNum}:${ctrlLoc} tidak ditemukan pada VM '$($vm.Name)'.")
      }
      $diskPath = [string]$disk[0].Path
      if ([string]::IsNullOrWhiteSpace($diskPath) -or -not (Test-Path -LiteralPath $diskPath -PathType Leaf)) {
        throw (New-OpsError -Code 'NOT_FOUND' -Message 'File disk virtual tidak ditemukan di host.')
      }
      $vhd = Get-VHD -Path $diskPath -ErrorAction Stop
      if ($vhd.VhdType.ToString() -ne 'Differencing') {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Disk ini sudah berdiri sendiri (bukan differencing disk).')
      }
      # Disk lain pada host tidak boleh bergantung pada child ini (mis. child dipakai sebagai parent).
      $dependents = @(Get-VM -ErrorAction Stop | Where-Object { $_.Name -ine $vm.Name } | ForEach-Object {
        $other = $_
        foreach ($d in @(Get-VMHardDiskDrive -VM $other -ErrorAction SilentlyContinue)) {
          $dPath = [string]$d.Path
          if ($dPath -and (@(Get-VhdParentChain -Path $dPath) | Where-Object { $_ -ieq $diskPath })) { $other.Name; break }
        }
      })
      if ($dependents.Count -gt 0) {
        throw (New-OpsError -Code 'CONFLICT' -Message "Disk ini menjadi parent bagi VM lain ($($dependents -join ', ')); tidak dapat dijadikan standalone.")
      }

      # Alur aman: pindahkan child ke nama sementara, konversi ke nama aslinya, hapus child bila sukses,
      # atau kembalikan child bila gagal. Konfigurasi VM tetap menunjuk path yang sama.
      $dir = Split-Path -Path $diskPath -Parent
      $stem = [System.IO.Path]::GetFileNameWithoutExtension($diskPath)
      $ext = [System.IO.Path]::GetExtension($diskPath)
      $tempSource = Join-Path -Path $dir -ChildPath ($stem + '.standalone-src' + $ext)
      if (Test-Path -LiteralPath $tempSource) {
        throw (New-OpsError -Code 'CONFLICT' -Message "File sementara sudah ada: $tempSource. Periksa dan hapus secara manual.")
      }
      $parentBefore = [string]$vhd.ParentPath
      $childReadOnly = [bool](Get-Item -LiteralPath $diskPath).IsReadOnly
      if ($childReadOnly) { Set-ItemProperty -LiteralPath $diskPath -Name IsReadOnly -Value $false -ErrorAction Stop }
      Rename-Item -LiteralPath $diskPath -NewName ([System.IO.Path]::GetFileName($tempSource)) -ErrorAction Stop
      try {
        Convert-VHD -Path $tempSource -DestinationPath $diskPath -VHDType Dynamic -ErrorAction Stop
        $converted = Get-VHD -Path $diskPath -ErrorAction Stop
        if ($converted.VhdType.ToString() -eq 'Differencing' -or -not [string]::IsNullOrWhiteSpace([string]$converted.ParentPath)) {
          throw (New-OpsError -Code 'INTERNAL' -Message 'Hasil konversi masih berupa differencing disk.')
        }
      } catch {
        $original = $_.Exception.Message
        $failureCode = Get-OpsErrorCode -ErrorRecord $_ -Default 'INTERNAL'
        $rollbackNote = ''
        try {
          if (Test-Path -LiteralPath $diskPath) { Remove-Item -LiteralPath $diskPath -Force -ErrorAction Stop }
          Rename-Item -LiteralPath $tempSource -NewName ([System.IO.Path]::GetFileName($diskPath)) -ErrorAction Stop
        } catch {
          $rollbackNote = " Pemulihan otomatis gagal; disk asli ada di '$tempSource'. Periksa dan pulihkan secara manual."
        }
        throw (New-OpsError -Code $failureCode -Message "Gagal menjadikan disk standalone: $original$rollbackNote")
      }
      $cleanupNote = ''
      try {
        Remove-Item -LiteralPath $tempSource -Force -ErrorAction Stop
      } catch {
        $cleanupNote = " File child lama '$tempSource' tidak dapat dihapus; hapus secara manual."
      }
      $data = [ordered]@{
        message  = "Disk $ctrlType $ctrlNum`:$ctrlLoc pada VM '$($vm.Name)' kini berdiri sendiri dan tidak lagi bergantung pada '$parentBefore'.$cleanupNote"
        vmName   = [string]$vm.Name
        diskPath = $diskPath
      }
    }

    'switch-create' {
      $switchName = Assert-SwitchName -Name ([string]$p.name)
      $switchType = ([string]$p.switchType).Trim()
      if ($Limits.SwitchTypes -notcontains $switchType) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message "Tipe switch harus salah satu dari: $($Limits.SwitchTypes -join ', ').")
      }
      $notes = ''
      if (Test-HasField $p 'notes') {
        $notes = ([string]$p.notes).Trim()
        if ($notes.Length -gt $Limits.NotesMax) { throw (New-OpsError -Code 'INVALID_INPUT' -Message "Catatan switch maksimal $($Limits.NotesMax) karakter.") }
      }
      $allowMgmt = $true
      if (Test-HasField $p 'allowManagementOS') { $allowMgmt = [bool]$p.allowManagementOS }
      $hostNetwork = $null
      if (Test-HasField $p 'hostNetwork') {
        if ($switchType -ne 'Internal') {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Konfigurasi IP adapter host hanya tersedia untuk switch Internal.')
        }
        $hostNetwork = ConvertTo-HostNetworkRequest $p.hostNetwork
      }
      $existing = @(Get-VMSwitch -ErrorAction Stop | Where-Object { $_.Name -ieq $switchName })
      if ($existing.Count -gt 0) { throw (New-OpsError -Code 'CONFLICT' -Message "Virtual switch dengan nama '$switchName' sudah ada.") }

      $adapterName = ([string]$p.netAdapterName).Trim()
      if ($switchType -eq 'External') {
        if ([string]::IsNullOrWhiteSpace($adapterName)) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Switch External memerlukan nama network adapter fisik host.')
        }
        if ($adapterName.Length -gt $Limits.SwitchNameMax) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Nama network adapter maksimal $($Limits.SwitchNameMax) karakter.")
        }
        $adapter = Find-NetAdapterByName -Name $adapterName
        if (-not $adapter) { throw (New-OpsError -Code 'NOT_FOUND' -Message "Network adapter '$adapterName' tidak ditemukan di host.") }
        $bound = @(Get-VMSwitch -ErrorAction Stop | Where-Object { [string]$_.NetAdapterInterfaceDescription -eq [string]$adapter.InterfaceDescription })
        if ($bound.Count -gt 0) {
          throw (New-OpsError -Code 'CONFLICT' -Message "Network adapter '$adapterName' sudah dipakai oleh virtual switch '$($bound[0].Name)'.")
        }
        $params = @{ Name = $switchName; SwitchType = 'External'; NetAdapterName = (ConvertTo-WildcardLiteral $adapter.Name); AllowManagementOS = $allowMgmt }
        $sw = New-VMSwitch @params -ErrorAction Stop
      } else {
        $sw = New-VMSwitch -Name $switchName -SwitchType $switchType -ErrorAction Stop
      }
      if ($notes) {
        try { Set-VMSwitch -VMSwitch $sw -Notes $notes -ErrorAction Stop } catch {}
      }
      if ($null -ne $hostNetwork) {
        $snapshotNat = $null
        if ($hostNetwork.natRuleName) {
          try {
            $existingNat = @(Get-NetNat -Name $hostNetwork.natRuleName -ErrorAction SilentlyContinue) | Select-Object -First 1
            if ($existingNat) {
              $snapshotNat = @{
                name = [string]$existingNat.Name
                prefix = [string]$existingNat.InternalIPInterfaceAddressPrefix
              }
            }
          } catch {}
        }
        try {
          Set-HostSwitchIpAddress -SwitchName $switchName -IpAddress $hostNetwork.ipAddress -PrefixLength $hostNetwork.prefixLength -EnsureDhcpFirewall $hostNetwork.dhcpEnabled -NatEnabled $hostNetwork.natEnabled -NatRuleName $hostNetwork.natRuleName -EnsureDnsFirewall $hostNetwork.dnsForwarderEnabled | Out-Null
        } catch {
          try { Remove-VMSwitch -VMSwitch $sw -Confirm:$false -ErrorAction SilentlyContinue } catch {}
          if ($hostNetwork.natRuleName) {
            try {
              $nowNat = @(Get-NetNat -Name $hostNetwork.natRuleName -ErrorAction SilentlyContinue) | Select-Object -First 1
              if ($snapshotNat) {
                if (-not $nowNat -or [string]$nowNat.InternalIPInterfaceAddressPrefix -ine $snapshotNat.prefix) {
                  if ($nowNat) { Remove-NetNat -Name ([string]$nowNat.Name) -Confirm:$false -ErrorAction SilentlyContinue }
                  New-NetNat -Name $snapshotNat.name -InternalIPInterfaceAddressPrefix $snapshotNat.prefix -ErrorAction SilentlyContinue | Out-Null
                }
              } elseif ($nowNat) {
                Remove-NetNat -Name ([string]$nowNat.Name) -Confirm:$false -ErrorAction SilentlyContinue
              }
            } catch {}
          }
          throw
        }
      }
      $data = [ordered]@{ message = "Virtual switch '$switchName' ($switchType) berhasil dibuat."; switchName = $switchName }
    }

    'switch-host-network' {
      $request = ConvertTo-HostNetworkRequest $p -Ignored @('op', 'name')
      $result = Set-HostSwitchIpAddress -SwitchName ([string]$p.name) -IpAddress $request.ipAddress -PrefixLength $request.prefixLength -EnsureDhcpFirewall $request.dhcpEnabled -NatEnabled $request.natEnabled -NatRuleName $request.natRuleName -EnsureDnsFirewall $request.dnsForwarderEnabled
      $data = [ordered]@{
        message = "Konfigurasi jaringan host untuk switch '$($result.switchName)' diatur ke $($result.ipAddress)/$($result.prefixLength)."
        switchName = $result.switchName
        adapterName = $result.adapterName
        ipAddress = $result.ipAddress
        prefixLength = $result.prefixLength
        changed = $result.changed
        nat = $result.nat
      }
    }

    'switch-nat-remove' {
      $ruleName = ''
      if (Test-HasField $p 'natRuleName') { $ruleName = ([string]$p.natRuleName).Trim() }
      if (-not $ruleName) {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama aturan NAT wajib diisi.')
      }
      if ($ruleName -cnotmatch '^HVWM-[0-9a-f]{12}$') {
        throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama aturan NAT harus berformat HVWM-<12 karakter hex huruf kecil>.')
      }
      $removed = $false
      try {
        $found = @(Get-NetNat -Name $ruleName -ErrorAction SilentlyContinue)
        if ($found.Count -gt 0) {
          Remove-NetNat -Name $ruleName -Confirm:$false -ErrorAction Stop
          $removed = $true
        }
      } catch {
        $message = $_.Exception.Message
        if (Test-IsPermissionError -Message $message) {
          throw (New-OpsError -Code 'PERMISSION' -Message 'Menghapus NAT host memerlukan hak Administrator. Jalankan server melalui start.ps1 atau PowerShell sebagai Administrator.')
        }
        throw (New-OpsError -Code 'INTERNAL' -Message "Gagal menghapus NAT: $message")
      }
      $data = [ordered]@{
        message = if ($removed) { "Aturan NAT '$ruleName' dihapus." } else { "Aturan NAT '$ruleName' tidak ditemukan." }
        removed = $removed
        ruleName = $ruleName
      }
    }

    'switch-update' {
      $sw = Find-VMSwitchByName -Name ([string]$p.name)
      $cfg = $p.config
      if ($null -eq $cfg) { throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Konfigurasi switch tidak boleh kosong.') }
      $fields = @($cfg.PSObject.Properties | ForEach-Object { $_.Name })
      if ($fields.Count -eq 0) { throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Tidak ada perubahan yang diminta.') }
      $allowedFields = @('renameTo', 'allowManagementOS', 'netAdapterName', 'notes')
      foreach ($f in $fields) {
        if ($allowedFields -notcontains $f) { throw (New-OpsError -Code 'INVALID_INPUT' -Message "Field konfigurasi switch tidak dikenal: $f.") }
      }
      $currentName = [string]$sw.Name
      $switchType = $sw.SwitchType.ToString()
      if ($switchType -ne 'External') {
        foreach ($f in @('allowManagementOS', 'netAdapterName')) {
          if (Test-HasField $cfg $f) {
            throw (New-OpsError -Code 'INVALID_INPUT' -Message "Field '$f' hanya berlaku untuk switch External.")
          }
        }
      }
      $renameTo = ''
      if (Test-HasField $cfg 'renameTo') {
        $renameTo = Assert-SwitchName -Name ([string]$cfg.renameTo) -Label 'Nama switch baru'
        if ($renameTo -ieq $currentName) { throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama switch baru harus berbeda dari nama saat ini.') }
        $dup = @(Get-VMSwitch -ErrorAction Stop | Where-Object { $_.Name -ieq $renameTo })
        if ($dup.Count -gt 0) { throw (New-OpsError -Code 'CONFLICT' -Message "Virtual switch dengan nama '$renameTo' sudah ada.") }
      }
      $adapterName = ''
      if (Test-HasField $cfg 'netAdapterName') {
        $adapterName = ([string]$cfg.netAdapterName).Trim()
        if ([string]::IsNullOrWhiteSpace($adapterName)) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message 'Nama network adapter wajib diisi untuk mengubah adapter switch External.')
        }
        if ($adapterName.Length -gt $Limits.SwitchNameMax) {
          throw (New-OpsError -Code 'INVALID_INPUT' -Message "Nama network adapter maksimal $($Limits.SwitchNameMax) karakter.")
        }
        $adapter = Find-NetAdapterByName -Name $adapterName
        if (-not $adapter) { throw (New-OpsError -Code 'NOT_FOUND' -Message "Network adapter '$adapterName' tidak ditemukan di host.") }
        $bound = @(Get-VMSwitch -ErrorAction Stop | Where-Object {
          $_.Name -ine $currentName -and [string]$_.NetAdapterInterfaceDescription -eq [string]$adapter.InterfaceDescription
        })
        if ($bound.Count -gt 0) {
          throw (New-OpsError -Code 'CONFLICT' -Message "Network adapter '$adapterName' sudah dipakai oleh virtual switch '$($bound[0].Name)'.")
        }
      }
      $notes = $null
      if (Test-HasField $cfg 'notes') {
        $notes = ([string]$cfg.notes).Trim()
        if ($notes.Length -gt $Limits.NotesMax) { throw (New-OpsError -Code 'INVALID_INPUT' -Message "Catatan switch maksimal $($Limits.NotesMax) karakter.") }
      }

      $setParams = @{}
      if ($adapterName) { $setParams['NetAdapterName'] = (ConvertTo-WildcardLiteral $adapter.Name) }
      if (Test-HasField $cfg 'allowManagementOS') { $setParams['AllowManagementOS'] = [bool]$cfg.allowManagementOS }
      if ($null -ne $notes) { $setParams['Notes'] = $notes }
      if ($setParams.Count -gt 0) { Set-VMSwitch -VMSwitch $sw @setParams -ErrorAction Stop }
      $finalName = $currentName
      if ($renameTo) {
        Rename-VMSwitch -VMSwitch $sw -NewName $renameTo -ErrorAction Stop
        $finalName = $renameTo
      }
      $data = [ordered]@{ message = "Virtual switch '$currentName' diperbarui."; switchName = $finalName }
    }

    'switch-delete' {
      $sw = Find-VMSwitchByName -Name ([string]$p.name)
      $swName = [string]$sw.Name
      $attached = @(Get-VMNetworkAdapter -All -ErrorAction SilentlyContinue | Where-Object { [string]$_.SwitchName -ieq $swName })
      if ($attached.Count -gt 0) {
        $vmNames = @($attached | ForEach-Object { [string]$_.VMName } | Where-Object { $_ } | Select-Object -Unique)
        $list = if ($vmNames.Count -gt 0) { $vmNames -join ', ' } else { "$($attached.Count) adapter" }
        throw (New-OpsError -Code 'CONFLICT' -Message "Virtual switch '$swName' masih dipakai oleh: $list. Pindahkan/lepaskan adapter VM terlebih dahulu.")
      }
      Remove-VMSwitch -VMSwitch $sw -Confirm:$false -ErrorAction Stop
      $data = [ordered]@{ message = "Virtual switch '$swName' dihapus."; switchName = $swName }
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
