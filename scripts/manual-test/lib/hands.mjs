// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
// The real mouse, keyboard and eyes of a manual test. A chain of actions stops at the first one that is not
// right, and no press goes to a name that fits two controls, outside the picture, or to the window of another program.

import { setTimeout as sleep } from 'node:timers/promises'

/** How many words each action takes. `hover` and `look` keep a picture, so they need its name. */
const ACTIONS = {
  click: 1, tap: 2, hover: 3, tip: 3, hoverclick: 2, drag: 4, scroll: 4, type: 1, key: 1,
  see: 1, gone: 1, wait: 1, look: 1, screen: 1, list: 1, window: 1, size: 2
}
const NUMBERS = { tap: [0, 1], hover: [0, 1], tip: [0, 1], hoverclick: [0, 1], drag: [0, 1, 2, 3], scroll: [0, 1, 3], wait: [0], size: [0, 1] }
const NAMES_A_PICTURE = { look: 0, screen: 0, hover: 2, tip: 2 }
const PRESSES = new Set(['click', 'tap', 'hoverclick'])
const OPTIONS = /^\+(right|middle|double|ctrl|shift|alt|cmd|role=[a-z ]+|nth=[1-9]\d?)$/i
const NEEDS_THE_FRONT = new Set([...PRESSES, 'hover', 'tip', 'drag', 'scroll', 'type', 'key'])
const MAX_WAIT_SECONDS = 120
export const PAUSED = 'paused: a person wants the mouse. Go on only after their yes, with: npm run manual -- go-on'
/** No window can be moved under a pointer that is nearer to the edge of the screen than this. */
const EDGE = 20

