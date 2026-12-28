import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeTempDir, removeTempDir } from './helpers.js';
import { natRuleNameFor } from '../src/switch-network.js';

const OPS_PATH = process.env.HV_OPS_TEST_SCRIPT
  ? path.resolve(process.env.HV_OPS_TEST_SCRIPT)
  : path.resolve('scripts/ops.ps1');
const hasPowerShell = process.platform === 'win32' && fs.existsSync(
  path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
);

const HARNESS = String.raw`
$ErrorActionPreference = 'Stop'
$script:OpsPath = __OPSPATH__
$global:HvMockState = @{
  Vms = @{}
  Snapshots = @{}
  Disks = @{}
  DvdDrives = @{}
  Files = @{}
  VmHost = @{ VirtualHardDiskPath = 'D:\VMs'; VirtualMachinePath = 'D:\VMs' }
  StorageDrive = @{ DriveType = 3; VolumeName = 'VMs'; Size = 500GB; FreeSpace = 320GB }
  Switches = @()
  NetAdapters = @()
  VmAdapters = @()
  MgmtAdapters = @()
  NetIPAddresses = @()
  UdpEndpoints = @()
  FirewallRules = @()
  NetNat = @()
  RemoveSucceeds = $true
  FailAt = ''
  FailDiskVm = ''
  Calls = @{
    RemoveVm = @()
    RemoveItem = @()
    NewVm = @()
    StartVm = @()
    SetVmSwitch = @()
    RenameVmSwitch = @()
    RemoveVmSwitch = @()
    NewVmSwitch = @()
    SetVmHost = @()
    NewItem = @()
    AddVmNetworkAdapter = @()
    RemoveVmNetworkAdapter = @()
    ConnectVmAdapter = @()
    DisconnectVmAdapter = @()
    SetNetIPInterface = @()
    RemoveNetIPAddress = @()
    NewNetIPAddress = @()
    NewFirewallRule = @()
    NewNat = @()
    RemoveNat = @()
    SetVMMemory = @()
  }
}
function Add-MockVm($vm) { $global:HvMockState.Vms[$vm.Name] = $vm }
function Add-MockSwitch($switch) { $global:HvMockState.Switches = @($global:HvMockState.Switches) + $switch }
function Add-MockNetAdapter($adapter) { $global:HvMockState.NetAdapters = @($global:HvMockState.NetAdapters) + $adapter }
function Add-MockVmAdapter($adapter) { $global:HvMockState.VmAdapters = @($global:HvMockState.VmAdapters) + $adapter }
function Add-MockMgmtAdapter($adapter) { $global:HvMockState.MgmtAdapters = @($global:HvMockState.MgmtAdapters) + $adapter }
function Add-MockIpAddress($ifIndex, $address, $prefix) {
  $global:HvMockState.NetIPAddresses = @($global:HvMockState.NetIPAddresses) + [pscustomobject]@{
    InterfaceIndex = [int]$ifIndex
    IPAddress = [string]$address
    PrefixLength = [int]$prefix
    PrefixOrigin = 'Manual'
  }
}
function Import-Module { [CmdletBinding()] param([string]$Name) }
function Get-VM {
  [CmdletBinding()] param()
  return @($global:HvMockState.Vms.Values)
}
function Get-VMHost {
  [CmdletBinding()] param()
  return [pscustomobject]$global:HvMockState.VmHost
}
function Set-VMHost {
  [CmdletBinding()] param($VirtualMachinePath, $VirtualHardDiskPath)
  $global:HvMockState.VmHost.VirtualMachinePath = [string]$VirtualMachinePath
  $global:HvMockState.VmHost.VirtualHardDiskPath = [string]$VirtualHardDiskPath
  $global:HvMockState.Calls.SetVmHost += [pscustomobject]@{
    VirtualMachinePath = [string]$VirtualMachinePath
    VirtualHardDiskPath = [string]$VirtualHardDiskPath
  }
}
function Get-CimInstance {
  [CmdletBinding()] param($ClassName, $Filter)
  if ($ClassName -ne 'Win32_LogicalDisk') { throw "Unexpected CIM class: $ClassName" }
  return [pscustomobject]$global:HvMockState.StorageDrive
}
function New-Item {
  [CmdletBinding()] param($ItemType, $Path, [switch]$Force)
  $global:HvMockState.Calls.NewItem += [string]$Path
  $global:HvMockState.Files[[string]$Path] = $true
  return [pscustomobject]@{ FullName = [string]$Path }
}
function Get-VMSnapshot {
  [CmdletBinding()] param($VM)
  $items = $global:HvMockState.Snapshots[$VM.Name]
  if ($null -eq $items) { return @() }
  return @($items)
}
function Get-VMHardDiskDrive {
  [CmdletBinding()] param($VM, $VMSnapshot)
  if ($VM -and $global:HvMockState.FailDiskVm -and $VM.Name -ieq $global:HvMockState.FailDiskVm) {
    throw 'simulated disk enumeration failure'
  }
  $key = if ($VMSnapshot) { "snap:$($VMSnapshot.Id)" } else { "vm:$($VM.Name)" }
  $items = $global:HvMockState.Disks[$key]
  if ($null -eq $items) { return @() }
  return @($items | ForEach-Object { [pscustomobject]@{ Path = $_ } })
}
function Get-VMDvdDrive {
  [CmdletBinding()] param($VM)
  if ($null -eq $VM) { return @() }
  $items = $global:HvMockState.DvdDrives[$VM.Name]
  if ($null -eq $items) { return @() }
  return @($items | ForEach-Object { [pscustomobject]@{ Path = $_ } })
}
function Resolve-MockNetAdapterName($value) {
  if ($null -eq $value -or [string]$value -eq '') { return '' }
  $match = @($global:HvMockState.NetAdapters | Where-Object { $_.Name -like [string]$value } | Select-Object -First 1)
  if ($match.Count -gt 0) { return [string]$match[0].Name }
  return [System.Management.Automation.WildcardPattern]::Unescape([string]$value)
}
function Get-VMSwitch {
  [CmdletBinding()] param([string[]]$Name)
  if ($Name) {
    return @($global:HvMockState.Switches | Where-Object { $_.Name -like $Name })
  }
  return @($global:HvMockState.Switches)
}
function Set-VMSwitch {
  [CmdletBinding()] param($Name, $VMSwitch, $Notes, $NetAdapterName, $AllowManagementOS)
  $targets = @()
  if ($VMSwitch) { $targets = @($VMSwitch) }
  elseif ($Name) { $targets = @($global:HvMockState.Switches | Where-Object { $_.Name -like $Name }) }
  foreach ($target in $targets) {
    if ($PSBoundParameters.ContainsKey('Notes')) { $target.Notes = $Notes }
    if ($PSBoundParameters.ContainsKey('NetAdapterName')) {
      $target.NetAdapterName = Resolve-MockNetAdapterName $NetAdapterName
    }
    if ($PSBoundParameters.ContainsKey('AllowManagementOS')) { $target.AllowManagementOS = $AllowManagementOS }
    $global:HvMockState.Calls.SetVmSwitch += [string]$target.Name
  }
}
function Rename-VMSwitch {
  [CmdletBinding()] param($Name, $VMSwitch, $NewName)
  $targets = @()
  if ($VMSwitch) { $targets = @($VMSwitch) }
  elseif ($Name) { $targets = @($global:HvMockState.Switches | Where-Object { $_.Name -like $Name }) }
  foreach ($target in $targets) {
    $target.Name = $NewName
    $global:HvMockState.Calls.RenameVmSwitch += [string]$NewName
  }
}
function Remove-VMSwitch {
  [CmdletBinding(SupportsShouldProcess = $true)] param($Name, $VMSwitch)
  $targets = @()
  if ($VMSwitch) { $targets = @($VMSwitch) }
  elseif ($Name) { $targets = @($global:HvMockState.Switches | Where-Object { $_.Name -like $Name }) }
  foreach ($target in $targets) {
    $global:HvMockState.Calls.RemoveVmSwitch += [string]$target.Name
    $global:HvMockState.Switches = @($global:HvMockState.Switches | Where-Object { $_ -ne $target })
  }
}
function New-VMSwitch {
  [CmdletBinding()] param($Name, $SwitchType, $NetAdapterName, $AllowManagementOS, $Notes)
  $resolvedAdapter = if ($NetAdapterName) { Resolve-MockNetAdapterName $NetAdapterName } else { '' }
  $allow = if ($PSBoundParameters.ContainsKey('AllowManagementOS')) { $AllowManagementOS } else { $true }
  $note = if ($Notes) { $Notes } else { '' }
  $switch = [pscustomobject]@{
    Name = $Name
    SwitchType = $SwitchType
    NetAdapterName = $resolvedAdapter
    NetAdapterInterfaceDescription = ''
    AllowManagementOS = $allow
    Notes = $note
  }
  if ($NetAdapterName) {
    $adapter = @($global:HvMockState.NetAdapters | Where-Object { $_.Name -eq $switch.NetAdapterName } | Select-Object -First 1)
    if ($adapter.Count -gt 0) { $switch.NetAdapterInterfaceDescription = $adapter[0].InterfaceDescription }
  }
  Add-MockSwitch $switch
  $global:HvMockState.Calls.NewVmSwitch += [pscustomobject]@{
    Name = [string]$Name
    NetAdapterName = [string]$switch.NetAdapterName
  }
  return $switch
}
function Get-NetAdapter {
  [CmdletBinding()] param([string[]]$Name)
  if ($Name) {
    return @($global:HvMockState.NetAdapters | Where-Object { $_.Name -like $Name })
  }
  return @($global:HvMockState.NetAdapters)
}
function Get-VMNetworkAdapter {
  [CmdletBinding()] param($VM, $VMName, $VMSnapshot, $Name, [switch]$All, [string]$SwitchName, [switch]$ManagementOS)
  if ($ManagementOS) { return @($global:HvMockState.MgmtAdapters) }
  if ($SwitchName) {
    return @($global:HvMockState.VmAdapters | Where-Object { $_.SwitchName -like $SwitchName })
  }
  if ($All) { return @($global:HvMockState.VmAdapters) }
  if ($VM) {
    return @($global:HvMockState.VmAdapters | Where-Object { $_.VMName -ieq $VM.Name })
  }
  if ($VMName) {
    return @($global:HvMockState.VmAdapters | Where-Object { $_.VMName -ieq $VMName })
  }
  return @($global:HvMockState.VmAdapters)
}
function Add-VMNetworkAdapter {
  [CmdletBinding()] param($VM, $VMName, $Name, [switch]$ManagementOS)
  $targetName = if ($VM) { [string]$VM.Name } else { [string]$VMName }
  $adapter = [pscustomobject]@{
    VMName = $targetName
    Name = [string]$Name
    SwitchName = ''
    MacAddress = '00155D0000' + ([string]($global:HvMockState.VmAdapters.Count + 10)).PadLeft(2, '0')
  }
  $global:HvMockState.VmAdapters = @($global:HvMockState.VmAdapters) + $adapter
  $global:HvMockState.Calls.AddVmNetworkAdapter += [pscustomobject]@{
    VMName = $targetName
    Name = [string]$Name
  }
  return $adapter
}
function Connect-VMNetworkAdapter {
  [CmdletBinding()] param($VMNetworkAdapter, $VMSwitch)
  $VMNetworkAdapter.SwitchName = [string]$VMSwitch.Name
  $global:HvMockState.Calls.ConnectVmAdapter += "$($VMNetworkAdapter.VMName):$($VMNetworkAdapter.Name)->$($VMSwitch.Name)"
}
function Disconnect-VMNetworkAdapter {
  [CmdletBinding()] param($VMNetworkAdapter)
  $VMNetworkAdapter.SwitchName = ''
  $global:HvMockState.Calls.DisconnectVmAdapter += "$($VMNetworkAdapter.VMName):$($VMNetworkAdapter.Name)"
}
function Remove-VMNetworkAdapter {
  [CmdletBinding()] param($VMNetworkAdapter, $VM, $VMName, $Name)
  $target = $VMNetworkAdapter
  if ($null -eq $target) {
    $target = @($global:HvMockState.VmAdapters | Where-Object {
      ($VM -and $_.VMName -ieq $VM.Name) -or ($VMName -and $_.VMName -ieq $VMName)
    } | Where-Object { $_.Name -ieq $Name } | Select-Object -First 1)
    if ($target.Count -gt 0) { $target = $target[0] } else { $target = $null }
  }
  if ($null -eq $target) { throw 'network adapter not found' }
  $global:HvMockState.Calls.RemoveVmNetworkAdapter += "$($target.VMName):$($target.Name)"
  $global:HvMockState.VmAdapters = @($global:HvMockState.VmAdapters | Where-Object { $_ -ne $target })
}
function Test-Path {
  [CmdletBinding()] param([string]$LiteralPath, [string]$PathType)
  if ($global:HvMockState.Files.ContainsKey($LiteralPath)) { return [bool]$global:HvMockState.Files[$LiteralPath] }
  if ($PathType -eq 'Container') { return $true }
  return $false
}
function Remove-VM {
  [CmdletBinding(SupportsShouldProcess = $true)] param($VM, [switch]$Force)
  $global:HvMockState.Calls.RemoveVm += $VM.Name
  if ($global:HvMockState.RemoveSucceeds) { $global:HvMockState.Vms.Remove($VM.Name) }
}
function Remove-Item {
  [CmdletBinding()] param([string]$LiteralPath, [switch]$Force)
  $global:HvMockState.Calls.RemoveItem += $LiteralPath
  $global:HvMockState.Files[$LiteralPath] = $false
}
function New-VM {
  [CmdletBinding()] param($Name, $MemoryStartupBytes, $Generation, $NewVHDPath, $NewVHDSizeBytes)
  $global:HvMockState.Calls.NewVm += $Name
  if ($global:HvMockState.FailAt -eq 'newvm') {
    $global:HvMockState.Files[$NewVHDPath] = $true
    throw 'simulated new-vm failure'
  }
  $vm = [pscustomobject]@{ Name = $Name; State = 'Off' }
  $global:HvMockState.Vms[$Name] = $vm
  $global:HvMockState.Files[$NewVHDPath] = $true
  $global:HvMockState.VmAdapters = @($global:HvMockState.VmAdapters) + [pscustomobject]@{
    VMName = $Name
    Name = 'Network Adapter'
    SwitchName = ''
    MacAddress = '00155D000001'
  }
  return $vm
}
function Set-VMProcessor {
  [CmdletBinding()] param($VM, $Count)
  if ($global:HvMockState.FailAt -eq 'processor') { throw 'simulated processor failure' }
}
function Set-VMMemory {
  [CmdletBinding()] param($VM, $DynamicMemoryEnabled, $StartupBytes, $MinimumBytes, $MaximumBytes)
  $global:HvMockState.Calls.SetVMMemory += [pscustomobject]@{
    VM = [string]$VM.Name
    DynamicMemoryEnabled = [bool]$DynamicMemoryEnabled
    StartupBytes = [int64]$StartupBytes
    MinimumBytes = if ($PSBoundParameters.ContainsKey('MinimumBytes')) { [int64]$MinimumBytes } else { $null }
    MaximumBytes = if ($PSBoundParameters.ContainsKey('MaximumBytes')) { [int64]$MaximumBytes } else { $null }
  }
}
function Set-VMFirmware {
  [CmdletBinding()] param($VM, $EnableSecureBoot, $SecureBootTemplate, $FirstBootDevice)
}
function Start-VM {
  [CmdletBinding()] param($VM)
  $VM.State = 'Running'
  $global:HvMockState.Calls.StartVm += $VM.Name
}
function Stop-VM {
  [CmdletBinding()] param($VM, [switch]$TurnOff, [switch]$Force)
  $VM.State = 'Off'
}
function Get-NetIPAddress {
  [CmdletBinding()] param([int]$InterfaceIndex, $AddressFamily)
  $items = @($global:HvMockState.NetIPAddresses)
  if ($PSBoundParameters.ContainsKey('InterfaceIndex')) {
    $items = @($items | Where-Object { [int]$_.InterfaceIndex -eq $InterfaceIndex })
  }
  return $items
}
function Set-NetIPInterface {
  [CmdletBinding()] param([int]$InterfaceIndex, $AddressFamily, $Dhcp)
  if ($global:HvMockState.FailAt -eq 'setipinterface') { throw 'Access is denied' }
  $global:HvMockState.Calls.SetNetIPInterface += [pscustomobject]@{
    InterfaceIndex = [int]$InterfaceIndex
    Dhcp = [string]$Dhcp
  }
}
function Remove-NetIPAddress {
  [CmdletBinding(SupportsShouldProcess = $true)]
  param([Parameter(ValueFromPipeline = $true)]$InputObject, [string]$IPAddress, [int]$InterfaceIndex, $AddressFamily)
  process {
    $targetIp = if ($null -ne $InputObject) { [string]$InputObject.IPAddress } else { [string]$IPAddress }
    $targetIdx = if ($null -ne $InputObject) { [int]$InputObject.InterfaceIndex } else { [int]$InterfaceIndex }
    $targetPrefix = if ($null -ne $InputObject) { [int]$InputObject.PrefixLength } else { 0 }
    $global:HvMockState.Calls.RemoveNetIPAddress += ('{0}:{1}/{2}' -f $targetIdx, $targetIp, $targetPrefix)
    $global:HvMockState.NetIPAddresses = @($global:HvMockState.NetIPAddresses | Where-Object {
      -not ([int]$_.InterfaceIndex -eq $targetIdx -and [string]$_.IPAddress -eq $targetIp)
    })
  }
}
function New-NetIPAddress {
  [CmdletBinding()] param([int]$InterfaceIndex, [string]$IPAddress, [int]$PrefixLength)
  if ($global:HvMockState.FailAt -eq 'newipaddress') { throw 'Access is denied' }
  Add-MockIpAddress $InterfaceIndex $IPAddress $PrefixLength
  $global:HvMockState.Calls.NewNetIPAddress += ('{0}:{1}/{2}' -f $InterfaceIndex, $IPAddress, $PrefixLength)
}
function Get-NetUDPEndpoint {
  [CmdletBinding()] param([int]$LocalPort)
  return @($global:HvMockState.UdpEndpoints | Where-Object { -not $LocalPort -or [int]$_.LocalPort -eq $LocalPort })
}
function Get-NetFirewallRule {
  [CmdletBinding()] param([string]$DisplayName)
  return @($global:HvMockState.FirewallRules | Where-Object { $_.DisplayName -like [string]$DisplayName })
}
function New-NetFirewallRule {
  [CmdletBinding()] param([string]$DisplayName, $Direction, $Action, $Protocol, $LocalPort, $Profile, $Description)
  if ($global:HvMockState.FailAt -eq 'firewall') { throw 'Access is denied' }
  if ($global:HvMockState.FailAt -eq 'dnsfirewall' -and [string]$DisplayName -eq 'HyperV Web Manager DNS') { throw 'Access is denied' }
  $global:HvMockState.FirewallRules = @($global:HvMockState.FirewallRules) + [pscustomobject]@{
    DisplayName = [string]$DisplayName
    LocalPort = [string]$LocalPort
  }
  $global:HvMockState.Calls.NewFirewallRule += [string]$DisplayName
}
function Get-NetNat {
  [CmdletBinding()] param([string]$Name)
  $items = @($global:HvMockState.NetNat)
  if ($Name) {
    $items = @($items | Where-Object { [string]$_.Name -ieq $Name })
  }
  return $items
}
function New-NetNat {
  [CmdletBinding()] param([string]$Name, [string]$InternalIPInterfaceAddressPrefix)
  if ($global:HvMockState.FailAt -eq 'newnat') { throw 'Access is denied' }
  $existing = @($global:HvMockState.NetNat | Where-Object { [string]$_.Name -ine $Name })
  $global:HvMockState.NetNat = @($existing) + [pscustomobject]@{
    Name = [string]$Name
    Active = $true
    InternalIPInterfaceAddressPrefix = [string]$InternalIPInterfaceAddressPrefix
  }
  $global:HvMockState.Calls.NewNat += ('{0}:{1}' -f $Name, $InternalIPInterfaceAddressPrefix)
}
function Remove-NetNat {
  [CmdletBinding(SupportsShouldProcess = $true)] param([string]$Name)
  if ($global:HvMockState.FailAt -eq 'removenat') { throw 'Access is denied' }
  $global:HvMockState.NetNat = @($global:HvMockState.NetNat | Where-Object { [string]$_.Name -ine $Name })
  $global:HvMockState.Calls.RemoveNat += [string]$Name
}
__SETUP__
$payload = __PAYLOAD__
& $script:OpsPath -PayloadBase64 $payload
Write-Output ('__CALLS__' + (ConvertTo-Json @{
  RemoveVm = @($global:HvMockState.Calls.RemoveVm)
  RemoveItem = @($global:HvMockState.Calls.RemoveItem)
  NewVm = @($global:HvMockState.Calls.NewVm)
  StartVm = @($global:HvMockState.Calls.StartVm)
  SetVmSwitch = @($global:HvMockState.Calls.SetVmSwitch)
  RenameVmSwitch = @($global:HvMockState.Calls.RenameVmSwitch)
  RemoveVmSwitch = @($global:HvMockState.Calls.RemoveVmSwitch)
  NewVmSwitch = @($global:HvMockState.Calls.NewVmSwitch)
  SetVmHost = @($global:HvMockState.Calls.SetVmHost)
  NewItem = @($global:HvMockState.Calls.NewItem)
  AddVmNetworkAdapter = @($global:HvMockState.Calls.AddVmNetworkAdapter | ForEach-Object {
    [pscustomobject]@{ VMName = [string]$_.VMName; Name = [string]$_.Name }
  })
  RemoveVmNetworkAdapter = @($global:HvMockState.Calls.RemoveVmNetworkAdapter)
  ConnectVmAdapter = @($global:HvMockState.Calls.ConnectVmAdapter)
  DisconnectVmAdapter = @($global:HvMockState.Calls.DisconnectVmAdapter)
  SetNetIPInterface = @($global:HvMockState.Calls.SetNetIPInterface)
  RemoveNetIPAddress = @($global:HvMockState.Calls.RemoveNetIPAddress)
  NewNetIPAddress = @($global:HvMockState.Calls.NewNetIPAddress)
  NewFirewallRule = @($global:HvMockState.Calls.NewFirewallRule)
  NewNat = @($global:HvMockState.Calls.NewNat)
  RemoveNat = @($global:HvMockState.Calls.RemoveNat)
  SetVMMemory = @($global:HvMockState.Calls.SetVMMemory | ForEach-Object {
    [pscustomobject]@{
      VM = [string]$_.VM
      DynamicMemoryEnabled = [bool]$_.DynamicMemoryEnabled
      StartupBytes = [int64]$_.StartupBytes
      MinimumBytes = $_.MinimumBytes
      MaximumBytes = $_.MaximumBytes
    }
  })
  NetNat = @($global:HvMockState.NetNat | ForEach-Object {
    [pscustomobject]@{
      Name = [string]$_.Name
      Active = [bool]$_.Active
      Prefix = [string]$_.InternalIPInterfaceAddressPrefix
    }
  })
  VmAdapters = @($global:HvMockState.VmAdapters | ForEach-Object {
    [pscustomobject]@{
      VMName = [string]$_.VMName
      Name = [string]$_.Name
      SwitchName = [string]$_.SwitchName
    }
  })
  Switches = @($global:HvMockState.Switches | ForEach-Object {
    [pscustomobject]@{
      Name = [string]$_.Name
      Notes = [string]$_.Notes
      NetAdapterName = [string]$_.NetAdapterName
      NetAdapterInterfaceDescription = [string]$_.NetAdapterInterfaceDescription
    }
  })
  Vms = @($global:HvMockState.Vms.Keys)
  Files = $global:HvMockState.Files
} -Compress -Depth 6))
`;

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function runOps(setup, payload) {
  const dir = makeTempDir('hv-ops-');
  try {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
    const harness = HARNESS
      .replace('__OPSPATH__', psQuote(OPS_PATH))
      .replace('__SETUP__', setup)
      .replace('__PAYLOAD__', psQuote(encoded));
    const file = path.join(dir, 'harness.ps1');
    fs.writeFileSync(file, harness, 'utf8');
    const res = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file],
      { encoding: 'utf8', timeout: 30000, windowsHide: true },
    );
    if (res.error) throw res.error;
    const lines = String(res.stdout || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const jsonLine = lines.find((line) => line.startsWith('{'));
    const callsLine = lines.find((line) => line.startsWith('__CALLS__'));
    if (!jsonLine) {
      throw new Error(`ops.ps1 tidak menghasilkan JSON (status ${res.status}): ${res.stderr || res.stdout}`);
    }
    return {
      result: JSON.parse(jsonLine),
      calls: callsLine ? JSON.parse(callsLine.slice('__CALLS__'.length)) : null,
      stdout: res.stdout,
      stderr: res.stderr,
    };
  } finally {
    removeTempDir(dir);
  }
}

