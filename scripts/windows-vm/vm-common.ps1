# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
#
# Shared by scripts\windows-vm\new-e2e-vm.ps1 and scripts\e2e-windows-vm.ps1
# (dot-sourced). Windows PowerShell 5.1 compatible. See docs/testing/e2e-windows-vm.md.
#
# Why commands in the guest go through a scheduled task: PowerShell Direct and SSH
# both run in a non-interactive logon session with no desktop. An Electron window
# started there can never be the OS foreground window, so the focus tests would fail
# (the same reason the macOS VM runs through `tart exec`, which reaches the desktop).
# A task registered with LogonType Interactive runs in the desktop session of the
# auto-logged-on user. PowerShell Direct is used only to copy files, register and
# start the task, and read its log.

$script:RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
# The VM and its credential belong to the main checkout, not to a worktree: a worktree
# is removed when its branch merges, and every worktree should reach the same VM. The
# main checkout is the folder that holds the shared .git directory.
$script:MainRoot = $script:RepoRoot
try {
  $commonDir = git -C $script:RepoRoot rev-parse --path-format=absolute --git-common-dir 2>$null
  if ($LASTEXITCODE -eq 0 -and $commonDir) { $script:MainRoot = Split-Path -Parent ([IO.Path]::GetFullPath($commonDir)) }
} catch { }
$script:StateDir = Join-Path $script:MainRoot '.local\windows-vm'
$script:GuestUser = 'erfana'
$script:GuestRepo = 'C:\erfana'
$script:GuestRunDir = 'C:\erfana-run'

function Get-ErfanaVmName {
  if ($env:ERFANA_E2E_WIN_VM) { return $env:ERFANA_E2E_WIN_VM }
  return 'erfana-e2e'
}

function Assert-HyperVAccess {
  if (-not (Get-Command Get-VM -ErrorAction SilentlyContinue)) {
    throw 'The Hyper-V PowerShell module is missing. The owner runs scripts\windows-vm\owner-admin-setup.ps1 once (as administrator).'
  }
  try { Get-VM -ErrorAction Stop | Out-Null } catch {
    throw "This user cannot manage Hyper-V VMs ($($_.Exception.Message.Split([Environment]::NewLine)[0])). The owner runs scripts\windows-vm\owner-admin-setup.ps1 -User $env:USERNAME once, then you sign out and in."
  }
}

