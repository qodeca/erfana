// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The packaged app is Erfana, never "Electron" (engine plan E6).
 *
 * Erfana's own engine is an Electron build, so its zip unpacks as `Electron.app` /
 * `electron.exe` with Electron's demo app and icon. electron-builder renames it from
 * `productName` / `appId`; this check, run by the afterPack hook (scripts/fuses.js),
 * refuses a bundle where that did not happen. Electron's own internal framework
 * (`Electron Framework.framework`) and `process.versions.electron` are not names a
 * user sees and stay as upstream has them (G7 compares that version).
 */
const fs = require('fs')
const path = require('path')

/** One string value from an XML Info.plist, or null. */
function plistString(xml, key) {
  const m = new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(xml)
  return m ? m[1] : null
}

/** Problems with the macOS bundle in `appOutDir`; empty when it is Erfana. */
function macNameProblems(appOutDir, { productName, productFilename = productName, appId }) {
  const problems = []
  const apps = fs.readdirSync(appOutDir).filter((n) => n.endsWith('.app'))
  if (apps.length !== 1 || apps[0] !== `${productFilename}.app`) {
    return [`expected exactly ${productFilename}.app in ${appOutDir}, found [${apps.join(', ')}]`]
  }
  const contents = path.join(appOutDir, apps[0], 'Contents')
  const plistPath = path.join(contents, 'Info.plist')
  const xml = fs.readFileSync(plistPath, 'utf8')
  const want = { CFBundleName: productName, CFBundleDisplayName: productName, CFBundleExecutable: productFilename }
  for (const [key, value] of Object.entries(want)) {
    const v = plistString(xml, key)
    if (v !== value) problems.push(`Info.plist ${key} is ${JSON.stringify(v)}, want ${JSON.stringify(value)}`)
  }
  const id = plistString(xml, 'CFBundleIdentifier')
  if (id !== appId) problems.push(`Info.plist CFBundleIdentifier is ${JSON.stringify(id)}, want ${JSON.stringify(appId)}`)
  const icon = plistString(xml, 'CFBundleIconFile')
  if (!icon || /^electron/i.test(icon)) problems.push(`Info.plist CFBundleIconFile is ${JSON.stringify(icon)}, want Erfana's icon`)
  if (!fs.existsSync(path.join(contents, 'MacOS', productFilename))) problems.push(`Contents/MacOS/${productFilename} is missing`)
  const frameworks = path.join(contents, 'Frameworks')
  const helpers = fs.existsSync(frameworks) ? fs.readdirSync(frameworks).filter((n) => /Helper.*\.app$/.test(n)) : []
  for (const h of helpers) if (!h.startsWith(`${productFilename} Helper`)) problems.push(`helper ${h} is not named "${productFilename} Helper…"`)
  if (fs.existsSync(path.join(contents, 'Resources', 'default_app.asar'))) problems.push("Electron's demo app Resources/default_app.asar is in the bundle")
  return problems
}

/** Problems with the Windows or Linux tree in `appOutDir`; empty when it is Erfana. */
function otherNameProblems(appOutDir, platform, { executable }) {
  const problems = []
  if (/^electron(\.exe)?$/i.test(executable)) problems.push(`the binary is named ${executable}`)
  const stock = platform === 'win32' ? 'electron.exe' : 'electron'
  if (fs.existsSync(path.join(appOutDir, stock))) problems.push(`${stock} is still in ${appOutDir}`)
  if (fs.existsSync(path.join(appOutDir, 'resources', 'default_app.asar'))) problems.push("Electron's demo app resources/default_app.asar is in the bundle")
  return problems
}

/** Throws when the packed app shows Electron's name, id, icon or demo app. */
function assertPackagedName(appOutDir, platform, names) {
  const problems = platform === 'darwin' || platform === 'mas'
    ? macNameProblems(appOutDir, names)
    : otherNameProblems(appOutDir, platform, names)
  if (problems.length) {
    throw new Error(`The packaged app is not named Erfana (engine plan E6):\n  - ${problems.join('\n  - ')}`)
  }
}

module.exports = { assertPackagedName, macNameProblems, otherNameProblems, plistString }
