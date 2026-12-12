// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// A service worker of the device fixtures (#499): on a message, it posts its own
// navigator.userAgent and the identity headers of its own request.
function report(reply) {
  fetch('/__headers?kind=service&' + self.location.search.slice(1))
    .then(function (response) {
      return response.json()
    })
    .then(
      function (headers) {
        reply({ userAgent: navigator.userAgent, headers: headers })
      },
      function (error) {
        reply({ error: String(error) })
      }
    )
}
self.addEventListener('install', function () {
  self.skipWaiting()
})
self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim())
})
self.addEventListener('message', function (event) {
  var source = event.source
  report(function (data) {
    source.postMessage(data)
  })
})
