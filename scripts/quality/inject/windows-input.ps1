# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
#
# Real OS input and the OS focus reader for the engine-switch quality runs on
# Windows (engine PLAN M4, plan 05 task Q4) – the counterpart of
# macos-input.swift. Called by scripts/quality/inject/index.mjs; one command
# per process, one JSON object on stdout, exit 1 with {"error": ...} on failure.
#
#   trust                                         {axTrusted, postEventAccess}
#   session                                       {screenLocked, frontApp, frontPid}
#   activate  -TargetPid P                        bring P's main window to the front
#   key       -Code VK [-Mods m,...] [-TargetPid P]   one key press (virtual key code)
#   text      -TextB64 T [-TargetPid P]           type T (UTF-8, base64) as Unicode key events
#   move      -X X -Y Y [-TargetPid P]            pointer move (physical screen px)
#   click     -X X -Y Y [-TargetPid P]            left click
#   drag      -X X -Y Y -ToX X2 -ToY Y2 -Ms MS -Steps N [-TargetPid P]
#   focused   -TargetPid P                        P's focused element (UI Automation)
#   serve                                         read one {"command", "options"} JSON object per line on
#                                                 stdin and answer each with one JSON line; index.mjs uses
#                                                 this, as a new Windows PowerShell per call costs about 1 s
#
# Windows has no per-process key posting, so every input enters the system
# input stream (SendInput) and goes to the foreground window. With -TargetPid
# the helper refuses unless P owns the foreground window, and for pointer
# input also the top-level window at every point; the pointer is put back
# afterwards. Without -TargetPid all input is global – never use that on a
# desktop someone is working at. Each key and button is held for 20 ms: on
# macOS a press with no hold lost 4 of 60 keys (M4).
#
# The parameter is -TargetPid, not -Pid: $PID is PowerShell's own read-only
# variable. Text travels base64-encoded, so a value that starts with '-'
# cannot be read as a parameter name.
param(
  [Parameter(Position = 0)][string]$Command,
  [int]$TargetPid = 0,
  [int]$Code = -1,
  [string]$Mods = '',
  [string]$TextB64 = '',
  [double]$X = [double]::NaN,
  [double]$Y = [double]::NaN,
  [double]$ToX = [double]::NaN,
  [double]$ToY = [double]::NaN,
  [int]$Ms = -1,
  [int]$Steps = -1
)
$ErrorActionPreference = 'Stop'

