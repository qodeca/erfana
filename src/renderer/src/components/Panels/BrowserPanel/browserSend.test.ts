// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { sendCapture, templateOf, type SendDeps, type SendRequest } from './browserSend'

const PATHS = { context: '.erfana/browser/captures/c.md', screenshot: '.erfana/browser/captures/c.png', crop: '.erfana/browser/captures/c-crop.png' }
const REQUEST: SendRequest = {
  tabId: 'browser-tab-1',
  captureId: 'a'.repeat(32),
  terminalId: 'terminal-1',
  terminalName: 'Terminal',
  action: 'change',
  instruction: 'Make it blue'
}

function deps(over: Partial<SendDeps> = {}): SendDeps {
  return {
    writeCapture: vi.fn(async () => ({ paths: PATHS })),
    discardCaptureFiles: vi.fn(async () => ({ ok: true })),
    closeSent: vi.fn(async () => ({ ok: true })),
    executePrompt: vi.fn(async () => ({ success: true })),
    ...over
  }
}

describe('sendCapture', () => {
  it('writes the capture, sends the template with @ references and the instruction only, then closes the pick as sent', async () => {
    const d = deps()
    expect(await sendCapture(d, REQUEST)).toEqual({ kind: 'sent', contextPath: PATHS.context })
    expect(d.writeCapture).toHaveBeenCalledWith({ tabId: 'browser-tab-1', captureId: 'a'.repeat(32), terminalId: 'terminal-1' })
    expect(d.executePrompt).toHaveBeenCalledWith(
      'browser-change',
      {
        selectedText: '',
        filePath: '',
        fullDocument: '',
        userInput: 'Make it blue',
        contextRef: `@${PATHS.context}`,
        screenshotRef: `@${PATHS.screenshot}`,
        cropRef: `@${PATHS.crop}`
      },
      'terminal-1'
    )
    expect(d.closeSent).toHaveBeenCalledWith('browser-tab-1', 'a'.repeat(32))
    expect(d.discardCaptureFiles).not.toHaveBeenCalled()
  })

  it('answers the no-terminal guard without asking main', async () => {
    const d = deps()
    expect(await sendCapture(d, { ...REQUEST, terminalId: null })).toEqual({ kind: 'guard', guard: { kind: 'noTerminal', process: null } })
    expect(d.writeCapture).not.toHaveBeenCalled()
  })

  it('passes main\'s guard on, and never asks past it: the request carries no sendAnyway (#530 N2)', async () => {
    const d = deps({ writeCapture: vi.fn(async () => ({ guard: { kind: 'shell' as const, process: 'zsh' } })) })
    expect(await sendCapture(d, REQUEST)).toEqual({ kind: 'guard', guard: { kind: 'shell', process: 'zsh' } })
    expect(d.executePrompt).not.toHaveBeenCalled()
    expect(d.writeCapture).toHaveBeenCalledWith({ tabId: REQUEST.tabId, captureId: REQUEST.captureId, terminalId: 'terminal-1' })
  })

  it('maps main\'s prompt outcome: a refusal at the prompt deletes the files and answers the guard; nothing typed from here', async () => {
    const shell = deps({ executePrompt: vi.fn(async () => ({ success: false, outcome: 'refusedShell' as const, process: 'bash' })) })
    expect(await sendCapture(shell, REQUEST)).toEqual({ kind: 'guard', guard: { kind: 'shell', process: 'bash' } })
    expect(shell.discardCaptureFiles).toHaveBeenCalledWith('browser-tab-1', 'a'.repeat(32))
    expect(shell.closeSent).not.toHaveBeenCalled()
    // A refusal that names no process still answers the shell guard.
    const unnamed = deps({ executePrompt: vi.fn(async () => ({ success: false, outcome: 'refusedShell' as const })) })
    expect(await sendCapture(unnamed, REQUEST)).toEqual({ kind: 'guard', guard: { kind: 'shell', process: null } })
    const none = deps({ executePrompt: vi.fn(async () => ({ success: false, outcome: 'noTerminal' as const, process: null })) })
    expect(await sendCapture(none, REQUEST)).toEqual({ kind: 'guard', guard: { kind: 'noTerminal', process: null } })
    expect(none.discardCaptureFiles).toHaveBeenCalled()
  })

  it('pasted with Enter held back (QG L3): keeps the files the pasted text names and closes the pick as sent', async () => {
    const d = deps({ executePrompt: vi.fn(async () => ({ success: false, outcome: 'pastedEnterFailed' as const, process: 'node' })) })
    expect(await sendCapture(d, REQUEST)).toEqual({ kind: 'pasted', contextPath: PATHS.context })
    expect(d.discardCaptureFiles).not.toHaveBeenCalled()
    expect(d.closeSent).toHaveBeenCalledWith('browser-tab-1', 'a'.repeat(32))
  })

  it('reports a write error or a refused write without sending', async () => {
    const error = deps({ writeCapture: vi.fn(async () => ({ error: 'The disk is full' })) })
    expect(await sendCapture(error, REQUEST)).toEqual({ kind: 'failed', reason: 'The disk is full' })
    const thrown = deps({ writeCapture: vi.fn(async () => Promise.reject(new Error('ipc'))) })
    expect(await sendCapture(thrown, REQUEST)).toEqual({ kind: 'failed', reason: "Erfana couldn't save the capture files" })
    expect(error.executePrompt).not.toHaveBeenCalled()
  })

  it('deletes the written files when the terminal write fails, and keeps the pick open', async () => {
    for (const executePrompt of [vi.fn(async () => ({ success: false })), vi.fn(async () => Promise.reject(new Error('gone')))]) {
      const d = deps({ executePrompt, discardCaptureFiles: vi.fn(async () => Promise.reject(new Error('x'))) })
      expect(await sendCapture(d, REQUEST)).toEqual({ kind: 'failed', reason: "Erfana couldn't type into Terminal" })
      expect(d.discardCaptureFiles).toHaveBeenCalledWith('browser-tab-1', 'a'.repeat(32))
      expect(d.closeSent).not.toHaveBeenCalled()
    }
  })

  it('adds the fenced "where to look" block when main answered where the element is (UAT)', async () => {
    const where = {
      url: 'https://app.test/orders',
      title: 'Orders',
      tag: 'button',
      selectors: ['main > button.save'],
      selectedText: null,
      box: { x: 10, y: 20, width: 100, height: 30 },
      viewport: { width: 800, height: 600 },
      outlined: true,
      source: 'src/Orders.tsx:42'
    }
    const d = deps({ writeCapture: vi.fn(async () => ({ paths: PATHS, where })) })
    expect(await sendCapture(d, REQUEST)).toEqual({ kind: 'sent', contextPath: PATHS.context })
    const variables = vi.mocked(d.executePrompt).mock.calls[0][1]
    expect(variables.contextRef).toBe(`@${PATHS.context}`)
    const block = variables.browserWhere ?? ''
    expect(block).toContain('Source file (reported by the page, confirmed by Erfana to exist in this project): src/Orders.tsx:42')
    expect(block).toContain('Page URL: https://app.test/orders')
    expect(block).toContain('Position: x 10, y 20, 100 × 30 CSS px in a 800 × 600 viewport – outlined in the screenshot')
    expect(block).toMatch(/ERFANA-UNTRUSTED-[0-9a-f]{32}/)
  })

  it('still answers sent when closing the pick fails afterwards: the prompt is already in the terminal', async () => {
    const d = deps({ closeSent: vi.fn(async () => Promise.reject(new Error('tab gone'))) })
    expect(await sendCapture(d, REQUEST)).toEqual({ kind: 'sent', contextPath: PATHS.context })
    expect(d.closeSent).toHaveBeenCalledWith('browser-tab-1', 'a'.repeat(32))
    expect(d.discardCaptureFiles).not.toHaveBeenCalled()
  })

  it('names each action\'s template', () => {
    expect(['explain', 'ask', 'change', 'prompt'].map(a => templateOf(a as never))).toEqual([
      'browser-explain',
      'browser-ask',
      'browser-change',
      'browser-prompt'
    ])
  })
})
