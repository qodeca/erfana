// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The script that draws Select mode's selected mark inside the page (owner
 * UAT 2026-12-16; `pickPageMark.ts` runs it and says why it is in the page):
 * the selected element's line and the "…" bubble, or the bubble alone after
 * selected words.
 *
 * It runs in Erfana's isolated world, so the page cannot reach its state or
 * replace the DOM methods it calls. What the page can reach is the one node
 * it adds: a plain `div` appended to the document element, every style set
 * `!important` through the CSSOM (a page's content security policy does not
 * block that, and no markup is parsed), its parts inside a **closed** shadow
 * root. It takes no pointer input.
 *
 * - **It scrolls with the page natively.** The node is positioned in the
 *   document (`position: absolute`), so the compositor moves it with the
 *   content, frame for frame. Under a `position: fixed` ancestor it is
 *   `fixed` instead; a wrong guess (sticky, a transformed ancestor) is seen
 *   on the next scroll – the target stayed while the node moved, or the
 *   reverse – and switched.
 * - **Every frame it is checked against its target** (`requestAnimationFrame`):
 *   the node's own box is compared with where it should be and corrected by
 *   the difference, whatever its containing block is. That is what follows a
 *   nested scroll container, an animation or a layout change – one frame
 *   behind at most.
 * - **It never makes the page scroll further.** In the document the node is
 *   cut to the page's own scroll size, measured with the node out of layout,
 *   so a line just outside a full-width element adds no scrollbar.
 * - **The bubble** follows the shared rule of `overlayCore/actionBubble.ts`
 *   (written out here: the script can import nothing), always fully inside
 *   the layout viewport.
 * - **For a capture it leaves the document** (`conceal`), so neither the
 *   picture nor the capture's element reads see it, and comes back after.
 * - **It removes itself** when main has not asked about it for
 *   {@link PAGE_MARK_STALE_MS} while it shows: a mark main lost track of
 *   never stays on a page.
 *
 * Lengths main gives are numbers and colours `#rrggbb`, checked in main; no
 * page text is ever part of a script.
 */
import { ACTION_BUBBLE_GAP_PX, ACTION_BUBBLE_SIZE_PX } from '../../../../shared/comments/overlayCore/actionBubble'
import { BAND_LINE_PX } from './pickBand'
import { BUBBLE_DOT_GAP_PX, BUBBLE_DOT_PX } from './pickBubble'

/** The runtime's name on the isolated world's global. */
export const PAGE_MARK_GLOBAL = '__erfanaMark'

/** How long a shown mark lives without a word from main (several times `pickSelected.ts`'s idle read). */
export const PAGE_MARK_STALE_MS = 5000

/** Longest the script waits for the page to draw before it answers (a hidden tab draws no frame). */
export const PAGE_MARK_PAINT_CAP_MS = 100

/**
 * Installs the runtime once per document: `show(spec)`, `read(k)`, `hover(on)`, `conceal(on)`, `remove()`.
 * `show` and `conceal(false)` answer once the page drew the mark; every answer is
 * `{ b: [x, y, w, h] | null, u: [x, y, side] | null }` – the target's box and the bubble, layout viewport CSS px –
 * or null when nothing is shown.
 */
