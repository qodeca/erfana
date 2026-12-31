# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
#
# Runs INSIDE the Windows e2e VM, as the scheduled task ErfanaE2E-Provision (desktop
# session, elevated). scripts\windows-vm\new-e2e-vm.ps1 copies it to C:\erfana-run and
# starts it. winget needs the desktop session: under PowerShell Direct it is not on PATH.
# Writes C:\erfana-run\Provision.log, then Provision.done.json = { exitCode }.
# Only inside the e2e VM: on any other machine this script would install or run things.
if ($env:COMPUTERNAME -ne 'ERFANA-E2E') { Write-Error "This script runs only inside the Erfana e2e VM (computer name ERFANA-E2E), not on $env:COMPUTERNAME."; exit 2 }
$ErrorActionPreference = 'Continue'
$dir = 'C:\erfana-run'
$log = Join-Path $dir 'Provision.log'
# The host reads this log while it grows: append with a share mode that lets it read,
# and retry a write that meets its read (as in guest-run.ps1).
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
  Set-Content -Path (Join-Path $dir 'Provision.done.json') -Value (@{ exitCode = $Code } | ConvertTo-Json)
  exit $Code
}

$winget = Get-Command winget.exe -ErrorAction SilentlyContinue
if (-not $winget) {
  Write-Log 'winget is not available in the guest. Update "App Installer" from the Microsoft Store in the VM, then run new-e2e-vm.ps1 again.'
  Finish 2
}

$packages = @(
  @{ Id = 'Git.Git'; Extra = @() },
  # node-pty may fail to build on Python 3.13 (docs/build/windows.md); 3.12 is the known-good line.
  @{ Id = 'Python.Python.3.12'; Extra = @('--scope', 'machine') },
  @{ Id = 'Microsoft.VisualStudio.2022.BuildTools'; Extra = @('--override', '--quiet --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended') }
)
foreach ($p in $packages) {
  Write-Log "== winget install $($p.Id)"
  # --source winget: on a fresh evaluation image the msstore source failed its
  # certificate check (0x8a15005e) and winget then refused to pick a source.
  $out = & winget.exe install --id $p.Id --exact --source winget --silent --accept-source-agreements --accept-package-agreements --disable-interactivity @($p.Extra) 2>&1
  $code = $LASTEXITCODE
  Write-Log ($out | Out-String)
  # -1978335189 (0x8A15002B): already installed and no newer version.
  if ($code -ne 0 -and $code -ne -1978335189) {
    Write-Log "winget install $($p.Id) failed with exit $code"
    Finish 1
  }
}

$bash = 'C:\Program Files\Git\bin\bash.exe'
if (-not (Test-Path $bash)) { Write-Log "Git Bash is missing at $bash (the terminal tests use it)."; Finish 1 }
Write-Log 'Provisioning done.'
Finish 0
