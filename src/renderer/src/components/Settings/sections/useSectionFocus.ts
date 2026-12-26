// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { useEffect, useRef, type RefObject } from 'react'
import { useSettingsStore, type SettingsSection } from '../../../stores/useSettingsStore'

/**
 * Jump to a Settings section (no smooth scroll) and focus its heading when
 * Settings was opened for it.
 *
 * @param section - The section this heading is of
 * @returns The ref for the heading, which needs `tabIndex={-1}`
 */
export function useSectionFocus(section: SettingsSection): RefObject<HTMLHeadingElement> {
  const wanted = useSettingsStore((s) => s.focusSection === section)
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!wanted) return
    headingRef.current?.scrollIntoView({ block: 'start' })
    headingRef.current?.focus({ preventScroll: true })
  }, [wanted])
  return headingRef
}
