// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Tests for the commands of `npm run manual` that belong to one round: app, do, result, finding, second-look, report.
 * Each test names the break it catches. The driver is a stand-in: no test moves a real mouse.
 */
import { execFile, spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appEnv, buildMark, programMark, runs, screenNotes } from './lib/app.mjs'
import { coverAt, findControl, makeHands, parseChain, parseKey } from './lib/hands.mjs'
import { REASONS, add, chainLog, checkFinding, checkResult, checkRulings, currentRound, isPaused, goOn, nextLook, nextPicture, oneAtATime, pause, readJournal, summary, takeMouse, waiting, writeMeta, writeResults } from './lib/record.mjs'
import { CATEGORIES, casesOf } from './lib/categories.mjs'
import { roundCommands } from './lib/commands.mjs'
import { LIMIT, makeReport, privateAddress, saveReport, withoutPerson } from './lib/report.mjs'
import { openDriver } from './lib/driver.mjs'
import { doneIn, readCases } from './lib/cases.mjs'

let round
beforeEach(() => {
  round = fs.mkdtempSync(path.join(os.tmpdir(), 'erfana-round-'))
  fs.mkdirSync(path.join(round, 'pictures'))
})
afterEach(() => fs.rmSync(round, { recursive: true, force: true }))

describe('the Erfana under test', () => {
  it('gets no key of the tester and a home of its own (catches: a secret in the terminal of the app)', () => {
    const env = appEnv({ Path: 'x', OPENAI_API_KEY: 'k', GH_TOKEN: 't', LC_GITHUB_TOKEN: 't', USERPROFILE: 'C:\\me', HOME: '/me', LC_ALL: 'C' }, 'C:\\r\\home', 'win32')
    expect(env).toEqual({ Path: 'x', LC_ALL: 'C', HOME: 'C:\\r\\home', USERPROFILE: 'C:\\r\\home', APPDATA: 'C:\\r\\home\\AppData\\Roaming', LOCALAPPDATA: 'C:\\r\\home\\AppData\\Local' })
  })

  it.each(['darwin', 'linux'])('moves the config folders too on %s, and keeps the display (catches: settings in ~/.config)', (platform) => {
    const env = appEnv({ DISPLAY: ':0', XDG_CONFIG_HOME: '/me/.config' }, '/r/home', platform)
    expect(env).toMatchObject({ DISPLAY: ':0', HOME: '/r/home', XDG_CONFIG_HOME: '/r/home/.config', XDG_DATA_HOME: '/r/home/.local/share' })
  })

  it('is known by its data folder, not by the number alone (catches: a stop of a stranger that got the number)', () => {
    fs.writeFileSync(path.join(round, 'app.json'), JSON.stringify({ pid: 77 }))
    expect(runs(round, () => `electron . --user-data-dir=${path.join(round, 'userdata')}`)).toBe(77)
    expect(runs(round, () => 'notepad.exe')).toBe(null)
    expect(runs(round, () => '', () => false)).toBe(null)
    expect(() => runs(round, () => '', () => true)).toThrow(/not clear/)
    // The number now belongs to a process of the system, which this user may not signal.
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => { throw Object.assign(new Error('no'), { code: 'EPERM' }) })
    expect(runs(round, () => '')).toBe(null)
    kill.mockRestore()
  })

  it('warns about Remote Desktop and Wayland (catches: a tooltip called missing because the pointer jumps)', () => {
    expect(screenNotes({ SESSIONNAME: 'RDP-Tcp#0' }, 'win32').join()).toContain('Remote Desktop')
    expect(screenNotes({ XDG_SESSION_TYPE: 'wayland' }, 'linux').join()).toContain('cannot place windows')
    expect(screenNotes({}, 'darwin')).toEqual([])
  })
})

describe('the build in out/', () => {
  const put = (file, text, time) => {
    fs.mkdirSync(path.dirname(path.join(round, file)), { recursive: true })
    fs.writeFileSync(path.join(round, file), text)
    fs.utimesSync(path.join(round, file), time, time)
  }
  it('is refused when the code is newer, and another build has another mark (catches: a PASS for code that never ran)', () => {
    expect(() => buildMark(round)).toThrow(/no build/)
    put('src/a.ts', 'a', 100)
    put('src/a.test.ts', 'a', 900)
    put('out/main/index.js', 'one', 200)
    expect(() => buildMark(round)).toThrow(/preload/)
    put('out/preload/index.js', 'p', 200)
    put('out/renderer/index.html', 'r', 200)
    const mark = buildMark(round)
    put('out/renderer/b.js', 'b', 200)
    expect(buildMark(round)).not.toBe(mark)
    put('src/a.ts', 'b', 300)
    expect(() => buildMark(round)).toThrow(/older than/)
    // The build stopped after its first part.
    put('out/main/index.js', 'two', 400)
    expect(() => buildMark(round)).toThrow(/older than/)
  })

  it('must be the one of the results that are there (catches: two builds in one report)', async () => {
    const dir = path.join(round, '.local/manual-test/r')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'round.json'), JSON.stringify({ id: 'r', started: '1', mark: 'another' }))
    add(dir, pass())
    for (const f of ['main/index.js', 'preload/index.js', 'renderer/index.html']) put(`out/${f}`, 'x', 200)
    put('src/a.ts', 'a', 100)
    await expect(roundCommands(round, '').app(['start'])).rejects.toThrow(/another build/)
  })

  it('of a Mac app is known by its program, not by its folder (catches: an update that stays unseen)', () => {
    put('Erfana.app/Contents/MacOS/Erfana', 'one', 200)
    const mark = programMark(path.join(round, 'Erfana.app'))
    put('Erfana.app/Contents/MacOS/Erfana', 'three', 300)
    expect(programMark(path.join(round, 'Erfana.app'))).not.toBe(mark)
  })
})

describe('the words of a chain', () => {
  it('reads actions, options and mod (catches: Ctrl sent on a Mac)', () => {
    expect(parseChain(['click', 'old.md', '+right', 'look', 'menu'])).toEqual([
      { name: 'click', args: ['old.md'], options: ['right'] }, { name: 'look', args: ['menu'], options: [] }
    ])
    expect(parseKey('mod+shift+=', 'darwin')).toEqual({ key: '=', modifiers: ['cmd', 'shift'] })
    expect(parseKey('mod+s', 'linux').modifiers).toEqual(['ctrl'])
    expect(parseKey('ctrl+alt+r', 'win32')).toEqual({ key: 'r', modifiers: ['ctrl', 'alt'] })
    expect(parseKey('alt', 'win32')).toEqual({ key: 'alt', modifiers: [] })
    expect(parseKey('ctrl++', 'win32')).toEqual({ key: '+', modifiers: ['ctrl'] })
  })

  it('refuses what the driver would read as something else (catches: Ctrl+plus typed as Ctrl+A)', () => {
    for (const key of ['ctrl+plus', 'win+r', 'alt+tab', 'cmd+tab', 'ctrl', 'cmd+space', 'ctrl+escape']) expect(() => parseKey(key, 'darwin'), key).toThrow()
    expect(() => parseKey('cmd+r', 'win32')).toThrow(/only a Mac/)
    expect(() => parseChain(['click', 'x', '+cmd'], 'linux')).toThrow(/only a Mac/)
    for (const key of ['cmd+shift+q', 'shift+cmd+q', 'option+cmd+shift+q', 'ctrl+cmd+q', 'cmd+shift+4', 'ctrl+left', 'ctrl+f2', 'cmd+f5', 'f11']) expect(() => parseKey(key, 'darwin'), key).toThrow(/belongs to the system/)
    for (const key of ['alt+f2', 'alt+f1', 'ctrl+alt+t', 'ctrl+alt+f3', 'alt+ctrl+l', 'ctrl+alt+delete', 'shift+alt']) expect(() => parseKey(key, 'linux'), key).toThrow(/belongs to the system/)
    // What Erfana itself uses must still go.
    for (const key of ['ctrl+alt+r', 'ctrl+alt+m', 'alt+f9', 'alt+shift+f9', 'alt+left', 'alt+f4', 'f11', 'ctrl+shift+i', 'ctrl+left']) expect(() => parseKey(key, 'win32'), key).not.toThrow()
    for (const key of ['cmd+q', 'cmd+option+r', 'cmd+option+c', 'cmd+option+m', 'ctrl+cmd+f', 'cmd+shift+c', 'option+up']) expect(() => parseKey(key, 'darwin'), key).not.toThrow()
    expect(() => parseChain(['press', 'x'])).toThrow(/is not an action/)
    expect(() => parseChain(['toString'])).toThrow(/is not an action/)
    expect(() => parseChain(['tap', '10'])).toThrow(/needs 2/)
    expect(() => parseChain(['tap', '10', 'b'])).toThrow(/not a number/)
    expect(() => parseChain(['look', '../../x'])).toThrow(/letters, digits/)
  })
})