function Write-Json($Object) { [Console]::Out.WriteLine(($Object | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush() }
# A refusal or bad input: the caller turns it into {"error": ...} (and exit 1 outside serve).
class HelperFailure : Exception { HelperFailure([string]$Message) : base($Message) {} }
function Fail([string]$Message) { throw [HelperFailure]::new($Message) }

$source = @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class ErfanaWinInput {
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint count, INPUT[] inputs, int size);
  [DllImport("user32.dll", SetLastError = true)] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern uint MapVirtualKeyW(uint code, uint mapType);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int cmd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr hwnd, uint cmd);
  delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr lParam);
  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformationW(IntPtr obj, int index, StringBuilder info, int length, out int needed);
  const int HoldMs = 20;

  public static void DpiAware() { SetProcessDpiAwarenessContext(new IntPtr(-4)); }

  public static uint ForegroundPid() { uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid); return pid; }

  public static uint TopLevelPidAt(int x, int y) {
    POINT p; p.X = x; p.Y = y;
    IntPtr root = GetAncestor(WindowFromPoint(p), 2);
    uint pid; GetWindowThreadProcessId(root, out pid); return pid;
  }

  // The name of the desktop that receives input: "Default" when the user's desktop is live,
  // "Winlogon" (or no access at all) on the lock or sign-in screen.
  public static string InputDesktopName() {
    IntPtr desk = OpenInputDesktop(0, false, 0x0001);
    if (desk == IntPtr.Zero) return null;
    try {
      StringBuilder name = new StringBuilder(256); int needed;
      return GetUserObjectInformationW(desk, 2, name, name.Capacity * 2, out needed) ? name.ToString() : null;
    } finally { CloseDesktop(desk); }
  }

  // The first visible, unowned top-level window of process pid (Z order, topmost first), or zero.
  public static IntPtr TopWindowOf(uint pid) {
    IntPtr found = IntPtr.Zero;
    EnumWindows(delegate (IntPtr hwnd, IntPtr lParam) {
      uint owner; GetWindowThreadProcessId(hwnd, out owner);
      if (owner == pid && IsWindowVisible(hwnd) && GetWindow(hwnd, 4) == IntPtr.Zero) { found = hwnd; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }

  // The processes that own a visible, unowned top-level window: for an error that says where the windows are.
  public static string WindowOwners() {
    System.Collections.Generic.List<string> owners = new System.Collections.Generic.List<string>();
    EnumWindows(delegate (IntPtr hwnd, IntPtr lParam) {
      uint owner; GetWindowThreadProcessId(hwnd, out owner);
      if (IsWindowVisible(hwnd) && GetWindow(hwnd, 4) == IntPtr.Zero && !owners.Contains(owner.ToString())) owners.Add(owner.ToString());
      return true;
    }, IntPtr.Zero);
    return string.Join(",", owners.ToArray());
  }

  public static bool Activate(IntPtr hwnd) {
    if (IsIconic(hwnd)) ShowWindow(hwnd, 9);
    // Windows lets a process take the foreground only after input: a bare Alt press first.
    Key(0x12, false, false); Key(0x12, true, false);
    SetForegroundWindow(hwnd);
    Thread.Sleep(100);
    return GetForegroundWindow() == hwnd;
  }

  static void Send(INPUT input) {
    if (SendInput(1, new INPUT[] { input }, Marshal.SizeOf(typeof(INPUT))) != 1) throw new Exception("SendInput failed, error " + Marshal.GetLastWin32Error());
  }

  static bool Extended(ushort vk) {
    // Arrows, Home, End, Page Up/Down, Insert, Delete come from the extended key block.
    return (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x5B;
  }

  static void Key(ushort vk, bool up, bool hold) {
    INPUT input = new INPUT(); input.type = 1;
    input.u.ki.wVk = vk; input.u.ki.wScan = (ushort)MapVirtualKeyW(vk, 0);
    input.u.ki.dwFlags = (up ? 2u : 0u) | (Extended(vk) ? 1u : 0u);
    Send(input);
    if (hold) Thread.Sleep(HoldMs);
  }

  // mods: virtual key codes of the held modifiers, pressed in order and released in reverse.
  public static void Press(ushort vk, ushort[] mods) {
    foreach (ushort m in mods) Key(m, false, false);
    Key(vk, false, true); Key(vk, true, false);
    for (int i = mods.Length - 1; i >= 0; i--) Key(mods[i], true, false);
  }

  public static void Text(string text) {
    foreach (char c in text) {
      foreach (bool up in new bool[] { false, true }) {
        INPUT input = new INPUT(); input.type = 1;
        input.u.ki.wVk = 0; input.u.ki.wScan = c; input.u.ki.dwFlags = 0x4u | (up ? 2u : 0u);
        Send(input);
        Thread.Sleep(HoldMs);
      }
    }
  }

  public static POINT Pointer() { POINT p; GetCursorPos(out p); return p; }

  public static void MoveTo(int x, int y) {
    if (!SetCursorPos(x, y)) throw new Exception("SetCursorPos failed, error " + Marshal.GetLastWin32Error());
  }

  public static void Button(bool up) {
    INPUT input = new INPUT(); input.type = 0; input.u.mi.dwFlags = up ? 0x4u : 0x2u;
    Send(input);
    Thread.Sleep(HoldMs);
  }
}
'@

# Compiled once per source version into the user's temp folder; later calls only load it.
$hash = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($source))).Replace('-', '').Substring(0, 12)
$cacheDir = Join-Path $env:LOCALAPPDATA 'erfana-quality'
$dll = Join-Path $cacheDir "windows-input-$hash.dll"
try {
  if (-not ('ErfanaWinInput' -as [type])) {
    if (-not (Test-Path $dll)) {
      New-Item -ItemType Directory -Force -Path $cacheDir | Out-Null
      $staging = "$dll.$PID.tmp"
      Add-Type -TypeDefinition $source -OutputAssembly $staging -OutputType Library
      Move-Item -Force $staging $dll
    }
    Add-Type -Path $dll
  }
} catch { Write-Json @{ error = "could not build the input helper: $($_.Exception.Message)" }; exit 1 }
[ErfanaWinInput]::DpiAware()

$modifierKeys = @{ shift = 0x10; ctrl = 0x11; alt = 0x12; meta = 0x5B }

function Get-Point([double]$PX, [double]$PY, [string]$Name) {
  if ([double]::IsNaN($PX) -or [double]::IsNaN($PY)) { Fail "-$Name needs -X and -Y" }
  return @([int][Math]::Round($PX), [int][Math]::Round($PY))
}

# 'name pid (parent name pid)', for an error that says which program holds the front.
function Get-ProcessLabel([int]$Id) {
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$Id" -ErrorAction SilentlyContinue
  if ($null -eq $p) { return "$Id" }
  $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)" -ErrorAction SilentlyContinue
  return "$($p.Name) $Id (parent $(if ($parent) { $parent.Name } else { '?' }) $($p.ParentProcessId))"
}

