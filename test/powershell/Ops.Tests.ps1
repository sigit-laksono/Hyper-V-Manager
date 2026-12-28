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