const control = (label, x, y, w = 40, h = 20, role = 'Button') => ({ label, role, screenshot_frame: { x, y, w, h } })
const SIZE = { width: 1000, height: 800 }

describe('the driver', () => {
  const fake = (code) => fs.writeFileSync(path.join(round, '.mcp.json'), JSON.stringify({ mcpServers: { 'ui-driver': { command: process.execPath, args: ['-e', code] } } }))
  const ANSWER = "const say=(m)=>console.log(JSON.stringify(m));require('readline').createInterface({input:process.stdin}).on('line',(l)=>{const m=JSON.parse(l);if(m.method==='initialize')say({id:m.id,result:{}});else if(m.id)"

  it('says why it stopped, and a close after that comes back (catches: a crash that looks like success)', async () => {
    fake(`${ANSWER}{console.error('broken');process.exit(3)}})`)
    const driver = await openDriver(round)
    await expect(driver.call('click')).rejects.toThrow(/stopped.*broken/)
    await expect(driver.call('click')).rejects.toThrow(/stopped.*broken/)
    await driver.close()
    fake("console.error('no driver');process.exit(1)")
    await expect(openDriver(round)).rejects.toThrow(/no driver/)
  })
})

describe('a click by name', () => {
  it('takes only the whole name (catches: "Close" that presses "Close project")', () => {
    expect(() => findControl([control('Close project', 0, 0)], 'Close', {}, SIZE)).toThrow(/Near: Button "Close project"/)
    expect(findControl([control('Close project', 0, 0), control('Close', 100, 100)], 'Close', {}, SIZE)).toMatchObject({ x: 120, y: 110 })
  })

  it('refuses two controls until one is named, and takes the inner one of a pair (catches: the wrong button)', () => {
    const two = [control('Open', 0, 0), control('Open', 200, 0, 40, 20, 'AXButton')]
    expect(() => findControl(two, 'Open', {}, SIZE)).toThrow(/fits 2 controls/)
    expect(findControl(two, 'Open', { nth: 2 }, SIZE).x).toBe(220)
    expect(findControl([control('a.md', 0, 0, 300, 30, 'TreeItem'), control('a.md', 30, 5, 50, 20, 'Text')], 'a.md', {}, SIZE).x).toBe(55)
  })

  it('refuses a control that is not visible (catches: a click on a tree row far below that opens nothing)', () => {
    expect(() => findControl([control('z.md', 10, 900)], 'z.md', {}, SIZE)).toThrow(/Scroll to it/)
  })

  it('sees the window of another program above the place (catches: a click in the window of the owner)', () => {
    const own = { pid: 1, z_index: 2, bounds: { x: 0, y: 0, width: 500, height: 500 } }
    const other = { pid: 2, z_index: 3, bounds: { x: 0, y: 0, width: 100, height: 100 }, app_name: 'Mail' }
    expect(coverAt([own, other], own, 50, 50)).toBe(other)
    expect(coverAt([own, other], own, 150, 50)).toBeUndefined()
    expect(coverAt([own, { ...other, z_index: 1 }], own, 50, 50)).toBeUndefined()
    expect(coverAt([own, { ...other, app_name: 'cua-driver.exe' }], own, 50, 50)).toBeUndefined()
    // A password box of macOS floats above all normal windows; the Dock always does.
    expect(coverAt([own, { ...other, z_index: 0, layer: 1000, app_name: 'SecurityAgent' }], own, 50, 50)).toBeDefined()
    expect(coverAt([own, { ...other, layer: 20, app_name: 'Dock' }], own, 50, 50)).toBeUndefined()
  })
})

/** A driver with one Erfana window, and a second program that can lie in front of it. */
function fakeDriver({ inFront = false, comesAfter = Infinity, comesWith = 'type_text', yields = false, dialog = false, floating = false, beside = false, name: floater = 'SecurityAgent', refuses = {}, elements = [control('Save', 100, 100)], pointer = { x: 500, y: 400 } } = {}) {
  const calls = []
  const bounds = { x: 0, y: 0, width: 1000, height: 800 }
  const own = { pid: 1, window_id: 10, title: 'smoke | ERFANA v1', z_index: 1, bounds, is_on_screen: true }
  const other = { pid: 2, window_id: 20, title: 'Mail', z_index: 5, bounds, is_on_screen: true }
  return {
    calls,
    async call(name, args) {
      calls.push({ name, args })
      const there = (inFront && !(yields && calls.some((c) => c.name === 'bring_to_front'))) || calls.filter((c) => c.name === comesWith).length >= comesAfter
      const data = {
        list_windows: { windows: args.pid ? [own] : [own, ...(dialog ? [{ ...own, window_id: 11, title: 'Open', z_index: 9, bounds: { x: 0, y: 0, width: 300, height: 200 } }] : []), ...(there ? [other] : []), ...(floating ? [{ ...other, z_index: 0, layer: 1000, app_name: floater, ...(beside && { bounds: { x: 1500, y: 0, width: 300, height: 200 } }) }] : [])] },
        get_window_state: { window_bounds: bounds, screenshot_width: 1000, screenshot_height: 800, elements },
        get_desktop_state: args.metadata_only === 'display' ? { width: 1920, height: 1080 } : pointer
      }[name] ?? {}
      return refuses[name] ? { error: true, text: refuses[name], data: {} } : { error: false, text: '', data }
    }
  }
}
const hands = (driver, o = {}) => makeHands(driver, { pid: 1, platform: 'win32', settle: 0, picture: (n) => `${n}.png`, ...o })
const sent = (driver) => driver.calls.filter((c) => ['click', 'type_text', 'press_key', 'drag', 'scroll'].includes(c.name))

