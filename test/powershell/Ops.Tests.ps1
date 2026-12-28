$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$opsPath = Join-Path $repoRoot 'scripts\ops.ps1'
$tokens = $null
$parseErrors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile(
  $opsPath,
  [ref]$tokens,
  [ref]$parseErrors
)
if (@($parseErrors).Count -gt 0) {
  throw "ops.ps1 memiliki error parser: $($parseErrors -join '; ')"
}

# Ambil definisi fungsi tanpa menjalankan payload atau operasi Hyper-V.
$definitions = $ast.FindAll({
  param($node)
  $node -is [System.Management.Automation.Language.FunctionDefinitionAst]
}, $false)
foreach ($definition in $definitions) {
  Invoke-Expression $definition.Extent.Text
}

# Batas yang dipakai fungsi validasi; sengaja dibuat eksplisit agar test tidak
# bergantung pada modul Hyper-V atau konfigurasi host.
$Limits = @{
  SwitchNameMax = 100
  NotesMax = 1000
  DhcpPrefixMin = 8
  DhcpPrefixMax = 30
  ReservedSwitchNames = @('default switch', 'wsl (hyper-v firewall)')
}

Describe 'ops.ps1 - validasi dan resolusi target' {
  It 'Get-StrictBool hanya menerima boolean' {
    $obj = [pscustomobject]@{ enabled = $false }
    (Get-StrictBool $obj 'enabled') | Should Be $false
    { Get-StrictBool ([pscustomobject]@{ enabled = 'false' }) 'enabled' } | Should Throw
  }

  It 'ConvertTo-WildcardLiteral membuat nama literal, bukan pola wildcard' {
    $escaped = ConvertTo-WildcardLiteral 'A[1]'
    ('A[1]' -like $escaped) | Should Be $true
    ('A1' -like $escaped) | Should Be $false
  }

  It 'Find-VMSwitchByName memilih switch dengan karakter wildcard secara literal' {
    function script:Get-VMSwitch {
      @(
        [pscustomobject]@{ Name = 'A1' }
        [pscustomobject]@{ Name = 'A[1]' }
      )
    }
    $found = Find-VMSwitchByName 'A[1]'
    $found.Name | Should Be 'A[1]'
    Remove-Item Function:\Get-VMSwitch -ErrorAction SilentlyContinue
  }

  It 'Find-NetAdapterByName memakai pencocokan nama, bukan wildcard' {
    function script:Get-NetAdapter {
      @(
        [pscustomobject]@{ Name = 'Ethernet1' }
        [pscustomobject]@{ Name = 'Ethernet[1]' }
      )
    }
    $found = Find-NetAdapterByName 'Ethernet[1]'
    $found.Name | Should Be 'Ethernet[1]'
    Remove-Item Function:\Get-NetAdapter -ErrorAction SilentlyContinue
  }

  It 'Assert-SwitchName menerima nama valid dan menolak karakter terlarang' {
    (Assert-SwitchName 'Switch[1]') | Should Be 'Switch[1]'
    { Assert-SwitchName 'bad/name' } | Should Throw
    { Assert-SwitchName ('x' * 101) } | Should Throw
  }

  It 'ConvertTo-HostNetworkRequest memvalidasi IP, prefix, dan dhcpEnabled' {
    $req = ConvertTo-HostNetworkRequest ([pscustomobject]@{
      ipAddress = ' 192.168.50.1 '
      prefixLength = 24
      dhcpEnabled = $true
    })
    $req.ipAddress | Should Be '192.168.50.1'
    $req.prefixLength | Should Be 24
    $req.dhcpEnabled | Should Be $true

    $default = ConvertTo-HostNetworkRequest ([pscustomobject]@{
      ipAddress = '192.168.51.1'
      prefixLength = 16
    })
    $default.dhcpEnabled | Should Be $false

    $ignored = ConvertTo-HostNetworkRequest ([pscustomobject]@{
      op = 'switch-host-network'
      name = 'Lab-Net'
      ipAddress = '192.168.60.1'
      prefixLength = 24
      dhcpEnabled = $false
    }) -Ignored @('op', 'name')
    $ignored.ipAddress | Should Be '192.168.60.1'

    { ConvertTo-HostNetworkRequest ([pscustomobject]@{ prefixLength = 24 }) } | Should Throw
    { ConvertTo-HostNetworkRequest ([pscustomobject]@{ ipAddress = '192.168.50.1'; prefixLength = 7 }) } | Should Throw
    { ConvertTo-HostNetworkRequest ([pscustomobject]@{ ipAddress = '192.168.50.1'; prefixLength = 31 }) } | Should Throw
    { ConvertTo-HostNetworkRequest ([pscustomobject]@{ ipAddress = '192.168.50.1'; prefixLength = 24; dhcpEnabled = 'true' }) } | Should Throw
    { ConvertTo-HostNetworkRequest ([pscustomobject]@{ ipAddress = '192.168.50.1'; prefixLength = 24; extra = 1 }) } | Should Throw
    { ConvertTo-HostNetworkRequest 'not-an-object' } | Should Throw
  }

  It 'Resolve-SwitchHostAdapter mencocokkan MAC management adapter tanpa pemisah lalu fallback nama vEthernet' {
    function script:Get-VMNetworkAdapter {
      param([switch]$ManagementOS)
      @([pscustomobject]@{ SwitchName = 'Lab-Net'; Name = 'Lab-Net'; MacAddress = '00155D000012' })
    }
    function script:Get-NetAdapter {
      @(
        [pscustomobject]@{ Name = 'vEthernet (Renamed)'; MacAddress = '00-15-5D-00-00-12'; ifIndex = 12 }
        [pscustomobject]@{ Name = 'vEthernet (Other)'; MacAddress = '00-15-5D-00-00-99'; ifIndex = 13 }
      )
    }
    $adapter = Resolve-SwitchHostAdapter -SwitchName 'Lab-Net'
    $adapter.Name | Should Be 'vEthernet (Renamed)'

    function script:Get-VMNetworkAdapter { param([switch]$ManagementOS) @() }
    function script:Get-NetAdapter {
      @(
        [pscustomobject]@{ Name = 'vEthernet (Lab-Net)'; MacAddress = '00-15-5D-00-00-12'; ifIndex = 12 }
      )
    }
    $fallback = Resolve-SwitchHostAdapter -SwitchName 'Lab-Net'
    $fallback.Name | Should Be 'vEthernet (Lab-Net)'

    Remove-Item Function:\Get-VMNetworkAdapter -ErrorAction SilentlyContinue
    Remove-Item Function:\Get-NetAdapter -ErrorAction SilentlyContinue
  }

  It 'Set-HostSwitchIpAddress menolak switch non-Internal dan switch reserved tanpa mengubah adapter' {
    function script:Get-VMSwitch {
      @(
        [pscustomobject]@{ Name = 'Ext'; SwitchType = 'External' }
        [pscustomobject]@{ Name = 'Default Switch'; SwitchType = 'Internal' }
      )
    }
    { Set-HostSwitchIpAddress -SwitchName 'Ext' -IpAddress '192.168.50.1' -PrefixLength 24 -EnsureDhcpFirewall $false } | Should Throw
    { Set-HostSwitchIpAddress -SwitchName 'Default Switch' -IpAddress '172.26.32.9' -PrefixLength 20 -EnsureDhcpFirewall $false } | Should Throw
    Remove-Item Function:\Get-VMSwitch -ErrorAction SilentlyContinue
  }
}

