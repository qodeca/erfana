// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Types for index.mjs (read by the quality runs under e2e/quality/). */
export type Modifier = 'shift' | 'ctrl' | 'alt' | 'meta' | 'primary'

export interface FocusedElement {
  found: boolean
  role?: string
  subrole?: string
  title?: string
  description?: string
  /** The DOM id: macOS AXDOMIdentifier, Windows the UI Automation AutomationId. */
  domId?: string
  identifier?: string
  pid?: number
  /** AXError codes when nothing was read (e.g. -25204 cannot complete, -25212 no value). */
  axEnableError?: number
  axReadError?: number
}

export interface Injector {
  readonly platform: NodeJS.Platform
  trust(): Promise<{ axTrusted: boolean; postEventAccess: boolean }>
  session(): Promise<{ screenLocked: boolean | null; frontApp: string | null; frontPid: number | null }>
  activate(pid: number): Promise<{ ok: boolean }>
  key(name: string, options?: { mods?: Modifier[]; pid?: number }): Promise<Record<string, unknown>>
  text(text: string, options?: { pid?: number }): Promise<Record<string, unknown>>
  move(x: number, y: number, options?: { pid?: number }): Promise<Record<string, unknown>>
  click(x: number, y: number, options?: { pid?: number }): Promise<Record<string, unknown>>
  drag(from: { x: number; y: number }, to: { x: number; y: number }, options: { ms: number; steps: number; pid?: number }): Promise<Record<string, unknown>>
  focused(pid: number): Promise<FocusedElement>
}

export declare const KEY_NAMES: readonly string[]
export declare const MODIFIER_NAMES: readonly Modifier[]
export declare function macKeyCode(name: string): number
export declare function windowsKeyCode(name: string): number
export declare function resolveModifiers(mods: readonly string[], platform: NodeJS.Platform): string[]
export declare function helperArgs(command: string, options?: Record<string, string | number | undefined>, platform?: NodeJS.Platform): string[]
export declare function windowsRequest(command: string, options?: Record<string, string | number | undefined>): { command: string; options: Record<string, string> }
export declare function parseHelperOutput(stdout: string): Record<string, unknown>
export declare function ensureMacHelper(helperDir: string, cacheDir: string): Promise<string>
export declare function createInjector(options: { platform?: NodeJS.Platform; helperDir: string; cacheDir: string }): Injector