const sharedSetup = `
$global:HvMockState.RemoveSucceeds = $true
Add-MockVm ([pscustomobject]@{ Name = 'VM-Target'; State = 'Off' })
Add-MockVm ([pscustomobject]@{ Name = 'VM-Other'; State = 'Off' })
$global:HvMockState.Disks['vm:VM-Target'] = @('D:\\VMs\\Shared.vhdx', 'D:\\VMs\\TargetOnly.vhdx')
$global:HvMockState.Disks['vm:VM-Other'] = @('d:\\vms\\shared.vhdx')
$global:HvMockState.Files['D:\\VMs\\Shared.vhdx'] = $true
$global:HvMockState.Files['D:\\VMs\\TargetOnly.vhdx'] = $true
`;

const exclusiveSetup = `
$global:HvMockState.RemoveSucceeds = $true
Add-MockVm ([pscustomobject]@{ Name = 'VM-Target'; State = 'Off' })
Add-MockVm ([pscustomobject]@{ Name = 'VM-Other'; State = 'Off' })
$global:HvMockState.Disks['vm:VM-Target'] = @('D:\\VMs\\Target.vhdx')
$global:HvMockState.Disks['vm:VM-Other'] = @('D:\\VMs\\Other.vhdx')
$global:HvMockState.Files['D:\\VMs\\Target.vhdx'] = $true
$global:HvMockState.Files['D:\\VMs\\Other.vhdx'] = $true
`;