const MODIFIERS = new Set(['ctrl', 'shift', 'alt', 'option', 'cmd', 'mod'])
const KEYS = /^(?:[a-z0-9]|alt|f(?:[1-9]|1[0-2])|return|enter|tab|escape|up|down|left|right|space|delete|backspace|home|end|pageup|pagedown|[-=+[\];',./\\`])$/

/**
 * Keys with which the system opens a box, changes to another program, locks or signs out: what follows would be typed
 * there. The modifiers stand in the order ctrl, alt, shift, cmd, so each combination has one spelling.
 */
const FOR_THE_SYSTEM = {
  all: /^alt\+(?:shift\+)?(?:tab|space|escape)$|^ctrl\+(?:shift\+)?escape$/,
  darwin: /cmd\+(?:tab|space|escape)$|^(?:ctrl|alt|shift)\+.*cmd\+q$|shift\+cmd\+[3-6]$|^ctrl\+(?:up|down|left|right|space|f\d+)$|cmd\+f5$|alt\+cmd\+[dh]$|^f11$/,
  // Of Ctrl+Alt only the two shortcuts of Erfana: the rest opens a terminal, locks, or leaves the desktop.
  other: /^ctrl\+alt\+(?!(?:shift\+)?[rm]$)|\+alt$|^alt\+(?:shift\+)?(?:f1|f2|t)$/
}
const ORDER = ['ctrl', 'alt', 'shift', 'cmd']

/** `mod` is Cmd on macOS and Ctrl elsewhere. An unknown name is refused: the driver would type its first letter. */
export function parseKey(text, platform = process.platform) {
  const parts = text.toLowerCase().endsWith('++') ? [...text.toLowerCase().slice(0, -2).split('+'), '+'] : text === '+' ? ['+'] : text.toLowerCase().split('+')
  const key = parts.pop()
  const wrong = parts.filter((m) => !MODIFIERS.has(m))
  if (wrong.length || !KEYS.test(key)) throw new Error(`the key "${text}" is not known. Examples: ctrl+s, mod+shift+=, escape, f11. Modifiers: ${[...MODIFIERS].join(', ')}`)
  const modifiers = parts.map((m) => (m === 'mod' ? (platform === 'darwin' ? 'cmd' : 'ctrl') : m))
  if (modifiers.includes('cmd') && platform !== 'darwin') throw new Error(`"${text}": only a Mac has the key cmd. Use mod or ctrl`)
  const combination = [...ORDER.filter((m) => modifiers.includes(m) || (m === 'alt' && modifiers.includes('option'))), key].join('+')
  if (FOR_THE_SYSTEM.all.test(combination) || FOR_THE_SYSTEM[platform === 'darwin' ? 'darwin' : 'other'].test(combination)) throw new Error(`"${text}" belongs to the system, not to Erfana, so it is refused`)
  return { key: key === 'enter' ? 'return' : key, modifiers }
}

/** Turns the words of the command into actions, or throws before anything was pressed. */
export function parseChain(words, platform = process.platform) {
  const out = []
  let i = 0
  while (i < words.length) {
    const name = words[i++]
    if (!Object.hasOwn(ACTIONS, name)) throw new Error(`"${name}" is not an action. The actions are: ${Object.keys(ACTIONS).join(', ')}`)
    const args = words.slice(i, i + ACTIONS[name])
    if (args.length < ACTIONS[name] || args.some((a) => typeof a !== 'string')) throw new Error(`${name} needs ${ACTIONS[name]} word(s)`)
    i += ACTIONS[name]
    for (const n of NUMBERS[name] ?? []) if (!/^\d+(\.\d+)?$/.test(args[n])) throw new Error(`${name}: "${args[n]}" is not a number`)
    if (name === 'scroll' && !['up', 'down', 'left', 'right'].includes(args[2])) throw new Error('scroll: x y up|down|left|right amount')
    if (name === 'wait' && Number(args[0]) > MAX_WAIT_SECONDS) throw new Error(`wait: at most ${MAX_WAIT_SECONDS} seconds`)
    if (name in NAMES_A_PICTURE && !/^[\w-]{1,60}$/.test(args[NAMES_A_PICTURE[name]])) throw new Error(`${name}: use letters, digits and dashes for the name of the picture`)
    if (name === 'key') parseKey(args[0], platform)
    const options = []
    while (PRESSES.has(name) && words[i] !== undefined && OPTIONS.test(words[i])) options.push(words[i++].slice(1).toLowerCase())
    if (options.includes('cmd') && platform !== 'darwin') throw new Error('+cmd: only a Mac has this key')
    out.push({ name, args, options })
  }
  if (!out.length) throw new Error('no action. Example: do click "Settings" see "General" look settings')
  return out
}

const squash = (s) => (s ?? '').replace(/\s+/g, ' ').trim()
const roleOf = (r) => (r ?? '').toLowerCase().replace(/^ax/, '').replace(/[^a-z]/g, '')
const inBox = (b, x, y) => x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h
const holds = (a, b) => a !== b && a.w * a.h > b.w * b.h && inBox(a, b.x, b.y) && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h

/**
 * The one control with exactly this name. A part of a name never fits: "Close" would hit "Close project".
 * @returns {{ x: number, y: number, role: string }} its middle, in pixels of the newest picture
 */
export function findControl(elements, name, { role, nth } = {}, size) {
  const boxed = elements.filter((e) => e.screenshot_frame?.w > 0 && e.screenshot_frame?.h > 0)
  const wanted = squash(name)
  const exact = boxed.filter((e) => squash(e.label) === wanted && (!role || roleOf(e.role).endsWith(roleOf(role))))
  // A control and the text in it can have one name: the inner one is enough.
  const found = exact.filter((e) => !exact.some((o) => holds(e.screenshot_frame, o.screenshot_frame)))
  const middle = (e) => ({ x: Math.round(e.screenshot_frame.x + e.screenshot_frame.w / 2), y: Math.round(e.screenshot_frame.y + e.screenshot_frame.h / 2), role: e.role })
  if (!found.length) {
    const near = [...new Set(elements.filter((e) => squash(e.label).toLowerCase().includes(wanted.toLowerCase())).map((e) => `${e.role} "${squash(e.label)}"`))].slice(0, 8)
    throw new Error(`no control has exactly the name "${name}"${role ? ` and the role ${role}` : ''}.${near.length ? ` Near: ${near.join(', ')}` : ' Look at a picture; for a place without a name use tap.'}`)
  }
  if (found.length > 1 && !nth) {
    throw new Error(`"${name}" fits ${found.length} controls: ${found.map((e, i) => `+nth=${i + 1} ${e.role} at ${middle(e).x},${middle(e).y}`).join('; ')}. Add +nth= or +role=`)
  }
  const one = found[(nth ?? 1) - 1]
  if (!one) throw new Error(`"${name}" has only ${found.length} control(s)`)
  const at = middle(one)
  if (!inBox({ x: 0, y: 0, w: size.width, h: size.height }, at.x, at.y)) throw new Error(`"${name}" is outside the visible part of the window. Scroll to it first`)
  return at
}

const isOverlay = (w) => /^cua[-_ ]?driver/i.test(w.app_name ?? '') || w.title === 'Program Manager'
const isShown = (w) => w.is_on_screen !== false && !w.minimized && !isOverlay(w)
const isNormal = (w) => isShown(w) && !(w.layer > 0)
/** On macOS these cover the whole display all the time. Any other window above the normal ones can be a password box. */
const ALWAYS_THERE = /^(?:dock|window ?server|systemuiserver|control cent(?:er|re))$/i
/** These take the keys wherever they stand, so they need not lie over Erfana. The login window covers the whole display. */
const TAKES_THE_KEYS = /^(?:security ?agent|core ?services ?ui ?agent|user ?notification ?center|coreauth[ad]?|local ?authentication.*)$/i
const isFloating = (w) => isShown(w) && w.layer > 0 && !ALWAYS_THERE.test(w.app_name ?? '')
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const box = (w) => ({ x: w.bounds.x, y: w.bounds.y, w: w.bounds.width, h: w.bounds.height })

/** The window of another program that lies over this point of the screen, or undefined. */
export function coverAt(windows, own, x, y) {
  return windows.filter((w) => w.pid !== own.pid && (isFloating(w) || (isNormal(w) && w.z_index > own.z_index)) && inBox(box(w), x, y)).sort((a, b) => b.z_index - a.z_index)[0]
}

/**
 * @param driver - from `openDriver`, or a stand-in
 * @param o.pid - the process of the Erfana under test
 * @param o.remote - Remote Desktop, where the pointer does not rest
 * @param o.picture - gives the path for a new picture with this name
 * @param o.paused - true when the person wants the mouse back
 * @param o.log - gets one line for each action, as soon as it was sent
 */
export function makeHands(driver, { pid, platform = process.platform, remote = false, picture, paused = () => false, log = () => {}, settle = 350 }) {
  let win = null
  let frame = null
  const target = () => ({ pid, window_id: win.window_id })
  const must = (answer, what) => {
    if (answer.error) throw new Error(`${what}: ${answer.text.split('\n').slice(0, 3).join(' ').slice(0, 400)}`)
    return answer.data
  }
  async function windows(own = true) {
    const list = must(await driver.call('list_windows', own ? { pid } : {}), 'list_windows').windows ?? []
    if (list.some((w) => isNormal(w) && !Number.isFinite(w.z_index))) throw new Error('the driver does not say which window lies on top, so nothing is pressed. Write NOT RUN (tool)')
    return list
  }
  const highest = (list) => list.toSorted((a, b) => b.z_index - a.z_index)[0]

  async function choose(part) {
    // The first start after a build or a restart of the computer took more than 7 seconds.
    for (let i = 0; i < (part ? 20 : 60); i++) {
      const list = (await windows()).filter((w) => isNormal(w) && (part ? w.title.toLowerCase().includes(part.toLowerCase()) : /\bERFANA v/.test(w.title)))
      if (list.length) return (win = highest(list))
      await sleep(settle)
    }
    throw new Error(`Erfana has no window ${part ? `with "${part}" in its title` : 'yet'}. Its windows: ${(await windows()).map((w) => `"${w.title}"`).join(', ') || 'none'}`)
  }

  /**
   * Keys go to the window in front, so it must be a window of the app under test. Only the start of a chain
   * may bring it there: later, somebody else took the front, and their next keys would go into the test.
   */
  async function front(raise = false) {
    if (paused()) throw new Error(PAUSED)
    const inFront = async () => {
      const all = await windows(false)
      const own = all.find((w) => w.window_id === win.window_id)
      return own && all.find((w) => w.pid !== pid && isFloating(w) && (TAKES_THE_KEYS.test(w.app_name ?? '') || overlap(box(w), box(own)))) || highest(all.filter(isNormal))
    }
    if ((await inFront())?.pid !== pid) {
      if (!raise) throw new Error('the window of another program came to the front. Nothing more was sent. Is a person using the computer?')
      await driver.call('bring_to_front', target())
    }
    for (let i = 0; i < 5; i++) {
      if ((await inFront())?.pid === pid) return
      await sleep(settle)
    }
    throw new Error(`the window of another program is in front: ${(await inFront())?.app_name ?? 'unknown'}. It was not touched. Is a person using the computer?`)
  }

  const capture = async (args = {}) => (frame = must(await driver.call('get_window_state', { ...target(), include_accessibility_tree: false, max_image_dimension: 0, screenshot_out_file: picture(null), ...args }), 'picture'))

  /** From a pixel of the picture to a place on the screen. */
  function onScreen(x, y) {
    const b = frame.window_bounds ?? win.bounds
    return { x: b.x + (x * b.width) / frame.screenshot_width, y: b.y + (y * b.height) / frame.screenshot_height }
  }

  /** Refuses a place of the screen where a press would reach another program. */
  async function free(at) {
    const all = await windows(false)
    const own = all.find((w) => w.window_id === win.window_id)
    if (!own || !inBox(box(own), at.x, at.y)) throw new Error('this place is outside the window of Erfana. Nothing was pressed')
    if (coverAt(all, own, at.x, at.y)) throw new Error('a window of another program lies over this place. Nothing was pressed')
  }

  async function press(x, y, options, label) {
    await front()
    await free(onScreen(x, y))
    const modifier = options.filter((o) => MODIFIERS.has(o))
    const answer = await driver.call('click', {
      ...target(), x, y, delivery_mode: 'foreground',
      button: options.includes('right') ? 'right' : options.includes('middle') ? 'middle' : 'left',
      ...(options.includes('double') && { count: 2 }), ...(modifier.length && { modifier })
    })
    // A press that opens a dialog can report that the window lost the front: the press itself was sent.
    if (answer.error && !/foreground_unavailable/.test(answer.text + JSON.stringify(answer.data))) must(answer, label)
    return answer.error ? 'the driver reports that Erfana lost the front. Look if the press arrived' : ''
  }

  async function click(name, options) {
    const opt = (key) => options.find((o) => o.startsWith(`${key}=`))?.slice(key.length + 1)
    let why
    for (let i = 0; i < 6; i++) {
      const state = await capture({ include_accessibility_tree: true, tree_format: 'elements', query: name.split(/\s{2,}|\|/)[0], max_elements: 3000, timeout_ms: 6000 })
      try {
        const at = findControl(state.elements ?? [], name, { role: opt('role'), nth: opt('nth') && Number(opt('nth')) }, { width: state.screenshot_width, height: state.screenshot_height })
        const said = await press(at.x, at.y, options, `click "${name}"`)
        return [`${at.role} at ${at.x},${at.y}`, said].filter(Boolean).join('. ')
      } catch (e) {
        if (!/^no control/.test(e.message)) throw e
        why = e
        await sleep(settle)
      }
    }
    throw why
  }

  async function wait(text, gone) {
    for (let i = 0; i < 2; i++) {
      const r = await driver.call('run_steps', { ...target(), steps: [{ wait_for: { text, gone, timeout_ms: 7500 } }] })
      if (!r.error) return
    }
    throw new Error(gone ? `"${text}" still shows after 15 seconds` : `"${text}" did not show in 15 seconds. Look at a picture before you call it missing`)
  }

  const setFrame = async (b) => must(await driver.call('set_window_frame', { ...target(), x: Math.round(b.x), y: Math.round(b.y), width: b.width, height: b.height }), 'set_window_frame')

  /** Rests the pointer at a pixel of the picture, then does `then`. */
  async function restHere(x, y, then) {
    await capture()
    await front()
    const at = onScreen(x, y)
    await free(at)
    if (platform === 'win32') {
      must(await driver.call('click', { scope: 'desktop', x: Math.round(at.x), y: Math.round(at.y), button: 'none' }), 'hover')
      await sleep(1500)
    } else {
      must(await driver.call('hover', { target: { kind: 'window', ...target() }, x, y, dwell_ms: 1200 }), 'hover')
    }
    return then(at)
  }

  /** Remote Desktop puts the pointer back at once, so the window moves under the resting pointer, and back after `then`. */
  async function restRemote(x, y, then) {
    await capture()
    await front()
    const at = onScreen(x, y)
    const before = (await windows()).find((w) => w.window_id === win.window_id).bounds
    const pointer = must(await driver.call('get_desktop_state', { metadata_only: 'pointer' }), 'pointer')
    const display = must(await driver.call('get_desktop_state', { metadata_only: 'display' }), 'display')
    if (pointer.x < EDGE || pointer.y < EDGE || pointer.x > display.width - EDGE || pointer.y > display.height - EDGE) {
      throw new Error('over Remote Desktop the pointer stays where the person left it, and now it is at the edge of the screen. Ask them to leave the mouse in the middle, or write NOT RUN (tool)')
    }
    const to = { ...before, x: before.x + pointer.x - at.x, y: before.y + pointer.y - at.y }
    try {
      await setFrame({ ...to, x: to.x - 3, y: to.y - 3 })
      await driver.call('click', { scope: 'desktop', x: pointer.x + 2, y: pointer.y + 2, button: 'none' })
      await setFrame(to)
      await sleep(1500)
      await free(pointer)
      return await then(pointer)
    } finally {
      await setFrame(before)
    }
  }

  const overRemote = remote && platform === 'win32'
  const rest = overRemote ? restRemote : restHere

  const keep = async (name) => {
    const file = picture(name)
    await capture({ screenshot_out_file: file })
    return file
  }

  const run = {
    click: ([name], options) => click(name, options),
    async tap([x, y], options) {
      await capture()
      return press(Number(x), Number(y), options, 'tap')
    },
    hover: ([x, y, name]) => rest(Number(x), Number(y), () => keep(name)),
    // A tooltip of the system is a window of its own, so a picture of the Erfana window misses it.
    tip: ([x, y, name]) => rest(Number(x), Number(y), () => run.screen([name])),
    hoverclick: ([x, y], options) => rest(Number(x), Number(y), async (at) => {
      if (!overRemote) return press(Number(x), Number(y), options, 'hoverclick')
      if (options.some((o) => o === 'middle' || o === 'double')) throw new Error('over Remote Desktop hoverclick can only press left or +right')
      await front()
      const modifier = options.filter((o) => MODIFIERS.has(o))
      must(await driver.call('click', { scope: 'desktop', x: Math.round(at.x), y: Math.round(at.y), button: options.includes('right') ? 'right' : 'left', ...(modifier.length && { modifier }) }), 'hoverclick')
      await sleep(settle)
    }),
    async drag(a) {
      const [from_x, from_y, to_x, to_y] = a.map(Number)
      await capture()
      await front()
      await free(onScreen(from_x, from_y))
      await free(onScreen(to_x, to_y))
      must(await driver.call('drag', { ...target(), from_x, from_y, to_x, to_y, duration_ms: 1000, delivery_mode: 'foreground' }), 'drag')
    },
    async scroll([x, y, direction, amount]) {
      await capture()
      await front()
      await free(onScreen(Number(x), Number(y)))
      must(await driver.call('scroll', { ...target(), x: Number(x), y: Number(y), direction, amount: Number(amount), delivery_mode: 'foreground' }), 'scroll')
    },
    async type([text]) {
      // In parts, so that a pause or another window stops a long text too.
      for (const part of text.match(/[\s\S]{1,200}/gu) ?? []) {
        await front()
        must(await driver.call('type_text', { ...target(), text: part, literal: true, delivery_mode: 'foreground' }), 'type')
      }
    },
    async key([text]) {
      await front()
      must(await driver.call('press_key', { ...target(), ...parseKey(text, platform), delivery_mode: 'foreground' }), 'key')
    },
    see: ([text]) => wait(text, false),
    gone: ([text]) => wait(text, true),
    wait: ([seconds]) => sleep(Number(seconds) * 1000),
    look: async ([name]) => {
      await sleep(settle * 2)
      return keep(name)
    },
    async screen([name]) {
      const file = picture(name)
      must(await driver.call('get_desktop_state', { screenshot_out_file: file, max_image_dimension: 0 }), 'screen')
      return file
    },
    async list([query]) {
      const state = must(await driver.call('get_window_state', { ...target(), include_screenshot: false, tree_format: 'elements', max_elements: 3000, timeout_ms: 6000, ...(query !== 'all' && { query }) }), 'list')
      return (state.elements ?? []).filter((e) => e.label).map((e) => `\n           ${e.role} "${squash(e.label).slice(0, 120)}"${e.enabled === false ? ' (off)' : ''}`).join('')
    },
    window: async ([part]) => `"${(await choose(part === 'main' ? '' : part)).title}"`,
    async size([width, height]) {
      const b = (await windows()).find((w) => w.window_id === win.window_id).bounds
      await setFrame({ x: b.x, y: b.y, width: Number(width), height: Number(height) })
    }
  }
  const changes = new Set(['click', 'tap', 'hoverclick', 'drag', 'scroll', 'type', 'key', 'size'])

  return async function chain(actions) {
    await choose('')
    if (actions.some((a) => NEEDS_THE_FRONT.has(a.name))) await front(true)
    for (const { name, args, options } of actions) {
      if (paused()) throw new Error(PAUSED)
      const label = [name, ...args.map((a) => JSON.stringify(a)), ...options.map((o) => `+${o}`)].join(' ')
      try {
        const said = await run[name](args, options)
        log({ action: label, name, ok: true, said: typeof said === 'string' ? said : '' })
      } catch (e) {
        log({ action: label, name, ok: false, said: e.message })
        throw e
      }
      if (changes.has(name)) await sleep(settle)
    }
    return (await windows()).filter((w) => isNormal(w) && w.window_id !== win.window_id).map((w) => w.title)
  }
}
