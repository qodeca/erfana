// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { useGlobalSettingsStore } from '../../../stores/useGlobalSettingsStore'
import { TEST_IDS } from '../../../constants/testids'

const POLLING_INTERVAL_OPTIONS: { value: number; label: string }[] = [
  { value: 3000, label: '3s' },
  { value: 5000, label: '5s' },
  { value: 7000, label: '7s' },
  { value: 10000, label: '10s' }
]

/**
 * GitStatusSection - the Git status block of {@link SettingsOverlay}: the
 * polling fallback and its interval. Reuses the overlay's shared global CSS.
 *
 * @returns The Git status settings section.
 */
export function GitStatusSection(): JSX.Element {
  const { settings, updateGitStatusPollingEnabled, updateGitStatusPollingInterval } = useGlobalSettingsStore()

  return (
    <section className="settings-section" data-testid={TEST_IDS.SETTINGS_SECTION_GIT}>
      <h2 className="settings-section-title">Git status</h2>
      <div className="settings-row">
        <div className="settings-field">
          <label htmlFor="git-polling-enabled" className="settings-label">
            Enable polling fallback
          </label>
          <p className="settings-description">
            Periodically check for git changes when file watchers may be unreliable
          </p>
        </div>
        <input
          type="checkbox"
          id="git-polling-enabled"
          className="settings-checkbox"
          checked={settings?.gitStatus.pollingEnabled ?? true}
          onChange={(e) => updateGitStatusPollingEnabled(e.target.checked)}
          disabled={!settings}
          data-testid={TEST_IDS.SETTINGS_TOGGLE_POLLING}
        />
      </div>
      <div className="settings-row">
        <div className="settings-field">
          <label htmlFor="git-polling-interval" className="settings-label">
            Polling interval
          </label>
          <p className="settings-description">
            How often to check for changes (lower = more responsive, higher = less CPU)
          </p>
        </div>
        <select
          id="git-polling-interval"
          className="settings-select"
          value={settings?.gitStatus.pollingInterval ?? 5000}
          onChange={(e) => updateGitStatusPollingInterval(Number(e.target.value))}
          disabled={!settings || !settings.gitStatus.pollingEnabled}
          data-testid={TEST_IDS.SETTINGS_SELECT_POLLING_INTERVAL}
        >
          {POLLING_INTERVAL_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
    </section>
  )
}
