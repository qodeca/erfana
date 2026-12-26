// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { useEffect, type RefObject } from 'react'
import type { Terminal } from '@xterm/xterm'
import { useGlobalSettingsStore } from '../../../../stores/useGlobalSettingsStore'
import { terminalFontSize } from '../../../../../../shared/ipc/global-settings-schema'

/**
 * Keep the live terminal at the text size from Settings (`terminalPanel.fontSize`).
 * Only the letters change here; pass the size to `useTerminalResize`, so that
 * the rows and columns are counted again. Call this hook before that one.
 *
 * @returns The text size in px
 */
export function useTerminalFontSize(xtermRef: RefObject<Terminal | null>, terminalId: string | null): number {
  const fontSize = useGlobalSettingsStore((state) => terminalFontSize(state.settings))
  useEffect(() => {
    if (terminalId && xtermRef.current) xtermRef.current.options.fontSize = fontSize
  }, [xtermRef, terminalId, fontSize])
  return fontSize
}
