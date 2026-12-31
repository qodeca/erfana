### Changed

- **Erfana runs on its own engine `v46.0.0-beta.8-erfana.1` (Electron 46.0.0-beta.8).** The engine now
  closes its own message boxes when their page is gone. Erfana shows a page's `alert` and `confirm`
  itself, so that does not change what you see. Chromium and Node.js stay the same. (#703)