function createSetup(removeSucceeds) {
  return `
$global:HvMockState.RemoveSucceeds = $${removeSucceeds ? 'true' : 'false'}
$global:HvMockState.FailAt = 'processor'
`;
}

const createPayload = {
  op: 'create-vm',
  spec: {
    name: 'New-VM',
    generation: 1,
    cpuCount: 2,
    memoryMB: 1024,
    dynamicMemory: false,
    diskGB: 10,
    storagePath: 'D:\\VMs',
    switchName: '',
    isoPath: '',
    startAfterCreate: false,
  },
};

const skip = hasPowerShell ? false : 'powershell.exe tidak tersedia';

test('ops.ps1: delete-vm membatalkan penghapusan disk bersama sebelum Remove-VM', { skip }, () => {
  const { result, calls } = runOps(sharedSetup, { op: 'delete-vm', vmName: 'VM-Target', deleteVhds: true });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'CONFLICT');
  assert.match(result.error, /masih direferensikan/i);
  assert.deepEqual(calls.RemoveVm, []);
  assert.deepEqual(calls.RemoveItem, []);
  assert.ok(calls.Vms.includes('VM-Target'));
  assert.equal(calls.Files['D:\\VMs\\Shared.vhdx'], true);
});

test('ops.ps1: delete-vm memakai DVD seed untuk membersihkan seed setelah rename', { skip }, () => {
  const setup = `
$global:HvMockState.VmHost.VirtualMachinePath = 'D:\\Hyper-V\\VMs'
$global:HvMockState.VmHost.VirtualHardDiskPath = 'D:\\Hyper-V\\Virtual Hard Disks'
Add-MockVm ([pscustomobject]@{ Name = 'VM-Renamed'; State = 'Off' })
$global:HvMockState.Disks['vm:VM-Renamed'] = @()
$global:HvMockState.DvdDrives['VM-Renamed'] = @('D:\\Hyper-V\\CloudInit\\VM-Old\\seed.iso')
$global:HvMockState.Files['D:\\Hyper-V\\CloudInit\\VM-Old\\seed.iso'] = $true
$global:HvMockState.Files['D:\\Hyper-V\\CloudInit\\VM-Old'] = $true
$global:HvMockState.Files['D:\\Hyper-V\\CloudInit\\VM-Renamed'] = $false
`;
  const { result, calls } = runOps(setup, { op: 'delete-vm', vmName: 'VM-Renamed', deleteVhds: false });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(calls.RemoveItem, [
    'D:\\Hyper-V\\CloudInit\\VM-Old\\seed.iso',
    'D:\\Hyper-V\\CloudInit\\VM-Old',
  ]);
});

