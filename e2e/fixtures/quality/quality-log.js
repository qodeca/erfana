// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
//
// Main-world event log shared by the engine-switch quality fixtures
// (docs/engine/plan/05-quality-a11y-ime.md § 3.5, PLAN M1): `window.__quality`.
// A run reads it through the page's own `webContents` (test hook `exec`) or
// CDP, never through the DOM, so what it reports is what the page received.
//
//   __quality.events()      every recorded event, oldest first (see `record` below)
//   __quality.take()        the events, and empties the log
//   __quality.active()      the focused element as `#id`, a tag name, or null
//   __quality.hasFocus()    document.hasFocus()
//   __quality.value(id)     the text of a field (`value`, or `textContent` for contenteditable)
//   __quality.rect(id)      the element's viewport rect { x, y, width, height } in CSS px
//   __quality.caretRect()   the caret rect of the current selection, or null (IME row K2)
//
// Logged in the capture phase: keydown, keyup, beforeinput, input,
// compositionstart/update/end, focusin, focusout, pointerdown, click.
;(function () {
  'use strict'
  var LOGGED = [
    'keydown', 'keyup', 'beforeinput', 'input', 'compositionstart', 'compositionupdate', 'compositionend',
    'focusin', 'focusout', 'pointerdown', 'click'
  ]
  var events = []

  function describe(el) {
    if (!el || el.nodeType !== 1) return null
    if (el.id) return '#' + el.id
    return el.tagName.toLowerCase()
  }

  function record(e) {
    var entry = { t: Math.round(performance.now() * 10) / 10, type: e.type, target: describe(e.target) }
    if (e.type === 'keydown' || e.type === 'keyup') {
      entry.key = e.key
      entry.code = e.code
      entry.isComposing = e.isComposing
      entry.repeat = e.repeat
      entry.mods = (e.ctrlKey ? 'c' : '') + (e.altKey ? 'a' : '') + (e.shiftKey ? 's' : '') + (e.metaKey ? 'm' : '')
      entry.trusted = e.isTrusted
    } else if (e.type === 'input' || e.type === 'beforeinput') {
      entry.data = e.data
      entry.inputType = e.inputType
      entry.isComposing = e.isComposing
    } else if (e.type.indexOf('composition') === 0) {
      entry.data = e.data
    } else if (e.type === 'pointerdown' || e.type === 'click') {
      entry.x = Math.round(e.clientX)
      entry.y = Math.round(e.clientY)
      entry.trusted = e.isTrusted
    }
    events.push(entry)
  }

  LOGGED.forEach(function (type) {
    document.addEventListener(type, record, true)
  })

  function rectOf(r) {
    return { x: Math.round(r.left * 10) / 10, y: Math.round(r.top * 10) / 10, width: Math.round(r.width * 10) / 10, height: Math.round(r.height * 10) / 10 }
  }

  window.__quality = {
    events: function () { return events.slice() },
    take: function () { var out = events; events = []; return out },
    active: function () { return describe(document.activeElement) },
    hasFocus: function () { return document.hasFocus() },
    value: function (id) {
      var el = document.getElementById(id)
      if (!el) return null
      return el.isContentEditable ? el.textContent : el.value
    },
    rect: function (id) {
      var el = document.getElementById(id)
      return el ? rectOf(el.getBoundingClientRect()) : null
    },
    caretRect: function () {
      var sel = window.getSelection()
      if (!sel || sel.rangeCount === 0) return null
      return rectOf(sel.getRangeAt(0).getBoundingClientRect())
    }
  }
  document.documentElement.dataset.qualityReady = 'true'
})()
