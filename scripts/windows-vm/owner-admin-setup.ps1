# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
#
# The only steps of the Windows e2e VM setup that need administrator rights.
# The owner runs it once, in a PowerShell window opened with "Run as
# administrator", from the repository root:
#
#   powershell -ExecutionPolicy Bypass -File scripts\windows-vm\owner-admin-setup.ps1 -User <windows-user>
#
# It does two things, and nothing else:
#   1. Turns on Hyper-V when it is off (a restart follows). On a host where the
#      Hyper-V service (vmms) already runs, it changes nothing here.
#   2. Adds <windows-user> to the local "Hyper-V Administrators" group. A member
#      can create, start, stop and reach VMs (PowerShell Direct included) without
#      elevation, so every later step - scripts\windows-vm\new-e2e-vm.ps1 and
#      npm run test:e2e:windows-vm - runs as that user, not as administrator.
#      The user must sign out and in again before the group applies.
#
# It changes no Defender, firewall, network or power setting of the host, and no
# setting of the VM. See docs/testing/e2e-windows-vm.md.
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$User
)
$ErrorActionPreference = 'Stop'

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Error 'Run this script in a PowerShell window opened with "Run as administrator".'
}

$restart = $false
$vmms = Get-Service vmms -ErrorAction SilentlyContinue
if ($vmms -and $vmms.Status -eq 'Running') {
  Write-Host 'Hyper-V is on (the vmms service runs). Nothing to turn on.'
} else {
  $feature = Get-WindowsOptionalFeature -Online -FeatureName Microsoft-Hyper-V-All
  if ($feature.State -ne 'Enabled') {
    Write-Host 'Turning on Hyper-V (Microsoft-Hyper-V-All).'
    $result = Enable-WindowsOptionalFeature -Online -FeatureName Microsoft-Hyper-V-All -All -NoRestart
    $restart = [bool]$result.RestartNeeded
  }
}

# The group's well-known SID, so a localized Windows (other group name) works too.
$group = Get-LocalGroup -SID 'S-1-5-32-578'
$member = Get-LocalGroupMember -SID 'S-1-5-32-578' -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -like "*\$User" -or $_.Name -eq $User }
if ($member) {
  Write-Host "$User is already in '$($group.Name)'."
} else {
  Add-LocalGroupMember -SID 'S-1-5-32-578' -Member $User
  Write-Host "Added $User to '$($group.Name)'. Sign out and in again before the next step."
}

if ($restart) { Write-Host 'Restart Windows to finish turning on Hyper-V.' }
Write-Host 'Next, as the normal user: powershell -ExecutionPolicy Bypass -File scripts\windows-vm\new-e2e-vm.ps1 -IsoPath <Windows 11 Enterprise evaluation ISO>'