function Assert-KeyTarget {
  if ($TargetPid -le 0) { return }
  $front = [ErfanaWinInput]::ForegroundPid()
  if ($front -ne $TargetPid) { Fail "process $TargetPid does not own the foreground window (front: $(Get-ProcessLabel $front)); refusing key input" }
}

function Assert-PointerTarget($Points) {
  if ($TargetPid -le 0) { return }
  Assert-KeyTarget
  foreach ($p in $Points) {
    $owner = [ErfanaWinInput]::TopLevelPidAt($p[0], $p[1])
    if ($owner -ne $TargetPid) { Fail "the top-level window at $($p[0]),$($p[1]) is $(Get-ProcessLabel $owner)'s, not process $TargetPid's; refusing pointer input" }
  }
}

function Get-Modifiers {
  $out = @()
  foreach ($name in ($Mods -split ',' | Where-Object { $_ -ne '' })) {
    if (-not $modifierKeys.ContainsKey($name)) { Fail "unknown modifier $name" }
    $out += [uint16]$modifierKeys[$name]
  }
  return , [uint16[]]$out
}

function Get-Session {
  $desktop = [ErfanaWinInput]::InputDesktopName()
  $frontPid = [int][ErfanaWinInput]::ForegroundPid()
  $frontApp = $null
  if ($frontPid -gt 0) { try { $frontApp = (Get-Process -Id $frontPid).ProcessName } catch { $frontApp = $null } }
  return [ordered]@{ screenLocked = ($desktop -ne 'Default'); frontApp = $frontApp; frontPid = $(if ($frontPid -gt 0) { $frontPid } else { $null }); inputDesktop = $desktop }
}

function Get-Focused {
  if ($TargetPid -le 0) { Fail '-TargetPid is required' }
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  $element = $null
  try { $element = [Windows.Automation.AutomationElement]::FocusedElement } catch { return [ordered]@{ found = $false; uiaError = $_.Exception.Message } }
  if ($null -eq $element) { return [ordered]@{ found = $false } }
  $current = $element.Current
  if ($current.ProcessId -ne $TargetPid) { return [ordered]@{ found = $false; pid = $current.ProcessId } }
  $out = [ordered]@{ found = $true; pid = $current.ProcessId }
  $role = $current.ControlType.ProgrammaticName -replace '^ControlType\.', ''
  if ($role) { $out.role = $role }
  if ($current.LocalizedControlType) { $out.subrole = $current.LocalizedControlType }
  if ($current.Name) { $out.title = $current.Name }
  # Chromium exposes an HTML element's id as the UI Automation AutomationId.
  if ($current.AutomationId) { $out.identifier = $current.AutomationId; $out.domId = $current.AutomationId }
  return $out
}