describe('the real mouse and keyboard', () => {
  it('presses the middle of the control, in the foreground (catches: a background event that no user can make)', async () => {
    const driver = fakeDriver()
    await hands(driver)(parseChain(['click', 'Save', '+double']))
    expect(sent(driver)).toEqual([{ name: 'click', args: expect.objectContaining({ x: 120, y: 110, count: 2, button: 'left', delivery_mode: 'foreground', window_id: 10 }) }])
  })

  it.each([['click', 'Save'], ['tap', '5', '5'], ['type', 'secret'], ['key', 'enter'], ['drag', '1', '1', '9', '9'], ['scroll', '5', '5', 'down', '3'], ['hoverclick', '5', '5']])(
    'sends no %s while another program is in front (catches: text typed into the window of the owner)', async (...words) => {
      const driver = fakeDriver({ inFront: true })
      await expect(hands(driver)(parseChain(words))).rejects.toThrow(/another program/)
      expect(sent(driver)).toEqual([])
    })

  it('sends nothing when the order of the windows is not known (catches: a press into a window that lies over Erfana)', async () => {
    for (const z_index of [undefined, null]) {
      const driver = fakeDriver()
      const call = driver.call
      driver.call = async (name, args) => {
        const answer = await call(name, args)
        return name === 'list_windows' ? { ...answer, data: { windows: answer.data.windows.map((w) => ({ ...w, z_index })) } } : answer
      }
      await expect(hands(driver)(parseChain(['tap', '5', '5']))).rejects.toThrow(/which window lies on top/)
      expect(sent(driver)).toEqual([])
    }
  })

  it('waits for the window of an Erfana that starts slowly (catches: a round that fails at its first step)', async () => {
    const driver = fakeDriver()
    const call = driver.call
    let asked = 0
    driver.call = async (name, args) => (name === 'list_windows' && ++asked <= 50 ? { error: false, text: '', data: { windows: [] } } : call(name, args))
    await hands(driver)(parseChain(['tap', '5', '5']))
    expect(sent(driver)).toHaveLength(1)
  })

  it('stops at the first action that the driver refuses (catches: text typed after a click that did not happen)', async () => {
    const driver = fakeDriver({ refuses: { click: 'no permission' } })
    await expect(hands(driver)(parseChain(['tap', '5', '5', 'type', 'x']))).rejects.toThrow(/no permission/)
    expect(sent(driver).map((c) => c.name)).toEqual(['click'])
  })

  it('goes on when a press opened a dialog, and says so (catches: a good press called a fault)', async () => {
    const lines = []
    await hands(fakeDriver({ refuses: { click: 'foreground_unavailable' } }), { log: (e) => lines.push(e) })(parseChain(['tap', '5', '5']))
    expect(lines).toEqual([expect.objectContaining({ ok: true, said: expect.stringMatching(/Look if the press arrived/) })])
  })

  it.each(['see', 'gone'])('fails at "%s" when the driver does not find it so (catches: a check that always passes)', async (word) => {
    await expect(hands(fakeDriver({ refuses: { run_steps: 'did not hold' } }))(parseChain([word, 'Saved']))).rejects.toThrow(/15 seconds/)
  })

  it('sends nothing while a box of the system floats over Erfana (catches: Enter that answers a password box)', async () => {
    for (const o of [{}, ...['SecurityAgent', 'coreautha', 'CoreServicesUIAgent', 'UserNotificationCenter'].map((name) => ({ beside: true, name }))]) {
      const driver = fakeDriver({ floating: true, ...o })
      await expect(hands(driver)(parseChain(['key', 'enter']))).rejects.toThrow(/another program/)
      expect(sent(driver)).toEqual([])
    }
    const clock = fakeDriver({ floating: true, beside: true, name: 'Clock' })
    await hands(clock)(parseChain(['key', 'enter']))
    expect(sent(clock)).toHaveLength(1)
  })

  it('does not take the front back in the middle of a chain (catches: a password of the owner typed into the test)', async () => {
    const driver = fakeDriver({ comesAfter: 1 })
    await expect(hands(driver)(parseChain(['type', 'x'.repeat(450)]))).rejects.toThrow(/came to the front/)
    expect(sent(driver)).toHaveLength(1)
    expect(driver.calls.some((c) => c.name === 'bring_to_front')).toBe(false)
  })

  it('looks who is in front after the slow picture, not before it (catches: a scroll that takes the front from a person)', async () => {
    for (const words of [['drag', '5', '5', '9', '9'], ['scroll', '5', '5', 'down', '3'], ['hover', '5', '5', 'x']]) {
      const driver = fakeDriver({ comesAfter: 1, comesWith: 'get_window_state' })
      await expect(hands(driver)(parseChain(words))).rejects.toThrow(/came to the front/)
      expect(driver.calls.filter((c) => ['scroll', 'click', 'drag'].includes(c.name))).toEqual([])
    }
  })

  it('sends nothing to a place under another window, also when a dialog of Erfana is in front (catches: a press into Mail)', async () => {
    const driver = fakeDriver({ inFront: true, dialog: true })
    await expect(hands(driver)(parseChain(['tap', '900', '700']))).rejects.toThrow(/lies over this place/)
    await expect(hands(driver, { platform: 'darwin' })(parseChain(['hover', '900', '700', 'x']))).rejects.toThrow(/lies over this place/)
    expect(driver.calls.filter((c) => ['click', 'hover'].includes(c.name))).toEqual([])
  })

  it('comes to the front one time, at the start of a chain (catches: a chain that can never begin)', async () => {
    const driver = fakeDriver({ inFront: true, yields: true })
    await hands(driver)(parseChain(['type', 'a', 'type', 'b']))
    expect(sent(driver)).toHaveLength(2)
    expect(driver.calls.filter((c) => c.name === 'bring_to_front')).toHaveLength(1)
  })

  it('leaves the front to a person who took it during a wait, and reads a pause in a slow click (catches: their keys in the test)', async () => {
    const driver = fakeDriver({ comesAfter: 1, comesWith: 'run_steps' })
    await expect(hands(driver)(parseChain(['see', 'x', 'type', 'a']))).rejects.toThrow(/came to the front/)
    expect(sent(driver)).toEqual([])
    const slow = fakeDriver()
    await expect(hands(slow, { paused: () => slow.calls.some((c) => c.name === 'get_window_state') })(parseChain(['click', 'Save']))).rejects.toThrow(/paused/)
    expect(sent(slow)).toEqual([])
  })

  it('refuses a drag that ends outside Erfana (catches: a file dropped into another program)', async () => {
    const driver = fakeDriver()
    await expect(hands(driver)(parseChain(['drag', '10', '10', '2500', '10']))).rejects.toThrow(/outside the window/)
    expect(sent(driver)).toEqual([])
  })

  it('stops before the next action when a person wants the mouse (catches: a pause that waits for the end)', async () => {
    const driver = fakeDriver()
    let steps = 0
    await expect(hands(driver, { paused: () => steps > 0, log: () => steps++ })(parseChain(['type', 'a', 'type', 'b']))).rejects.toThrow(/paused/)
    expect(sent(driver)).toHaveLength(1)
  })

  it('presses in the window of Erfana on a Mac, whatever the session is called (catches: a press on the whole desktop)', async () => {
    const driver = fakeDriver()
    await hands(driver, { remote: true, platform: 'darwin' })(parseChain(['hoverclick', '5', '5']))
    expect(sent(driver)).toEqual([{ name: 'click', args: expect.objectContaining({ window_id: 10, x: 5, y: 5 }) }])
  })

  it('puts the window back after a hover over Remote Desktop, and refuses a pointer at the edge (catches: a click on the taskbar)', async () => {
    const driver = fakeDriver()
    await hands(driver, { remote: true })(parseChain(['hover', '30', '40', 'tip']))
    const frames = driver.calls.filter((c) => c.name === 'set_window_frame').map((c) => [c.args.x, c.args.y])
    expect(frames).toEqual([[467, 357], [470, 360], [0, 0]])
    const edge = fakeDriver({ pointer: { x: 500, y: 1079 } })
    await expect(hands(edge, { remote: true })(parseChain(['hoverclick', '30', '40']))).rejects.toThrow(/edge of the screen/)
    expect(sent(edge)).toEqual([])
  })
})

const scenario = { id: 'ED-S1', start: '**Start:** x', covers: [] }
const CASES = [
  { id: 'ED-S1.1', who: 'Agent', os: 'any', steps: 'Type. Shell: `cat a.md`', expected: 'saved', scenario },
  { id: 'ED-S1.2', who: 'Agent', os: 'any', steps: 'Look', expected: 'a tree', scenario },
  { id: 'ED-S1.3', who: 'Person', os: 'any', steps: 'Look', expected: 'x. **KNOWN:** y', scenario }
]
const FAULT = {
  about: 'fault', title: 'Text is lost', start: 's', steps: ['a'], expected: 'e', why: 'w', actual: 'a', harm: 'h',
  severity: 'high', safety: false, seen: 2, tried: 2, cases: ['ED-S1.2'], pictures: ['0001-a.png']
}
const state = () => summary(readJournal(round))
const pass = (o = {}) => ({ kind: 'result', case: 'ED-S1.2', result: 'PASS', saw: 'the tree shows a.md', pictures: ['0001-a.png'], ...o })
const aPicture = (file = '0001-a.png') => {
  fs.writeFileSync(path.join(round, 'pictures', file), 'png')
  add(round, { kind: 'picture', file, before: ['click "x"'] })
}

