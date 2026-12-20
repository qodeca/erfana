// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Real OS keys and clicks on Windows, through user32 `SendInput` – the Windows counterpart of `xdotool` in the
 * real-key e2e specs. Input goes to the OS foreground window, as a user's keys do, so a spec that uses it takes
 * the exclusive OS-focus lock (`needsOsFocus`, `e2e/fixtures/osFocusLock.ts`).
 *
 * One Windows PowerShell process per spec file compiles the helper once and then reads one JSON command per line
 * on stdin and answers `ok` or `err <message>`, so a key costs no process start. The process is per-monitor DPI
 * aware, so click points are physical screen pixels: convert window DIPs with `screen.dipToScreenPoint` in main.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'

const CSHARP = String.raw`
using System;
using System.Runtime.InteropServices;
using System.Threading;
public static class ErfanaRealInput {
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint count, INPUT[] inputs, int size);
  [DllImport("user32.dll", SetLastError = true)] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern short VkKeyScanW(char c);
  [DllImport("user32.dll")] static extern uint MapVirtualKeyW(uint code, uint mapType);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  public static void DpiAware() { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
  static void Send(INPUT input) {
    if (SendInput(1, new INPUT[] { input }, Marshal.SizeOf(typeof(INPUT))) != 1) throw new Exception("SendInput failed, error " + Marshal.GetLastWin32Error());
  }
  static void Key(ushort vk, bool up) {
    INPUT input = new INPUT(); input.type = 1;
    input.u.ki.wVk = vk; input.u.ki.wScan = (ushort)MapVirtualKeyW(vk, 0); input.u.ki.dwFlags = up ? 2u : 0u;
    Send(input);
  }
  // mods: 1 Shift, 2 Ctrl, 4 Alt (the high byte of VkKeyScanW).
  public static void Tap(ushort vk, int mods) {
    if ((mods & 2) != 0) Key(0x11, false); if ((mods & 4) != 0) Key(0x12, false); if ((mods & 1) != 0) Key(0x10, false);
    // A 20 ms hold: on macOS a key with no hold lost 4 of 60 presses (M4).
    Key(vk, false); Thread.Sleep(20); Key(vk, true);
    if ((mods & 1) != 0) Key(0x10, true); if ((mods & 4) != 0) Key(0x12, true); if ((mods & 2) != 0) Key(0x11, true);
  }
  public static void Type(string text, int delayMs) {
    foreach (char c in text) {
      short scan = VkKeyScanW(c);
      if (scan == -1) throw new Exception("no key on this keyboard layout for '" + c + "'");
      Tap((ushort)(scan & 0xff), (scan >> 8) & 7);
      Thread.Sleep(delayMs);
    }
  }
  public static void MoveTo(int x, int y) {
    if (!SetCursorPos(x, y)) throw new Exception("SetCursorPos failed, error " + Marshal.GetLastWin32Error());
  }
  // right: the right button (MOUSEEVENTF_RIGHTDOWN/UP) instead of the left one.
  public static void Button(bool up, bool right) {
    INPUT input = new INPUT(); input.type = 0;
    input.u.mi.dwFlags = right ? (up ? 0x10u : 0x8u) : (up ? 0x4u : 0x2u);
    Send(input);
  }
  public static void Click(int x, int y, bool right) {
    MoveTo(x, y);
    Thread.Sleep(30);
    Button(false, right); Thread.Sleep(20); Button(true, right);
  }
  // A left-button drag in 'steps' moves over 'ms' milliseconds.
  public static void Drag(int x, int y, int toX, int toY, int steps, int ms) {
    MoveTo(x, y);
    Thread.Sleep(30);
    Button(false, false);
    for (int i = 1; i <= steps; i++) {
      Thread.Sleep(ms / steps);
      MoveTo(x + (toX - x) * i / steps, y + (toY - y) * i / steps);
    }
    Thread.Sleep(30);
    Button(true, false);
  }
}
`

