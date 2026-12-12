// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// A dedicated worker of the device probe (#499): what it presents as its
// browser, and the identity headers of its own request.
fetch('/__headers?kind=worker&' + self.location.search.slice(1))
  .then(function (response) {
    return response.json()
  })
  .then(
    function (headers) {
      self.postMessage({
        userAgent: navigator.userAgent,
        userAgentData: navigator.userAgentData ? { brands: navigator.userAgentData.brands, mobile: navigator.userAgentData.mobile, platform: navigator.userAgentData.platform } : null,
        headers: headers
      })
    },
    function (error) {
      self.postMessage({ error: String(error) })
    }
  )
