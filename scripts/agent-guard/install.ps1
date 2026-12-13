# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
#
# Installs the Erfana agent guard into Claude Code's machine-wide managed
# settings (operating model v4, M0, finding G29). Run it yourself, in a
# PowerShell window opened with "Run as administrator", from the repository
# root:  powershell -ExecutionPolicy Bypass -File scripts\agent-guard\install.ps1
#
# It copies guard.mjs to C:\Program Files\ClaudeCode\agent-guard\ and the hook
# settings to C:\Program Files\ClaudeCode\managed-settings.d\. A standard
# Windows user cannot change files there. Read docs/claude-code/agent-guard.md
# before running it.
$ErrorActionPreference = 'Stop'

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Run this script in a PowerShell window opened with "Run as administrator".'
}

$source = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = 'C:\Program Files\ClaudeCode'
$guardDir = Join-Path $root 'agent-guard'
$dropInDir = Join-Path $root 'managed-settings.d'
New-Item -ItemType Directory -Force -Path $guardDir, $dropInDir | Out-Null

Copy-Item -Force (Join-Path $source 'guard.mjs') (Join-Path $guardDir 'guard.mjs')
Copy-Item -Force (Join-Path $source 'erfana-agent-guard.json') (Join-Path $dropInDir 'erfana-agent-guard.json')

foreach ($f in @((Join-Path $guardDir 'guard.mjs'), (Join-Path $dropInDir 'erfana-agent-guard.json'))) {
  $hash = (Get-FileHash -Algorithm SHA256 $f).Hash
  Write-Output "installed $f  sha256 $hash"
}
Write-Output 'Done. Start a new Claude Code session; the guard applies to every session on this machine, but acts only inside clones of qodeca/erfana.'
