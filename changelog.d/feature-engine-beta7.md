### Fixed

- **A click on the page that closes the Select menu no longer leaves the page paused.** The page stayed frozen and
  silent until Esc; it now runs on as soon as the menu closes. (#670)

### Internal

- **Erfana's own engine is pinned to `v46.0.0-beta.7-erfana.1`.** Released apps still use stock Electron. (#670)
- **The `<webview>` page host behaves as the native page view in more places:** page focus comes from the window, the
  first click in Select mode selects, the page menu acts on the clicked spot, Back never leads to the blank start page,
  and the Select menu stays open when it takes the keyboard. (#670)
- **Electron 46's own security warnings stay out of the context file's console lines.** (#670)