test('ops.ps1: delete-vm tanpa deleteVhds tetap menghapus VM walau disk dipakai bersama', { skip }, () => {
  const { result, calls } = runOps(sharedSetup, { op: 'delete-vm', vmName: 'VM-Target', deleteVhds: false });
  assert.equal(result.ok, true);
  assert.deepEqual(calls.RemoveVm, ['VM-Target']);
  assert.deepEqual(calls.RemoveItem, []);
});

test('ops.ps1: delete-vm menolak deleteVhds non-boolean', { skip }, () => {
  const { result, calls } = runOps(sharedSetup, { op: 'delete-vm', vmName: 'VM-Target', deleteVhds: 'false' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_INPUT');
  assert.match(result.error, /boolean/i);
  assert.deepEqual(calls.RemoveVm, []);
  assert.deepEqual(calls.RemoveItem, []);
});

test('ops.ps1: delete-vm menghapus disk yang hanya dipakai VM target', { skip }, () => {
  const { result, calls } = runOps(exclusiveSetup, { op: 'delete-vm', vmName: 'VM-Target', deleteVhds: true });
  assert.equal(result.ok, true);
  assert.equal(result.data.deletedFiles, 1);
  assert.deepEqual(calls.RemoveVm, ['VM-Target']);
  assert.deepEqual(calls.RemoveItem, ['D:\\VMs\\Target.vhdx']);
});

test('ops.ps1: cleanup create-vm mempertahankan VHD jika Remove-VM gagal', { skip }, () => {
  const { result, calls } = runOps(createSetup(false), createPayload);
  assert.equal(result.ok, false);
  assert.match(result.error, /dipertahankan|manual/i);
  assert.deepEqual(calls.RemoveVm, ['New-VM']);
  assert.deepEqual(calls.RemoveItem, []);
  assert.ok(calls.Vms.includes('New-VM'));
});

test('ops.ps1: cleanup create-vm menghapus VHD setelah VM berhasil dihapus', { skip }, () => {
  const { result, calls } = runOps(createSetup(true), createPayload);
  assert.equal(result.ok, false);
  assert.deepEqual(calls.RemoveVm, ['New-VM']);
  assert.deepEqual(calls.RemoveItem, ['D:\\VMs\\New-VM.vhdx']);
  assert.equal(calls.Vms.includes('New-VM'), false);
});

test('ops.ps1: create-vm menolak dynamicMemory non-boolean sebelum New-VM', { skip }, () => {
  const payload = structuredClone(createPayload);
  payload.spec.dynamicMemory = 'false';
  const { result, calls } = runOps(createSetup(true), payload);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_INPUT');
  assert.match(result.error, /boolean/i);
  assert.deepEqual(calls.NewVm, []);
});

test('ops.ps1: create-vm menolak startAfterCreate non-boolean', { skip }, () => {
  const payload = structuredClone(createPayload);
  payload.spec.startAfterCreate = 'true';
  const { result, calls } = runOps('$global:HvMockState.RemoveSucceeds = $true', payload);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_INPUT');
  assert.match(result.error, /boolean/i);
  assert.deepEqual(calls.NewVm, []);
});

test('ops.ps1: create-vm memaksa dynamic memory off lewat Set-VMMemory saat dynamicMemory false', { skip }, () => {
  const { result, calls } = runOps('$global:HvMockState.RemoveSucceeds = $true', createPayload);
  assert.equal(result.ok, true, result.error);
  assert.equal(calls.SetVMMemory.length, 1);
  assert.deepEqual(calls.SetVMMemory[0], {
    VM: 'New-VM',
    DynamicMemoryEnabled: false,
    StartupBytes: 1024 * 1024 * 1024,
    MinimumBytes: null,
    MaximumBytes: null,
  });
});

test('ops.ps1: create-vm mengatur dynamic memory on dengan Min/Max saat dynamicMemory true', { skip }, () => {
  const payload = structuredClone(createPayload);
  payload.spec.dynamicMemory = true;
  payload.spec.memoryMinMB = 512;
  payload.spec.memoryMaxMB = 4096;
  const { result, calls } = runOps('$global:HvMockState.RemoveSucceeds = $true', payload);
  assert.equal(result.ok, true, result.error);
  assert.equal(calls.SetVMMemory.length, 1);
  assert.deepEqual(calls.SetVMMemory[0], {
    VM: 'New-VM',
    DynamicMemoryEnabled: true,
    StartupBytes: 1024 * 1024 * 1024,
    MinimumBytes: 512 * 1024 * 1024,
    MaximumBytes: 4096 * 1024 * 1024,
  });
});

test('ops.ps1: delete-vm mendeteksi disk yang dipakai snapshot VM lain', { skip }, () => {
  const setup = `
$global:HvMockState.RemoveSucceeds = $true
Add-MockVm ([pscustomobject]@{ Name = 'VM-Target'; State = 'Off' })
Add-MockVm ([pscustomobject]@{ Name = 'VM-Other'; State = 'Off' })
$global:HvMockState.Disks['vm:VM-Target'] = @('D:\\VMs\\Target.vhdx')
$global:HvMockState.Disks['vm:VM-Other'] = @('D:\\VMs\\Other.vhdx')
$global:HvMockState.Snapshots['VM-Other'] = @([pscustomobject]@{ Id = 'snap-1'; Name = 'Checkpoint lain' })
$global:HvMockState.Disks['snap:snap-1'] = @('d:\\vms\\target.vhdx')
$global:HvMockState.Files['D:\\VMs\\Target.vhdx'] = $true
$global:HvMockState.Files['D:\\VMs\\Other.vhdx'] = $true
`;
  const { result, calls } = runOps(setup, { op: 'delete-vm', vmName: 'VM-Target', deleteVhds: true });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'CONFLICT');
  assert.deepEqual(calls.RemoveVm, []);
  assert.deepEqual(calls.RemoveItem, []);
});

test('ops.ps1: delete-vm membatalkan operasi bila enumerasi disk VM lain gagal', { skip }, () => {
  const setup = `
$global:HvMockState.RemoveSucceeds = $true
$global:HvMockState.FailDiskVm = 'VM-Other'
Add-MockVm ([pscustomobject]@{ Name = 'VM-Target'; State = 'Off' })
Add-MockVm ([pscustomobject]@{ Name = 'VM-Other'; State = 'Off' })
$global:HvMockState.Disks['vm:VM-Target'] = @('D:\\VMs\\Target.vhdx')
$global:HvMockState.Disks['vm:VM-Other'] = @('D:\\VMs\\Other.vhdx')
$global:HvMockState.Files['D:\\VMs\\Target.vhdx'] = $true
`;
  const { result, calls } = runOps(setup, { op: 'delete-vm', vmName: 'VM-Target', deleteVhds: true });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'CONFLICT');
  assert.deepEqual(calls.RemoveVm, []);
  assert.deepEqual(calls.RemoveItem, []);
});

test('ops.ps1: cleanup create-vm mempertahankan VHD bila asal file tidak pasti', { skip }, () => {
  const setup = `
$global:HvMockState.RemoveSucceeds = $true
$global:HvMockState.FailAt = 'newvm'
`;
  const { result, calls } = runOps(setup, createPayload);
  assert.equal(result.ok, false);
  assert.match(result.error, /dipertahankan|manual/i);
  assert.deepEqual(calls.RemoveItem, []);
  assert.deepEqual(calls.Vms, []);
});

