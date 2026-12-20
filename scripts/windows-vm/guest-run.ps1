# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
#
# Runs INSIDE the Windows e2e VM, as the scheduled task ErfanaE2E-Run: in the desktop
# session of the auto-logged-on user, with a normal (not elevated) token, so the app's
# windows can be the OS foreground window, as on a user's PC. scripts\e2e-windows-vm.ps1
# copies the checkout to C:\erfana, writes C:\erfana-run\run.json = { args, env,
# nodeMajor } and starts the task. This script writes C:\erfana-run\Run.log and, last,
# Run.done.json = { exitCode }.
# Only inside the e2e VM: on any other machine this script would install or run things.
if ($env:COMPUTERNAME -ne 'ERFANA-E2E') { Write-Error "This script runs only inside the Erfana e2e VM (computer name ERFANA-E2E), not on $env:COMPUTERNAME."; exit 2 }
$ErrorActionPreference = 'Continue'
$dir = 'C:\erfana-run'
$repo = 'C:\erfana'
$log = Join-Path $dir 'Run.log'
# The host reads this log while it grows, so append with a share mode that lets it
# read, and retry a write that meets its read (Add-Content failed on that clash).
function Write-Log([string]$Text) {
  $bytes = [Text.Encoding]::UTF8.GetBytes($Text + "`r`n")
  for ($i = 0; $i -lt 40; $i++) {
    try {
      $stream = [IO.File]::Open($log, 'Append', 'Write', 'ReadWrite')
      try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
      return
    } catch [IO.IOException] { Start-Sleep -Milliseconds 50 }
  }
}
function Finish([int]$Code) {
  Set-Content -Path (Join-Path $dir 'Run.done.json') -Value (@{ exitCode = $Code } | ConvertTo-Json)
  exit $Code
}
# Runs a native command and appends its output to the log line by line, so the host
# can stream it. Returns the exit code.
function Invoke-Logged([string]$Exe, [string[]]$Arguments) {
  & $Exe @Arguments 2>&1 | ForEach-Object { Write-Log "$_" }
  return $LASTEXITCODE
}

try {
  $run = Get-Content -Raw (Join-Path $dir 'run.json') | ConvertFrom-Json
} catch { Write-Log "Cannot read run.json: $($_.Exception.Message)"; Finish 2 }

# Node: the official nodejs.org build of the .nvmrc major, checked against SHASUMS256.txt,
# as scripts/e2e-macos-vm.sh does (the shell-guard tests copy the node binary).
$nodeHome = 'C:\erfana-node'
$major = [string]$run.nodeMajor
$have = ''
if (Test-Path "$nodeHome\node.exe") { $have = (& "$nodeHome\node.exe" -p "process.versions.node.split('.')[0]") }
if ($have -ne $major) {
  $base = "https://nodejs.org/dist/latest-v$major.x"
  try {
    $sums = (Invoke-WebRequest -UseBasicParsing "$base/SHASUMS256.txt").Content -split "`n"
    $line = $sums | Where-Object { $_ -match ' node-v[0-9.]+-win-x64\.zip$' } | Select-Object -First 1
    $sum, $file = $line.Trim() -split '\s+'
    Write-Log "Installing $file"
    $zip = Join-Path $env:TEMP $file
    Invoke-WebRequest -UseBasicParsing "$base/$file" -OutFile $zip
    if ((Get-FileHash -Algorithm SHA256 $zip).Hash.ToLower() -ne $sum.ToLower()) { Write-Log "SHA-256 mismatch for $file"; Finish 1 }
    if (Test-Path $nodeHome) { Remove-Item -Recurse -Force $nodeHome }
    Expand-Archive $zip -DestinationPath $env:TEMP -Force
    Move-Item (Join-Path $env:TEMP ($file -replace '\.zip$', '')) $nodeHome
    Remove-Item -Force $zip
  } catch { Write-Log "Node install failed: $($_.Exception.Message)"; Finish 1 }
}

