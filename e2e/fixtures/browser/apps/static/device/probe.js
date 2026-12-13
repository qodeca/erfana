// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// The device probe (#499): what a page reports about the device it runs on,
// read once at the first script (`first`, called from an inline <head>
// script right after this file, which comes after the page's viewport tag
// and before any other script) and again after load. Both readings land in
// `window.__probe` (`first`, `load`), in #first and #load when the page has
// them, and are posted to /__probe-log. Chrome's device-mode cross-check
// copies `window.__probe` (device-parity README).
(function () {
  'use strict'
  function choice(feature, values) {
    for (var i = 0; i < values.length; i++) {
      if (matchMedia('(' + feature + ': ' + values[i] + ')').matches) return values[i]
    }
    return null
  }
  function safeArea() {
    var el = document.createElement('div')
    el.style.cssText =
      'position:absolute;visibility:hidden;padding:env(safe-area-inset-top, 7px) env(safe-area-inset-right, 7px) env(safe-area-inset-bottom, 7px) env(safe-area-inset-left, 7px)'
    document.documentElement.appendChild(el)
    var cs = getComputedStyle(el)
    var out = { top: cs.paddingTop, right: cs.paddingRight, bottom: cs.paddingBottom, left: cs.paddingLeft }
    el.remove()
    return out
  }
  function collect() {
    var uad = navigator.userAgentData
    var root = document.documentElement
    return {
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      userAgentData: uad ? { brands: uad.brands, mobile: uad.mobile, platform: uad.platform } : null,
      innerWidth: innerWidth,
      innerHeight: innerHeight,
      screenWidth: screen.width,
      screenHeight: screen.height,
      devicePixelRatio: devicePixelRatio,
      orientation: screen.orientation ? screen.orientation.type : null,
      orientationAngle: screen.orientation ? screen.orientation.angle : null,
      windowOrientation: typeof window.orientation === 'number' ? window.orientation : null,
      maxTouchPoints: navigator.maxTouchPoints,
      ontouchstart: 'ontouchstart' in window,
      media: {
        pointer: choice('pointer', ['coarse', 'fine', 'none']),
        anyPointer: choice('any-pointer', ['coarse', 'fine', 'none']),
        hover: choice('hover', ['hover', 'none']),
        anyHover: choice('any-hover', ['hover', 'none']),
        orientation: choice('orientation', ['portrait', 'landscape'])
      },
      safeArea: safeArea(),
      clientWidth: root.clientWidth,
      scrollbarWidth: innerWidth - root.clientWidth,
      visualViewportScale: window.visualViewport ? visualViewport.scale : null
    }
  }
  function post(probe) {
    var query = '?page=' + encodeURIComponent(probe.page) + '&' + location.search.slice(1)
    return fetch('/__probe-log' + query, { method: 'POST', body: JSON.stringify(probe), headers: { 'Content-Type': 'application/json' } }).catch(
      function () {}
    )
  }
  function show(id, value) {
    var el = document.getElementById(id)
    if (el) el.textContent = JSON.stringify(value)
  }
  window.__deviceProbe = {
    collect: collect,
    first: function (page) {
      var probe = (window.__probe = { page: page, first: collect(), load: null, done: false })
      addEventListener('load', function () {
        probe.load = collect()
        show('first', probe.first)
        show('load', probe.load)
        post(probe).then(function () {
          probe.done = true
        })
      })
      return probe
    }
  }
})()