const wildcardSwitchSetup = `
Add-MockSwitch ([pscustomobject]@{ Name = 'A1'; SwitchType = 'Internal'; Notes = 'other'; NetAdapterName = ''; NetAdapterInterfaceDescription = ''; AllowManagementOS = $true })
Add-MockSwitch ([pscustomobject]@{ Name = 'A[1]'; SwitchType = 'Internal'; Notes = 'target'; NetAdapterName = ''; NetAdapterInterfaceDescription = ''; AllowManagementOS = $true })
`;

const wildcardAdapterSetup = `
Add-MockNetAdapter ([pscustomobject]@{ Name = 'Ethernet1'; InterfaceDescription = 'desc-1' })
Add-MockNetAdapter ([pscustomobject]@{ Name = 'Ethernet[1]'; InterfaceDescription = 'desc-literal' })
`;

test('TARGET-03: Set-VMSwitch memakai objek switch literal, bukan wildcard', { skip }, () => {
  const { result, calls } = runOps(wildcardSwitchSetup, {
    op: 'switch-update',
    name: 'A[1]',
    config: { notes: 'literal-only' },
  });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(calls.SetVmSwitch, ['A[1]']);
  const literal = calls.Switches.find((s) => s.Name === 'A[1]');
  const wildcardMatch = calls.Switches.find((s) => s.Name === 'A1');
  assert.equal(literal.Notes, 'literal-only');
  assert.equal(wildcardMatch.Notes, 'other');
});

test('TARGET-03: Rename-VMSwitch hanya mengganti nama switch literal', { skip }, () => {
  const { result, calls } = runOps(wildcardSwitchSetup, {
    op: 'switch-update',
    name: 'A[1]',
    config: { renameTo: 'B[1]' },
  });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(calls.RenameVmSwitch, ['B[1]']);
  assert.deepEqual(
    calls.Switches.map((s) => s.Name).sort(),
    ['A1', 'B[1]'],
  );
});

test('TARGET-03: preflight adapter dan Remove-VMSwitch memakai nama literal', { skip }, () => {
  const setup = `${wildcardSwitchSetup}
Add-MockVmAdapter ([pscustomobject]@{ VMName = 'VM-Other'; Name = 'Network Adapter'; SwitchName = 'A1' })
`;
  const { result, calls } = runOps(setup, { op: 'switch-delete', name: 'A[1]' });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(calls.RemoveVmSwitch, ['A[1]']);
  assert.deepEqual(calls.Switches.map((s) => s.Name), ['A1']);
});

test('TARGET-03: switch-create memilih adapter fisik literal dari nama wildcard', { skip }, () => {
  const { result, calls } = runOps(wildcardAdapterSetup, {
    op: 'switch-create',
    name: 'New-External',
    switchType: 'External',
    netAdapterName: 'Ethernet[1]',
    allowManagementOS: false,
  });
  assert.equal(result.ok, true, result.error);
  assert.equal(calls.NewVmSwitch.length, 1);
  assert.equal(calls.NewVmSwitch[0].Name, 'New-External');
  assert.equal(calls.NewVmSwitch[0].NetAdapterName, 'Ethernet[1]');
  const created = calls.Switches.find((s) => s.Name === 'New-External');
  assert.equal(created.NetAdapterInterfaceDescription, 'desc-literal');
});

test('TARGET-03: switch-update memilih adapter fisik literal dari nama wildcard', { skip }, () => {
  const setup = `${wildcardAdapterSetup}
Add-MockSwitch ([pscustomobject]@{ Name = 'SW-External'; SwitchType = 'External'; Notes = ''; NetAdapterName = 'Ethernet1'; NetAdapterInterfaceDescription = 'desc-1'; AllowManagementOS = $true })
`;
  const { result, calls } = runOps(setup, {
    op: 'switch-update',
    name: 'SW-External',
    config: { netAdapterName: 'Ethernet[1]' },
  });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(calls.SetVmSwitch, ['SW-External']);
  const updated = calls.Switches.find((s) => s.Name === 'SW-External');
  assert.equal(updated.NetAdapterName, 'Ethernet[1]');
});

test('ops.ps1: storage-settings-get menurunkan root dari dua path Hyper-V', { skip }, () => {
  const setup = `
$global:HvMockState.VmHost.VirtualMachinePath = 'D:\\Hyper-V\\VMs'
$global:HvMockState.VmHost.VirtualHardDiskPath = 'D:\\Hyper-V\\Virtual Hard Disks'
`;
  const { result } = runOps(setup, { op: 'storage-settings-get' });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.data.rootPath, 'D:\\Hyper-V');
  assert.equal(result.data.isManagedRoot, true);
  assert.equal(result.data.virtualMachinePath, 'D:\\Hyper-V\\VMs');
  assert.equal(result.data.virtualHardDiskPath, 'D:\\Hyper-V\\Virtual Hard Disks');
  assert.equal(result.data.volume.name, 'D:');
  assert.equal(result.data.volume.total, 500 * 1024 ** 3);
});

test('ops.ps1: storage-settings-get menandai path terpisah sebagai unmanaged', { skip }, () => {
  const setup = `
$global:HvMockState.VmHost.VirtualMachinePath = 'C:\\ProgramData\\Microsoft\\Windows\\Hyper-V'
$global:HvMockState.VmHost.VirtualHardDiskPath = 'D:\\Virtual Hard Disks'
`;
  const { result } = runOps(setup, { op: 'storage-settings-get' });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.data.rootPath, '');
  assert.equal(result.data.isManagedRoot, false);
});

test('ops.ps1: storage-settings-set membuat subfolder dan mengubah default Hyper-V', { skip }, () => {
  const setup = `
$global:HvMockState.VmHost.VirtualMachinePath = 'C:\\OldVMs'
$global:HvMockState.VmHost.VirtualHardDiskPath = 'C:\\OldVHDs'
$global:HvMockState.Files['D:\\Hyper-V'] = $false
$global:HvMockState.Files['D:\\Hyper-V\\VMs'] = $false
$global:HvMockState.Files['D:\\Hyper-V\\Virtual Hard Disks'] = $false
$global:HvMockState.Files['D:\\Hyper-V\\Images'] = $false
`;
  const { result, calls } = runOps(setup, {
    op: 'storage-settings-set',
    rootPath: 'D:\\Hyper-V',
  });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.data.settings.rootPath, 'D:\\Hyper-V');
  assert.equal(result.data.settings.virtualMachinePath, 'D:\\Hyper-V\\VMs');
  assert.equal(result.data.settings.virtualHardDiskPath, 'D:\\Hyper-V\\Virtual Hard Disks');
  assert.equal(result.data.settings.imagePath, 'D:\\Hyper-V\\Images');
  assert.deepEqual(calls.NewItem, [
    'D:\\Hyper-V',
    'D:\\Hyper-V\\VMs',
    'D:\\Hyper-V\\Virtual Hard Disks',
    'D:\\Hyper-V\\Images',
  ]);
  assert.deepEqual(calls.SetVmHost, [
    {
      VirtualMachinePath: 'D:\\Hyper-V\\VMs',
      VirtualHardDiskPath: 'D:\\Hyper-V\\Virtual Hard Disks',
    },
  ]);
});

