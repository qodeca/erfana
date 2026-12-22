# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
#
# Run the Playwright Electron suite in a Windows Hyper-V VM on this PC, headless for
# the host: nothing opens on this desktop, and the run does not depend on its screen,
# focus or lock state.
#   npm run test:e2e:windows-vm [-- <playwright args>]
#   npm run test:e2e:windows-vm -- --show [<playwright args>]   # natively on this desktop
# Without a --project argument it runs --project=electron --project=timing --project=perf,
# as `npm run test:e2e` does. `--show` skips the VM: it runs the same build and
# Playwright command here, so the windows open on the host desktop.
#
# Why a VM: the focus tests need Erfana to be the OS foreground window, and a host in
# use (or locked) takes that away; Windows also clamps the 1400x900 test window on a
# 1280-px screen. The VM has its own 1920x1080 console, logs on automatically and has
# no lock screen. Linux runs the same suite in Docker (test:e2e:linux), macOS in a Tart
# VM (test:e2e:macos-vm); this is the Windows equivalent.
#
# Nothing on this PC is shared into the VM. The script copies in only the files git
# does not ignore (so signing-secrets.local, .env and other ignored files never reach
# it) as one tar through PowerShell Direct, and copies the reports back into
# .local\e2e-windows-vm\ (git-ignored). node_modules and out\ stay in the VM between
# runs; npm ci runs again only when package-lock.json changes.
#
# Needs: the one-time setup in docs/testing/e2e-windows-vm.md (an admin step, then
# scripts\windows-vm\new-e2e-vm.ps1). Windows PowerShell 5.1 compatible.
# Status: in use since 2026-12-19; `npm run test:e2e` on Windows runs it (scripts/e2e.mjs).
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'windows-vm\vm-common.ps1')

$show = $false
$rest = New-Object System.Collections.Generic.List[string]
foreach ($a in $args) { if ($a -eq '--show') { $show = $true } else { $rest.Add([string]$a) } }
$hasProject = @($rest | Where-Object { $_ -eq '--project' -or $_ -like '--project=*' }).Count -gt 0
if (-not $hasProject) { $rest.InsertRange(0, [string[]]@('--project=electron', '--project=timing', '--project=perf')) }

if ($show) {
  # The same shell as the VM run (guest-run.ps1), for this process only: bash on PATH
  # for the browser certificates, and SHELL so Erfana's terminal opens Git Bash.
  $gitBash = 'C:\Program Files\Git\usr\bin\bash.exe'
  if (-not $env:SHELL -and (Test-Path $gitBash)) {
    $env:SHELL = $gitBash
    $env:Path = "C:\Program Files\Git\bin;$env:Path"
  }
  Push-Location $script:RepoRoot
  try {
    & npm.cmd run build:e2e
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & npx.cmd playwright test @rest
    exit $LASTEXITCODE
  } finally { Pop-Location }
}

# Workers: the config's 2. ERFANA_E2E_WINDOWS_VM_WORKERS=N sets another count (the name
# follows ERFANA_E2E_LINUX_WORKERS in scripts/e2e-linux.sh); --workers / -j in the
# arguments wins; with CI set the config's 2 stay. Not 3 by default: unlike the Linux
# container (an X display per worker), the VM has one desktop, so focus tests hold the
# OS-focus lock exclusive (e2e/fixtures/osFocusLock.ts), and with 3 workers two of them
# took turns while a third test's shared request waited past the lock's 170 s (run of
# 2026-12-19, browser-tree-menu.e2e.ts:146; owner decision: stay at 2).
$hasWorkers = @($rest | Where-Object { $_ -eq '--workers' -or $_ -like '--workers=*' -or $_ -eq '-j' -or $_ -like '-j*' }).Count -gt 0
$workers = $env:ERFANA_E2E_WINDOWS_VM_WORKERS
if ($workers -and -not $hasWorkers -and -not $env:CI) {
  if ($workers -notmatch '^[1-9][0-9]*$') { throw "ERFANA_E2E_WINDOWS_VM_WORKERS must be a whole number above 0, not '$workers'" }
  $rest.Add("--workers=$workers")
}

Assert-HyperVAccess
# One VM run per machine: every worktree shares the one VM and its C:\erfana. The lock is a
# file held open with no sharing, so Windows frees it when this process ends, however it ends.
# ERFANA_E2E_WINDOWS_VM_WAIT_SEC=N waits up to N s for a run in progress (the nightly lane
# waits); without it a second run stops at once.
$runLock = Open-VmRunLock ([int]('0' + $env:ERFANA_E2E_WINDOWS_VM_WAIT_SEC))
$vmName = Get-ErfanaVmName
$vm = Get-VM -Name $vmName -ErrorAction SilentlyContinue
if (-not $vm) { throw "No VM '$vmName'. One-time setup: docs/testing/e2e-windows-vm.md" }
$credential = Get-GuestCredential