describe('a result', () => {
  beforeEach(() => aPicture())

  it('is no PASS without words, a picture of this round and the disk (catches: a good mark for something nobody saw)', () => {
    const check = (o) => () => checkResult(pass(o), CASES, state())
    expect(check({})).not.toThrow()
    for (const saw of ['', 'works', 'As expected.', 'all ok', 'it works fine', 'all good here', 'Looks good, works as expected.', '👍 👍 👍', 'the app works fine', 'looks good now', 'seems fine here', 'works as it should', 'all tests passed']) expect(check({ saw }), saw).toThrow(/say what stood/)
    for (const saw of ['Counter shows 42', '3 tabs open', 'Zoom is 110%', 'Tab shows ●', 'It is saved', 'Right panel is here']) expect(check({ saw }), saw).not.toThrow()
    expect(check({ pictures: [] })).toThrow(/name a picture/)
    expect(check({ pictures: ['0009-b.png'] })).toThrow(/no picture/)
    expect(check({ case: 'ED-S1.1' })).toThrow(/--disk/)
    expect(check({ case: 'ED-S1.1', disk: ' ' })).toThrow(/--disk/)
    expect(check({ case: 'ED-S1.1', disk: 'hello' })).not.toThrow()
    expect(check({ case: 'ED-S1.3' })).toThrow(/needs a person/)
    expect(check({ case: 'ED-S9.9' })).toThrow(/no case/)
    expect(check({ case: 'X-NEW-USER' })).not.toThrow()
    const mac = [{ ...CASES[1], os: 'mac' }]
    expect(() => checkResult(pass(), mac, state(), 'win')).toThrow(/another system/)
    expect(() => checkResult(pass(), mac, state(), 'mac')).not.toThrow()
    expect(() => checkResult(pass({ result: 'NOT RUN', saw: 'no such machine' }), mac, state(), 'win')).not.toThrow()
  })

  it('may be without a picture only for a FAIL about safety (catches: words that stand for a proof)', () => {
    add(round, { ...FAULT, kind: 'finding', id: 'F01' })
    add(round, { ...FAULT, kind: 'finding', id: 'F02', safety: true, cases: [] })
    const check = (o) => () => checkResult(pass({ pictures: [], ...o }), CASES, state())
    expect(check({ result: 'FAIL', finding: 'F02' })).not.toThrow()
    expect(check({ result: 'FAIL', finding: 'F01' })).toThrow(/name a picture/)
    expect(check({ finding: 'F02' })).toThrow(/name a picture/)
  })

  it('goes on after a line that a crash cut in two (catches: a round that is lost with all its results)', () => {
    add(round, pass())
    fs.appendFileSync(path.join(round, 'journal.jsonl'), '{"t":"2","kind":"resu')
    add(round, { ...FAULT, kind: 'finding', id: 'F01', cases: [] })
    const journal = readJournal(round)
    expect(journal.filter((e) => e.kind === 'broken')).toHaveLength(1)
    expect([summary(journal).results.size, summary(journal).findings.size]).toEqual([1, 1])
    expect(makeReport({ id: 'r' }, summary(journal), journal, { cases: CASES }).files.get('log.md')).toContain('was cut')
  })

  it('waits for a command that writes at the same time, and not for a dead one (catches: two faults with one number)', async () => {
    const record = pathToFileURL(path.join(import.meta.dirname, 'lib/record.mjs')).href
    const code = `import { add, nextFinding, oneAtATime, readJournal, summary } from ${JSON.stringify(record)}
      const r = process.argv[1]
      for (let i = 0; i < 5; i++) oneAtATime(r, () => {
        const id = nextFinding(summary(readJournal(r)).findings)
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
        add(r, { kind: 'finding', id })
      })`
    const gone = spawnSync(process.execPath, ['-e', '']).pid
    fs.writeFileSync(path.join(round, 'WRITING'), String(gone))
    await Promise.all([1, 2, 3, 4].map(() => promisify(execFile)(process.execPath, ['--input-type=module', '-e', code, round])))
    expect(state().findings.size).toBe(20)
    expect(fs.existsSync(path.join(round, 'WRITING'))).toBe(false)
  })

  it.each(['', 'no number', '-1'])('takes a lock that holds "%s" away when it is old (catches: a round that nobody can write in any more)', (text) => {
    const file = path.join(round, 'WRITING')
    fs.writeFileSync(file, text)
    fs.utimesSync(file, 1, 1)
    expect(oneAtATime(round, () => 'done')).toBe('done')
    expect(fs.existsSync(file)).toBe(false)
  })

  it('takes a lock away when its number now belongs to another program (catches: a round that stays closed after a crash)', () => {
    const minuteAgo = new Date(Date.now() - 61_000)
    for (const [name, take] of [['WRITING', () => oneAtATime(round, () => 'done')], ['MOUSE', () => takeMouse(round)()]]) {
      const file = path.join(round, name)
      // The parent process lives, but it did not make the file.
      fs.writeFileSync(file, String(process.ppid))
      fs.utimesSync(file, minuteAgo, minuteAgo)
      take()
      expect(fs.existsSync(file), name).toBe(false)
    }
  })

  it('cleans up after a crash in the middle of a clean-up (catches: a round that stays closed)', () => {
    const gone = String(spawnSync(process.execPath, ['-e', '']).pid)
    for (const name of ['WRITING', 'WRITING.clear', 'WRITING.clear.clear']) fs.writeFileSync(path.join(round, name), gone)
    expect(oneAtATime(round, () => 'done')).toBe('done')
    expect(fs.readdirSync(round).filter((name) => name.startsWith('WRITING'))).toEqual([])
  })

  it('leaves the clean-up to a slow command that still runs (catches: two commands that clean, and one takes the new lock of the other)', () => {
    const broom = path.join(round, 'WRITING.clear')
    fs.writeFileSync(path.join(round, 'WRITING'), '-1')
    fs.utimesSync(path.join(round, 'WRITING'), 1, 1)
    // The parent process lives. Its sign gets too old in about one second.
    const before = new Date(Date.now() - 59_000)
    fs.writeFileSync(broom, String(process.ppid))
    fs.utimesSync(broom, before, before)
    expect(oneAtATime(round, () => 'done')).toBe('done')
    expect(Date.now()).toBeGreaterThanOrEqual(before.getTime() + 60_000)
  })

  it('says what to delete when a clean-up cannot end (catches: a command that hangs for ever)', () => {
    fs.writeFileSync(path.join(round, 'WRITING'), '-1')
    fs.mkdirSync(path.join(round, 'WRITING.clear'))
    let now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 3000))
    try {
      expect(() => oneAtATime(round, () => 'done')).toThrow(/delete .*WRITING\.clear/)
    } finally {
      clock.mockRestore()
    }
  })

  it('looks once more before it calls a lock left (catches: the new lock of another command, taken away)', () => {
    const file = path.join(round, 'MOUSE')
    fs.writeFileSync(file, '999999')
    let looks = 0
    const kill = vi.spyOn(process, 'kill').mockImplementation((pid) => {
      if (pid !== 999999) return true
      // During the second look, just before the lock is taken away, another command gets it.
      if (++looks === 2) fs.writeFileSync(file, String(process.ppid))
      throw Object.assign(new Error('gone'), { code: 'ESRCH' })
    })
    try {
      expect(() => takeMouse(round)).toThrow(/has the mouse/)
    } finally {
      kill.mockRestore()
    }
    expect(fs.readFileSync(file, 'utf8')).toBe(String(process.ppid))
  })

  it('keeps the mouse for a chain that takes minutes, and stops to show signs after it (catches: two chains with one mouse)', () => {
    vi.useFakeTimers()
    try {
      const file = path.join(round, 'MOUSE')
      const release = takeMouse(round)
      for (let i = 0; i < 30; i++) {
        vi.advanceTimersByTime(10_000)
        expect(() => takeMouse(round)).toThrow(/has the mouse/)
      }
      release()
      expect(vi.getTimerCount()).toBe(0)
      expect(fs.existsSync(file)).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens only its own lock (catches: two commands that write, because one took away the lock of another)', () => {
    const file = path.join(round, 'WRITING')
    oneAtATime(round, () => fs.writeFileSync(file, '1'))
    expect(fs.readFileSync(file, 'utf8')).toBe('1')
  })

  it('keeps every fault and result when commands run at the same time (catches: a command that does not wait)', async () => {
    const dir = path.join(round, '.local/manual-test/r')
    fs.mkdirSync(path.join(dir, 'pictures'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'round.json'), JSON.stringify({ id: 'r', started: '1' }))
    fs.writeFileSync(path.join(dir, 'pictures/0001-a.png'), 'png')
    add(dir, { kind: 'picture', file: '0001-a.png', from: 'look' })
    fs.writeFileSync(path.join(round, 'f.json'), JSON.stringify({ ...FAULT, cases: [] }))
    const code = `import fs from 'node:fs'
      import { roundCommands } from ${JSON.stringify(pathToFileURL(path.join(import.meta.dirname, 'lib/commands.mjs')).href)}
      const [root, docs, me] = process.argv.slice(1)
      const c = roundCommands(root, docs)
      fs.writeFileSync(root + '/ready' + me, '')
      while (fs.readdirSync(root).filter((f) => f.startsWith('ready')).length < 4);
      for (let i = 0; i < 3; i++) {
        c.finding([root + '/f.json'])
        c.result(['X-' + me + '-' + i, 'PASS', 'the tree shows a.md', '--picture', '0001-a.png'])
      }`
    await Promise.all([1, 2, 3, 4].map((me) => promisify(execFile)(process.execPath, ['--input-type=module', '-e', code, round, path.resolve(import.meta.dirname, '../../docs/testing/manual'), String(me)])))
    const all = summary(readJournal(dir))
    expect([all.findings.size, all.results.size]).toEqual([12, 12])
    expect(fs.readFileSync(path.join(dir, 'results.md'), 'utf8').match(/^\| X-/gm)).toHaveLength(12)
  })

  it.each([['| --- | :---: | --- |'], ['|---|---|---|']])('leaves another table of a person whole, under the line %s (catches: notes that are mixed into the results)', (line) => {
    const file = path.join(round, 'results.md')
    const notes = 'Steps:\n\n| Step | Seen |\n|---|---|\n| 1 | a |\n\nend'
    fs.writeFileSync(file, `# Results r\n\n| Case | Result | What I saw |\n${line}\n| **ED-S1.1** | FAIL | old |\n\n${notes}\n`)
    for (let i = 0; i < 2; i++) writeResults(round, new Map([['ED-S1.1', pass({ case: 'ED-S1.1', saw: 'new', pictures: [] })]]))
    expect(fs.readFileSync(file, 'utf8')).toBe(`# Results r\n\n| Case | Result | What I saw |\n${line}\n| ED-S1.1 | PASS | new |\n\n${notes}\n`)
  })

  it.each(['\n', '\r\n'])('leaves a table above the results alone, and makes the results table when there is none (catches: results among the notes)', (end) => {
    const file = path.join(round, 'results.md')
    const above = '# Results r\n\n| Size | Value |\n|---|---|\n| window | 1200 |\n\n'
    const table = '| Case | Result | What I saw |\n|---|---|---|\n'
    for (const start of [above + table, above]) {
      fs.writeFileSync(file, start.replaceAll('\n', end))
      for (let i = 0; i < 2; i++) writeResults(round, new Map([['ED-S1.1', pass({ case: 'ED-S1.1', saw: 'new', pictures: [] })]]))
      expect(fs.readFileSync(file, 'utf8')).toBe(`${above}${table}| ED-S1.1 | PASS | new |\n`)
    }
  })

  it('does not take a lock that another command makes at this moment (catches: two commands that write)', () => {
    const file = path.join(round, 'MOUSE')
    fs.writeFileSync(file, '')
    expect(() => takeMouse(round)).toThrow(/has the mouse/)
    expect(fs.readFileSync(file, 'utf8')).toBe('')
  })

  it.each([
    ['a plan', (c) => c.plan(['ED-S1.1', '--wish', 'w', '--save'])],
    ['a result', (c) => c.result(['X-A', 'PASS', 'the tree shows a.md', '--picture', '0001-a.png'])],
    ['a finding', (c, file) => c.finding([file('f', { ...FAULT, cases: [], pictures: ['0001-a.png'] })])],
    ['a second look', (c, file) => c['second-look'](['save', file('s', [{ item: 'X-B', mark: 1, ruling: 'confirmed', why: 'w' }])])]
  ])('saves %s only when no other command writes (catches: a command without the lock)', (_, save) => {
    const dir = path.join(round, '.local/manual-test/r')
    fs.mkdirSync(path.join(dir, 'pictures'), { recursive: true })
    writeMeta(dir, { id: 'r', started: '1' })
    fs.writeFileSync(path.join(dir, 'pictures/0001-a.png'), 'png')
    add(dir, { kind: 'picture', file: '0001-a.png', from: 'look' })
    add(dir, pass({ case: 'X-B', pictures: ['0001-a.png'] }))
    const commands = roundCommands(round, path.resolve(import.meta.dirname, '../../docs/testing/manual'))
    const file = (name, data) => {
      fs.writeFileSync(path.join(round, `${name}.json`), JSON.stringify(data))
      return path.join(round, `${name}.json`)
    }
    const all = () => ['journal.jsonl', 'round.json'].map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join()
    const before = all()
    fs.writeFileSync(path.join(dir, 'WRITING'), String(process.ppid))
    // The command waits for ten seconds of this clock.
    let now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 2000))
    try {
      expect(() => save(commands, file)).toThrow(/another command writes/)
    } finally {
      clock.mockRestore()
    }
    expect(all()).toBe(before)
    fs.rmSync(path.join(dir, 'WRITING'))
    save(commands, file)
    expect(all()).not.toBe(before)
  })

  it('keeps what a person wrote in results.md (catches: notes that the next result deletes)', () => {
    const file = path.join(round, 'results.md')
    writeResults(round, new Map([['ED-S1.1', pass({ case: 'ED-S1.1' })]]))
    fs.appendFileSync(file, '| SYS-X1 | FAIL | by hand |\n\nThe steps of SYS-X1.\n')
    for (const saw of ['one', 'two']) writeResults(round, new Map([['ED-S1.1', pass({ case: 'ED-S1.1', saw })]]))
    const text = fs.readFileSync(file, 'utf8')
    for (const part of ['| SYS-X1 | FAIL | by hand |', 'The steps of SYS-X1.', '| ED-S1.1 |']) expect(text.split(part), part).toHaveLength(2)
    expect(text).toContain('two')
  })

  it('takes each reason that the test book names (catches: a tester who writes the words of the book and is refused)', () => {
    const book = path.resolve(import.meta.dirname, '../../docs/testing/manual')
    const text = fs.readdirSync(book).filter((f) => f.endsWith('.md')).map((f) => fs.readFileSync(path.join(book, f), 'utf8')).join('\n')
    const named = [...text.matchAll(/NOT RUN\*\* \(([^)]+)\)/g)].map((m) => m[1])
    expect(named.length).toBeGreaterThan(5)
    for (const saw of named) expect(() => checkResult(pass({ result: 'NOT RUN', saw }), CASES, state()), saw).not.toThrow()
    for (const reason of REASONS) expect(text, reason).toContain(`\`${reason}`)
  })

  it('takes a picture only when the file is there (catches: proof that does not exist)', () => {
    const { picture, log } = chainLog(round, [])
    const look = { action: 'look "a"', name: 'look', ok: true, said: '' }
    picture('a')
    expect(() => log(look)).toThrow(/wrote no picture/)
    log({ action: 'click "x"', name: 'click', ok: true, said: '' })
    fs.writeFileSync(picture('b'), 'png')
    expect(log(look)).toContain('-b.png')
    expect([...state().pictures.values()].at(-1).before).toEqual(['click "x"'])
  })

  it('needs a finding for FAIL, a reason for NOT RUN and a known fault for KNOWN (catches: a red row that explains nothing)', () => {
    const check = (o) => () => checkResult(pass(o), CASES, state())
    expect(check({ result: 'FAIL' })).toThrow(/--finding/)
    expect(check({ result: 'KNOWN' })).toThrow(/no known fault/)
    expect(check({ result: 'NOT RUN', saw: 'no time' })).toThrow(/reason/)
    expect(check({ result: 'NOT RUN', saw: 'needs a person: a camera', pictures: [] })).not.toThrow()
    add(round, { ...FAULT, kind: 'finding', id: 'F01' })
    expect(check({ result: 'FAIL', finding: 'F01' })).not.toThrow()
    expect(check({})).toThrow(/F01 says/)
  })

  it('is not saved again with the pictures that the second reader refused (catches: a doubt talked away)', () => {
    add(round, pass())
    add(round, { kind: 'ruling', item: 'ED-S1.2', ruling: 'not confirmed', why: 'another file' })
    expect(() => checkResult(pass(), CASES, state())).toThrow(/take new ones/)
    aPicture('0002-b.png')
    expect(() => checkResult(pass({ pictures: ['0002-b.png'] }), CASES, state())).not.toThrow()
  })

  it('stands in results.md as `cases --todo` reads it (catches: a case that is run two times)', () => {
    fs.writeFileSync(path.join(round, 'results.md'), '# Results x\n\n- Commit: 1\n\n| Case | Result | What I saw |\n|---|---|---|\n')
    add(round, pass({ saw: 'a | b' }))
    writeResults(round, state().results)
    const text = fs.readFileSync(path.join(round, 'results.md'), 'utf8')
    expect([...doneIn(text)]).toEqual(['ED-S1.2'])
    expect(text).toContain('- Commit: 1')
    expect(text).toContain('a \\| b')
  })
})

