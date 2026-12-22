// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Electron `afterExtract` hook – drop Electron's demo app from the unpacked engine.
 *
 * Why: every Electron zip carries `Resources/default_app.asar` (the "Welcome to
 * Electron" app). electron-builder deletes it only when it downloads stock Electron
 * itself; with a custom `electronDist` (Erfana's own engine, engine plan E6/A15) it
 * keeps the bundle as is. The file then ships in Erfana, and the afterPack allowlist
 * (scripts/fuses.js) refuses the build. Removing it here gives the same tree for
 * both engines.
 */
const fs = require('fs')
const path = require('path')

/** The `default_app.asar` paths in an unpacked Electron for this platform. */
function defaultAppPaths(appOutDir, platformName) {
  if (platformName === 'darwin' || platformName === 'mas') {
    return fs.readdirSync(appOutDir)
      .filter((name) => name.endsWith('.app'))
      .map((app) => path.join(appOutDir, app, 'Contents', 'Resources', 'default_app.asar'))
  }
  return [path.join(appOutDir, 'resources', 'default_app.asar')]
}

/** Removes Electron's demo app; returns the paths it removed. */
function removeDefaultApp(appOutDir, platformName) {
  const removed = []
  for (const file of defaultAppPaths(appOutDir, platformName)) {
    if (fs.existsSync(file)) {
      fs.rmSync(file, { force: true })
      removed.push(file)
    }
  }
  return removed
}

module.exports = async function afterExtract(context) {
  const removed = removeDefaultApp(context.appOutDir, context.electronPlatformName)
  for (const file of removed) console.log(`  • afterExtract: removed Electron's demo app ${path.relative(context.appOutDir, file)}`)
}
module.exports.removeDefaultApp = removeDefaultApp