Describe 'ops.ps1 - NAT dan DNS forwarder' {
  It 'ConvertTo-HostNetworkRequest memvalidasi field NAT' {
    $req = ConvertTo-HostNetworkRequest ([pscustomobject]@{
      ipAddress = '192.168.50.1'
      prefixLength = 24
      dhcpEnabled = $true
      natEnabled = $true
      natRuleName = 'HVWM-0123456789ab'
      dnsForwarderEnabled = $true
    })
    $req.natEnabled | Should Be $true
    $req.natRuleName | Should Be 'HVWM-0123456789ab'
    $req.dnsForwarderEnabled | Should Be $true

    $default = ConvertTo-HostNetworkRequest ([pscustomobject]@{
      ipAddress = '192.168.50.1'
      prefixLength = 24
    })
    $default.natEnabled | Should Be $false
    $default.natRuleName | Should Be ''
    $default.dnsForwarderEnabled | Should Be $false

    $cleanup = ConvertTo-HostNetworkRequest ([pscustomobject]@{
      ipAddress = '192.168.50.1'
      prefixLength = 24
      natEnabled = $false
      natRuleName = 'HVWM-0123456789ab'
    })
    $cleanup.natEnabled | Should Be $false
    $cleanup.natRuleName | Should Be 'HVWM-0123456789ab'

    { ConvertTo-HostNetworkRequest ([pscustomobject]@{ ipAddress = '192.168.50.1'; prefixLength = 24; natEnabled = 'true' }) } | Should Throw
    { ConvertTo-HostNetworkRequest ([pscustomobject]@{ ipAddress = '192.168.50.1'; prefixLength = 24; natEnabled = $true }) } | Should Throw
    { ConvertTo-HostNetworkRequest ([pscustomobject]@{ ipAddress = '192.168.50.1'; prefixLength = 24; natEnabled = $true; natRuleName = 'bad' }) } | Should Throw
    { ConvertTo-HostNetworkRequest ([pscustomobject]@{ ipAddress = '192.168.50.1'; prefixLength = 24; natEnabled = $false; natRuleName = 'HVWM-0123456789AB' }) } | Should Throw
    { ConvertTo-HostNetworkRequest ([pscustomobject]@{ ipAddress = '192.168.50.1'; prefixLength = 24; natEnabled = $false; dnsForwarderEnabled = $true }) } | Should Throw
  }

  It 'Get-Ipv4NetworkPrefix dan Test-Ipv4PrefixOverlap menghitung network dan overlap' {
    (Get-Ipv4NetworkPrefix -IpAddress '192.168.50.254' -PrefixLength 24) | Should Be '192.168.50.0/24'
    (Get-Ipv4NetworkPrefix -IpAddress '10.1.2.3' -PrefixLength 16) | Should Be '10.1.0.0/16'
    (Get-Ipv4NetworkPrefix -IpAddress '172.26.40.5' -PrefixLength 20) | Should Be '172.26.32.0/20'
    (Test-Ipv4PrefixOverlap -A '192.168.50.0/24' -B '192.168.50.128/25') | Should Be $true
    (Test-Ipv4PrefixOverlap -A '192.168.50.0/24' -B '192.168.51.0/24') | Should Be $false
    (Test-Ipv4PrefixOverlap -A '192.168.50.0/24' -B '192.168.0.0/16') | Should Be $true
    (Test-Ipv4PrefixOverlap -A '192.168.50.0/24' -B 'invalid') | Should Be $false
  }

  It 'Set-HostSwitchNat membuat, idempoten, mendeteksi konflik, dan menghapus rule miliknya' {
    $script:natRules = @()
    $script:natCalls = @()
    $script:firewallRules = @()
    function script:Get-NetNat {
      [CmdletBinding()]
      param([string]$Name)
      if ($Name) { return @($script:natRules | Where-Object { [string]$_.Name -ieq $Name }) }
      return @($script:natRules)
    }
    function script:New-NetNat {
      [CmdletBinding()]
      param([string]$Name, [string]$InternalIPInterfaceAddressPrefix)
      $script:natRules = @($script:natRules | Where-Object { [string]$_.Name -ine $Name }) + [pscustomobject]@{
        Name = $Name
        Active = $true
        InternalIPInterfaceAddressPrefix = $InternalIPInterfaceAddressPrefix
      }
      $script:natCalls += "new:$Name`:$InternalIPInterfaceAddressPrefix"
    }
    function script:Remove-NetNat {
      [CmdletBinding(SupportsShouldProcess = $true)]
      param([string]$Name)
      $script:natRules = @($script:natRules | Where-Object { [string]$_.Name -ine $Name })
      $script:natCalls += "remove:$Name"
    }
    function script:Get-NetFirewallRule {
      [CmdletBinding()]
      param([string]$DisplayName)
      return @($script:firewallRules | Where-Object { [string]$_.DisplayName -like [string]$DisplayName })
    }
    function script:New-NetFirewallRule {
      [CmdletBinding()]
      param([string]$DisplayName, $Direction, $Action, $Protocol, $LocalPort, $Profile, $Description)
      $script:firewallRules = @($script:firewallRules) + [pscustomobject]@{
        DisplayName = [string]$DisplayName
        LocalPort = [string]$LocalPort
      }
    }

    $ruleName = 'HVWM-0123456789ab'
    $first = Set-HostSwitchNat -IpAddress '192.168.50.254' -PrefixLength 24 -NatEnabled $true -NatRuleName $ruleName -EnsureDnsFirewall $true
    $first.enabled | Should Be $true
    $first.changed | Should Be $true
    $first.network | Should Be '192.168.50.0/24'
    $script:natRules.Count | Should Be 1
    $script:natCalls | Should Be @("new:$ruleName`:192.168.50.0/24")
    $script:firewallRules.Count | Should Be 1
    $script:firewallRules[0].DisplayName | Should Be 'HyperV Web Manager DNS'
    $script:firewallRules[0].LocalPort | Should Be '53'

    $again = Set-HostSwitchNat -IpAddress '192.168.50.254' -PrefixLength 24 -NatEnabled $true -NatRuleName $ruleName -EnsureDnsFirewall $true
    $again.changed | Should Be $false
    $script:natCalls.Count | Should Be 1

    $script:natRules = @($script:natRules) + [pscustomobject]@{
      Name = 'HVWM-aaaaaaaaaaaa'
      Active = $true
      InternalIPInterfaceAddressPrefix = '192.168.60.0/24'
    }
    $conflict = $false
    try {
      Set-HostSwitchNat -IpAddress '192.168.60.10' -PrefixLength 24 -NatEnabled $true -NatRuleName $ruleName -EnsureDnsFirewall $false | Out-Null
    } catch {
      $conflict = $true
      $_.Exception.Message | Should Match 'sudah dipakai oleh aturan NetNat'
    }
    $conflict | Should Be $true

    $removed = Set-HostSwitchNat -IpAddress '192.168.50.254' -PrefixLength 24 -NatEnabled $false -NatRuleName $ruleName -EnsureDnsFirewall $false
    $removed.removed | Should Be $true
    $script:natRules.Count | Should Be 1
    $script:natRules[0].Name | Should Be 'HVWM-aaaaaaaaaaaa'

    $missing = Set-HostSwitchNat -IpAddress '192.168.50.254' -PrefixLength 24 -NatEnabled $false -NatRuleName $ruleName -EnsureDnsFirewall $false
    $missing.removed | Should Be $false

    Remove-Item Function:\Get-NetNat -ErrorAction SilentlyContinue
    Remove-Item Function:\New-NetNat -ErrorAction SilentlyContinue
    Remove-Item Function:\Remove-NetNat -ErrorAction SilentlyContinue
    Remove-Item Function:\Get-NetFirewallRule -ErrorAction SilentlyContinue
    Remove-Item Function:\New-NetFirewallRule -ErrorAction SilentlyContinue
  }
}