describe('a finding', () => {
  beforeEach(() => aPicture())
  it('can be repeated by a stranger (catches: a fault with no steps, or seen one time by chance)', () => {
    const check = (o) => () => checkFinding({ ...FAULT, ...o }, CASES, state())
    expect(check({})).not.toThrow()
    expect(check({ steps: [] })).toThrow(/steps/)
    expect(check({ harm: ' ' })).toThrow(/harm/)
    expect(check({ seen: 1 })).toThrow(/two times/)
    expect(check({ seen: 1, once: 'it deleted a file' })).not.toThrow()
    expect(check({ seen: 1, about: 'doubt' })).not.toThrow()
    expect(check({ safety: undefined })).toThrow(/safety/)
    expect(check({ pictures: [] })).toThrow(/name a picture/)
    expect(check({ pictures: [], safety: true })).not.toThrow()
    expect(check({ cases: ['ED-S9.9'] })).toThrow(/case IDs/)
  })
})

describe('the second look', () => {
  it('shows a PASS without the words of the tester, and a new result asks for a new look (catches: a reader who is led)', () => {
    aPicture()
    add(round, pass())
    const [item] = nextLook(state(), CASES, 'p')
    expect(item).toMatchObject({ item: 'ED-S1.2', called: 'PASS', expected: 'a tree', pictures: [{ doneBefore: ['click "x"'] }] })
    expect(JSON.stringify(item)).not.toContain('the tree shows')
    expect(nextLook(state(), CASES, 'p', 1)).toEqual([])
    const answer = { item: 'ED-S1.2', mark: item.mark, ruling: 'confirmed', why: 'w' }
    expect(checkRulings([answer], state())).toHaveLength(1)
    add(round, { kind: 'ruling', ...answer })
    expect(waiting(state())).toEqual([])
    add(round, pass())
    expect(waiting(state())).toHaveLength(1)
    // The answer about the old pictures comes late: it must not confirm the new result.
    expect(checkRulings([answer], state())).toEqual([])
    expect(() => checkRulings([{ ...answer, mark: undefined }], state())).toThrow(/mark/)
    expect(() => checkRulings([answer, { ...answer, ruling: 'not confirmed' }], state())).toThrow(/two times/)
    expect(() => checkRulings([{ item: 'ED-S1.2', ruling: 'yes', why: 'w' }], state())).toThrow(/"confirmed"/)
    expect(() => checkRulings([{ item: 'ED-S1.1', ruling: 'confirmed', why: 'w' }], state())).toThrow(/does not wait/)
  })
})

