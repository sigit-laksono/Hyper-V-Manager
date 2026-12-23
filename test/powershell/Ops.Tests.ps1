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
}