# Start the VM when it is off; stop it at the end only if this run started it.
$started = $false
if ($vm.State -ne 'Running') { Start-VM -Name $vmName; $started = $true }
$work = Join-Path $script:StateDir 'run'
$reportDir = Join-Path $script:RepoRoot '.local\e2e-windows-vm'
$status = 1
$session = $null
try {
  Wait-GuestDesktop $vmName $credential

  # The checkout: every file git tracks or would add (ignored files stay here).
  New-Item -ItemType Directory -Force -Path $work | Out-Null
  $listFile = Join-Path $work 'files.lst'
  $tarFile = Join-Path $work 'repo.tar'
  Push-Location $script:RepoRoot
  try {
    # git writes paths as UTF-8; read them as UTF-8, or a non-ASCII file name is lost.
    [Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
    $files =(& git ls-files -z --cached --others --exclude-standard) -split "`0" | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) }
    [IO.File]::WriteAllText($listFile, ($files -join "`n") + "`n", (New-Object Text.UTF8Encoding($false)))
    & "$env:SystemRoot\System32\tar.exe" -cf $tarFile -T $listFile
    if ($LASTEXITCODE -ne 0) { throw "tar failed (exit $LASTEXITCODE)" }
  } finally { Pop-Location }

  $session = New-PSSession -VMName $vmName -Credential $credential
  # Clear the old copy except node_modules, out and .lock-hash, so deleted files go too.
  Invoke-Command -Session $session -ScriptBlock {
    param($repo, $runDir)
    New-Item -ItemType Directory -Force -Path $repo, $runDir | Out-Null
    Get-ChildItem -Force $repo | Where-Object { @('node_modules', 'out', '.lock-hash') -notcontains $_.Name } | Remove-Item -Recurse -Force
  } -ArgumentList $script:GuestRepo, $script:GuestRunDir
  Copy-Item -ToSession $session -Path $tarFile -Destination "$($script:GuestRunDir)\repo.tar" -Force

  $nodeMajor = (Get-Content -Raw (Join-Path $script:RepoRoot '.nvmrc')).Trim()
  # Passed through, as scripts/e2e-linux.sh forwards them into its container.
  # ERFANA_ENGINE=own makes the guest's npm ci install the win32-x64 build electron-engine.lock.json pins.
  # ERFANA_QUALITY_*: the engine-switch quality runs (e2e/quality/); give ERFANA_QUALITY_OUT under test-results\ to get
  # the result files back with the reports.
  $envNames = @('CI', 'ERFANA_ENGINE', 'ERFANA_BROWSER_ENGINE', 'ERFANA_E2E_MENU_LAYER', 'ERFANA_E2E_BENCH', 'ERFANA_BENCH_LABEL', 'ERFANA_E2E_TRANSCRIPTION', 'ERFANA_QUALITY_INPUT', 'ERFANA_QUALITY_CONFIG', 'ERFANA_QUALITY_OUT', 'ERFANA_QUALITY_SCENARIO')
  $passEnv = @{}
  foreach ($n in $envNames) { $v = [Environment]::GetEnvironmentVariable($n); if ($null -ne $v) { $passEnv[$n] = $v } }
  # JSON carries the arguments, so no quoting layer can split or merge them.
  $runJson = @{ args = @($rest); env = $passEnv; nodeMajor = $nodeMajor } | ConvertTo-Json -Depth 4
  Invoke-Command -Session $session -ScriptBlock {
    param($repo, $runDir, $json)
    & "$env:SystemRoot\System32\tar.exe" -xf "$runDir\repo.tar" -C $repo
    if ($LASTEXITCODE -ne 0) { throw "tar -x failed in the guest (exit $LASTEXITCODE)" }
    Remove-Item -Force "$runDir\repo.tar"
    [IO.File]::WriteAllText("$runDir\run.json", $json, (New-Object Text.UTF8Encoding($false)))
  } -ArgumentList $script:GuestRepo, $script:GuestRunDir, $runJson

  $status = Invoke-GuestTask $session 'ErfanaE2E-Run' 'Run'

  # Reports back to this PC.
  New-Item -ItemType Directory -Force -Path $reportDir | Out-Null
  Get-ChildItem -Force $reportDir | Remove-Item -Recurse -Force
  $haveReports = Invoke-Command -Session $session -ScriptBlock {
    param($repo, $runDir)
    $parts = @('test-results', 'playwright-report') | Where-Object { Test-Path (Join-Path $repo $_) }
    if (-not $parts) { return $false }
    & "$env:SystemRoot\System32\tar.exe" -cf "$runDir\reports.tar" -C $repo @parts
    return ($LASTEXITCODE -eq 0)
  } -ArgumentList $script:GuestRepo, $script:GuestRunDir
  if ($haveReports) {
    $local = Join-Path $work 'reports.tar'
    Copy-Item -FromSession $session -Path "$($script:GuestRunDir)\reports.tar" -Destination $local -Force
    & "$env:SystemRoot\System32\tar.exe" -xf $local -C $reportDir
    Remove-Item -Force $local
  }
  Write-Host "Reports: $reportDir"
} finally {
  if ($session) { Remove-PSSession $session }
  if (Test-Path $work) { Remove-Item -Recurse -Force $work }
  if ($started) { Stop-VM -Name $vmName }
  $runLock.Dispose()
}
exit $status