test('ops.ps1: storage-settings-set menolak path jaringan sebelum mengubah host', { skip }, () => {
  const { result, calls } = runOps('', {
    op: 'storage-settings-set',
    rootPath: '\\\\nas\\share\\Hyper-V',
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_INPUT');
  assert.match(result.error, /path jaringan|lokal/i);
  assert.deepEqual(calls.SetVmHost, []);
  assert.deepEqual(calls.NewItem, []);
});

const networkSwitchSetup = `
Add-MockSwitch ([pscustomobject]@{ Name = 'SW-A'; SwitchType = 'Internal'; Notes = ''; NetAdapterName = ''; NetAdapterInterfaceDescription = ''; AllowManagementOS = $true })
Add-MockSwitch ([pscustomobject]@{ Name = 'SW-B'; SwitchType = 'Internal'; Notes = ''; NetAdapterName = ''; NetAdapterInterfaceDescription = ''; AllowManagementOS = $true })
`;

function createPayloadWithAdapters(adapters) {
  const payload = JSON.parse(JSON.stringify(createPayload));
  delete payload.spec.switchName;
  payload.spec.networkAdapters = adapters;
  return payload;
}

function vmWithNetworkSetup(state = 'Off') {
  return `${networkSwitchSetup}
Add-MockVm ([pscustomobject]@{ Name = 'Net-VM'; State = '${state}' })
Add-MockVmAdapter ([pscustomobject]@{ VMName = 'Net-VM'; Name = 'Network Adapter'; SwitchName = 'SW-A' })
`;
}

test('ops.ps1: create-vm menghubungkan dua adapter ke dua virtual switch', { skip }, () => {
  const { result, calls } = runOps(
    networkSwitchSetup,
    createPayloadWithAdapters([{ switchName: 'SW-A' }, { switchName: 'SW-B' }]),
  );
  assert.equal(result.ok, true, result.error);
  assert.equal(calls.AddVmNetworkAdapter.length, 1);
  assert.equal(calls.AddVmNetworkAdapter[0].Name, 'Network Adapter 2');
  assert.deepEqual(
    calls.VmAdapters.map((a) => [a.VMName, a.Name, a.SwitchName]),
    [
      ['New-VM', 'Network Adapter', 'SW-A'],
      ['New-VM', 'Network Adapter 2', 'SW-B'],
    ],
  );
  assert.deepEqual(calls.ConnectVmAdapter, [
    'New-VM:Network Adapter->SW-A',
    'New-VM:Network Adapter 2->SW-B',
  ]);
});

test('ops.ps1: create-vm menolak virtual switch tidak dikenal sebelum New-VM', { skip }, () => {
  const { result, calls } = runOps(
    networkSwitchSetup,
    createPayloadWithAdapters([{ switchName: 'SW-A' }, { switchName: 'SW-Missing' }]),
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, 'NOT_FOUND');
  assert.match(result.error, /SW-Missing/);
  assert.deepEqual(calls.NewVm, []);
  assert.deepEqual(calls.VmAdapters, []);
});

test('ops.ps1: create-vm menolak lebih dari 8 adapter jaringan', { skip }, () => {
  const adapters = Array.from({ length: 9 }, () => ({ switchName: 'SW-A' }));
  const { result, calls } = runOps(networkSwitchSetup, createPayloadWithAdapters(adapters));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_INPUT');
  assert.match(result.error, /1 dan 8/);
  assert.deepEqual(calls.NewVm, []);
});

test('ops.ps1: config-vm menambah adapter baru dan memindah switch saat VM Off', { skip }, () => {
  const { result, calls } = runOps(vmWithNetworkSetup('Off'), {
    op: 'config-vm',
    vmName: 'Net-VM',
    config: {
      networkAdapters: [
        { name: 'Network Adapter', switchName: 'SW-B' },
        { switchName: 'SW-A' },
      ],
    },
  });
  assert.equal(result.ok, true, result.error);
  assert.equal(calls.AddVmNetworkAdapter.length, 1);
  assert.equal(calls.AddVmNetworkAdapter[0].Name, 'Network Adapter 2');
  assert.deepEqual(
    calls.VmAdapters.map((a) => [a.Name, a.SwitchName]),
    [
      ['Network Adapter', 'SW-B'],
      ['Network Adapter 2', 'SW-A'],
    ],
  );
  assert.deepEqual(calls.ConnectVmAdapter, [
    'Net-VM:Network Adapter->SW-B',
    'Net-VM:Network Adapter 2->SW-A',
  ]);
});

test('ops.ps1: config-vm menolak tambah adapter saat VM Running', { skip }, () => {
  const { result, calls } = runOps(vmWithNetworkSetup('Running'), {
    op: 'config-vm',
    vmName: 'Net-VM',
    config: {
      networkAdapters: [
        { name: 'Network Adapter', switchName: 'SW-A' },
        { switchName: 'SW-B' },
      ],
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'CONFLICT');
  assert.match(result.error, /Off/);
  assert.deepEqual(calls.AddVmNetworkAdapter, []);
  assert.deepEqual(calls.VmAdapters.map((a) => a.SwitchName), ['SW-A']);
});

test('ops.ps1: config-vm memindah switch adapter existing saat VM Running', { skip }, () => {
  const { result, calls } = runOps(vmWithNetworkSetup('Running'), {
    op: 'config-vm',
    vmName: 'Net-VM',
    config: {
      networkAdapters: [{ name: 'Network Adapter', switchName: 'SW-B' }],
    },
  });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(calls.AddVmNetworkAdapter, []);
  assert.deepEqual(calls.RemoveVmNetworkAdapter, []);
  assert.deepEqual(calls.VmAdapters.map((a) => a.SwitchName), ['SW-B']);
});

test('ops.ps1: config-vm menghapus adapter yang tidak ada di daftar saat VM Off', { skip }, () => {
  const setup = `${vmWithNetworkSetup('Off')}
Add-MockVmAdapter ([pscustomobject]@{ VMName = 'Net-VM'; Name = 'Network Adapter 2'; SwitchName = 'SW-B' })
`;
  const { result, calls } = runOps(setup, {
    op: 'config-vm',
    vmName: 'Net-VM',
    config: {
      networkAdapters: [{ name: 'Network Adapter', switchName: 'SW-A' }],
    },
  });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(calls.RemoveVmNetworkAdapter, ['Net-VM:Network Adapter 2']);
  assert.deepEqual(calls.VmAdapters.map((a) => a.Name), ['Network Adapter']);
});

test('ops.ps1: config-vm menolak adapter tidak dikenal, duplikat, dan kombinasi field lama', { skip }, () => {
  const unknown = runOps(vmWithNetworkSetup('Off'), {
    op: 'config-vm',
    vmName: 'Net-VM',
    config: { networkAdapters: [{ name: 'Missing', switchName: 'SW-A' }] },
  });
  assert.equal(unknown.result.ok, false);
  assert.equal(unknown.result.code, 'NOT_FOUND');
  assert.deepEqual(unknown.calls.AddVmNetworkAdapter, []);

  const duplicate = runOps(vmWithNetworkSetup('Off'), {
    op: 'config-vm',
    vmName: 'Net-VM',
    config: {
      networkAdapters: [
        { name: 'Network Adapter', switchName: 'SW-A' },
        { name: 'network adapter', switchName: 'SW-B' },
      ],
    },
  });
  assert.equal(duplicate.result.ok, false);
  assert.equal(duplicate.result.code, 'INVALID_INPUT');
  assert.match(duplicate.result.error, /duplikat/i);

  const mixed = runOps(vmWithNetworkSetup('Off'), {
    op: 'config-vm',
    vmName: 'Net-VM',
    config: {
      adapterName: 'Network Adapter',
      switchName: 'SW-B',
      networkAdapters: [{ name: 'Network Adapter', switchName: 'SW-B' }],
    },
  });
  assert.equal(mixed.result.ok, false);
  assert.equal(mixed.result.code, 'INVALID_INPUT');
  assert.match(mixed.result.error, /tidak dapat digabung/i);
});
const hostNetworkSetup = `
Add-MockSwitch ([pscustomobject]@{ Name = 'Lab-Net'; SwitchType = 'Internal'; Notes = ''; NetAdapterName = ''; NetAdapterInterfaceDescription = ''; AllowManagementOS = $true })
Add-MockSwitch ([pscustomobject]@{ Name = 'External-LAN'; SwitchType = 'External'; Notes = ''; NetAdapterName = 'Ethernet0'; NetAdapterInterfaceDescription = 'NIC'; AllowManagementOS = $true })
Add-MockSwitch ([pscustomobject]@{ Name = 'Default Switch'; SwitchType = 'Internal'; Notes = ''; NetAdapterName = ''; NetAdapterInterfaceDescription = ''; AllowManagementOS = $true })
Add-MockNetAdapter ([pscustomobject]@{ Name = 'vEthernet (Lab-Net)'; ifIndex = 12; MacAddress = '00-15-5D-00-00-12'; Status = 'Up'; InterfaceDescription = 'Hyper-V Virtual Ethernet Adapter' })
Add-MockNetAdapter ([pscustomobject]@{ Name = 'vEthernet (Default Switch)'; ifIndex = 13; MacAddress = '00-15-5D-00-00-13'; Status = 'Up'; InterfaceDescription = 'Hyper-V Virtual Ethernet Adapter' })
Add-MockMgmtAdapter ([pscustomobject]@{ VMName = ''; Name = 'Lab-Net'; SwitchName = 'Lab-Net'; MacAddress = '00155D000012' })
`;

test('ops.ps1: switch-host-network mengganti IP adapter host (APIPA) dan membuat aturan firewall DHCP', { skip }, () => {
  const setup = `${hostNetworkSetup}
Add-MockIpAddress 12 '169.254.10.20' 16
Add-MockIpAddress 12 '10.1.1.5' 24
`;
  const { result, calls } = runOps(setup, {
    op: 'switch-host-network',
    name: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcpEnabled: true,
  });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.data.switchName, 'Lab-Net');
  assert.equal(result.data.adapterName, 'vEthernet (Lab-Net)');
  assert.equal(result.data.ipAddress, '192.168.50.1');
  assert.equal(result.data.prefixLength, 24);
  assert.equal(result.data.changed, true);
  assert.deepEqual(calls.SetNetIPInterface, [{ InterfaceIndex: 12, Dhcp: 'Disabled' }]);
  assert.deepEqual(calls.RemoveNetIPAddress, ['12:169.254.10.20/16', '12:10.1.1.5/24']);
  assert.deepEqual(calls.NewNetIPAddress, ['12:192.168.50.1/24']);
  assert.deepEqual(calls.NewFirewallRule, ['HyperV Web Manager DHCP']);
  assert.deepEqual(calls.NewVmSwitch, []);
  assert.deepEqual(calls.Switches.map((s) => s.Name).sort(), ['Default Switch', 'External-LAN', 'Lab-Net']);
});

test('ops.ps1: switch-host-network idempoten dan tidak menggandakan aturan firewall', { skip }, () => {
  const setup = `${hostNetworkSetup}
Add-MockIpAddress 12 '192.168.50.1' 24
$global:HvMockState.FirewallRules = @([pscustomobject]@{ DisplayName = 'HyperV Web Manager DHCP'; LocalPort = '67' })
`;
  const { result, calls } = runOps(setup, {
    op: 'switch-host-network',
    name: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcpEnabled: true,
  });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.data.changed, false);
  assert.deepEqual(calls.SetNetIPInterface, []);
  assert.deepEqual(calls.RemoveNetIPAddress, []);
  assert.deepEqual(calls.NewNetIPAddress, []);
  assert.deepEqual(calls.NewFirewallRule, []);
});

test('ops.ps1: switch-host-network menolak switch bukan Internal, switch reserved, dan input tidak valid', { skip }, () => {
  const external = runOps(hostNetworkSetup, {
    op: 'switch-host-network',
    name: 'External-LAN',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcpEnabled: false,
  });
  assert.equal(external.result.ok, false);
  assert.equal(external.result.code, 'INVALID_INPUT');
  assert.match(external.result.error, /hanya tersedia untuk switch Internal/i);
  assert.deepEqual(external.calls.NewNetIPAddress, []);

  const reserved = runOps(hostNetworkSetup, {
    op: 'switch-host-network',
    name: 'Default Switch',
    ipAddress: '172.26.32.9',
    prefixLength: 20,
    dhcpEnabled: false,
  });
  assert.equal(reserved.result.ok, false);
  assert.equal(reserved.result.code, 'CONFLICT');
  assert.match(reserved.result.error, /dikelola oleh Windows/i);

  const missingIp = runOps(hostNetworkSetup, {
    op: 'switch-host-network',
    name: 'Lab-Net',
    prefixLength: 24,
    dhcpEnabled: false,
  });
  assert.equal(missingIp.result.ok, false);
  assert.equal(missingIp.result.code, 'INVALID_INPUT');
  assert.match(missingIp.result.error, /IP host wajib/i);

  const badPrefix = runOps(hostNetworkSetup, {
    op: 'switch-host-network',
    name: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 31,
    dhcpEnabled: false,
  });
  assert.equal(badPrefix.result.ok, false);
  assert.equal(badPrefix.result.code, 'INVALID_INPUT');
  assert.match(badPrefix.result.error, /Prefix length/i);

  const badBool = runOps(hostNetworkSetup, {
    op: 'switch-host-network',
    name: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcpEnabled: 'yes',
  });
  assert.equal(badBool.result.ok, false);
  assert.equal(badBool.result.code, 'INVALID_INPUT');

  const unknownField = runOps(hostNetworkSetup, {
    op: 'switch-host-network',
    name: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcpEnabled: false,
    extra: 1,
  });
  assert.equal(unknownField.result.ok, false);
  assert.equal(unknownField.result.code, 'INVALID_INPUT');

  const unknownSwitch = runOps(hostNetworkSetup, {
    op: 'switch-host-network',
    name: 'Missing-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcpEnabled: false,
  });
  assert.equal(unknownSwitch.result.ok, false);
  assert.equal(unknownSwitch.result.code, 'NOT_FOUND');
});

test('ops.ps1: switch-create mendukung hostNetwork Internal dan rollback bila konfigurasi adapter gagal', { skip }, () => {
  const setup = `
Add-MockNetAdapter ([pscustomobject]@{ Name = 'vEthernet (New-Net)'; ifIndex = 20; MacAddress = '00-15-5D-00-00-20'; Status = 'Up'; InterfaceDescription = 'Hyper-V Virtual Ethernet Adapter' })
`;
  const created = runOps(setup, {
    op: 'switch-create',
    name: 'New-Net',
    switchType: 'Internal',
    hostNetwork: { ipAddress: '192.168.50.1', prefixLength: 24, dhcpEnabled: true },
  });
  assert.equal(created.result.ok, true, created.result.error);
  assert.equal(created.result.data.switchName, 'New-Net');
  assert.deepEqual(created.calls.NewVmSwitch.map((s) => s.Name), ['New-Net']);
  assert.deepEqual(created.calls.NewNetIPAddress, ['20:192.168.50.1/24']);
  assert.deepEqual(created.calls.NewFirewallRule, ['HyperV Web Manager DHCP']);
  assert.deepEqual(created.calls.RemoveVmSwitch, []);

  const rollback = runOps('', {
    op: 'switch-create',
    name: 'Rollback-Net',
    switchType: 'Internal',
    hostNetwork: { ipAddress: '192.168.60.1', prefixLength: 24, dhcpEnabled: false },
  });
  assert.equal(rollback.result.ok, false);
  assert.equal(rollback.result.code, 'NOT_FOUND');
  assert.equal(rollback.calls.NewVmSwitch.length, 1);
  assert.deepEqual(rollback.calls.NewVmSwitch.map((s) => s.Name), ['Rollback-Net']);
  assert.deepEqual(rollback.calls.RemoveVmSwitch, ['Rollback-Net']);
  assert.deepEqual(rollback.calls.Switches, []);
  assert.deepEqual(rollback.calls.NewNetIPAddress, []);

  const externalHostNetwork = runOps(hostNetworkSetup, {
    op: 'switch-create',
    name: 'New-Ext',
    switchType: 'External',
    netAdapterName: 'vEthernet (Lab-Net)',
    hostNetwork: { ipAddress: '192.168.70.1', prefixLength: 24, dhcpEnabled: false },
  });
  assert.equal(externalHostNetwork.result.ok, false);
  assert.equal(externalHostNetwork.result.code, 'INVALID_INPUT');
  assert.deepEqual(externalHostNetwork.calls.NewVmSwitch, []);
});

test('ops.ps1: kegagalan akses saat mengatur jaringan host dipetakan ke PERMISSION dan IP lama dipulihkan', { skip }, () => {
  const setup = `${hostNetworkSetup}
Add-MockIpAddress 12 '169.254.10.20' 16
$global:HvMockState.FailAt = 'setipinterface'
`;
  const { result, calls } = runOps(setup, {
    op: 'switch-host-network',
    name: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcpEnabled: false,
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'PERMISSION');
  assert.match(result.error, /Administrator/i);
  // IP lama dihapus lalu dipulihkan saat rollback.
  assert.deepEqual(calls.RemoveNetIPAddress, ['12:169.254.10.20/16']);
  assert.deepEqual(calls.NewNetIPAddress, ['12:169.254.10.20/16']);
});

test('ops.ps1: switch-update masih menolak field hostNetwork', { skip }, () => {
  const { result } = runOps(hostNetworkSetup, {
    op: 'switch-update',
    name: 'Lab-Net',
    config: { hostNetwork: { ipAddress: '192.168.50.1', prefixLength: 24 } },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_INPUT');
  assert.match(result.error, /tidak dikenal/i);
});

test('ops.ps1: switch-host-network membuat aturan NAT + firewall DNS dan idempoten', { skip }, () => {
  const ruleName = natRuleNameFor('Lab-Net');
  const setup = `${hostNetworkSetup}
Add-MockIpAddress 12 '192.168.50.1' 24
`;
  const created = runOps(setup, {
    op: 'switch-host-network',
    name: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcpEnabled: true,
    natEnabled: true,
    natRuleName: ruleName,
    dnsForwarderEnabled: true,
  });
  assert.equal(created.result.ok, true, created.result.error);
  assert.equal(created.result.data.nat.enabled, true);
  assert.equal(created.result.data.nat.ruleName, ruleName);
  assert.equal(created.result.data.nat.network, '192.168.50.0/24');
  assert.equal(created.result.data.nat.changed, true);
  assert.deepEqual(created.calls.NewNat, [`${ruleName}:192.168.50.0/24`]);
  assert.deepEqual(created.calls.NewFirewallRule, [
    'HyperV Web Manager DHCP',
    'HyperV Web Manager DNS',
  ]);
  assert.equal(created.calls.NetNat.length, 1);
  assert.equal(created.calls.NetNat[0].Prefix, '192.168.50.0/24');

  const again = runOps(
    `${hostNetworkSetup}
Add-MockIpAddress 12 '192.168.50.1' 24
$global:HvMockState.NetNat = @([pscustomobject]@{ Name = '${ruleName}'; Active = $true; InternalIPInterfaceAddressPrefix = '192.168.50.0/24' })
$global:HvMockState.FirewallRules = @(
  [pscustomobject]@{ DisplayName = 'HyperV Web Manager DHCP'; LocalPort = '67' },
  [pscustomobject]@{ DisplayName = 'HyperV Web Manager DNS'; LocalPort = '53' }
)
`,
    {
      op: 'switch-host-network',
      name: 'Lab-Net',
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      dhcpEnabled: true,
      natEnabled: true,
      natRuleName: ruleName,
      dnsForwarderEnabled: true,
    },
  );
  assert.equal(again.result.ok, true, again.result.error);
  assert.equal(again.result.data.nat.changed, false);
  assert.deepEqual(again.calls.NewNat, []);
  assert.deepEqual(again.calls.RemoveNat, []);
  assert.deepEqual(again.calls.NewFirewallRule, []);

  // DNS forwarder dimatikan: NAT tetap ada, firewall DNS tidak dibuat.
  const noDns = runOps(setup, {
    op: 'switch-host-network',
    name: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcpEnabled: false,
    natEnabled: true,
    natRuleName: ruleName,
    dnsForwarderEnabled: false,
  });
  assert.equal(noDns.result.ok, true, noDns.result.error);
  assert.deepEqual(noDns.calls.NewNat, [`${ruleName}:192.168.50.0/24`]);
  assert.deepEqual(noDns.calls.NewFirewallRule, []);
});

test('ops.ps1: Set-HostSwitchNat mengganti prefix, mendeteksi overlap, dan hanya menghapus rule miliknya', { skip }, () => {
  const ruleName = natRuleNameFor('Lab-Net');
  const other = 'HVWM-aaaaaaaaaaaa';
  const setup = `${hostNetworkSetup}
Add-MockIpAddress 12 '192.168.50.1' 24
$global:HvMockState.NetNat = @(
  [pscustomobject]@{ Name = '${ruleName}'; Active = $true; InternalIPInterfaceAddressPrefix = '192.168.50.0/24' },
  [pscustomobject]@{ Name = '${other}'; Active = $true; InternalIPInterfaceAddressPrefix = '10.50.0.0/16' }
)
`;
  const replaced = runOps(setup, {
    op: 'switch-host-network',
    name: 'Lab-Net',
    ipAddress: '192.168.51.1',
    prefixLength: 24,
    dhcpEnabled: false,
    natEnabled: true,
    natRuleName: ruleName,
    dnsForwarderEnabled: false,
  });
  assert.equal(replaced.result.ok, true, replaced.result.error);
  assert.deepEqual(replaced.calls.RemoveNat, [ruleName]);
  assert.deepEqual(replaced.calls.NewNat, [`${ruleName}:192.168.51.0/24`]);
  assert.equal(replaced.calls.NetNat.length, 2);

  const conflictSetup = `${hostNetworkSetup}
Add-MockIpAddress 12 '169.254.10.20' 16
$global:HvMockState.NetNat = @([pscustomobject]@{ Name = '${other}'; Active = $true; InternalIPInterfaceAddressPrefix = '192.168.50.0/24' })
`;
  const conflict = runOps(conflictSetup, {
    op: 'switch-host-network',
    name: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcpEnabled: false,
    natEnabled: true,
    natRuleName: ruleName,
    dnsForwarderEnabled: false,
  });
  assert.equal(conflict.result.ok, false);
  assert.equal(conflict.result.code, 'CONFLICT');
  assert.match(conflict.result.error, /sudah dipakai oleh aturan NetNat/i);
  // IP baru dan NetNat baru di-rollback.
  assert.deepEqual(conflict.calls.NewNetIPAddress, [
    '12:192.168.50.1/24',
    '12:169.254.10.20/16',
  ]);
  assert.deepEqual(conflict.calls.NewNat, []);
  assert.equal(conflict.calls.NetNat.length, 1);
  assert.equal(conflict.calls.NetNat[0].Name, other);

  const removeSetup = `${hostNetworkSetup}
Add-MockIpAddress 12 '192.168.50.1' 24
$global:HvMockState.NetNat = @(
  [pscustomobject]@{ Name = '${ruleName}'; Active = $true; InternalIPInterfaceAddressPrefix = '192.168.50.0/24' },
  [pscustomobject]@{ Name = '${other}'; Active = $true; InternalIPInterfaceAddressPrefix = '10.50.0.0/16' }
)
`;
  const removed = runOps(removeSetup, {
    op: 'switch-host-network',
    name: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcpEnabled: false,
    natEnabled: false,
    natRuleName: ruleName,
    dnsForwarderEnabled: false,
  });
  assert.equal(removed.result.ok, true, removed.result.error);
  assert.equal(removed.result.data.nat.enabled, false);
  assert.equal(removed.result.data.nat.removed, true);
  assert.deepEqual(removed.calls.RemoveNat, [ruleName]);
  assert.deepEqual(removed.calls.NetNat.map((rule) => rule.Name), [other]);

  const missing = runOps(hostNetworkSetup, {
    op: 'switch-host-network',
    name: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcpEnabled: false,
    natEnabled: false,
    natRuleName: ruleName,
  });
  assert.equal(missing.result.ok, true, missing.result.error);
  assert.equal(missing.result.data.nat.removed, false);
  assert.deepEqual(missing.calls.RemoveNat, []);
});

test('ops.ps1: kegagalan NAT/IP berasal dari permission dipetakan ke PERMISSION dan di-rollback', { skip }, () => {
  const ruleName = natRuleNameFor('Lab-Net');
  const setup = `${hostNetworkSetup}
Add-MockIpAddress 12 '169.254.10.20' 16
$global:HvMockState.FailAt = 'newnat'
`;
  const natFailure = runOps(setup, {
    op: 'switch-host-network',
    name: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcpEnabled: false,
    natEnabled: true,
    natRuleName: ruleName,
    dnsForwarderEnabled: true,
  });
  assert.equal(natFailure.result.ok, false);
  assert.equal(natFailure.result.code, 'PERMISSION');
  assert.match(natFailure.result.error, /Administrator/i);
  assert.deepEqual(natFailure.calls.NewNetIPAddress, [
    '12:192.168.50.1/24',
    '12:169.254.10.20/16',
  ]);
  assert.equal(natFailure.calls.NetNat.length, 0);

  const dnsFirewallFailure = runOps(
    `${hostNetworkSetup}
Add-MockIpAddress 12 '192.168.50.1' 24
$global:HvMockState.FailAt = 'dnsfirewall'
`,
    {
      op: 'switch-host-network',
      name: 'Lab-Net',
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      dhcpEnabled: false,
      natEnabled: true,
      natRuleName: ruleName,
      dnsForwarderEnabled: true,
    },
  );
  assert.equal(dnsFirewallFailure.result.ok, false);
  assert.equal(dnsFirewallFailure.result.code, 'PERMISSION');
  assert.equal(dnsFirewallFailure.calls.NetNat.length, 0);
});

test('ops.ps1: switch-nat-remove idempotent dan menolak nama rule tidak valid', { skip }, () => {
  const ruleName = natRuleNameFor('Lab-Net');
  const setup = `
$global:HvMockState.NetNat = @(
  [pscustomobject]@{ Name = '${ruleName}'; Active = $true; InternalIPInterfaceAddressPrefix = '192.168.50.0/24' },
  [pscustomobject]@{ Name = 'HVWM-bbbbbbbbbbbb'; Active = $true; InternalIPInterfaceAddressPrefix = '10.60.0.0/16' }
)
`;
  const first = runOps(setup, { op: 'switch-nat-remove', natRuleName: ruleName });
  assert.equal(first.result.ok, true, first.result.error);
  assert.equal(first.result.data.removed, true);
  assert.equal(first.result.data.ruleName, ruleName);
  assert.deepEqual(first.calls.RemoveNat, [ruleName]);
  assert.deepEqual(first.calls.NetNat.map((rule) => rule.Name), ['HVWM-bbbbbbbbbbbb']);

  const second = runOps(setup, { op: 'switch-nat-remove', natRuleName: 'HVWM-cccccccccccc' });
  assert.equal(second.result.ok, true, second.result.error);
  assert.equal(second.result.data.removed, false);
  assert.deepEqual(second.calls.RemoveNat, []);
  assert.equal(second.calls.NetNat.length, 2);

  const invalid = runOps('', { op: 'switch-nat-remove', natRuleName: 'not-a-rule' });
  assert.equal(invalid.result.ok, false);
  assert.equal(invalid.result.code, 'INVALID_INPUT');

  const missing = runOps('', { op: 'switch-nat-remove' });
  assert.equal(missing.result.ok, false);
  assert.equal(missing.result.code, 'INVALID_INPUT');
});

test('ops.ps1: switch-create dengan NAT membersihkan switch dan NetNat bila gagal', { skip }, () => {
  const ruleName = natRuleNameFor('New-Net');
  const setup = `
Add-MockNetAdapter ([pscustomobject]@{ Name = 'vEthernet (New-Net)'; ifIndex = 20; MacAddress = '00-15-5D-00-00-20'; Status = 'Up'; InterfaceDescription = 'Hyper-V Virtual Ethernet Adapter' })
`;
  const created = runOps(setup, {
    op: 'switch-create',
    name: 'New-Net',
    switchType: 'Internal',
    hostNetwork: {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      dhcpEnabled: true,
      natEnabled: true,
      natRuleName: ruleName,
      dnsForwarderEnabled: true,
    },
  });
  assert.equal(created.result.ok, true, created.result.error);
  assert.deepEqual(created.calls.NewNat, [`${ruleName}:192.168.50.0/24`]);
  assert.deepEqual(created.calls.NewFirewallRule, [
    'HyperV Web Manager DHCP',
    'HyperV Web Manager DNS',
  ]);

  const rollback = runOps(
    `${setup}
$global:HvMockState.FailAt = 'dnsfirewall'
`,
    {
      op: 'switch-create',
      name: 'New-Net',
      switchType: 'Internal',
      hostNetwork: {
        ipAddress: '192.168.50.1',
        prefixLength: 24,
        dhcpEnabled: true,
        natEnabled: true,
        natRuleName: ruleName,
        dnsForwarderEnabled: true,
      },
    },
  );
  assert.equal(rollback.result.ok, false);
  assert.equal(rollback.result.code, 'PERMISSION');
  assert.deepEqual(rollback.calls.NewVmSwitch.map((s) => s.Name), ['New-Net']);
  assert.deepEqual(rollback.calls.RemoveVmSwitch, ['New-Net']);
  assert.equal(rollback.calls.NetNat.length, 0);
  assert.deepEqual(rollback.calls.Switches, []);
});