# The machine-wide VM run lock: a file in the main checkout's state folder, held open
# with FileShare None. Windows closes the handle when the process ends, so a killed
# run never leaves a stale lock. Returns the open stream; Dispose() it to release.
function Open-VmRunLock([int]$WaitSec = 0) {
  New-Item -ItemType Directory -Force -Path $script:StateDir | Out-Null
  $path = Join-Path $script:StateDir 'vm-run.lock'
  $deadline = (Get-Date).AddSeconds($WaitSec)
  while ($true) {
    try {
      return [IO.File]::Open($path, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
    } catch [IO.IOException] {
      if ((Get-Date) -ge $deadline) {
        throw "Another VM run holds $path. One VM run per machine at a time: wait for it, or set ERFANA_E2E_WINDOWS_VM_WAIT_SEC to wait."
      }
      Start-Sleep -Seconds 30
    }
  }
}

# The guest password lives only in the guest (auto-logon) and here, DPAPI-encrypted
# for this Windows user on this machine (.local is git-ignored).
function Get-GuestCredentialPath { return (Join-Path $script:StateDir 'guest-credential.xml') }

function Get-GuestCredential {
  $path = Get-GuestCredentialPath
  if (-not (Test-Path $path)) { throw "No guest credential at $path. Create the VM first: scripts\windows-vm\new-e2e-vm.ps1" }
  return (Import-Clixml $path)
}

function Invoke-Guest([string]$VmName, [pscredential]$Credential, [scriptblock]$Script, [object[]]$Arguments = @()) {
  return (Invoke-Command -VMName $VmName -Credential $Credential -ScriptBlock $Script -ArgumentList $Arguments -ErrorAction Stop)
}

# Waits until PowerShell Direct answers and the guest user's desktop is up and
# unlocked: explorer.exe runs for that user and LogonUI.exe (the sign-in or lock
# screen) does not.
function Wait-GuestDesktop([string]$VmName, [pscredential]$Credential, [int]$TimeoutSec = 900) {
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  $last = ''
  while ((Get-Date) -lt $deadline) {
    try {
      $state = Invoke-Guest $VmName $Credential {
        param($user)
        $explorer = @(Get-CimInstance Win32_Process -Filter "Name='explorer.exe'" | Where-Object {
            (Invoke-CimMethod -InputObject $_ -MethodName GetOwner).User -eq $user })
        $logonUi = @(Get-Process LogonUI -ErrorAction SilentlyContinue)
        if ($explorer.Count -gt 0 -and $logonUi.Count -eq 0) { 'ready' } elseif ($explorer.Count -gt 0) { 'locked' } else { 'no-desktop' }
      } @($script:GuestUser)
      if ($state -eq 'ready') { return }
      $last = $state
    } catch { $last = 'no-powershell-direct' }
    Start-Sleep -Seconds 5
  }
  throw "The VM '$VmName' did not reach an unlocked desktop within $TimeoutSec s (last state: $last). Open it with Hyper-V Manager > Connect in BASIC mode to look (not an enhanced session: see docs/testing/e2e-windows-vm.md)."
}

# Starts a guest scheduled task and streams its log until it writes done.json.
# Returns the exit code the task wrote. The task script must write
# $GuestRunDir\<name>.log and, last, $GuestRunDir\<name>.done.json = { exitCode }.
function Invoke-GuestTask([System.Management.Automation.Runspaces.PSSession]$Session, [string]$TaskName, [string]$Name, [int]$TimeoutSec = 28800) {
  Invoke-Command -Session $Session -ScriptBlock {
    param($dir, $name, $task)
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $dir "$name.log"), (Join-Path $dir "$name.done.json")
    Start-ScheduledTask -TaskName $task
  } -ArgumentList $script:GuestRunDir, $Name, $TaskName
  $offset = 0
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 5
    $chunk = Invoke-Command -Session $Session -ScriptBlock {
      param($dir, $name, $offset)
      $log = Join-Path $dir "$name.log"
      $text = ''
      # A read that meets the task's write fails with a sharing violation: skip this
      # poll and read from the same offset on the next one.
      if (Test-Path $log) {
        try {
          $stream = [IO.File]::Open($log, 'Open', 'Read', 'ReadWrite')
          try {
            [void]$stream.Seek($offset, 'Begin')
            $reader = New-Object IO.StreamReader($stream)
            $text = $reader.ReadToEnd()
            $offset = $stream.Position
          } finally { $stream.Dispose() }
        } catch [IO.IOException] { $text = '' }
      }
      $done = Join-Path $dir "$name.done.json"
      $result = $null
      if (Test-Path $done) { $result = Get-Content -Raw $done | ConvertFrom-Json }
      $taskState = (Get-ScheduledTask -TaskName ("ErfanaE2E-" + $name) -ErrorAction SilentlyContinue).State
      [pscustomobject]@{ Text = $text; Offset = $offset; Result = $result; TaskState = "$taskState" }
    } -ArgumentList $script:GuestRunDir, $Name, $offset
    if ($chunk.Text) { Write-Host -NoNewline $chunk.Text }
    $offset = $chunk.Offset
    if ($chunk.Result) { return [int]$chunk.Result.exitCode }
    if ($chunk.TaskState -eq 'Ready' -and -not $chunk.Result) {
      # The task ended without writing its result: it crashed or was stopped.
      Start-Sleep -Seconds 5
      $again = Invoke-Command -Session $Session -ScriptBlock { param($p) Test-Path $p } -ArgumentList (Join-Path $script:GuestRunDir "$Name.done.json")
      if (-not $again) { Write-Warning "The guest task $TaskName ended without a result."; return 3 }
    }
  }
  Write-Warning "The guest task $TaskName did not finish within $TimeoutSec s."
  return 4
}