# One command. Options come in as parameters (the command line) or a hashtable (serve); the helper
# functions above read them by PowerShell's dynamic scope.
function Invoke-Helper {
  param(
    [string]$Command, [int]$TargetPid = 0, [int]$Code = -1, [string]$Mods = '', [string]$TextB64 = '',
    [double]$X = [double]::NaN, [double]$Y = [double]::NaN, [double]$ToX = [double]::NaN, [double]$ToY = [double]::NaN,
    [int]$Ms = -1, [int]$Steps = -1
  )
  switch ($Command) {
    'trust' {
      # Windows needs no permission to post input; it needs a live input desktop, and the
      # target must not run elevated above us (UIPI) – the first is what can be checked here.
      $desktop = [ErfanaWinInput]::InputDesktopName()
      return ([ordered]@{ axTrusted = $true; postEventAccess = ($desktop -eq 'Default'); inputDesktop = $desktop })
    }
    'session' { return (Get-Session) }
    'activate' {
      if ($TargetPid -le 0) { Fail '-TargetPid is required' }
      if ($null -eq (Get-Process -Id $TargetPid -ErrorAction SilentlyContinue)) { Fail "no running process with id $TargetPid" }
      $hwnd = [ErfanaWinInput]::TopWindowOf([uint32]$TargetPid)
      if ($hwnd -eq [IntPtr]::Zero) {
        $owners = ([ErfanaWinInput]::WindowOwners() -split ',' | ForEach-Object { Get-ProcessLabel ([int]$_) }) -join '; '
        Fail "process $TargetPid has no visible top-level window (windows belong to: $owners)"
      }
      return ([ordered]@{ ok = [ErfanaWinInput]::Activate($hwnd) })
    }
    'key' {
      if ($Code -lt 1 -or $Code -gt 254) { Fail '-Code must be a virtual key code 1..254' }
      $held = Get-Modifiers
      Assert-KeyTarget
      [ErfanaWinInput]::Press([uint16]$Code, $held)
      return ([ordered]@{ ok = $true; code = $Code; mods = @($Mods -split ',' | Where-Object { $_ -ne '' }); target = $(if ($TargetPid -gt 0) { $TargetPid } else { $null }) })
    }
    'text' {
      if ($TextB64 -eq '') { Fail '-TextB64 must not be empty' }
      $text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($TextB64))
      Assert-KeyTarget
      [ErfanaWinInput]::Text($text)
      return ([ordered]@{ ok = $true; length = $text.Length })
    }
    'move' {
      $at = Get-Point $X $Y 'move'
      Assert-PointerTarget @(, $at)
      [ErfanaWinInput]::MoveTo($at[0], $at[1])
      return ([ordered]@{ ok = $true; x = $at[0]; y = $at[1] })
    }
    'click' {
      $at = Get-Point $X $Y 'click'
      Assert-PointerTarget @(, $at)
      $before = [ErfanaWinInput]::Pointer()
      [ErfanaWinInput]::MoveTo($at[0], $at[1])
      Start-Sleep -Milliseconds 20
      [ErfanaWinInput]::Button($false)
      [ErfanaWinInput]::Button($true)
      [ErfanaWinInput]::MoveTo($before.X, $before.Y)
      return ([ordered]@{ ok = $true; x = $at[0]; y = $at[1] })
    }
    'drag' {
      $from = Get-Point $X $Y 'drag'
      $to = Get-Point $ToX $ToY 'drag (-ToX, -ToY)'
      if ($Steps -lt 1 -or $Steps -gt 10000 -or $Ms -lt 0 -or $Ms -gt 600000) { Fail '-Steps 1..10000, -Ms 0..600000' }
      Assert-PointerTarget @($from, $to)
      $before = [ErfanaWinInput]::Pointer()
      [ErfanaWinInput]::MoveTo($from[0], $from[1])
      [ErfanaWinInput]::Button($false)
      $pause = [int]($Ms / $Steps)
      for ($i = 1; $i -le $Steps; $i++) {
        $f = $i / $Steps
        Start-Sleep -Milliseconds $pause
        [ErfanaWinInput]::MoveTo([int]($from[0] + ($to[0] - $from[0]) * $f), [int]($from[1] + ($to[1] - $from[1]) * $f))
      }
      [ErfanaWinInput]::Button($true)
      [ErfanaWinInput]::MoveTo($before.X, $before.Y)
      return ([ordered]@{ ok = $true; steps = $Steps; ms = $Ms })
    }
    'focused' { return (Get-Focused) }
    default { Fail "unknown command '$Command' (trust, session, activate, key, text, move, click, drag, focused)" }
  }
}

if ($Command -eq 'serve') {
  Write-Json ([ordered]@{ ready = $true })
  while ($null -ne ($line = [Console]::In.ReadLine())) {
    try {
      $request = $line | ConvertFrom-Json
      $options = @{}
      if ($null -ne $request.options) { foreach ($p in $request.options.PSObject.Properties) { $options[$p.Name] = $p.Value } }
      if ($options.ContainsKey('Command')) { Fail 'Command is not an option' }
      Write-Json (Invoke-Helper -Command ([string]$request.command) @options)
    } catch [HelperFailure] {
      Write-Json @{ error = $_.Exception.Message }
    } catch {
      Write-Json @{ error = "$($_.Exception.Message)" }
    }
  }
  exit 0
}
try {
  Write-Json (Invoke-Helper -Command $Command -TargetPid $TargetPid -Code $Code -Mods $Mods -TextB64 $TextB64 -X $X -Y $Y -ToX $ToX -ToY $ToY -Ms $Ms -Steps $Steps)
} catch {
  Write-Json @{ error = "$($_.Exception.Message)" }
  exit 1
}
exit 0