# Git\bin gives `bash` (only bash.exe, sh.exe and git.exe live there, so it shadows no
# Windows tool). The browser fixtures make their *.test certificates with
# `bash generate.sh` (e2e/fixtures/browser/server/certs.ts); Git's installer puts only
# Git\cmd on PATH, and without bash every browser test failed on the first VM run.
$env:Path = "$nodeHome;C:\Program Files\Git\cmd;C:\Program Files\Git\bin;$env:Path"
# The terminal specs type bash (printf, quoting) into Erfana's terminal. On Windows the
# app opens $SHELL when it exists and PowerShell otherwise (TerminalService), and a run
# started from Git Bash has SHELL = Git's usr\bin\bash.exe. The task has no SHELL, so
# set the same value; without it the terminal specs failed against PowerShell.
$env:SHELL = 'C:\Program Files\Git\usr\bin\bash.exe'
foreach ($p in $run.env.PSObject.Properties) { Set-Item -Path "env:$($p.Name)" -Value ([string]$p.Value) }
$env:ERFANA_E2E_WINDOWS_VM = '1'
$env:PLAYWRIGHT_HTML_REPORT = 'playwright-report'
Set-Location $repo
Write-Log ("node " + (& node.exe -v) + ", npm " + (& npm.cmd -v))

# The installed node_modules depends on the lock, the engine lock and the engine choice
# (ERFANA_ENGINE=own puts the erfana-engine build in node_modules\electron\dist), so a
# change of any of them reinstalls.
$engine = if ($env:ERFANA_ENGINE -eq 'own') { 'own' } else { 'stock' }
$engineLock = if (Test-Path electron-engine.lock.json) { (Get-FileHash -Algorithm SHA256 electron-engine.lock.json).Hash } else { '' }
$hash = (Get-FileHash -Algorithm SHA256 package-lock.json).Hash + ":$engine" + $(if ($engine -eq 'own') { ":$engineLock" } else { '' })
$stored = ''
if (Test-Path .lock-hash) { $stored = (Get-Content -Raw .lock-hash).Trim() }
if (-not (Test-Path node_modules) -or $stored -ne $hash) {
  $code = Invoke-Logged 'npm.cmd' @('ci', '--no-audit', '--no-fund')
  if ($code -ne 0) { Write-Log "npm ci failed (exit $code)"; Finish 1 }
  Set-Content .lock-hash $hash
}
# Never report results for the wrong engine: print what is installed and stop unless it
# is the version the lock pins (as e2e/docker/run-suite.sh does on Linux).
if ($engine -eq 'own') {
  $want = (Get-Content -Raw electron-engine.lock.json | ConvertFrom-Json).platforms.'win32-x64'.tag -replace '^v', '' -replace '-erfana\.[0-9]+$', ''
  $env:ELECTRON_RUN_AS_NODE = '1'
  $got = (& 'node_modules\electron\dist\electron.exe' -p 'process.versions.electron' 2>&1 | Out-String).Trim()
  Remove-Item Env:\ELECTRON_RUN_AS_NODE
  $marker = if (Test-Path 'node_modules\electron\dist\.erfana-engine.json') { (Get-Content -Raw 'node_modules\electron\dist\.erfana-engine.json') -replace '\s', '' } else { 'no marker' }
  Write-Log "ENGINE: own, process.versions.electron=$got, lock wants $want ($marker)"
  if ($got -ne $want) { Write-Log "The installed Electron is $got, not $want from electron-engine.lock.json; stopping before the tests."; Finish 4 }
}
foreach ($d in 'test-results', 'playwright-report') { if (Test-Path $d) { Remove-Item -Recurse -Force $d } }
$code = Invoke-Logged 'npm.cmd' @('run', 'build:e2e')
if ($code -ne 0) { Write-Log "build:e2e failed (exit $code)"; Finish 1 }

$playwrightArgs = @('playwright', 'test', '--output=test-results') + @($run.args)
$code = Invoke-Logged 'npx.cmd' $playwrightArgs
Finish $code
