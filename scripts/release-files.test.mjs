// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2027 Qodeca sp. z o.o.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { releaseFileErrors } from './release-files.mjs'

const hash = (letter) => letter.repeat(64)
const DMG = `${hash('a')}  erfana-1.2.3-arm64.dmg`
const EXE = `${hash('b')}  erfana-1.2.3-setup.exe`
const DEB = `${hash('c')}  erfana-1.2.3-amd64.deb`
const RPM = `${hash('d')}  erfana-1.2.3-x86_64.rpm`
const check = (lines, tested = [DEB, RPM]) => releaseFileErrors({ version: '1.2.3', sums: `${lines.join('\n')}\n`, linuxSums: tested.join('\n') })

describe('the files of a release, before they are signed', () => {
  it('are the four installers, with the Linux packages that were tested', () => {
    expect(check([DEB, DMG, EXE, RPM])).toEqual([])
  })

  it('are refused when a Linux package was swapped after its test', () => {
    expect(check([DMG, EXE, DEB.replaceAll('c', 'e').replace('.eeb', '.deb'), RPM])).toEqual(['erfana-1.2.3-amd64.deb is not the file that was tested'])
  })

  it('are refused with an extra or a missing file', () => {
    expect(check([DMG, EXE, DEB, RPM, `${hash('f')}  erfana-1.2.3-arm64.deb`])).toEqual(['erfana-1.2.3-arm64.deb does not belong in the release'])
    expect(check([DMG, DEB, RPM])).toEqual(['erfana-1.2.3-setup.exe is missing'])
  })

  it('are refused when nobody says which Linux packages were tested', () => {
    expect(check([DMG, EXE, DEB, RPM], [])).toHaveLength(2)
  })

  it('are checked in the release before the signature', () => {
    const release = readFileSync(join(import.meta.dirname, '..', '.github', 'workflows', 'release.yml'), 'utf8')
    const at = release.indexOf('node ../scripts/release-files.mjs')
    expect(at).toBeGreaterThan(-1)
    expect(at).toBeLessThan(release.indexOf('minisign -S'))
    expect(release).toContain('LINUX_SUMS: ${{ needs.build_linux.outputs.sha256sums }}')
  })
})