const LOOP = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
${CSHARP}
'@
[ErfanaRealInput]::DpiAware()
[Console]::Out.WriteLine('ready'); [Console]::Out.Flush()
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    $c = $line | ConvertFrom-Json
    switch ($c.op) {
      'type' { [ErfanaRealInput]::Type([string]$c.text, [int]$c.delay) }
      'key' { [ErfanaRealInput]::Tap([uint16]$c.vk, [int]$c.mods) }
      'click' { [ErfanaRealInput]::Click([int]$c.x, [int]$c.y, [bool]$c.right) }
      'drag' { [ErfanaRealInput]::Drag([int]$c.x, [int]$c.y, [int]$c.toX, [int]$c.toY, [int]$c.steps, [int]$c.ms) }
      'move' { [ErfanaRealInput]::MoveTo([int]$c.x, [int]$c.y) }
      'down' { [ErfanaRealInput]::MoveTo([int]$c.x, [int]$c.y); [ErfanaRealInput]::Button($false, $false) }
      'up' { [ErfanaRealInput]::Button($true, $false) }
      default { throw "unknown op $($c.op)" }
    }
    [Console]::Out.WriteLine('ok')
  } catch { [Console]::Out.WriteLine('err ' + ($_.Exception.Message -replace '\\s+', ' ')) }
  [Console]::Out.Flush()
}
`

/** The key names the real-key specs use, as xdotool spells them. */
const KEYS: Record<string, { vk: number; mods: number }> = {
  'ctrl+a': { vk: 0x41, mods: 2 },
  'ctrl+f': { vk: 0x46, mods: 2 },
  Return: { vk: 0x0d, mods: 0 },
  Escape: { vk: 0x1b, mods: 0 }
}

const START_MS = 60_000
const COMMAND_MS = 60_000

export class WindowsRealInput {
  private readonly pending: Array<{ resolve(line: string): void }> = []
  private readonly child: ChildProcessWithoutNullStreams

  private constructor(child: ChildProcessWithoutNullStreams) {
    this.child = child
    createInterface({ input: child.stdout }).on('line', (line) => this.pending.shift()?.resolve(line))
  }

  /** Start the helper and wait until it has compiled. */
  static async start(): Promise<WindowsRealInput> {
    const encoded = Buffer.from(LOOP, 'utf16le').toString('base64')
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { windowsHide: true })
    let stderr = ''
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()))
    const input = new WindowsRealInput(child)
    const first = await input.next(START_MS, () => `the input helper did not start: ${stderr.trim()}`)
    if (first !== 'ready') throw new Error(`the input helper did not start: ${first} ${stderr.trim()}`)
    return input
  }

  private next(capMs: number, why: () => string): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(why())), capMs)
      this.pending.push({ resolve: (line) => (clearTimeout(timer), resolve(line)) })
    })
  }

  private async run(command: object): Promise<void> {
    const answer = this.next(COMMAND_MS, () => `the input helper did not answer ${JSON.stringify(command)}`)
    this.child.stdin.write(JSON.stringify(command) + '\n')
    const line = await answer
    if (line !== 'ok') throw new Error(`real input ${JSON.stringify(command)} failed: ${line}`)
  }

  /** Type `text` with real key presses, 25 ms apart (as `xdotool type --delay 25`). */
  type(text: string): Promise<void> {
    return this.run({ op: 'type', text, delay: 25 })
  }

  /** Press one key or chord, named as xdotool names it (`ctrl+a`, `Return`, `Escape`). */
  key(name: string): Promise<void> {
    const key = KEYS[name]
    if (key === undefined) throw new Error(`no Windows key for '${name}': add it to KEYS`)
    return this.run({ op: 'key', ...key })
  }

  /** A real click (left, or right with `right`) at a physical screen point. */
  click(x: number, y: number, { right = false }: { right?: boolean } = {}): Promise<void> {
    return this.run({ op: 'click', x, y, right })
  }

  /** Move the pointer to a physical screen point (with the button held, this is a drag step). */
  move(x: number, y: number): Promise<void> {
    return this.run({ op: 'move', x, y })
  }

  /** Press the left button at a physical screen point, for a drag driven step by step with {@link move}. */
  down(x: number, y: number): Promise<void> {
    return this.run({ op: 'down', x, y })
  }

  /** Release the left button where the pointer is. */
  up(): Promise<void> {
    return this.run({ op: 'up' })
  }

  /** A real left-button drag between physical screen points, in `steps` moves over `ms`. */
  drag(from: { x: number; y: number }, to: { x: number; y: number }, { steps = 10, ms = 300 }: { steps?: number; ms?: number } = {}): Promise<void> {
    return this.run({ op: 'drag', x: from.x, y: from.y, toX: to.x, toY: to.y, steps: Math.max(1, steps), ms: Math.max(0, ms) })
  }

  stop(): void {
    this.child.stdin.end()
    this.child.kill()
  }
}
