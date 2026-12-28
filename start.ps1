<#
.SYNOPSIS
  Menjalankan HyperV Web Manager di Windows dengan hak Administrator.

.DESCRIPTION
  - Meminta elevasi UAC bila belum Administrator, membuka firewall masuk
    (profil Private & Domain) untuk port yang dipakai, lalu menjalankan
    server Node.js di jendela ini.

.PARAMETER Port
  Port HTTP yang dipakai. Default: nilai di config.json, atau 8787.

.PARAMETER BindAddress
  Alamat bind server. Default: 0.0.0.0 (bisa diakses dari jaringan LAN).
  Gunakan 127.0.0.1 bila hanya ingin diakses dari komputer ini (mis. di belakang reverse proxy).

.PARAMETER NoFirewall
  Jangan ubah aturan firewall Windows.

.EXAMPLE
  .\start.ps1
.EXAMPLE
  .\start.ps1 -Port 9000
#>
[CmdletBinding()]
param(
  [int]$Port = 0,
  [string]$BindAddress = '',
  [switch]$NoFirewall
)

$ErrorActionPreference = 'Stop'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $scriptDir

# Matikan QuickEdit agar klik di jendela konsol tidak membekukan proses Node.js
# (mode Select pada konsol Windows menahan stdout dan menghentikan event loop).
function Disable-ConsoleQuickEdit {
  try {
    if (-not ('Native.ConsoleMode' -as [type])) {
      Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace Native {
  public static class ConsoleMode {
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern IntPtr GetStdHandle(int nStdHandle);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool GetConsoleMode(IntPtr hConsoleHandle, out uint lpMode);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool SetConsoleMode(IntPtr hConsoleHandle, uint dwMode);
  }
}
'@
    }
    $handle = [Native.ConsoleMode]::GetStdHandle(-10)
    [uint32]$mode = 0
    if ([Native.ConsoleMode]::GetConsoleMode($handle, [ref]$mode)) {
      $newMode = [uint32](($mode -bor 0x0080) -band (-bnot 0x0040))
      [void][Native.ConsoleMode]::SetConsoleMode($handle, $newMode)
    }
  } catch {}
}
Disable-ConsoleQuickEdit

function Test-IsAdministrator {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not (Test-IsAdministrator)) {
  Write-Host 'HyperV Web Manager membutuhkan hak Administrator untuk mengelola Hyper-V.' -ForegroundColor Yellow
  Write-Host 'Meminta elevasi (UAC)... Setujui dialog yang muncul.' -ForegroundColor Yellow
  $argList = @('-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $MyInvocation.MyCommand.Path + '"'))
  if ($Port -gt 0) { $argList += @('-Port', [string]$Port) }
  if ($BindAddress) { $argList += @('-BindAddress', ('"' + $BindAddress + '"')) }
  if ($NoFirewall) { $argList += '-NoFirewall' }
  try {
    Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList ($argList -join ' ') | Out-Null
  } catch {
    Write-Host ''
    Write-Host 'Elevasi dibatalkan atau gagal. Jalankan PowerShell sebagai Administrator lalu ulangi start.ps1.' -ForegroundColor Red
    exit 1
  }
  exit 0
}

# --- Cari Node.js ------------------------------------------------------------
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Host 'Node.js tidak ditemukan di PATH. Instal Node.js (LTS) terlebih dahulu: https://nodejs.org' -ForegroundColor Red
  Read-Host 'Tekan Enter untuk menutup'
  exit 1
}
$nodeExe = $nodeCmd.Source
$serverJs = Join-Path $scriptDir 'server.js'
if (-not (Test-Path -LiteralPath $serverJs)) {
  Write-Host "File server.js tidak ditemukan di $scriptDir" -ForegroundColor Red
  Read-Host 'Tekan Enter untuk menutup'
  exit 1
}

# --- Cek versi Node.js (^20.19.0 atau >=22.12.0) ---------------------------
$nodeVersionText = ''
try { $nodeVersionText = ([string](& $nodeExe -v 2>$null | Select-Object -First 1)).Trim() } catch {}
$nodeVersionMatch = [regex]::Match($nodeVersionText, '^v?(\d+)\.(\d+)\.(\d+)')
$nodeSupported = $false
if ($nodeVersionMatch.Success) {
  $nodeMajor = [int]$nodeVersionMatch.Groups[1].Value
  $nodeMinor = [int]$nodeVersionMatch.Groups[2].Value
  $nodeSupported = ($nodeMajor -eq 20 -and $nodeMinor -ge 19) -or
    ($nodeMajor -eq 22 -and $nodeMinor -ge 12) -or
    ($nodeMajor -gt 22)
}
if (-not $nodeSupported) {
  $found = if ($nodeVersionText) { $nodeVersionText } else { 'tidak diketahui' }
  Write-Host "Node.js yang ditemukan versi $found; HyperV Web Manager membutuhkan Node.js ^20.19.0 atau >=22.12.0." -ForegroundColor Red
  Write-Host 'Node 21 dan 22.0-22.11 tidak didukung. Instal atau upgrade Node.js dari https://nodejs.org lalu coba lagi.' -ForegroundColor Red
  Read-Host 'Tekan Enter untuk menutup'
  exit 1
}