export const PAGE_MARK_RUNTIME = `(() => {
  if (globalThis.${PAGE_MARK_GLOBAL}) return
  const LINE = ${BAND_LINE_PX}, SIZE = ${ACTION_BUBBLE_SIZE_PX}, GAP = ${ACTION_BUBBLE_GAP_PX}, DOT = ${BUBBLE_DOT_PX}, DOT_GAP = ${BUBBLE_DOT_GAP_PX}
  const STALE_MS = ${PAGE_MARK_STALE_MS}, PAINT_CAP_MS = ${PAGE_MARK_PAINT_CAP_MS}
  const REMEASURE_FRAMES = 30, REATTACH_MAX = 20, EPS = 0.02, STUCK_PX = 0.1
  let s = null
  const set = (el, name, value) => el.style.setProperty(name, value, 'important')
  const px = (v) => v + 'px'
  const clamp = (v, low, high) => Math.min(Math.max(v, low), Math.max(low, high))
  const part = (parent) => {
    const el = document.createElement('div')
    set(el, 'position', 'absolute')
    set(el, 'box-sizing', 'border-box')
    set(el, 'pointer-events', 'none')
    set(el, 'forced-color-adjust', 'none')
    parent.appendChild(el)
    return el
  }
  const put = (name, el, l, t, w, h) => {
    const was = s.placed[name]
    if (was && Math.abs(was[0] - l) < EPS && Math.abs(was[1] - t) < EPS && Math.abs(was[2] - w) < EPS && Math.abs(was[3] - h) < EPS) return
    s.placed[name] = [l, t, w, h]
    set(el, 'left', px(l))
    set(el, 'top', px(t))
    set(el, 'width', px(w))
    set(el, 'height', px(h))
  }
  const display = (name, el, on) => {
    if (s.shown[name] === on) return
    s.shown[name] = on
    set(el, 'display', on ? 'block' : 'none')
  }
  const painted = (then) => {
    let done = false
    const go = () => {
      if (done) return
      done = true
      then()
    }
    requestAnimationFrame(() => requestAnimationFrame(go))
    setTimeout(go, PAINT_CAP_MS)
  }
  const find = (spec) => {
    if (spec.words) {
      const sel = document.getSelection()
      return !sel || sel.isCollapsed || sel.rangeCount === 0 ? null : sel.getRangeAt(sel.rangeCount - 1).cloneRange()
    }
    let el = document.documentElement
    for (const step of spec.path) {
      const parent = step < 0 ? el.shadowRoot : el
      el = parent ? parent.children[step < 0 ? -step - 1 : step] : null
      if (!el) return null
    }
    return el
  }
  const elementOf = (target) => {
    if (target.nodeType === 1) return target
    const node = target.commonAncestorContainer
    return node.nodeType === 1 ? node : node.parentElement
  }
  const underFixed = (el) => {
    for (let n = el, i = 0; n && i < 1000; i += 1) {
      if (getComputedStyle(n).position === 'fixed') return true
      n = n.parentElement || (n.parentNode && n.parentNode.host) || null
    }
    return false
  }
  const inTopLayer = (el) => {
    try { return !!el && !!el.closest(':modal, :popover-open') } catch (e) { return false }
  }
  const rectOf = () => {
    if (!s.words) return s.target.isConnected ? s.target.getBoundingClientRect() : null
    // The words' last line that shows: selected words that run past the viewport keep a bubble in view (#530).
    const list = s.target.getClientRects()
    const se = document.scrollingElement || document.documentElement
    const vw = se.clientWidth, vh = se.clientHeight
    let last = null
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const r = list[i]
      if (!(r.width > 0 && r.height > 0)) continue
      if (r.right > 0 && r.bottom > 0 && r.left < vw && r.top < vh) return r
      if (!last) last = r
    }
    return last
  }
  const fits = (l, t, size, vw, vh) => l >= 0 && t >= 0 && l + size <= vw && t + size <= vh
  const place = (r, vw, vh, size, gap) => {
    if (vw < size || vh < size || r.right <= 0 || r.bottom <= 0 || r.left >= vw || r.top >= vh) return null
    if (s.words) {
      const after = [r.right + gap, r.top + (r.height - size) / 2]
      if (fits(after[0], after[1], size, vw, vh)) return after
      const below = [r.right - size, r.bottom + gap]
      const pick = fits(below[0], below[1], size, vw, vh) ? below : after
      return [clamp(pick[0], 0, vw - size), clamp(pick[1], 0, vh - size)]
    }
    const above = r.top - gap - size, under = r.bottom + gap, before = r.left - gap - size, beyond = r.right + gap
    const spots = [[beyond, above], [beyond, under], [before, above], [before, under], [r.right - size, above], [r.right - size, under], [r.left, above], [r.left, under]]
    for (const spot of spots) if (fits(spot[0], spot[1], size, vw, vh)) return spot
    return [clamp(Math.min(r.right, vw) - gap - size, 0, vw - size), clamp(Math.max(r.top, 0) + gap, 0, vh - size)]
  }
  const attach = () => {
    const root = document.documentElement
    if (!root) return false
    root.appendChild(s.host)
    if (s.top) {
      try { s.host.showPopover() } catch (e) { s.top = false }
    }
    s.at = null
    return true
  }
  const measure = (se, apart) => {
    const hide = apart && s.shown.host === true
    if (hide) set(s.host, 'display', 'none')
    const w = se.scrollWidth, h = se.scrollHeight
    if (hide) set(s.host, 'display', 'block')
    const rtl = getComputedStyle(document.body || se).direction === 'rtl'
    s.doc = { x: rtl ? se.clientWidth - w : 0, w, h }
    s.frames = 0
  }
  const nothing = (box) => {
    display('host', s.host, false)
    s.box = box
    s.bub = null
  }
  const layout = () => {
    const host = s.host
    if (!host.isConnected) {
      if (s.reattached >= REATTACH_MAX) return nothing(null)
      s.reattached += 1
      if (!attach()) return nothing(null)
    }
    const r = rectOf()
    if (!r || (r.width <= 0 && r.height <= 0)) return nothing(null)
    const k = s.k, line = s.words ? 0 : LINE / k, size = SIZE / k
    const se = document.scrollingElement || document.documentElement
    const vw = se.clientWidth, vh = se.clientHeight, sx = window.scrollX, sy = window.scrollY
    if (s.prev) {
      const dx = sx - s.prev.sx, dy = sy - s.prev.sy
      if (Math.abs(dx) + Math.abs(dy) >= 1) {
        const stayed = Math.abs(r.left - s.prev.x) < 0.5 && Math.abs(r.top - s.prev.y) < 0.5
        const went = Math.abs(r.left - s.prev.x + dx) < 0.5 && Math.abs(r.top - s.prev.y + dy) < 0.5
        const mode = stayed && !went ? 'fixed' : went && !stayed ? 'absolute' : s.mode
        if (mode !== s.mode) {
          s.mode = mode
          set(host, 'position', mode)
        }
      }
    }
    s.prev = { sx, sy, x: r.left, y: r.top }
    const outer = { l: r.left - line, t: r.top - line, r: r.right + line, b: r.bottom + line }
    let box = outer
    if (s.mode === 'absolute') {
      s.frames += 1
      if (!s.doc || s.frames >= REMEASURE_FRAMES) {
        // A cut node sits on the page's edge and could hold a shrunken page at its old size: every other time it
        // is measured with the node out of layout. Otherwise the node is inside the page and a plain read is right.
        s.checks += 1
        measure(se, !s.doc || (s.cut && s.checks % 2 === 0))
      }
      const left = s.doc.x - sx, top = -sy
      box = { l: Math.max(outer.l, left), t: Math.max(outer.t, top), r: Math.min(outer.r, left + s.doc.w), b: Math.min(outer.b, top + s.doc.h) }
      s.cut = box.r < outer.r || box.b < outer.b || (s.doc.x < 0 && box.l > outer.l)
    }
    s.box = [r.left, r.top, r.width, r.height]
    if (box.r <= box.l || box.b <= box.t) {
      display('host', host, false)
      s.bub = null
      return
    }
    display('host', host, true)
    const w = box.r - box.l, h = box.b - box.t
    if (!s.at) {
      s.at = [box.l + (s.mode === 'fixed' ? 0 : sx), box.t + (s.mode === 'fixed' ? 0 : sy), -1, -1]
      set(host, 'left', px(s.at[0]))
      set(host, 'top', px(s.at[1]))
    }
    if (Math.abs(s.at[2] - w) > EPS || Math.abs(s.at[3] - h) > EPS) {
      s.at[2] = w
      s.at[3] = h
      set(host, 'width', px(w))
      set(host, 'height', px(h))
    }
    const have = host.getBoundingClientRect()
    const ex = box.l - have.left, ey = box.t - have.top
    const off = Math.max(Math.abs(ex), Math.abs(ey))
    if (off > Math.max(EPS, s.slack)) {
      // The same small difference as after the last correction: the engine rounds the node's place (a zoomed page),
      // and correcting again would write its style every frame for nothing.
      if (off < STUCK_PX && s.err && Math.abs(ex - s.err[0]) < 0.0001 && Math.abs(ey - s.err[1]) < 0.0001) s.slack = off * 1.01
      else {
        s.at[0] += ex
        s.at[1] += ey
        set(host, 'left', px(s.at[0]))
        set(host, 'top', px(s.at[1]))
      }
      s.err = [ex, ey]
    } else s.err = null
    if (s.styled !== k) {
      s.styled = k
      set(s.ring, 'border-width', px(line))
      const row = 3 * DOT + 2 * DOT_GAP, first = Math.floor((SIZE - row) / 2), down = Math.floor((SIZE - DOT) / 2)
      s.dots.forEach((dot, i) => put('dot' + i, dot, (first + i * (DOT + DOT_GAP)) / k, down / k, DOT / k, DOT / k))
    }
    display('ring', s.ring, !s.words)
    if (!s.words) put('ring', s.ring, outer.l - box.l, outer.t - box.t, outer.r - outer.l, outer.b - outer.t)
    const spot = place(r, vw, vh, size, GAP / k)
    display('bubble', s.bubble, !!spot)
    if (spot) put('bubble', s.bubble, spot[0] - box.l, spot[1] - box.t, size, size)
    s.bub = spot ? [spot[0], spot[1], size] : null
  }
  const answer = () => (s ? { b: s.box, u: s.hidden ? null : s.bub } : null)
  const tick = () => {
    if (!s) return
    s.raf = requestAnimationFrame(tick)
    if (s.hidden) return
    if (performance.now() - s.ping > STALE_MS) return api.remove()
    layout()
  }
  const api = {
    show(spec) {
      api.remove()
      const target = find(spec)
      if (!target) return null
      const anchor = elementOf(target)
      const host = document.createElement('div')
      set(host, 'all', 'initial')
      set(host, 'display', 'none')
      set(host, 'direction', 'ltr')
      set(host, 'pointer-events', 'none')
      set(host, 'user-select', 'none')
      set(host, 'z-index', '2147483647')
      set(host, 'forced-color-adjust', 'none')
      const mode = anchor && underFixed(anchor) ? 'fixed' : 'absolute'
      set(host, 'position', mode)
      const root = host.attachShadow({ mode: 'closed' })
      const clip = part(root)
      set(clip, 'inset', '0')
      set(clip, 'overflow', 'hidden')
      const ring = part(clip)
      set(ring, 'border-style', 'solid')
      set(ring, 'border-color', spec.line)
      const bubble = part(root)
      set(bubble, 'background-color', spec.body)
      const dots = [0, 1, 2].map(() => {
        const dot = part(bubble)
        set(dot, 'background-color', spec.ink)
        return dot
      })
      const top = inTopLayer(anchor)
      if (top) host.setAttribute('popover', 'manual')
      s = {
        target, words: spec.words === true, k: spec.k, body: spec.body, hover: spec.hover, host, ring, bubble, dots, mode, top,
        hidden: false, ping: performance.now(), raf: 0, reattached: 0, frames: 0, checks: 0, cut: false, doc: null, prev: null, at: null,
        styled: 0, placed: {}, shown: { host: false }, box: null, bub: null, slack: 0, err: null
      }
      if (!attach()) {
        s = null
        return null
      }
      layout()
      // Shown, yet it has no box: the page's own rules took it out (or the root is no HTML element). Main draws instead.
      const drawn = s.shown.host === true ? host.getBoundingClientRect() : null
      if (drawn && drawn.width <= 0 && drawn.height <= 0) {
        api.remove()
        return null
      }
      s.raf = requestAnimationFrame(tick)
      const shown = s
      return new Promise((resolve) => painted(() => resolve(s === shown ? answer() : null)))
    },
    read(k) {
      if (!s) return null
      s.ping = performance.now()
      if (k > 0) s.k = k
      if (!s.hidden) layout()
      return answer()
    },
    hover(on) {
      if (!s) return null
      s.ping = performance.now()
      set(s.bubble, 'background-color', on ? s.hover : s.body)
      return true
    },
    conceal(on) {
      if (!s) return null
      s.ping = performance.now()
      if (on) {
        if (!s.hidden) {
          layout()
          s.hidden = true
          display('host', s.host, false)
          // Out of the document, not only out of sight: a capture reads the page's elements too.
          s.host.remove()
        }
        return { b: s.box, u: null }
      }
      if (s.hidden) {
        s.hidden = false
        if (!attach()) return null
      }
      layout()
      const shown = s
      return new Promise((resolve) => painted(() => resolve(s === shown ? api.read(0) : null)))
    },
    remove() {
      if (!s) return null
      cancelAnimationFrame(s.raf)
      s.host.remove()
      s = null
      return true
    }
  }
  globalThis.${PAGE_MARK_GLOBAL} = api
})()`
