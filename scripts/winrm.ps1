#requires -Version 5.1
# HyperV Web Manager - one-shot WinRM runner.
# Runs a local script file (agent.ps1 in one-shot mode or ops.ps1) on a remote
# Hyper-V host via Invoke-Command -ComputerName.
# Invoked as:
#   powershell.exe -File winrm.ps1 -ScriptPath <path> -PayloadBase64 <b64> -ConnectionBase64 <b64>

param(
  [Parameter(Mandatory = $true)][string]$ScriptPath,
  [Parameter(Mandatory = $true)][string]$PayloadBase64,
  [Parameter(Mandatory = $true)][string]$ConnectionBase64
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$WarningPreference = 'SilentlyContinue'
$VerbosePreference = 'SilentlyContinue'
$InformationPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

function Write-ErrorJson([string]$Code, [string]$Message) {
  $json = ([ordered]@{
    id    = $null
    ok    = $false
    code  = $Code
    error = $Message
  } | ConvertTo-Json -Depth 5 -Compress)
  [Console]::Out.WriteLine($json)
  [Console]::Out.Flush()
}

try {
  $connJson = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($ConnectionBase64))
  $conn = $connJson | ConvertFrom-Json
  $computerName = [string]$conn.computerName
  if ([string]::IsNullOrWhiteSpace($computerName)) {
    throw 'computerName host remote kosong.'
  }

  $invokeParams = @{
    ComputerName = $computerName
    ErrorAction  = 'Stop'
  }
  if ($conn.useSsl) { $invokeParams.UseSSL = $true }
  if ($null -ne $conn.port -and [int]$conn.port -gt 0) { $invokeParams.Port = [int]$conn.port }
  if ($null -ne $conn.authentication -and -not [string]::IsNullOrWhiteSpace([string]$conn.authentication)) {
    $invokeParams.Authentication = [string]$conn.authentication
  }
  if ($null -ne $conn.username -and -not [string]::IsNullOrWhiteSpace([string]$conn.username)) {
    $password = ''
    if ($null -ne $conn.passwordEnv -and -not [string]::IsNullOrWhiteSpace([string]$conn.passwordEnv)) {
      $password = [string][Environment]::GetEnvironmentVariable([string]$conn.passwordEnv)
    } elseif ($null -ne $conn.password) {
      $password = [string]$conn.password
    }
    if ($password.Length -eq 0) {
      $password = [string][Environment]::GetEnvironmentVariable('HV_WINRM_PASSWORD')
    }
    $secure = ConvertTo-SecureString -String $password -AsPlainText -Force
    $invokeParams.Credential = New-Object System.Management.Automation.PSCredential([string]$conn.username, $secure)
  }

  $result = @(Invoke-Command @invokeParams -FilePath $ScriptPath -ArgumentList $PayloadBase64)
  $result = @($result | Where-Object { $null -ne $_ })
  if ($result.Count -eq 0) {
    Write-ErrorJson 'INTERNAL' 'Tidak ada output dari host remote.'
    exit 1
  }
  $out = [string]$result[$result.Count - 1]
  if ([string]::IsNullOrWhiteSpace($out)) {
    Write-ErrorJson 'INTERNAL' 'Tidak ada output dari host remote.'
    exit 1
  }
  [Console]::Out.WriteLine($out)
  [Console]::Out.Flush()
  exit 0
} catch {
  $message = $_.Exception.Message
  if ([string]::IsNullOrWhiteSpace($message)) { $message = 'Operasi remote gagal.' }
  $code = 'INTERNAL'
  if ($message -match '(?i)access is denied|akses ditolak|permission|unauthorized|0x80070005') { $code = 'PERMISSION' }
  elseif ($message -match '(?i)timeout|timed out|waktu habis') { $code = 'TIMEOUT' }
  elseif ($message -match '(?i)not found|tidak ditemukan|cannot find|0x80070002') { $code = 'NOT_FOUND' }
  Write-ErrorJson $code $message
  exit 1
}