describe('the round', () => {
  it('goes on beside an old damaged round, and names the newest one when that is damaged (catches: half a file that stops every round)', () => {
    for (const name of ['old', 'new']) fs.mkdirSync(path.join(round, name))
    const half = path.join(round, 'old', 'round.json')
    fs.writeFileSync(half, '{ "id": "ol')
    fs.utimesSync(half, new Date('2026-01-01'), new Date('2026-01-01'))
    expect(() => currentRound(round)).toThrow(/newest round is damaged.*old/)
    writeMeta(path.join(round, 'new'), { started: '2026-02-01T00:00:00.000Z' })
    expect(path.basename(currentRound(round))).toBe('new')
  })

  it('keeps the old data when a write is cut (catches: a round.json that is half written)', () => {
    writeMeta(round, { started: '1' })
    // A folder in the way of the part file stands for a disk that refuses the write.
    fs.mkdirSync(path.join(round, 'round.json.part'))
    expect(() => writeMeta(round, { started: '2' })).toThrow()
    expect(JSON.parse(fs.readFileSync(path.join(round, 'round.json'), 'utf8'))).toEqual({ started: '1' })
  })

  it('is the one that was started last, and numbers its pictures (catches: results in an old round, a picture written over)', () => {
    for (const [name, started] of [['b', '2026-01-01'], ['a', '2026-02-01']]) {
      fs.mkdirSync(path.join(round, name))
      fs.writeFileSync(path.join(round, name, 'round.json'), JSON.stringify({ started }))
    }
    expect(path.basename(currentRound(round))).toBe('a')
    expect(() => currentRound(path.join(round, 'none'))).toThrow(/no round/)
    fs.writeFileSync(path.join(round, 'pictures', '0009-x.png'), '')
    expect(nextPicture(round, 'x')).toBe('0010-x.png')
  })

  it('has one mouse, and a pause that a person can set (catches: two chains at the same time)', () => {
    const release = takeMouse(round)
    expect(() => takeMouse(round)).toThrow(/has the mouse/)
    release()
    fs.writeFileSync(path.join(round, 'MOUSE'), '0')
    takeMouse(round)()
    pause(round)
    expect(isPaused(round)).toBe(true)
    goOn(round)
    expect(isPaused(round)).toBe(false)
  })
})

