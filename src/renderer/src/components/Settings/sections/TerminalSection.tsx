// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { useGlobalSettingsStore } from '../../../stores/useGlobalSettingsStore'
import { TEST_IDS } from '../../../constants/testids'
import {
  DEFAULT_TERMINAL_FONT_SIZE,
  TERMINAL_FONT_SIZES,
  terminalFontSize
} from '../../../../../shared/ipc/global-settings-schema'
import { TERMINAL_SECTION_COPY as COPY } from './terminalSectionCopy'

const TITLE_ID = 'settings-terminal-title'
const SELECT_ID = 'terminal-font-size'
const DESCRIPTION_ID = `${SELECT_ID}-description`

/**
 * TerminalSection - the Terminal block of {@link SettingsOverlay}, after Project
 * tree: **Font size** (`terminalPanel.fontSize`). The terminal panel reads the
 * value live. Reuses the overlay's shared global CSS classes.
 *
 * @returns The Terminal settings section.
 */
export function TerminalSection(): JSX.Element {
  const { settings, updateTerminalFontSize } = useGlobalSettingsStore()

  return (
    <section className="settings-section" aria-labelledby={TITLE_ID}>
      <h2 id={TITLE_ID} className="settings-section-title">{COPY.title}</h2>
      <div className="settings-row">
        <div className="settings-field">
          <label htmlFor={SELECT_ID} className="settings-label">{COPY.fontSizeLabel}</label>
          <p id={DESCRIPTION_ID} className="settings-description">{COPY.fontSizeDescription}</p>
        </div>
        <select
          id={SELECT_ID}
          className="settings-select"
          value={terminalFontSize(settings)}
          onChange={(e) => void updateTerminalFontSize(Number(e.target.value))}
          disabled={!settings}
          aria-describedby={DESCRIPTION_ID}
          data-testid={TEST_IDS.SETTINGS_SELECT_TERMINAL_FONT_SIZE}
        >
          {TERMINAL_FONT_SIZES.map((size) => (
            <option key={size} value={size}>
              {COPY.fontSizeOption(size, size === DEFAULT_TERMINAL_FONT_SIZE)}
            </option>
          ))}
        </select>
      </div>
    </section>
  )
}