# --- Cek build frontend & dependensi build ----------------------------------
$distIndex = Join-Path $scriptDir 'dist\index.html'
$nodeModules = Join-Path $scriptDir 'node_modules'
if (-not (Test-Path -LiteralPath $distIndex)) {
  Write-Host 'Frontend belum di-build: dist\index.html tidak ditemukan.' -ForegroundColor Yellow
  if (-not (Test-Path -LiteralPath $nodeModules)) {
    Write-Host 'Dependensi build juga belum terpasang (node_modules tidak ditemukan).' -ForegroundColor Yellow
    Write-Host 'Jalankan dari folder proyek:' -ForegroundColor Yellow
    Write-Host '  npm install' -ForegroundColor Cyan
    Write-Host '  npm run build' -ForegroundColor Cyan
    Read-Host 'Tekan Enter untuk menutup'
    exit 1
  }
  $npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
  if (-not $npmCmd) { $npmCmd = Get-Command npm -ErrorAction SilentlyContinue }
  if (-not $npmCmd) {
    Write-Host 'npm tidak ditemukan di PATH. Instal Node.js (termasuk npm), lalu jalankan: npm install; npm run build' -ForegroundColor Red
    Read-Host 'Tekan Enter untuk menutup'
    exit 1
  }
  Write-Host 'Menjalankan "npm run build" otomatis...' -ForegroundColor Yellow
  Push-Location -LiteralPath $scriptDir
  $buildExit = 0
  try {
    & $npmCmd.Source run build
    $buildExit = $LASTEXITCODE
  } finally {
    Pop-Location
  }
  if ($buildExit -ne 0 -or -not (Test-Path -LiteralPath $distIndex)) {
    Write-Host 'Build frontend gagal. Jalankan "npm run build" secara manual lalu periksa pesan error di atas.' -ForegroundColor Red
    Read-Host 'Tekan Enter untuk menutup'
    exit 1
  }
  Write-Host 'Build frontend selesai.' -ForegroundColor Green
} elseif (-not (Test-Path -LiteralPath $nodeModules)) {
  Write-Host 'Catatan: node_modules tidak ditemukan. Server tetap jalan memakai dist yang ada; untuk build ulang jalankan: npm install' -ForegroundColor DarkGray
}

# --- Tentukan port efektif ---------------------------------------------------
$effectivePort = $Port
if (-not $effectivePort -or $effectivePort -le 0) {
  $effectivePort = 8787
  $cfgPath = Join-Path $scriptDir 'config.json'
  if (Test-Path -LiteralPath $cfgPath) {
    try {
      $cfg = Get-Content -LiteralPath $cfgPath -Raw | ConvertFrom-Json
      if ($cfg -and $cfg.port) { $effectivePort = [int]$cfg.port }
    } catch {
      Write-Host "Peringatan: config.json tidak bisa dibaca ($($_.Exception.Message)). Memakai port default 8787." -ForegroundColor Yellow
    }
  }
}

# --- Aturan firewall ---------------------------------------------------------
if (-not $NoFirewall) {
  $ruleName = "HyperV Web Manager (TCP $effectivePort)"
  try {
    Import-Module NetSecurity -ErrorAction Stop
    Get-NetFirewallRule -DisplayName 'HyperV Web Manager*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue
    New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort $effectivePort -Profile Private,Domain -Description 'Izin akses web UI HyperV Web Manager dari jaringan lokal (Private/Domain).' | Out-Null
    Write-Host "Firewall: aturan masuk dibuat untuk TCP $effectivePort (profil Private, Domain)." -ForegroundColor DarkGray
    New-NetFirewallRule -DisplayName 'HyperV Web Manager DHCP' -Direction Inbound -Action Allow -Protocol UDP -LocalPort 67 -Profile Any -Description 'Izin DHCP server bawaan HyperV Web Manager untuk VM pada switch Internal.' | Out-Null
    Write-Host 'Firewall: aturan masuk dibuat untuk UDP 67 (DHCP server bawaan).' -ForegroundColor DarkGray
    New-NetFirewallRule -DisplayName 'HyperV Web Manager DNS' -Direction Inbound -Action Allow -Protocol UDP -LocalPort 53 -Profile Any -Description 'Izin DNS forwarder bawaan HyperV Web Manager untuk VM pada switch Internal.' | Out-Null
    Write-Host 'Firewall: aturan masuk dibuat untuk UDP 53 (DNS forwarder bawaan).' -ForegroundColor DarkGray
  } catch {
    Write-Host "Peringatan: gagal membuat aturan firewall: $($_.Exception.Message)" -ForegroundColor Yellow
    Write-Host 'Jika komputer lain tidak bisa membuka UI, buat aturan inbound TCP manual atau jalankan ulang sebagai Administrator.' -ForegroundColor Yellow
  }
}

# --- Jalankan server ---------------------------------------------------------
$serverArgs = @($serverJs, '--port', [string]$effectivePort)
if ($BindAddress) { $serverArgs += @('--host', $BindAddress) }

Write-Host ''
Write-Host "Menjalankan HyperV Web Manager (port $effectivePort)..." -ForegroundColor Cyan
Write-Host 'Tekan Ctrl+C untuk menghentikan server.' -ForegroundColor DarkGray
Write-Host ''

$exitCode = 0
try {
  & $nodeExe @serverArgs
  $exitCode = $LASTEXITCODE
} catch {
  Write-Host "Gagal menjalankan Node.js: $($_.Exception.Message)" -ForegroundColor Red
  $exitCode = 1
}

if ($exitCode -ne 0) {
  Write-Host ''
  Write-Host "Server berhenti dengan kode keluar $exitCode." -ForegroundColor Yellow
  Read-Host 'Tekan Enter untuk menutup jendela ini'
}
exit $exitCode