describe('the categories', () => {
  const root = path.resolve(import.meta.dirname, '../..')
  const book = readCases(path.join(root, 'docs/testing/manual'))

  it('fit into one question each, and every ID names a case (catches: a category that tests nothing)', () => {
    const groups = Map.groupBy(Object.values(CATEGORIES), (c) => c.group)
    expect(groups.size).toBeLessThanOrEqual(4)
    for (const [name, list] of groups) expect(list.length, name).toBeLessThanOrEqual(4)
    for (const [name, c] of Object.entries(CATEGORIES)) {
      for (const id of c.ids ?? []) expect(book.some((x) => x.id.startsWith(`${id}-`) || x.id.startsWith(`${id}.`)), `${name}: ${id}`).toBe(true)
      expect(casesOf(name, book).length, name).toBeGreaterThan(0)
    }
  })

  it('stand in the page that says how to run them (catches: a choice that no agent knows how to do)', () => {
    const page = fs.readFileSync(path.join(root, '.claude/skills/manual-test/references/categories.md'), 'utf8')
    expect([...page.matchAll(/^\| `([\w-]+)` \|/gm)].map((m) => m[1]).sort()).toEqual(Object.keys(CATEGORIES).sort())
  })

  it('take only rows of this system and the wanted priority (catches: a Mac case in a plan for Windows)', () => {
    const rows = [['SYS-S4.1', 'mac', 1], ['SYS-S4.2', 'win', 1], ['SYS-S4.3', 'any', 3], ['TREE-S1.1', 'win', 2], ['TREE-S1.2', 'any', 1]].map(([id, os, p]) => ({ id, os, p }))
    expect(casesOf('system', rows, { os: 'win' })).toEqual(['SYS-S4.2', 'SYS-S4.3', 'TREE-S1.1'])
    expect(casesOf('regression', rows, { os: 'win' })).toEqual(['SYS-S4.2', 'TREE-S1.2'])
    expect(casesOf('regression', rows, { os: 'win', p: 2 })).toEqual(['SYS-S4.2', 'TREE-S1.1', 'TREE-S1.2'])
    expect(() => casesOf('toString', rows)).toThrow()
  })

  it('leave an open entry in the plan for a session that nobody ran (catches: a chosen category that is forgotten in silence)', () => {
    const dir = path.join(round, '.local/manual-test/r')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'round.json'), JSON.stringify({ id: 'r', started: '1' }))
    const commands = roundCommands(round, path.join(root, 'docs/testing/manual'))
    const page = (name) => fs.readFileSync(path.join(dir, 'report', name), 'utf8')
    commands.plan(['--category', 'smoke', '--category', 'gaps', '--wish', 'w', '--save'])
    commands.gap(['TREE', 'no case renames a folder', '--source', 'issue 1'])
    expect(() => commands.gap(['NOPE', 'x', '--source', 'y'])).toThrow(/begin with the part/)
    commands.report()
    expect(page('README.md')).toMatch(/\| OTHER .* \| 0 \| 0 \| 0 \| 0 \| 0 \| 1 \|/)
    commands.plan(['--category', 'smoke', '--os', 'linux', '--p', '1', 'SMK-S1.1', '--wish', 'w', '--save'])
    commands.plan(['--category', 'look-and-feel', 'UX-S1', '--wish', 'w', '--save'])
    add(dir, pass({ case: 'X-GAPS-2' }))
    commands.report()
    expect(page('README.md')).toContain('| Smoke | 16 | 0 | 0 | 0 | 0 | 16 |')
    expect(page('README.md')).toMatch(/\| OTHER .* \| 1 \| 0 \| 0 \| 0 \| 0 \| 2 \|/)
    expect(page('README.md')).toMatch(/0 of \d+ planned cases, and 1 that were not in the plan/)
    // The ID narrows the category to one scenario.
    expect(page('gaps.md')).toContain('UX-S1.')
    expect(page('gaps.md')).not.toContain('UX-S2.')
    expect(page('README.md')).toContain('| Gaps in the test book | 2 | 1 | 0 | 0 | 0 | 1 |')
    expect(page('gaps.md')).toContain('X-GAPS')
    expect(page('missing-cases.md')).toContain('- TREE: no case renames a folder (issue 1)')
  })
})

