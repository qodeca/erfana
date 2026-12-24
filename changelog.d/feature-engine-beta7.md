### Changed

- **Erfana now runs on its own engine.** It is Erfana's own build of Electron 46, and a browser tab is drawn inside the
  window, so menus and messages sit over a live page. (#670)
- **A web page can go full screen only after you click it or press a key in it.** (#670)

### Fixed

- **Menus and the find bar show above the page in a tab that a page opened by itself.** (#670)
- **Your first click on the page after Esc closes the Select menu is no longer lost.** (#670)
- **A click on the page that closes the Select menu no longer leaves the page paused.** The page stayed frozen and
  silent until Esc; it now runs on as soon as the menu closes. (#670)
- **The page's right-click menu opens at the click when Erfana's window is zoomed.** (#670)
- **"Back to safety" on the certificate page always gets the keyboard** when the page before it had it. (#670)

### Security

- **A web page in full screen stays under the address bar.** On the new engine it could cover all of Erfana's window and
  draw a false one. (#670)
- **The address suggestions and the find bar ignore clicks for half a second after they appear over a page,** as the
  menus do, so a page cannot trick you into a click on them. (#670)

### Internal

- **A release may ship Erfana's engine on an Electron beta,** and stops when a shipped platform is not on that engine.
  (#670)
- **`npm ci`, the tests and the packages use only Erfana's own engine, `v46.0.0-beta.7-erfana.1`.** The
  `ERFANA_ENGINE` and `ERFANA_BROWSER_ENGINE` switches and the test lanes for stock Electron are gone. (#670)
- **The `<webview>` page host behaves as the native page view in more places:** page focus comes from the window, the
  first click in Select mode selects, the page menu acts on the clicked spot, Back never leads to the blank start page,
  and the Select menu stays open when it takes the keyboard. A page's full screen stays in the page area, "Leave this
  page?" keeps the tab open until it is answered, F6 stops at the find bar, a press outside a menu keeps the keyboard
  where it landed, and an empty tab offers no Select mode. No browser test is left out on that host any more. (#670)
- **Electron 46's own security warnings stay out of the context file's console lines.** (#670)
