#requires -Version 5.1
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot

# Pemeriksaan sintaks tanpa mengeksekusi isi script.
$scriptPaths = @(
  (Join-Path $repoRoot 'start.ps1')
  (Join-Path $repoRoot 'scripts\agent.ps1')
  (Join-Path $repoRoot 'scripts\ops.ps1')
  (Join-Path $repoRoot 'scripts\winrm.ps1')
)
foreach ($scriptPath in $scriptPaths) {
  $tokens = $null
  $parseErrors = $null
  [System.Management.Automation.Language.Parser]::ParseFile(
    $scriptPath,
    [ref]$tokens,
    [ref]$parseErrors
  ) | Out-Null
  if (@($parseErrors).Count -gt 0) {
    foreach ($parseError in $parseErrors) {
      Write-Host "${scriptPath}: $($parseError.Message)" -ForegroundColor Red
    }
    exit 1
  }
  Write-Host "Sintaks OK: $scriptPath"
}

$pester = Get-Module -ListAvailable -Name Pester | Sort-Object Version -Descending | Select-Object -First 1
if (-not $pester) {
  Write-Host 'Pester tidak ditemukan. Instal Pester untuk menjalankan test PowerShell.' -ForegroundColor Red
  exit 1
}
Import-Module $pester.Path -Force

$testPath = Join-Path $repoRoot 'test\powershell\Ops.Tests.ps1'
$invokeParams = @{ PassThru = $true }
$invokeCommand = Get-Command Invoke-Pester
if ($invokeCommand.Parameters.ContainsKey('Path')) {
  $invokeParams.Path = $testPath
} else {
  $invokeParams.Script = $testPath
}
$result = Invoke-Pester @invokeParams
if ($result.FailedCount -gt 0) {
  exit 1
}
Write-Host "Pester: $($result.PassedCount) test lulus." -ForegroundColor Green