describe('the report', () => {
  const meta = { id: 'r1', commit: 'abc', system: 'linux x64', wish: 'all' }
  const who = { home: 'C:\\Users\\anna.k', user: 'anna', host: 'anna-pc' }

  const report = (o) => {
    const made = makeReport(meta, state(), readJournal(round), { cases: CASES, ...o })
    return { ...made, text: [...made.files.values()].join('\n') }
  }

  beforeEach(() => {
    aPicture()
    aPicture('0002-hole.png')
    add(round, pass({ case: 'ED-S1.1', disk: 'hello' }))
    add(round, { ...FAULT, kind: 'finding', id: 'F01' })
    add(round, { ...FAULT, kind: 'finding', id: 'F02', title: 'A hole', safety: true, cases: ['ED-S1.3'], pictures: ['0002-hole.png'] })
    add(round, pass({ result: 'FAIL', finding: 'F01' }))
    add(round, pass({ case: 'ED-S1.3', result: 'FAIL', finding: 'F02', saw: 'the hole is open', pictures: ['0002-hole.png'] }))
  })

  it('shows a safety fault in the public copy like each other fault, and marks it (catches: a danger that users cannot read about)', () => {
    const open = report({ isPublic: true })
    expect(open.problems).toEqual([])
    expect(open.text).toMatch(/- \[F02\]\(findings-ed\.md#f02\) – fault, high, about safety: A hole/)
    expect(open.text).toContain('| ED-S1.3 | FAIL F02 |')
    expect(open.pictures.sort()).toEqual(['0001-a.png', '0002-hole.png'])
    // The public copy has the same chapters as the one of the tester, the notes too.
    add(round, { kind: 'note', text: 'the wait was long' })
    expect([...report({ isPublic: true }).files.keys()]).toEqual([...report().files.keys()])
    expect(report({ isPublic: true }).files.get('log.md')).toContain('the wait was long')
  })

  it.each(['sk-proj-', 'sk-', 'xapp-1-A0B1C2-', 'xoxc-', 'ASIA', 'ya29.', 'hf_', 'gsk_', 'sk_live_', 'ops_eyJ', 'dckr_pat_', 'pypi-Ag', 'ghp_', 'github_pat_', 'xoxb-', 'AKIA', 'AIza', 'glpat-', 'npm_', 'eyJhbGciOiJIUzI1NiJ9.eyJ', '-----BEGIN RSA PRIVATE KEY'])('refuses a public copy with a key such as %s, and does not repeat it (catches: a key in the public repository)', (start) => {
    const rest = { AKIA: 'A1B2'.repeat(4), ASIA: 'A1B2'.repeat(4), AIza: 'a1B2c'.repeat(7), npm_: 'a1B2'.repeat(9), 'eyJhbGciOiJIUzI1NiJ9.eyJ': 'a1B2'.repeat(5) }[start] ?? 'a1B2'.repeat(10)
    for (const before of ['', 'the field shows ']) {
      const dir = path.join(round, before ? 'middle' : 'start')
      fs.mkdirSync(dir)
      add(dir, { kind: 'note', text: `${before}${start}${rest}` })
      const { problems } = makeReport(meta, state(), readJournal(dir), { cases: CASES, isPublic: true })
      expect(problems).toEqual([expect.stringContaining('log.md: a text has the shape of a key')])
      expect(problems[0]).not.toContain(rest)
    }
  })

  it.each(['a%3Dghp_', 'Bearer%20sk-proj-', 'Bearer%20sk-', 'a%3Ask-', 'KEY_hf_', String.raw`a\nsk-ant-`])('refuses a key behind an escape: %s (catches: a key copied from a log line or an address)', (start) => {
    add(round, { kind: 'note', text: start + 'a1B2'.repeat(10) })
    expect(report({ isPublic: true }).problems).toEqual([expect.stringContaining('the shape of a key')])
  })

  it.each(['npm_package_config_some_long_option_name_here_x', 'task-list-item-checkbox-wrapper-element', 'sandboxapp-user-data-dir-of-the-round', 'Ask-before-closing-a-busy-terminal', 'the risk-or-benefit-question-of-this-long-case'])('takes the normal words %s (catches: a report refused for no reason)', (text) => {
    add(round, { kind: 'note', text })
    expect(report({ isPublic: true }).problems).toEqual([])
  })

  it('counts a PASS that the second look refused as a doubt (catches: a wrong "good" in the report)', () => {
    add(round, { kind: 'ruling', item: 'ED-S1.1', ruling: 'not confirmed', why: 'the picture shows b.md' })
    const { text } = report()
    expect(text).toContain('| Seen as expected, but the second look or a finding says otherwise | 1 |')
    expect(text).toMatch(/- \[ED-S1\.1\]\(findings-ed\.md#ed-s11\) – not proven/)
    expect(text).toMatch(/### ED-S1\.1\n\n\*\*Not proven[\s\S]*the picture shows b\.md/)
  })

  it('does not count a PASS that a later finding contradicts as good (catches: a wrong "good" in the report)', () => {
    add(round, { ...FAULT, kind: 'finding', id: 'F04', cases: ['ED-S1.1'] })
    add(round, { kind: 'ruling', item: 'ED-S1.1', ruling: 'confirmed', why: 'w' })
    const { text } = report()
    expect(text).toContain('| Seen as expected, and confirmed by a second look | 0 |')
    expect(text).toContain('| ED-S1.1 | PASS, but F04 says otherwise | confirmed |')
  })

  it('of a whole run is a short dashboard with chapters that a reader can find (catches: one page that costs 60,000 tokens)', () => {
    fs.rmSync(path.join(round, 'journal.jsonl'))
    aPicture()
    const parts = ['APP', 'BRW', 'CC', 'ED', 'EX', 'HP', 'IMG', 'IMP', 'KEY', 'MENU', 'MM', 'PT', 'PV', 'SET', 'SMK', 'SYS', 'TERM', 'TR', 'TREE', 'UX']
    const cases = parts.flatMap((p) => Array.from({ length: 75 }, (_, i) => ({ id: `${p}-S1.${i + 1}`, scenario: { file: 'x.md' } })))
    const lines = [
      ...cases.slice(0, -2).map((c) => pass({ case: c.id, saw: 'the tree shows a.md and the tab shows its name '.repeat(4) })),
      ...parts.flatMap((p) => Array.from({ length: 12 }, (_, i) => ({ ...FAULT, kind: 'finding', id: `F${p}${i}`, severity: p === 'UX' ? 'high' : 'low', title: 'Text is lost '.repeat(12), actual: 'long '.repeat(150), cases: [`${p}-S1.${i + 1}`] })))
    ]
    fs.appendFileSync(path.join(round, 'journal.jsonl'), lines.map((l) => `${JSON.stringify(l)}\n`).join(''))
    const { files } = report({ cases, open: cases.slice(-2).map((c) => c.id) })
    for (const [name, text] of files) expect(text.length, name).toBeLessThanOrEqual(LIMIT)
    const dashboard = files.get('README.md')
    expect(dashboard).toMatch(/worst first\n\n- \[FUX0\]\(findings-ux\.md#fux0\) – fault, high/)
    expect(dashboard).toContain('And 200 more')
    expect(dashboard).toContain('1498 of 1500 planned cases')
    // Each link leads to a file with that heading, and each result stands in one file only, under the range that is named.
    for (const [, name, id] of dashboard.matchAll(/\]\(([\w-]+\.md)#(\w+)\)/g)) expect(files.get(name).toLowerCase()).toContain(`### ${id}\n`)
    for (const name of files.keys()) if (name !== 'README.md') expect(dashboard).toContain(`(${name})`)
    const rows = [...files].filter(([name]) => name.startsWith('results-')).flatMap(([, text]) => text.match(/^\| [A-Z]+-S1\.\d+/gm))
    expect(rows).toHaveLength(1498)
    expect(new Set(rows).size).toBe(1498)
    expect(files.get('gaps.md')).toContain('UX-S1.74, UX-S1.75')
  })

  it('takes out the tester and the computer (catches: a user name in a public repository)', () => {
    expect(withoutPerson('C:\\Users\\anna.k\\x C:/Users/anna.k/y anna@anna-pc annabel C--Users-anna-anna-pc-Projects anna.anna-pc', who)).toBe('~\\x ~/y (user)@(computer) annabel C--Users-(user)-(computer)-Projects (user).(computer)')
    expect(withoutPerson('on Annas-Mac, D:\\r1\\home\\Documents', { ...who, host: 'Annas-Mac.local' })).toBe('on (computer), D:\\r1\\home\\Documents')
    expect(withoutPerson('anna', who)).toBe('(user)')
    expect(withoutPerson('/c/Users/anna.k/p C:\\Users\\ANNA~1\\q /home/bob/z', who)).toBe('/c/Users/(user)/p C:\\Users\\(user)\\q /home/(user)/z')
    expect(privateAddress('a manual@erfana.test b@example.com')).toBeUndefined()
    expect(privateAddress('see anna@firm.pl')).toBe('anna@firm.pl')
  })

  it('holds no home folder in any file, whatever the tester wrote (catches: a cleaner that is not used)', () => {
    const file = path.join(os.homedir(), 'notes', 'a.md')
    add(round, { ...FAULT, kind: 'finding', id: 'F01', actual: `the path ${file} shows` })
    add(round, pass({ case: 'ED-S1.1', disk: file }))
    add(round, { kind: 'note', text: `look in ${file}` })
    const { files } = report({ isPublic: true })
    for (const [name, text] of files) expect(text, name).not.toContain(os.homedir())
    for (const name of ['findings-ed.md', 'results-ed.md', 'log.md']) expect(files.get(name), name).toMatch(/~[\\/]notes/)
  })

  it('writes the page, its pictures and one line in the list, also the second time (catches: a double line, a foreign file deleted)', () => {
    const reports = path.join(round, 'reports')
    const save = (m = meta) => saveReport(round, reports, m, report({ isPublic: true }))
    save()
    fs.writeFileSync(path.join(reports, 'r1', 'results-ed-9.md'), 'of an older, longer report')
    save()
    expect(fs.existsSync(path.join(reports, 'r1', 'results-ed-9.md'))).toBe(false)
    expect(fs.readdirSync(path.join(reports, 'r1', 'images'))).toEqual(['0001-a.png', '0002-hole.png'])
    expect(fs.readFileSync(path.join(reports, 'README.md'), 'utf8').match(/\[r1\]/g)).toHaveLength(1)
    fs.writeFileSync(path.join(reports, 'r1', 'mine.txt'), 'keep')
    expect(() => save()).toThrow(/did not make/)
    expect(() => saveReport(round, reports, meta, { ...report({ isPublic: true }), problems: ['x'] })).toThrow(/older copy stands/)
    expect(() => save({ ...meta, id: '..' })).toThrow(/letters, digits/)
    fs.rmSync(path.join(reports, 'r1', 'mine.txt'))
    fs.writeFileSync(path.join(reports, 'r1', 'images', 'holiday.png'), 'keep')
    expect(() => save()).toThrow(/images\/holiday\.png/)
  })

  it('refuses a picture of the whole display and a real address (catches: the mail of the owner in git)', () => {
    const save = () => saveReport(round, path.join(round, 'reports'), meta, report({ isPublic: true }))
    for (const from of ['screen', 'tip']) {
      add(round, { kind: 'picture', file: '0001-a.png', from })
      const made = report({ isPublic: true })
      expect(made.pictures).toEqual(['0002-hole.png'])
      expect(made.text).toContain('A picture of the whole display shows it too')
    }
    add(round, { kind: 'picture', file: '0001-a.png', from: 'look' })
    add(round, { ...FAULT, kind: 'finding', id: 'F01', actual: `it shows ${os.userInfo().username}@firm.pl` })
    expect(save).toThrow(/email address/)
  })

  it('shows words of a hostile page as words (catches: a link or a hidden rest in the public page)', () => {
    add(round, { ...FAULT, kind: 'finding', id: 'F01', actual: 'a [Sign in](http://x) <img src=y>\r# Ready <!--' })
    const { text } = report({ isPublic: true })
    expect(text).toContain('a &#91;Sign in&#93;(http://x) &#60;img src=y> # Ready &#60;!--')
    add(round, { ...FAULT, kind: 'finding', id: 'F01', actual: 'a \\[Sign in\\](http://x) C:\\a' })
    expect(report().text).toContain('a &#92;&#91;Sign in&#92;&#93;(http://x) C:\\a')
    expect(text).not.toMatch(/^# Ready/m)
  })
})
