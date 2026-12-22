# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
#
# The nightly Windows lane (R-W, engine PLAN T6): the full `electron` project in the
# Hyper-V VM on our own engine, once per browser engine, every night.
#   C1  ERFANA_ENGINE=own  ERFANA_BROWSER_ENGINE=webview   the target
#   C2  ERFANA_ENGINE=own  ERFANA_BROWSER_ENGINE=view      same binary, old page view
# Both use the build electron-engine.lock.json pins for win32-x64, so the guest's npm ci
# does not run again between them.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows-vm\nightly.ps1 -Register [-At 01:30]
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows-vm\nightly.ps1 -Run [-Configs C1]
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows-vm\nightly.ps1 -Status
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows-vm\nightly.ps1 -Unregister
#
# -Register adds the scheduled task ErfanaE2E-Nightly for this user (no admin; it runs
# while the user is signed in, as an RDP session left open is). The task runs -Run from a
# checkout of its own, <main checkout>\.local\e2e-nightly\checkout, which -Run moves to
# origin/develop first and then starts again from, so each night runs that night's scripts.
# Results: <main checkout>\.local\e2e-nightly\<date>\<config>.log and \<config>\ (the
# reports), one ledger line per set-up in ledger.jsonl (scripts/windows-vm/nightly-ledger.mjs).
# T6 is done at 10 green nights in a row (-Status). Windows PowerShell 5.1 compatible.
param(
  [switch]$Register,
  [switch]$Unregister,
  [switch]$Run,
  [switch]$Status,
  [string]$At = '01:30',
  [string[]]$Configs = @('C1', 'C2'),
  [switch]$Updated
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'vm-common.ps1')
# -File passes "C1,C2" as one string; split it.
$Configs = @($Configs | ForEach-Object { $_ -split ',' } | Where-Object { $_ })

$TaskName = 'ErfanaE2E-Nightly'
$NightlyDir = Join-Path $script:MainRoot '.local\e2e-nightly'
$Checkout = Join-Path $NightlyDir 'checkout'
$Ledger = Join-Path $NightlyDir 'ledger.jsonl'
$BrowserEngine = @{ C1 = 'webview'; C2 = 'view' }
$VmWaitSec = 4 * 3600

function Invoke-Git([string[]]$GitArgs) {
  & git @GitArgs
  if ($LASTEXITCODE -ne 0) { throw "git $($GitArgs -join ' ') failed (exit $LASTEXITCODE)" }
}

foreach ($c in $Configs) { if (-not $BrowserEngine.ContainsKey($c)) { throw "Unknown set-up '$c' (C1 or C2)" } }
if (@($Register, $Unregister, $Run, $Status | Where-Object { $_ }).Count -ne 1) {
  throw 'Give one of -Register, -Unregister, -Run, -Status.'
}

if ($Status) {
  & node (Join-Path $PSScriptRoot 'nightly-ledger.mjs') status --ledger $Ledger --configs ($Configs -join ',')
  exit $LASTEXITCODE
}

if ($Unregister) {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false }
  Write-Host "Removed the task $TaskName (if it was there). Results stay in $NightlyDir."
  exit 0
}

if ($Register) {
  if ($At -notmatch '^\d{2}:\d{2}$') { throw "-At must be HH:MM, not '$At'" }
  New-Item -ItemType Directory -Force -Path $NightlyDir | Out-Null
  if (-not (Test-Path (Join-Path $Checkout '.git'))) {
    Invoke-Git @('-C', $script:MainRoot, 'fetch', '-q', 'origin', 'develop')
    Invoke-Git @('-C', $script:MainRoot, 'worktree', 'add', '-q', '--detach', $Checkout, 'origin/develop')
  }
  $script = Join-Path $Checkout 'scripts\windows-vm\nightly.ps1'
  $arg = "-NoProfile -ExecutionPolicy Bypass -File `"$script`" -Run -Configs $($Configs -join ',')"
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arg -WorkingDirectory $Checkout
  $trigger = New-ScheduledTaskTrigger -Daily -At $At
  $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -ExecutionTimeLimit (New-TimeSpan -Hours 12) -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
  Write-Host "Registered ${TaskName}: daily at $At, set-ups $($Configs -join ', '), checkout $Checkout"
  exit 0
}

# -Run. First move the lane's own checkout to tonight's origin/develop and start again
# from it, so the scripts that run are the ones on develop tonight.
if (-not $Updated) {
  if (-not (Test-Path (Join-Path $Checkout '.git'))) { throw "No nightly checkout at $Checkout. Run -Register first." }
  $dirty = & git -C $Checkout status --porcelain --untracked-files=no
  if ($dirty) { throw "The nightly checkout $Checkout has local changes; it must stay a clean copy of develop." }
  Invoke-Git @('-C', $Checkout, 'fetch', '-q', 'origin', 'develop')
  Invoke-Git @('-C', $Checkout, 'checkout', '-q', '--detach', 'FETCH_HEAD')
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Checkout 'scripts\windows-vm\nightly.ps1') -Run -Updated -Configs ($Configs -join ',')
  exit $LASTEXITCODE
}

$date = Get-Date -Format 'yyyy-MM-dd'
$commit = (& git -C $Checkout rev-parse HEAD).Trim()
$night = Join-Path $NightlyDir $date
New-Item -ItemType Directory -Force -Path $night | Out-Null
$worst = 0
foreach ($c in $Configs) {
  $log = Join-Path $night "$c.log"
  $env:ERFANA_ENGINE = 'own'
  $env:ERFANA_BROWSER_ENGINE = $BrowserEngine[$c]
  $env:ERFANA_E2E_WINDOWS_VM_WAIT_SEC = "$VmWaitSec"
  $t0 = Get-Date
  "== $c (ERFANA_ENGINE=own ERFANA_BROWSER_ENGINE=$($BrowserEngine[$c])) on develop @ $commit, $t0" | Out-File -FilePath $log -Encoding utf8
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Checkout 'scripts\e2e-windows-vm.ps1') --project=electron *>&1 |
    Out-File -FilePath $log -Append -Encoding utf8
  $exit = $LASTEXITCODE
  $minutes = [int][math]::Round(((Get-Date) - $t0).TotalMinutes)
  $reports = Join-Path $Checkout '.local\e2e-windows-vm'
  if (Test-Path $reports) { Copy-Item -Recurse -Force -Path $reports -Destination (Join-Path $night $c) }
  & node (Join-Path $Checkout 'scripts\windows-vm\nightly-ledger.mjs') record --ledger $Ledger --log $log --date $date --commit $commit --config $c --exit $exit --minutes $minutes
  if ($LASTEXITCODE -gt $worst) { $worst = $LASTEXITCODE }
}
& node (Join-Path $Checkout 'scripts\windows-vm\nightly-ledger.mjs') status --ledger $Ledger --configs ($Configs -join ',')
exit $worst
