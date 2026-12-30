# Erfana Changelog

Per-version release notes for Erfana, v0.9.0 onwards. Earlier: v0.8.0–v0.8.3 in [archive/changelog-v08.md](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/archive/changelog-v08.md), v0.3.0–v0.5.4 in [archive/changelog-v03-v05.md](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/archive/changelog-v03-v05.md); v0.6.x–v0.7.x have no entries at all, as recorded under "Earlier versions (archived)" at the foot of this file. For in-flight Windows enablement work not yet released, see [`docs/windows/implementation-plan.md`](./windows/implementation-plan.md) "Status snapshot".

> **Note:** In v0.7.2, BRS (Business Requirements Specifications) were renamed to "specs" and relocated from `specs/business-reqs/` to `specs/spec-t{tier}-{id}-{slug}/`. All references in code and docs now use `Spec #XXX`. Historical entries below have been updated accordingly.

Each version uses the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) groups, plus one intentional extension: `### Internal`, for changes only contributors see (build, tests, tooling).

## [Unreleased]

Changes merged since the last release are not listed here. Each pull request adds a fragment to [`changelog.d/`](../changelog.d/README.md) instead, so no two pull requests edit the same lines of this file. At release time the fragments are folded into a new `## X.Y.Z` section directly below this one and deleted in the same commit; this section stays as it is. To see what is pending, read the fragments, or run `npx git-cliff --unreleased`, which lists the Conventional Commits since the last `v*` tag – the same command drafts the technical half of the release notes.

## 0.30.0-beta.1

*Released 2026-12-30. Tag `v0.30.0-beta.1`. A beta: the latest final release is 0.24.1.*

### Added

- **The About box names the engine Erfana runs on.** Erfana is built on Electron, the
  same base as many desktop apps, and runs on its own build of it, kept by the Erfana
  project so fixes for the built-in browser and preview can ship without waiting for an
  upstream release. On macOS, **Erfana > About Erfana** shows one line: `Engine: Erfana's own
  Electron build 46.0.0-erfana.1 (Electron 46.0.0)`, the `-erfana` ending
  marking it as ours. Your projects,
  settings and agents are unchanged by it, and Erfana still hosts the command-line agents you
  run; it adds no AI of its own. The log files carry the same fact as an `ENGINE:` line at
  start-up, so a bug report says which engine was in use. Engine plan A13.
- **Phone and Tablet in the built-in browser now work like Chrome's device mode.** **Phone width (390px)** is an iPhone 12 Pro (390 × 844, pixel ratio 3) and **Tablet width (768px)** is an iPad Mini (768 × 1024, pixel ratio 2): the site gets the device's user agent and client hints, a mobile layout, the device's screen size and touch input, so sites that choose their phone layout by user agent now show it. Choosing a preset reloads the page once; **Full width** goes back to Erfana's normal browser identity. While you pick an element, touch is switched off so hover menus work, and the screenshot is at the device's size (1170 pixels wide at Phone). The context file names the device, the page's pixel ratio and the image scale (context-file schema version 2). The user guide lists what is not emulated. Spec 025. (#499)
- **Phone landscape (844px)** and **Tablet landscape (1024px)** show the same devices turned sideways (844 × 390 and 1024 × 768); switching between a device's portrait and landscape presets turns it without reloading the page, as Chrome does. (#499)
- **A built-in browser.** Open a web page, your dev server or a project HTML file in a browser tab
  next to the terminal: the **New browser tab** button after the last tab, **File > New browser
  tab** (Cmd+T, Ctrl+T on Windows and Linux), or **Open in browser tab** in the HTML preview. Each project has
  its own browser data in `.erfana/browser/`, which **More > Clear browsing data…** and **Forget this
  project's browser data…** remove. Spec 025.
- **Pick an element and send it to your agent.** **Pick element** (Cmd+E, Ctrl+E on Windows and Linux) holds
  a still image of the page; choose **Explain**, **Ask…**, **Change…** or **Prompt…**, and Erfana
  types the request into the agent's terminal with a screenshot and a context file. Erfana checks
  that an agent runs there first. What is stored, sent and logged is in the user guide's
  **Browser data handling** page.
- **Erfana builds for Linux x64.** `npm run build:linux` makes a `.deb` (Debian, Ubuntu) and an `.rpm` (Fedora, openSUSE) in a container, with the same fuses and packaging checks as the other builds and the Chromium sandbox on. They are local builds; nothing is released yet.
- **Screenshots work on Linux.** Under Wayland the desktop's own screenshot screen takes the picture; under X11 Erfana shows the same pickers as on Windows.
- **The Claude Code status bar works on Linux.** The running session is found in `/proc`.
- **The Linux menu has About, and Maximize in place of a Zoom item that did nothing.**
- **A menu of hidden tabs.** When the tabs do not fit, the list of the rest looks and works like the other menus.
- **Save in the question about unsaved text.** Closing a tab, closing several and quitting now offer **Save**,
  **Don't save** and **Cancel**. Several files get one question, with their names.
- **Source code tabs.** Every text file that has no preview opens as source, with colours for its language. The tab
  saves by itself and has a **Wrap lines** button. **Open as source** is in the toolbar of the Markdown, HTML and SVG
  previews, at the same place in each, on the screen of a page or an SVG that cannot be shown, and in the project tree's menu for every text file; **Open preview** in the source tab goes back.
- **Full width Markdown preview.** A button above the page fills the pane, for that tab only, and keeps your reading place. **Settings > Editor** has
  the default.
- **Terminal font size.** **Settings > Terminal** sets it from 10 to 24 px; an open terminal changes at once.
- **File > Open project and File > Change project.** They work with a minimized window too.
- **Open any file that the terminal shows.** A click on a file path opens the file in Erfana, also when it is
  outside the project, in your home folder (`~/…`), written as `file://…`, has spaces in its name, or is broken
  over two lines or inside a table cell. It opens like a project file, so your changes are saved to it. The first time, Erfana asks
  **Open a file outside this project?**. Files in system folders stay closed. This works with every program.
- **A right-click menu for links and paths in the terminal.** A web address offers **Open link in new tab**,
  **Open link in system browser** and **Copy link address**; a file offers **Open** and **Reveal in Finder**
  (Windows and Linux: their own file manager). Shift+F10 offers the same for the link at the text cursor.
- **Select all and reload keys in the HTML preview.** The right-click menu has **Select all**, and
  Cmd+R / Ctrl+R reloads the page instead of the whole app. In the terminal, Ctrl+R (search in the shell
  history) now works in the installed app too.

### Changed

- **Open tabs follow their file on disk, and say so when they cannot.** The Markdown editor, the image
  viewer, the HTML preview, Markdown preview images and the comments drawer now share one way of following a
  file. An outside change shows in about 0.15–0.2 s instead of about 0.7 s, a burst of writes keeps the tab
  moving, and a tab never shows a half-written file. A tab catches up after a failed project open, a window
  reload, a wake from sleep, a deleted and recreated folder, a file opened while an agent writes it, a copy
  that keeps the modified time, and a path spelled with another drive-letter case, an 8.3 name or a junction.
  When Erfana cannot follow a file the tab shows a notice: "Auto-refresh stopped" with **Reload**, a watch
  limit, limited live refresh on network drives and WSL, or a file it cannot show (over 10 MB, binary,
  UTF-16 or UTF-32, locked), which makes the editor read-only. Autosave checks the file on disk first and
  shows "Not saved" instead of overwriting a newer file. (#478)
- **Dismiss on the "changed on disk" bar is Keep My Version.** It always was: autosave writes your text over the
  disk change about 2 seconds later. The guide now says so, and the button's accessible name reads
  "Dismiss – keeps your version". (#478)
- **Delete in the project tree moves the item to the Recycle Bin / Trash.** Files and folders deleted from the
  tree (menu or Delete key) can be restored from there. When the trash cannot take a free item – a network drive,
  a WSL path, no trash – a second question offers **Delete permanently**, and its button ignores clicks for half a
  second so a double-click cannot answer it. An item in use – open in another program, or a folder a terminal is
  working in – shows an error asking to close it and is never offered for permanent delete; a permanent delete
  checks for this first, so a lock cannot leave a folder half-deleted. Erfana's own file watches do not count
  as "in use": a folder with a file open in a tab, or with a hidden subfolder, goes to the Recycle Bin, and the
  open tab shows that its file was deleted, with Restore file and Close tab. (#486)
- **A preset that is wider than the panel no longer scrolls the panel sideways.** The page is drawn scaled down to fit the panel, and the width button shows the scale in percent. At Phone and Tablet the whole device is fitted to the panel, as Chrome's "Fit to window" does. (#497, #499)
- **Erfana's own windows and background workers no longer name Electron or Erfana in their user agent.** (#499)
- **A plain click on a web link in the terminal now opens it in an Erfana browser tab.** Cmd-click
  (Ctrl-click on Windows and Linux) opens it in your system's default browser, as a plain click did before.
- **Pasting or dropping text that could run at once asks first.** Text a web page put on the
  clipboard, or text dragged into the terminal from outside Erfana, that holds a line break or a
  control character shows a confirmation with the text before it reaches the terminal.
- **Erfana now runs on its own engine.** It is Erfana's own build of Electron 46, and a browser tab is drawn inside the
  window, so menus and messages sit over a live page. (#670)
- **A web page can go full screen only after you click it or press a key in it.** (#670)
- **Spell check in the built-in browser is on for Linux too**, as on macOS and Windows. Linux has no checker of its own, so the engine downloads the word list of your system's language from Google the first time.
- **"Open in browser" uses your default browser on Linux**, not the app that opens `.html` files.
- **Menus and messages open over a live page.** On macOS and Linux, a menu, a dropdown or a message
  that reaches over a web page in the HTML preview or the built-in browser now draws on top of it, and
  the page stays on screen and keeps running. On Windows, and wherever that is not possible, the page
  still pauses behind a picture of itself, as before. (#530)
- **Every prompt is sent, from every tab.** Explain, Ask, Change and Prompt from the HTML preview now
  press Enter for you, like everywhere else. Erfana sends nothing when the terminal shows a bare shell
  with no program running, and says **Prompt not sent**; when the text reached the terminal but Enter
  could not be pressed safely, it says **Prompt pasted, not sent**, so you can press Enter yourself.
  A program running inside tmux, screen, ssh or sudo receives the prompt as before. (#530)
- **One Select menu, in one order.** In Select mode a click or right-click opens the same menu in the
  Markdown preview, the HTML preview and the built-in browser: **Open thread** when the words already
  have a comment, **Add comment**, then **Explain**, **Ask**, **Change** and **Prompt** (and
  **Visualize** in the Markdown preview). No item ends in "…". **Modify** is now called **Change**. An
  **Add comment** that cannot be used is greyed out. Outside Select mode, a right-click in either
  preview offers only **Copy** and **Select all**. (#530)
- **Comments and prompts open in a centred dialog.** The comment window no longer sits beside the
  element; adding, reading and answering comments, and writing a prompt, happen in one dialog in the
  middle of the window, in all three tabs. (#530)
- **Select mode keys.** Up and Down move to the parent and child element and Left and Right to the
  neighbours, in all three tabs; Alt+Up and Alt+Down still work for one release. (#530)
- **The built-in browser's toolbar has two rows and no status bar.** The first row holds navigation and
  the address; the second holds Select mode, Find, the page width, the last capture, the developer
  tools, the system browser, clearing data and the zoom, with tooltips on every button. In a narrow tab
  the rest moves into a "…" menu. The Select mode label at the top of the page names the outlined
  element; the page width's scale shows in its tooltip. (#530)
- **Add comment in the built-in browser.** On a page opened from a project file, the Select menu's
  **Add comment** saves the comment into that file, as the HTML preview does. (#530)
- **One Select mode in the browser and both previews.** The built-in browser's pick mode and the
  previews' comment mode are now one Select mode, with one button and one shortcut, Cmd/Ctrl+E, in all
  three tabs (Cmd/Ctrl+Alt+M still works in the previews for one more release). In the mode a click,
  Enter or Shift+F10 opens the Select menu at the element: comment items in the previews, and prompts
  that send the element to the agent in the terminal you used last – the HTML preview gains Explain,
  Ask…, Change… and Prompt…, which paste and never press Enter for you. The outline is a 2px violet line
  with a light fill everywhere, the pointer stays the normal arrow, and the keyboard alone can outline,
  refine and open the menu. (#507, #509)
- **The browser has a status bar.** The bar under the page shows the Select mode label, notes, the
  outlined element, Page paused, waiting requests, the width preset with its scale, the zoom (select to
  reset) and Pop-up blocked. Nothing appears after a send any more: a screen reader hears it, and
  **More > Open last capture** opens the last context file. (#508)
- **Hidden folders work in the HTML preview.** A page in a folder such as `.claude` runs, and a page can load files from
  it. Files that can hold secrets, such as `.env`, `.git`, `.ssh` and keys, stay closed, and so does `.erfana`.
- **A web page's message box no longer locks Erfana.** In a browser tab it shows as a row above the page. In a
  pop-up it is a box on that window only. From the third box on you can stop them. A white dot marks a tab whose page waits.
- **Replace moves the old file or folder to the Trash**, also for files from Finder or Explorer. The question says so.
- **A drag in the project tree asks before it replaces**, like a paste does.
- **An open tab follows its file** when you rename or move the file or its folder.
- **The smallest window is 860 × 500**, so that all panels stay usable.
- **Esc closes a full-screen diagram**, unless its edit panel is open.
- **The Home tab shows as many recent projects as fit.** Erfana keeps 50 instead of five, and a taller window shows more.
- **A tab is as wide as its name** while there is room, and a link to a picture in a Markdown preview opens the image
  viewer.
- **In a narrow HTML preview the two buttons that open the page in a browser leave the toolbar.** Find and Open as
  source stay.
- **A slow file says that it loads.** The source and Markdown preview tabs show the file's name after a short wait.
- **In Select mode a right-click on the selected part opens its menu,** in the browser tab and in both previews.
  A right-click anywhere else still does nothing. The "…" button stays in view while the menu is open and
  moves with the page.
- **A new browser tab puts the cursor in the address field,** and the address text is larger.
- **Find closes when you leave a Markdown or HTML preview tab,** so another tab no longer shows its words and count.

### Removed

- **The browser's status bar and More menu.** Their contents moved to the toolbar's second row, the
  label and the messages. (#530)
- **The comment window beside the page, and F6 to move between it and the page.** (#530)
- **The browser's actions panel, its Parent element and Child element buttons, and the target
  chooser.** Arrow keys refine the outline before the menu opens; inside the menu they move between its
  items. A send goes to the terminal you used last. (#509)
- **The Editor Only, Split Horizontal and Split Vertical views of a Markdown file**, with their linked scrolling. The
  preview and the source are two tabs now.
- **Removed: screen-reader support (live-region announcements, hidden reader text, the comment picker
  speaker).** Keyboard use, focus handling and input methods are unchanged, and controls keep their
  names and roles. (owner decision 2026-12-20)

### Fixed

- **Prompts sent from the Windows build no longer carry Windows line endings.** The built-in prompt
  templates were bundled with CRLF line endings on Windows, so an agent received an extra carriage
  return on every line. They are now pinned to LF in the repository and in every build. (#580)
- **On Windows, a prompt send checks what runs in the terminal at that moment.** The check before a
  send read a picture of the terminal's foreground program that could be up to 10 seconds old, so a
  send could be refused while an agent was running, or let through after it had quit. It now reads
  the foreground fresh. (#580)
- **On Windows, a long prompt is no longer submitted before it has fully arrived.** The Windows
  console delivers a long paste with a pause in the middle, and Enter could land in that pause. A
  paste over 1,000 characters now waits for a full second of quiet before Enter. (#580)
- **On macOS, a right-click on the HTML preview page in Select mode no longer selects a word.** The
  right-click on the page now does nothing while Select mode is on. (#580)
- **A pick in Select mode no longer fails on Linux when the first screenshot is refused.** Linux
  sometimes refuses to copy the page (`UnknownVizError`). Erfana now tries once more, as it already
  did for an empty screenshot, instead of showing "Couldn't capture this element". (#585)
- **An open file no longer misses a change made just after its watch restarts.** After a delete in
  the project tree, a watcher error, a project-switch resume or a wake from sleep, Erfana now waits
  until the new watch is ready before it says the watch is back, so a write in that moment still
  reaches the tab. (#579)
- **After View › Reload, opening the same project shows its tree again.** A reload now closes the window's open
  project, without a "Project Closed" toast; reopen it from Recent Projects. (#485)
- **A tab no longer stops following its file without a word.** Every case where the watch ended silently now
  restarts it or shows a notice. Known limits are listed in ADR 0013 and technical debt #72: no file lock
  (an outside write in the two system calls between the last check and the save is overwritten), and an
  atomic save is read without the write-finish wait. (#478)
- **Menus and the find bar show above the page in a tab that a page opened by itself.** (#670)
- **Your first click on the page after Esc closes the Select menu is no longer lost.** (#670)
- **A click on the page that closes the Select menu no longer leaves the page paused.** The page stayed frozen and
  silent until Esc; it now runs on as soon as the menu closes. (#670)
- **The page's right-click menu opens at the click when Erfana's window is zoomed.** (#670)
- **"Back to safety" on the certificate page always gets the keyboard** when the page before it had it. (#670)
- **The About window on Linux shows the version.** **File > About** showed only the word
  "erfana". It now shows the name, the version and, in an installed app, Erfana's icon.
- **The menu of the Erfana icon on Linux shows "New Window" one time.** GNOME added a second
  item with the same name beside Erfana's own.
- **Removing the `.rpm` leaves no empty folders in `/opt/Erfana`.**
- **LibreOffice no longer keeps running on Linux after a document import hits its time limit.** (#388)
- **The built-in browser's folder is marked so that Dropbox skips it on Linux too.**
- **A file changed again right after its last change shows sooner.** An open editor or image tab waited up to 250 ms and then checked the file a second time; it now waits at most 200 ms, and skips the second check when nothing has written since. ([#727](https://github.com/qodeca/erfana/issues/727))
- **The first key after a click in a web page is not lost.** The browser tab could show that the page has the keyboard and still drop what you typed, for example the first Ctrl+C. ([#721](https://github.com/qodeca/erfana/issues/721))
- **A selected element in the browser tab gets its "…" button also when the page is slow to say where the element is.** Before, the page was paused too early and the button did not come. ([#720](https://github.com/qodeca/erfana/issues/720))
- **Erfana leaves the page size alone while DevTools is open.** A late answer from the page could still send Erfana's phone or tablet values again. ([#710](https://github.com/qodeca/erfana/issues/710))
- **The pin of a saved comment shows a little sooner in the HTML preview.** The page reloads as soon as the comment is saved, not when the file watcher reports it. ([#683](https://github.com/qodeca/erfana/issues/683))
- **An open file is followed on when a program deletes and writes it several times in a row**, as a branch switch can do. Before, a file that was missing at the wrong moment counted as deleted at once. ([#701](https://github.com/qodeca/erfana/issues/701))
- **The Refresh button of the project tree keeps the keyboard focus** while Erfana reads the files or the Git state in the background.
- **A large Markdown file opens much faster.** A long file shows a loading line first; a very long one can still stop the
  window for some seconds.
- **Quit from the menu no longer loses unsaved text.** It asks first, and a second press on the close button waits for your answer.
  A minimised window comes back to show the question.
- **After Cancel in the Delete question, your keys no longer go to the terminal.**
- **Find in a source tab finds text with a dot or a bracket**, and the marks of the last search go away when there is no match.
- **A project whose folder is gone says so**, and stays open while a tab has unsaved text or the terminal is busy. A recent
  project that cannot open says why.
- **Undo, Redo and Select all in the Edit menu work in a source tab.**
- **The editor no longer suggests words while you type prose, such as Markdown**, and an en dash there has no yellow box.
- **A rename that changes only the letter case works**, and saving keeps the byte order mark (a hidden sign at the start of some files).
- **The dialogs for a new file, a new folder and a rename show the target folder in the same way** and name the problem with a name.
- **Messages no longer cover the Settings button.** They show above it.
- **Error messages use plain words**, and a file that cannot be shown gives its error once.
- **A Word export has a short note in place of a broken diagram**, and its tables have lines.
- **Close tab (<kbd>⌘W</kbd> / <kbd>Ctrl+W</kbd>) works while an HTML preview has the focus.**
- **A page that waits for a sign-in is no longer called "not responding"**, and a second tab for the same page says that it waits.
- **A terminal whose shell has ended says so.**
- **Shortcuts no longer work behind an open question.**
- **Tab names show every space**, and the active tab stays in view.
- **Cut and paste says that the item moved**, and Erfana no longer asks to replace a file with itself.
- **A link that is copied as a normal file gives a warning.**
- **Broken project settings give one clear error**, and Erfana tells you when it had to reset its own settings.
- **The progress of the speech model download no longer goes back.**
- **The word count leaves out hidden comments**, and Ask names only the lines you marked.
- **The find bar no longer covers matches on the first lines**, and the current match is easier to see.
- **An empty browser tab no longer looks busy.**
- **Find in the HTML preview starts at the first match**, and a page that asks there for full screen gets an answer.
- **Preview issues no longer shows an internal address.**
- **Closing a browser tab at Phone or Tablet width no longer closes the whole app.**
- **A tooltip goes away with its button** when a click opens another tab.
- **The status bar no longer says "Selected" after the selection is gone.**
- **Saving in the source code tab no longer removes a comment you just added in the preview.**
- **Closing a tab without saving no longer saves.** Autosave could write the file while the question was still open. It now waits for your answer.
- **Export to PDF or Word saves the open source code tab first**, so your last words are in the document.
- **The log no longer holds text from a broken front matter block or the address of a link.**
- **A Markdown file whose front matter repeats itself many times no longer freezes the window.** Its start shows as plain text.
- **Save above a preview never replaces a newer text on disk and never brings a deleted file back.** It leads you to the source tab, which asks what to do.
- **"Auto-saving..." no longer moves the toolbar buttons**, and cut picture details end with "…".
- **A recent project on a drive that is offline stays in the list**, and it no longer holds up opening another project.
- **Two windows that open the same project at the same moment no longer disturb each other** while they set up the browser folder.
- **Web links in the terminal open.** A link that a program marks with its own text asked every time and then
  opened nothing. Erfana now shows the address, asks once per session and opens it. `file://` links of programs work too.
- **Copy in the terminal and on web pages.** Copy was grey for a link, for text that a program marks itself,
  and in the browser tab and the HTML preview for highlighted text. In the terminal it now also takes the
  rows that scroll by while you drag, and Cmd+C / Ctrl+Shift+C does the same.
- **Clear messages for files and links in the terminal.** Erfana says why a file did not open: it is gone, it is
  a folder, you have no permission, or it is a system file. A link that does not open says so too.
- **The browser tab.** The outline and the "…" button of Select mode follow the scroll and the zoom, menus
  open above them, a page without its own background is white, the tab keeps its name after a reload, and
  Cmd+W / Ctrl+W closes the right tab after **Allow once**.
- **The HTML preview.** Reload, by key, menu or button, brings back a page that hung or could not open, and never closes the project,
  Copy works wherever you right-click while text is highlighted, the list of hidden tabs opens above the page,
  a page that is switched off says so and offers **Open settings**, and a repaired comment no longer says that it failed.
- **The Markdown preview.** A link to a heading no longer moves the whole window, a link to a heading in
  another file goes there, Cmd+A / Ctrl+A selects only the preview, and the page stays where it was after a
  tab change.
- **Unsaved text of a deleted file.** **Close tab** in the notice asks before it drops your words.
- **Replace no longer deletes the item that you are moving.** Cutting a folder and pasting it over a folder
  that contains it deleted both. Erfana now refuses the paste before it deletes anything, and says why. The
  same check stops a replace with the same file in other letter case, and a folder pasted into itself.
- **A Replace or a move that fails loses nothing.** Erfana deletes the old item only after the new one is in
  place, and a move to another disk deletes only files that it copied and that nobody changed.
  When the other disk cannot hold every file, Erfana moves nothing and says why.
- **An HTML page that Git ignores opens as source again.** Erfana called `git check-ignore` with an option
  that Git refuses, so it treated every ignored page as a normal one and ran it.
- **On Windows, Enter no longer comes too early after a long prompt of about 5,000 to 20,000
  characters.** The Windows console hands a long paste over in small pieces, so Enter could land before
  the last one and the agent did not get the prompt. Erfana now waits longer the longer the prompt is:
  about 6 seconds for 14,000 characters. (#692)
- **Erfana finishes a settings save before it closes.** A setting changed just before quitting could be
  lost when the disk was slow. (#694)

### Security

- **Erfana's log files record the full address of a browser page that fails to load,** query string
  included, so support can see what failed. A failed search is logged without its text, and page
  titles, form data and console text are never logged.
- **A web page in full screen stays under the address bar.** On the new engine it could cover all of Erfana's window and
  draw a false one. (#670)
- **The address suggestions and the find bar ignore clicks for half a second after they appear over a page,** as the
  menus do, so a page cannot trick you into a click on them. (#670)
- **On Linux without a running keyring, Erfana refuses to save API keys and browser sign-ins.** Chromium then encrypts with a password that is public, while it still reports a keyring.
- **On Linux, files in the keyring folders, in Chrome, Chromium, Edge, Brave and Firefox profiles, and in more system folders are refused**, as their macOS and Windows counterparts are.
- **On Linux, screenshots, camera photos and sound to transcribe are kept in a folder that only you can open.** The system's temp folder is shared by every user of the machine.

### Internal

- **One shared freshness core.** `src/shared/freshness/` holds the tracker, the save add-on and one table of
  timings (`TIMING_PROFILES`); `FileWatcherService` is the only watch layer, with buckets, owners, a health
  round and a wake re-arm; a contract suite runs against every adapter, and latency gates run in the
  `timing` Playwright project. The old watch slot, subscriber counter, deleted-file probe and legacy watch
  channels are gone. See [ADR 0013](../docs/adrs/0013-one-freshness-capability.md). (#478)
- **`npm run lint` names tracked files missing under `.vale/` or `.codex/`** and prints the `git restore`
  command that brings them back. (#486)
- **markdownlint-cli2 0.24.2**, clearing the dev-only `npm audit` highs. (#487)
- **Erfana can ship beta versions.** A tag such as `v0.30.0-beta.1` now starts the release pipeline. Its
  GitHub release is marked as a pre-release, so the last final version stays "Latest".
- **The contributor docs match the checks that run.** They now say that `E2E (Linux, xvfb)` is required on `develop`, and the pull-request checklists name `check:claims` and `check:links`.
- **The Windows e2e guide covers more than one clone.** The VM, its credential and its run lock belong to the clone that created them; the guide says how to run, remove or add a VM.
- **The list of remaining engine work moved to `qodeca/erfana-engine`.** Spec 027 and the engine notes link to it.
- **Specs no longer block tests or a release.** A spec is a start plan and goes out of date, so the checks that compared code with specs 024 and 025 are gone, with the `Spec 025 trace` CI job and `npm run check:trace:025`. The ordinary test run no longer reads any file in `specs/`: the corpus and timing measurements check their own new report, and the report of the Claude Code comment gate now sits beside its samples.
- **Tests no longer name specs.** Spec IDs are gone from test titles and test comments, and `scripts/no-spec-links.test.mjs` keeps them out. The browser's hostile-page suite is now picked by the `@hostile-page` tag, not by spec IDs in titles; it holds the same 22 tests.
- **`npm run check` passes again on a busy computer.** The Markdown parser patch tests ran out of time beside the other checks; they now run with the timing-budget suites, alone at the end.
- **The quit test no longer fails when the app is quick.** After Save the app could be gone before the test looked for the closed dialog; the test now waits for the exit and the saved text.
- **A local Linux Docker e2e run uses 3 workers on a machine with 8 or more CPUs.** A full
  `electron` run took 19.5 instead of 26.3 minutes, with every test passing. CI keeps 2.
  `ERFANA_E2E_LINUX_WORKERS=N` or `--workers` sets another count.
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
- **The release check covers the Linux engine files too:** hash, size, checksum list, build record and fuses. Erfana
  still does not ship for Linux, but a fault in these files now stops a release. (#688)
- **The contributor guides match the switch to Erfana's own engine.** They also say what to do when a random
  test failure drops a pull request from the merge queue, and when to run `npm ci` after an engine change.
- **`npm run check` runs every local check side by side.** The timing-budget suites still run last, with nothing
  beside them. They stop measuring as soon as a "fastest of 7" budget is met, which cannot change the verdict.
- **CI checks finish sooner.** `Windows checks` and `Coverage` are split over more runners, each job restores npm's
  downloads once instead of twice, and the Linux e2e tests run in 20 shards. The same tests run, with the same budgets.
- **The full local e2e run uses two VMs on a large Apple Silicon Mac.** It runs the tests that need the keyboard in a
  pass of their own, and fails when a VM did not run all of its tests.
- **A set of planted bugs proves what the checks catch.** `scripts/planted-bugs/run.mjs` plants 32 bugs one at a time
  in a throw-away clone and records which check catches each.
- **A unit test of the comment parse worker no longer fails at random on a busy machine** (#567). Its worker now stays
  alive until the test ends it.
- **`npm run check` can pass on Windows.** The Linux way to start a browser is now tested on every system, so `browserLauncher.ts` reaches its coverage floor on Windows too. ([#724](https://github.com/qodeca/erfana/issues/724))
- **Fewer checks run at the same time on Windows.** The big test suites start when lint, the build and the type checks have ended, so they run out of time less often. ([#700](https://github.com/qodeca/erfana/issues/700))
- **The user guide tests follow the present app again**, and the tests of numbers in the developer documents read the number from the page.
- **New Windows reference pictures** for all 13 screenshot tests.
- **The two guide tests that need Qwen Code are skipped** on a machine that does not have it, instead of failing.
- **The Linux e2e run stops when it would test the wrong engine.** On an arm64 Docker machine `npm ci` installs stock Electron, whose version number is the same, and the run printed "ENGINE: own". It now checks the platform first and the installed build by its recorded SHA-256.
- **The monthly Whisper check reports a cancelled job too.** When GitHub retired the `macos-14` image, the job ended as cancelled and no issue was opened. The issue now also says how to tell this from a broken credential.
- **The guides hold the lessons of the last test repairs:** the approval wait of the Whisper workflows, the oldest macOS the speech program is built for, hanging checkouts, retired runner images, and Linux e2e on an Apple Silicon Mac.
- **The three Linux e2e skips of #299 are gone**, and `scripts/linux-package/smoke.mjs` drives the packaged app on X11 or in a private GNOME Wayland session.
- **The release guide explains the engine check.** It says what the check needs, what a dry run skips and
  what to do when it fails. The release skill now runs this check and a package audit before a tag. The build
  guide shows how to build a test app beside an installed Erfana.
- **One write path for prompts.** The renderer hands a prompt to `terminal:sendPrompt`; main checks the
  terminal, pastes, waits for the paste to settle, checks again and presses Enter. The terminal header's
  unused `TerminalToolbar`, the unused `new-on-thread` comment command, and a few test-only words are
  gone. `ERFANA_MENU_LAYER=0` / `1` turns the menu layer off or on. (#530)
- **The monthly check of the signing logins runs again.** Its Mac job used the `macos-14` machine, which GitHub no longer offers, so the job ended before its first step. ([#500](https://github.com/qodeca/erfana/issues/500))
- **The build of the speech-to-text program moves to `macos-15`** for the same reason. The program still starts on macOS 14: the build now says so itself, and stops if the result differs.
- **A test clicks a busy toolbar button** and checks that nothing starts and that the button keeps the focus.
- **The test guides say how to make new macOS screenshot baselines from the VM, and how to read a run
  that failed on a busy Mac.** The flake ledger lists the nightly F-001 speed failures, and the CI
  table has measured times for four workflows.
- **`SDLC.md` now loads at the start of every Claude Code session.** `CLAUDE.md` imports it, `AGENTS.md` tells other agents to read it first, and both files are shorter with the same rules. The local check list now also names `check:claims`.
- **Git worktrees are banned, and each project folder has one open branch and one pull request.** Agents push once, when the work is ready, and keep temporary files in `.local/`. `.claude/settings.json` makes Claude Code refuse worktree commands.
- **`SDLC.md` is half its former size.** It holds the rules every change needs; the rules for special cases (design work, CI workflows, releases, tickets, guards) moved to `docs/claude-code/sdlc-details.md`, each with a "read when" trigger.
- **The owner coordinates the agents.** There is no lead or coordinator agent; each agent works independently in its own clone.
- **Four patches to the Markdown parser keep its work in line with the length of the text.** See
  `docs/build/dependencies.md`.
- **The manual test projects live in `.local/erfana-manual`** of the checkout, not in the home folder.
- **Manual test cases for the whole app, written for an agent with a computer-use tool.** `docs/testing/manual/`
  has the rules, the setup of a machine, a map of the screen, a short smoke set and a chapter for each
  part. `npm run manual` makes and resets the test projects, runs the test servers, keeps the tester's
  settings and saved key, and prints only the cases that a tester asks for.
- **The built-in browser's screenshot tests match the present app again.** Three of them waited for
  the page's still picture, which the app no longer shows on Erfana's own engine, and the macOS
  pictures showed the old toolbar and pick panel. The Windows pictures still need the same update.
- **The Windows test machine gets the commit under test,** so the latency tests can write their
  results there. (#691)
- **The logs folder test no longer opens a real folder window,** which stayed in front of Erfana on
  Windows and took the mouse clicks of later tests. (#693)
- **A stray `test.only` now fails the CI e2e run instead of shrinking it.** `playwright.config.ts`
  sets `forbidOnly` on CI, so a focused test can no longer turn a full run into a green run of one
  test.
- **A change to a `.md` file under `src/` or `e2e/` now runs the Linux e2e suite.** The docs-only
  skip in `e2e-linux.yml` treated the bundled prompt templates and the e2e golden files as
  documentation, so a change to them passed the required check with no tests run.
- **A local Linux Docker e2e run from a git worktree can use `git` again.** A worktree's `.git`
  points into the main clone, outside the folder the container mounts, so `git` failed there and
  the six `file-freshness-latency` timing tests failed with it. `scripts/e2e-linux.sh` now mounts
  the shared git folder read-only at the same path.

## 0.24.1

*Released 2026-11-07. Tag `v0.24.1`.*

### Added

- **The project tree follows the active tab.** When you switch to a file or preview tab, the tree opens its
  folders, scrolls to the file and underlines it. Folders it opened close again at the next switch, unless you
  worked in them. Turn it off in **Settings > Project tree > Follow the active tab**. (#453)

### Changed

- **One size for every toolbar button.** The 28px toolbar button height now comes from a single
  design token, `--toolbar-tool-height`, in the Markdown, Mermaid and app toolbars and the preview
  bar, instead of being typed by hand in each stylesheet. Nothing looks different; the sizes can no
  longer drift apart. (#433)
- **The project tree icons say what they do.** Import a file uses a file-input icon (also on the Welcome panel
  and in the right-click menu), and a busy Import shows the busy ring. The project header opens the filter
  with a **File filter** button, the filter is a **Show** choice of **All files** (a folder-tree icon) or
  **Markdown only**, and the header says "Markdown only" while that filter is on. (#452)
- **The terminal keeps its capture and Maximize buttons in view at its default width.** Scroll lock,
  Restart terminal and Scroll to bottom now come last in the terminal header, so when the panel is
  narrow they are the first to move into the "…" menu. (#462)
- **Cut, Copy, Paste and Delete work the same way everywhere.** Every text field now has a
  right-click menu, including Settings, the search bar and comment boxes. Text menus gain a Delete
  item, and every menu shows the same labels and shortcut hints. In the project tree, the Delete
  key deletes the selected item after confirmation, Paste is offered on file rows too, and Cut,
  Copy and Paste keys act on the focused row. The Markdown preview menu opens with nothing
  selected and greys out Copy instead of not appearing. The HTML preview menu gains **Copy selection**
  too, with the same hint. (#463)

### Removed

- **The terminal's screen-reader mode setting.** Erfana no longer supports screen readers, so
  **Settings > Terminal > Screen reader mode** is gone and the terminal always runs with xterm's
  default, screen-reader mode off. A settings file that still holds the old setting loads as
  before; the setting is dropped at the next save. Keyboard-only use is unchanged. (#440)

### Fixed

- **Esc in the Markdown preview is handled the same way every time.** When Esc closes a comment
  window, the key release no longer reaches the preview either, as in comment mode. New tests cover
  a window opened by clicking commented words outside comment mode, and the full Esc order: the
  first Esc closes the window, the next turns comment mode off and moves focus to its button. (#445)
- **A long prompt pasted into the terminal is no longer cut off before Enter.** Erfana used to press Enter a
  fixed 200 ms after the paste, which on Windows could submit only part of a long prompt. It now waits until
  the terminal output has gone quiet after the paste, and never less than 200 ms. Two prompts sent to the
  terminal close together now go in one after the other instead of as one prompt. (#449)
- **A tab whose file was deleted on disk recovers when the file comes back.** After a branch switch
  or a merge the tab used to say "This file was deleted on disk" until you saved. It now looks for the
  file every 2 seconds and shows its current content once it is back – editor, image and HTML preview
  tabs alike. If you typed in the tab meanwhile, you get the usual "file changed on disk" choice
  instead of losing your text. (#450)
- **A narrow panel no longer cuts off its toolbar buttons.** When the terminal or the project tree is dragged
  narrow, buttons that do not fit move into a "More actions" (…) menu at the end of the row, each with its
  icon, label and shortcut; Maximize terminal and New file are the last to move. The menu works by keyboard,
  and the project header's filter toggle is now a real button. The terminal's **Capture screen**, **Capture
  window** and **Capture area** buttons keep keyboard focus while a screenshot is taken. (#451)
- **Typing in a tab whose file was deleted no longer brings the file back.** After a branch switch
  or a merge deleted an open file, a few keystrokes in its tab used to make autosave write the file
  again 2 seconds later. Autosave now waits: the file comes back only when you press Cmd/Ctrl+S, and
  if the file returns on its own you get the "file changed on disk" choice with your text kept. (#460)
- **A narrow editor no longer cuts off its toolbar buttons.** The Markdown toolbar and each Mermaid diagram's
  toolbar now move buttons that do not fit into a "More actions" (…) menu, rightmost first, as the terminal and
  project tree already do. The menu shows each action's icon, label and shortcut, marks the current view mode or
  diagram direction with a check, and says why an export is unavailable; it works by keyboard. The comment tools and
  the auto-save status stay in the toolbar. (#461)
- **Ctrl+V pastes in the terminal on Windows.** It used to send a control character to the shell and
  paste nothing, so the only way to paste was the right-click menu. Ctrl+V, Ctrl+Shift+V and
  Shift+Insert now each paste exactly once; Ctrl+C still copies selected text and interrupts the
  program when nothing is selected. The terminal menu shows the paste key that works on your
  system. (#463)
- **Open previews keep refreshing when their file changes on disk.** On Windows a preview could stop
  following its file with no sign – after a write that left the file missing or locked for a moment,
  for a file opened from a path link in the terminal, or after another Erfana window closed. All three
  are fixed for Markdown, HTML and image tabs. If a Markdown tab still cannot follow its file, it now
  says "Auto-refresh stopped" and offers Reload, as the image viewer does. (#464)
- **The terminal keeps its scroll history when you hide and show it.** Collapsing the terminal panel
  from the activity bar used to shrink the terminal to 2 columns behind the scenes. Expanding it again
  left a black area, the older output drawn one letter per line, and the oldest lines gone. The
  terminal now keeps its size while the panel is hidden, so an agent's earlier output is still there
  when you come back. (#465)
- **The context meter knows the newer Claude models.** Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.1
  and Mythos 5.1 now show their 1M window from the first reply instead of 200k; the model table was
  re-checked against Anthropic's documentation on 2026-11-03. (#383)
- **`/model` no longer shrinks a 1M-only model to 200k.** Picking a model such as Opus 5 with
  `/model` and no `[1m]` keeps the meter at 1M, because that model has no 200k window. A model that
  offers both, such as Opus 4.6, still shows 200k after that pick. (#383)
- **A Claude model newer than Erfana's table no longer shows 200k.** It takes the window of the newest
  model Erfana knows in its family, however far ahead it is, so the next release does not bring this
  bug back. The tooltip marks any such guess **(inferred)**, a guessed 200k included. (#383)

### Security

- **Word export uses `follow-redirects` 1.16.2.** The earlier 1.16.1, which Word export reaches through
  `axios`, could keep sensitive headers on a redirect ([GHSA-mrwp-f3q8-3g9p](https://github.com/advisories/GHSA-mrwp-f3q8-3g9p)).
  (#468)

## 0.24.0

*Released 2026-11-02. Tag `v0.24.0`.*

### Added

- **Resolve or delete comments in one go.** The **Comments** list offers **Resolve all changed comments**
  and **Delete all resolved comments**. Each shows you what it will change before it runs.
- **Copy a comment's text.** The **…** menu on a comment has **Copy text**, for pasting into an agent.
- **Comment on words in the HTML preview without comment mode.** Select words with the mouse and
  select **Comment**. The button keeps off the page's own buttons and links, and hides if there is no
  free spot; the right-click menu still works there.
- **Click underlined words in the HTML preview to open their comment, outside comment mode too.** It
  works on plain text. A page that uses the click itself keeps it, so links, buttons and clickable text
  still do what the page says. Comment on a page built from custom elements with comment mode or
  the right-click menu.
- **New comment from an open comment, in both previews.** The comment window offers a new comment on
  the same part, and an empty **Comments** list has a **Turn on comment mode** button.
- **You can comment on a Markdown document in its preview.** In the **Preview Only** view, turn on
  comment mode (Ctrl+Alt+M, Cmd+Option+M on macOS) and select a paragraph, list item or heading, or
  right-click one. The comment is saved inside the `.md` file as an HTML comment right before the
  block, so it does not show when the file is rendered and a coding agent reading the file sees it.
  Erfana refuses a comment that would change how the file looks, and keeps comments read-only while
  the editor holds unsaved changes. A new **Comments in Markdown preview** switch in
  **Settings > Comments** turns them off. Spec 024.
- **You can comment on selected words, in both previews.** Select words and select **Comment**, or
  right-click and choose **Comment on selection**; the words are underlined, and **Comment on specific
  words** picks fewer of them. Erfana keeps the words only when it finds them in the file as written.
  Spec 024.
- **The HTML preview's right-click offers a comment outside comment mode.** When the page does not
  use its own right-click, Erfana's menu offers to comment on the element or the selection. Spec 024,
  comments-v2 OD-01.
- **Step through comments, and repair damaged ones.** **Previous comment** and **Next comment** (or
  Alt+F9 and Alt+Shift+F9) move through the open comments, with **Resolve and next** and **Reply and
  resolve**. **Rebuild from data…** repairs a comment whose readable lines were edited by hand but whose
  data line is intact. Spec 024, comments-v2 C-13 and OD-05.

### Changed

- **The README shows a new showcase video.** One real session of nine steps – open a project, start
  Claude Code, import a PDF, a live agent edit, transcribe a voice memo, preview an HTML page, comment,
  export to PDF, capture the window – replaces the older flowchart loop; the GIF and MP4 copies are gone. (#439)
- **Comments now work the same in the HTML and Markdown previews.** The same words, the same marks and
  the same steps, with one difference only where a preview cannot do otherwise. Lists show plain words
  such as "Section · line 42", and menus say **Comment on section** or **Comment on paragraph**.
- **The keyboard works the same in both previews.** In comment mode, Tab moves among parts at the same
  level, Alt+Up and Alt+Down change level, and Esc leaves from anywhere in the preview panel. The
  comment mode shortcut starts the outline in the preview at once, and Shift+F10 opens the comment
  menu in the HTML preview without a mouse.
- **The name box suggests your git name.** It is only a suggestion, and nothing is saved until you
  continue.
- **Show in preview always ends on something you can see.** It opens folded parts, scrolls and flashes
  the target, or says why it can't.
- **The preview toolbars now look the same.** In the HTML and Markdown previews, the comment tools
  are icons only, with a number when the file has comments. A button that is on shows the same fill
  and lime line in both previews, and the Markdown view-mode buttons use this look too.
- **The Markdown comments panel fills a narrow preview.** Under 640 px wide it takes the whole
  preview, as it does in the HTML preview.

- **Comment messages now use plain words.** Every message in the comments feature is written for
  people who are not developers. It says what happened and what to do next, without terms such as
  "element", "thread" or "read-only".
- **One comment experience in both previews.** The comment window, the Comments list and the words
  are the same in the HTML and the Markdown preview. The list now filters by **Open**, **Resolved** and
  **Problems** and sorts by **File order**, **Changed first** or **Latest activity**; a comment
  whose target changed is marked **Changed** with what it was and what it is now; a note says when
  open comments were removed outside Erfana. The identity notice is shown once for both previews.
  Spec 024, comments-v2.
- **Comments are no longer refused by folder.** A file in a dot-folder, `node_modules`, `dist`,
  `out` or `coverage` can be commented like any other: if a file can be opened, it can be commented.
  Spec 024, comments-v2 OD-07.

### Fixed

- **A bulk action that takes a long time now says how it ended.** A refusal after 15 seconds reaches
  the Comments list, and a file that changed during the save no longer reads as nothing written.
- **No more dead ends with unsaved changes.** A first reply now asks for your name and then finishes.
  The HTML preview shows the same paused band as Markdown, with a button that works, and a file with
  unsaved changes in another window gets one clear sentence.
- **Keyboard focus no longer gets lost** when a comment window folds, closes or loses its target.
- **Clearer messages.** A restyled or moved part no longer reads as changed text, the toolbar says when
  comments can't be found, and Markdown shows when a save is still running.
- **The user guide covers the everyday steps:** reply, edit, resolve, reopen, delete and what to do after
  an agent changes the file. One shortcut table now serves both previews.
- **The HTML page stays sharp behind comment windows, menus and warnings.** The page was a small
  picture stretched to fit, so the text looked blurred. It now keeps the full screen size.
- **Fast clicks in the HTML preview no longer show a false warning.** Quick clicks on links counted as
  links the page opened by itself, so a "Blocked link" warning appeared although the links worked.
- **Links that change only the `?` part of an address now work in the HTML preview.** A link such as
  `page.html?lang=pl` did nothing and could show a "Blocked link" warning. The page now loads in the same tab.
  Back still steps between files, not between `?` choices.
- **Comment mode now tells you about the Tab key.** The spoken text says that Tab moves between sections
  (paragraphs in Markdown).

### Security

- **A project can no longer pre-fill your name.** The name box suggests only your own git name, never one
  set inside the project.
- **Comment saves check the file's real path again.** A folder swapped for a link since the page loaded
  is refused, in the HTML preview as in Markdown.
- **The HTML Comment button needs real input.** Outside comment mode Erfana opens the comment window only
  for a real press with the real cursor at the reported point, and nothing is written without Save.
- **New `file-comment:*` channels for Markdown comments.** Sender-gated before the payload is read,
  strict capped schemas, single-use draft tokens bound to the window, the panel and the file, events
  only to the owning window, and every Markdown parse checked against size and nesting limits before
  it runs. The unsaved-edits check for these files asks every window. See `docs/security.md` § Markdown Preview
  comments and the `file-comment:*` channels. Spec 024.

### Internal

- **The README showcase video is recorded by the capture script.** `npm run docs:screenshots -- --only readme-demo`
  now records one real, uncut macOS session of nine steps, with step labels and marked speed-ups, checks
  steps, layout, edit-to-preview time, size, length, legibility and privacy, and writes a draft to
  `.local/capture/readme-video/`; `--approve-readme-video` puts an approved draft in place. A missing
  prerequisite (Screen Recording, Accessibility, Do Not Disturb) stops the run with exit code 8. Spec 023. (#438)
- **A shared comment base.** The format core moved to `src/shared/comments/`, the write path and
  parse worker to `src/main/services/comments/`, and the comment window and drawer to
  `src/renderer/src/components/Comments/`; the HTML preload overlay and the renderer overlay host
  share one pure core (`src/shared/comments/overlayCore/`, ADR 0006). A later text-file preview
  plugs in through `CommentFileKind` and `PreviewCommentAdapter`. Spec 024.

## 0.23.1

*Released 2026-10-28. Tag `v0.23.1`.* v0.23.0 was tagged but never published – its macOS build failed – so this is the first release since v0.22.0 and it also ships everything listed under 0.23.0 below.

### Internal

- **Release builds bundle with a bigger Node heap and a pinned Node patch.** The v0.23.0 tag run's
  macOS leg ran out of JavaScript heap in `electron-vite build` (exit 134), after its dry-run on the
  same commit had passed, so v0.23.0 was never published. The bundle step in `build_mac.yml` and
  `build_win.yml` now sets `--max-old-space-size=4096`, and both legs install Node 24.22.1 instead
  of whatever `24` the runner image caches. Incident memo: `docs/release-incidents/v0.23.0-attempt-1.md`.

## 0.23.0 – never released

*Tagged 2026-10-28 but never published: the tag run's macOS build ran out of memory, and these changes first ship in [v0.23.1](#0231).*

### Added

- **You can comment on elements of a previewed HTML page.** Turn on comment mode in the preview
  toolbar (Ctrl+Alt+M, Cmd+Option+M on macOS), click an element, and write what should change.
  Comments appear as pins on the page and in a drawer that lists every thread, with reply, edit,
  resolve and delete. The comment is saved inside the `.html` file as an ordinary HTML comment right
  before the element, so it travels with the file through git and a coding agent that reads the file
  sees your request next to the markup. Every comment block starts with a short note telling agents
  to act only on open comments and to leave the block unchanged. Comments work inside same-project
  frames too. The format is documented in `docs/html-comments/format-v1.md`.
- **A Settings > Comments section.** It holds your name and optional email, which Erfana writes next
  to each comment, and the **Comments in HTML preview** switch (on by default). With the switch off,
  previews behave exactly as before.

### Changed

- **Pages that Vue, Svelte or Angular hydrate get their comment block before the app's root.**
  Those frameworks do not tolerate an extra comment inside the markup they hydrate. A page script
  that walks `childNodes` can still see comment blocks. Files over 25 MB show no comments.

### Removed

- **Unmaintained history folders.** `docs/handoffs/`, `docs/archive/` and
  `docs/architecture-reviews/` are deleted; the docs that cited them link to
  the files in git history instead. (#414)

### Fixed

- **A file created just after a project opens now shows in the project tree.** The file watcher
  starts after the tree is first read, and on Windows each folder's watch opens a moment later
  still, so a file created in between appeared only after pressing Refresh – collapsing and
  re-opening its folder did not help. The tree is now read once more when the watcher is ready, and
  opening a folder checks it against the disk and refreshes the tree when they differ.
- **An HTML preview no longer misses a save made just after it opens.** A stylesheet or script
  saved while the preview was still finding the page's linked files was not watched yet, so the
  page kept the old version until the next save. Each newly watched file is now checked when its
  watch starts, and a file changed since the page began loading refreshes the preview once.

### Security

- **Comment saves are gated end to end.** The preview page can only ask for a comment window; the
  write happens from Erfana's own Save, replaces the file only if it is still exactly the file that
  was read, refuses links, keeps the Windows mark of the web, and never logs comment text, names or
  paths. The preview preload now runs in frames and has one receive channel when comments are on
  (ADR 0005). See `docs/security.md` § HTML Preview comments.
- **Electron 44.9.3.** Picks up Electron's mitigation for compromised eMudhra intermediate
  certificates, with patch releases of vite (Windows argument escaping in `launch-editor`),
  brace-expansion, fast-uri, postcss-selector-parser and source-map-js from `npm audit fix`.
- **Mermaid 12.2.0.** Clears the KaTeX prototype-pollution advisory that reached the preview
  through Mermaid 11. Mermaid 12 defaults to a new look and the ELK layout; Erfana pins the
  classic look and the dagre layout, so existing diagrams keep their shape, and a diagram can
  still opt in through its own front matter.

### Internal

- **Timing-budget tests run alone.** The `*.perf.test.*` suites now run in their own vitest
  project, `main-perf`, one file at a time and after every other test file – in `test:ci`,
  `test:main`, `test:cov` and the Coverage job – because other files running beside them pushed
  their event-loop stalls past budget. Their budgets are unchanged, and their coverage still counts
  in the main report. See `docs/ci.md` § Quality checks.
- **Design material has two homes.** The design system moved from `design/`
  to `docs/design-system/`, and every per-issue design note now lives in
  `docs/designs/`; tooling, tests and links follow the move. (#414)
- **Third-party licenses regenerated.** `THIRD-PARTY-LICENSES.md` now lists the shipped
  versions (Electron 44.9.3, liteparse 2.15.1 and five other dependency updates) and names the
  liteparse native package of both shipped builds, macOS arm64 and Windows x64.
- **vitest 5.** Upgraded vitest and `@vitest/coverage-v8` from 3.2 to 5.0.5, which removes
  the critical tinypool and `@vitest/mocker` advisories from the dev tree. The three projects
  are listed in `vitest.config.ts` (`test.projects`) instead of `vitest.workspace.ts`, and the
  per-project configs are renamed `vitest.<project>.config.ts`, as vitest 5 requires. Mocks
  that code builds with `new` use `function` implementations, and test helpers type their
  mocks as `Mock` rather than `ReturnType<typeof vi.fn>`. The coverage floors were
  re-measured: vitest 5 maps v8 coverage through the AST and counts more branches, so the same
  code reads lower (main branches 91.37 → 82.85). The CI deprecation allowlist is now empty.
- **Three e2e tests that failed on a Windows host now pass.** `MonacoPage.focus()` waits for
  Monaco's text area to settle before it clicks (an early click became a drag that selected
  line 1), the tree focus-ring check expects 2 px snapped to device pixels as Chromium draws it
  at 125 % scaling, and the tree right-click lands well inside the row instead of 10 px from an
  edge that moves. Recorded in `docs/windows/known-flakes.md`.
- **Two-worker e2e runs on Windows no longer freeze the covered window.** Chromium stops
  rendering a window another one covers, so the HTML-preview and editor checks in the hidden
  worker's app timed out. Every e2e launch now passes `E2E_CHROMIUM_ARGS`
  (`--disable-features=CalculateNativeWinOcclusion` on Windows).

## 0.22.0

*Released 2026-10-25. Tag `v0.22.0`.* v0.21.0 was never tagged or published, so this is the first release since v0.20.1 and it also ships everything listed under 0.21.0 below.

### Added

- **Screen readers can now read the terminal.** The terminal turns on xterm's screen-reader mode while macOS or Windows reports a screen reader (VoiceOver, NVDA and others), and **Settings > Terminal > Screen reader mode** can force it On (for Linux, where the system does not report screen readers) or Off. Changes apply to open terminals at once. (lens review [23])
- **Settings now shows which import formats work before you pick a file.** A new Import tools section
  lists PDF, Office documents and images, says in words whether LibreOffice was found,
  and tells you how to install it – the Homebrew command with a Copy button on macOS, a
  download button on Windows, the package name on Linux. Check again looks for it again without a
  restart. The "LibreOffice required" message now offers an "Open import tools" button, and on macOS the
  file picker says why Office formats are not listed. (#250)
- **The project tree works with the keyboard.** The tree is now one stop in the Tab order. Inside it,
  the arrow keys move between rows and open or close folders, Home and End jump to the first and last
  row, Enter opens a file or opens and selects a folder, typing the first letters of a name jumps to
  it, and Shift+F10 (or the Menu key) opens the row's menu. Screen readers now hear each row's own
  name, level and position ("3 of 7") instead of a folder name followed by everything inside it, and
  the focused row shows the standard focus ring. Before, every row was its own Tab stop and no key
  did anything. (#87, #88, #89)
- **You can cancel a Whisper model download.** Settings now shows a Cancel button while the model
  downloads. A cancelled download leaves no partial file behind, and the Download button comes back.

### Changed

- **The coverage floors now count untested files and sit just under real coverage.** All three
  vitest configs set `all: true`, so a source file no test loads counts at 0 % instead of
  dropping out of the totals. The project-wide floors rise to one point under the measured
  values (lines, functions, branches, statements): main from 10/10/5/10 to 90/92/90/90,
  renderer from 10/10/5/10 to 85/90/89/85, preload from 62/28/95/62 to 74/53/97/74. The
  sealed preview page's preload, which reports link clicks and CSP refusals to main, gains a
  unit test that sends it real DOM events. (lens review finding [62])
- **A drop of more than 100 files is refused before you are asked how to add it.** Dropping more than
  100 files from Finder or File Explorer onto the project tree now shows "Too many files" straight
  away, instead of first asking Move, Copy or Import. Copy now has the same 100-file limit as the
  Add files dialog.
- **`npm run typecheck` now checks the tests too.** The unit tests (main, preload, shared and
  renderer) and the Playwright e2e specs are type-checked in the required Typecheck job, through
  one config per process. The type errors that had built up in tests were fixed in the tests,
  not silenced. (#109)
- **Images import without ImageMagick.** The document converter reads and OCRs images itself, so JPG,
  PNG, GIF, BMP, TIFF and WebP are available out of the box and the "ImageMagick required" message is
  gone. (#250)
- **Dropping several files to move them asks once.** Moving a group of files from outside the project into it used to open one confirmation box per file. It now opens one box that names them all, and Cancel moves none of them. A very large group is still split into boxes of ten files.
- **The app now keeps track of the open project in one place.** Opening, switching and closing a
  project run one at a time, so a quick double-click on two recent projects ends with the second one
  open instead of a half-switched state. A project that cannot be opened is no longer recorded as
  the open one.
- **Restart terminal now also asks while any program is running in it.** Previously the prompt appeared only for Claude Code or a terminal with recent output. A silent command or another coding agent that was waiting without printing anything could be ended without a question; now the prompt appears whenever something other than the shell is running (macOS and Linux).
- **Terminal requests are checked more strictly.** The terminal only starts in the open project's folders (or the home folder when no project is open), each terminal answers only to the window that created it, and oversized or malformed requests are refused with a clear error.
- **SDLC.md now holds the whole delivery process in one file.** A shared core (version 1.0, the same
  text in every project that uses it) plus this project's profile. It adds rules for untrusted
  input, agent permissions and guards, test quality, flaky tests, agent sessions, release and
  after-release steps. Pull requests now add a changelog fragment in `changelog.d/`.
- **Large folders open instantly.** The project tree now draws only the rows on screen, so expanding
  a folder with thousands of files, or scrolling a large project, no longer stalls the window; a
  click or a Git refresh also redraws only the rows that changed. While dragging, the rows inside the
  target folder are tinted as before. Dropping an item next to itself (on a sibling, or on its own
  folder) now does nothing, instead of asking to move it where it already is, and auto-scroll while
  dragging follows the pointer. A cut file or folder is now dimmed until it is pasted – the
  dimming was designed but never reached any row below the project root. (review finding [33])
- **Moving a file into the project now asks before the original is removed.** A native box names the file and its folder; Cancel leaves everything as it was.
- **Imported files always land in the open project.**
- **File actions now check every path against the open project in the app's main process.** Reading,
  writing, creating, renaming, moving, copying, deleting and revealing a file all go through the same
  check, and a folder listing or a name-conflict check does too. A path that is not inside the open
  project is refused with a clear message.
- **Writes through a link that points outside the project are now refused, like reads already were.**
  A link inside the project that leads to a folder elsewhere can still be renamed or deleted as a
  link, and nothing outside the project is touched.
- **File and folder names must not contain `/` or `\`.** Such a name is now rejected instead of having
  the separators silently removed, so the name you typed is the name that is used.
- **A program that floods the terminal no longer swamps the window.** Terminal output is now sent to the window in batches (about 380 times fewer messages for a 50 MB flood, which also finishes about 7 % sooner), and when the window falls behind, the program in the terminal is briefly held back until it catches up instead of output piling up without limit (macOS and Linux; on Windows output is batched only). A terminal in a minimised or hidden window is never held back, so builds and agents left running in the background keep their speed.
- **Warnings now stay on screen for at least 8 seconds**, up from 3, even where a feature asked for
  less. This is deliberate: a warning usually asks you to notice something, which takes longer to
  read than a confirmation such as "Saved".
- **A large project opens faster, and a huge one still opens.** Build and cache folders the watcher already ignores (`dist`, `build`, `.venv`, `.next`, `coverage`, ...) still show in the project tree, but their contents are read only when you expand them; the remaining folders are read several at a time instead of one by one; and past 50,000 entries the tree leaves the remaining folders to be read on expand. On a 25,000-file test project with a large `.venv` the tree is ready about 13 times sooner with 12 times fewer folder reads; on a 120,000-file project about 3 times sooner. The sort order is unchanged. While such a folder is read, a "Loading…" line sits under it (and "Could not read this folder" if the read fails); the arrow keys step over that line, and a drop on it lands in the folder. With the Markdown filter on, unread build folders stay hidden, and a folder left unread by the 50,000 limit stays visible until you expand it. When the tree is incomplete, a file name clicked in the terminal is also searched for on disk, and the file chooser lists every match and says the list may be incomplete. That search is bounded in time and size, and only two run at once.
- **Saving a file no longer reloads the whole project tree.** Every save used to make Erfana
  re-read and re-send the entire tree; on a 25,000-file project on a Mac, 50 saves meant 50 full
  reads and 189 MB sent to the window – whether the file was written in place or through a temp
  file renamed over it, as Erfana itself saves. Both now cause no tree read. Adding, removing or
  renaming files and folders still refreshes the tree, and git badges still update on every save.
  Under a steady stream of new files the tree still refreshes: about once a second, or every two
  read-lengths (at most every 10 seconds) on a project whose tree is slow to read.
- **The context meter holds one file handle per project, not one per Claude session.** On macOS the
  transcript watcher used to keep a handle open for every transcript in the project's Claude
  folder – hundreds for a long-lived project. It also starts watching when Claude creates the
  folder after the terminal opened, and recovers when the folder's watch fails or the folder is
  deleted and re-created.
- **Fewer blocking disk calls on the main thread.** The file watcher no longer repeats a failed
  check with a blocking one, and log rotation makes one call per file. Rotation now keeps the five
  older logs per type that the logging docs describe; it kept four before.

### Removed

- **An unused internal channel for the last opened project was removed.** The app never read it, so
  nothing changes for you.

### Fixed

- **A drop is moved only if every confirmation box says Move.** A large drop is confirmed in boxes
  of ten files. If one of those boxes could not be shown (the window was hidden, or too many boxes
  had opened in the last minute), the files from earlier boxes were still moved. Now none of the
  drop's files are moved, and one message says the box could not be shown.
- **The open- and close-project error messages use the same wording.** They now read "Failed to
  Open Project" and "Failed to Close Project", like the other project messages.
- **Unsaved tabs are saved before a project switch or close.** Opening another project (from the picker or the recent list) or closing the project now saves every edited tab first, so a quick edit is no longer lost or written late into the project being left. The "discard?" prompt appears only for tabs that could not be saved (for example a file that changed on disk) and says how many, such as "1 tab could not be saved". Cancel keeps the project and autosave running; "Switch Anyway" leaves those tabs unsaved without a late write.
- **Autosave no longer overwrites a file that changed on disk.** While the "file changed on disk" bar is showing for a tab with unsaved edits, autosave now waits for your choice instead of writing the buffer over the newer file about two seconds later. Autosave resumes as soon as you pick "Keep My Version" or dismiss the bar.
- **Saving is now crash-safe.** Erfana writes a document, or your settings file, to a temporary file
  first and swaps it in only when it is complete. A crash or power cut in the middle of a save can no
  longer leave you with a half-written or empty file. Files that are read-only, symbolic links or
  shared hard links behave as before.
- **The context meter now recognises Claude models used through Amazon Bedrock and Google Cloud.**
  Model names such as `us.anthropic.claude-opus-4-8`, a Bedrock ARN or `claude-haiku-4-5@20251001`
  get the same window size and friendly name as the plain Claude name, and a `/model` choice that
  uses one is honoured. When Erfana cannot read a model name – including plain names outside its
  grammar, such as `claude-3-7-sonnet-20250219` or the alias `opus` – the meter now marks its 200k
  size as `(inferred)` instead of showing it as fact. A Bedrock ARN no longer shows your AWS
  account number in the model label. (#49)
- **On Windows, Command Prompt terminals now show their output and prompt.** The cmd.exe startup command was quoted in a way cmd does not understand, so the terminal stayed blank (commands still ran). It is now built as a ready-made command line. If a shell's startup ever fails to report in, the terminal now shows its output after 10 seconds instead of staying blank.
- **Enter in a confirm prompt now presses the button that has focus.** Before, Enter always confirmed,
  so tabbing to Cancel on a delete, discard or quit prompt and pressing Enter still deleted, discarded
  or quit. Those destructive prompts now open with focus on Cancel, other prompts open on Confirm, and
  holding Enter down no longer repeats into an answer.
- **Right-click menus now work from the keyboard.** Press Shift+F10, or the Menu key on Windows, to
  open the menu of the focused file, tab, editor, terminal or text field. Focus moves into the menu;
  the arrow keys, Home and End move between items, Enter or Space chooses one, and typing a letter
  jumps to it. Escape or Tab closes the menu and puts focus back where it was. (#90)
- **Labels on the violet buttons are readable.** The Save button, the editor's view-mode toggles,
  the welcome screen's action button, the diagram chat buttons and the activity-bar badge now draw
  their text and icons in near-black instead of white, which was very hard to read on the light
  violet. (#231)
- **Small grey labels are easier to read.** Labels such as "Selected text" in the prompt dialog,
  the front-matter header, keys and placeholder values in the preview, empty-editor hints and the "Clean" git count
  use a lighter grey that meets the contrast minimum for text. (#231)
- **One clear focus outline everywhere.** The search bar, settings controls and dialog fields and
  dropdowns now show the same solid 2px outline as the rest of the app when you move to them with
  the keyboard, instead of a faint glow. Tabs, activity-bar buttons and toolbar buttons that had a
  1px outline now show the 2px one too. (#230)
- **A disabled "Delete" menu item no longer looks dangerous.** It is shown greyed out, like any
  other unavailable item, and no longer turns red under the pointer.
- **Consistent text sizes and square corners.** The activity-bar badge and the preview's
  front-matter labels use the app's text sizes, and the screenshot area-select hints have square
  corners like the rest of the app.
- **An open file is marked deleted in the cases that used to miss it.** When the folder above an
  open file is renamed or deleted outside Erfana, its tab now shows "(deleted)" and the banner
  even if the folder is one Erfana does not watch (excluded, hidden or ignored, such as `dist`),
  or if the change happened while Erfana was busy with a file operation of its own. A file
  restored with "Save to restore it" is watched again, so later outside edits reach the editor
  without reopening the tab, and a second tab on the same file keeps hearing them too. A file
  that is only locked or unreadable for a moment is no longer taken for deleted, and one that is
  still unreadable just after Windows reports it deleted (another program holds it open) is
  marked deleted rather than silently no longer followed. (#252)
- **Every row in the HTML preview's host list is the same height.** Rows without an Allow button
  (an allowed host, an IPv6 address) used to come out shorter than the rest. The list's section
  headings also use the same letter spacing as the app's other uppercase labels. (#114)
- **Tab stays inside every dialog.** Ten dialogs (confirm, alert, prompt, rename, new file and new
  folder, drop mode, conflict, the file, screen and window pickers, and the screen-permission notice)
  told screen readers the app behind them was switched off, yet Tab still walked out into it. Every
  dialog now keeps Tab and Shift+Tab inside itself – in the screen and window pickers Tab returns to
  the selected option – and closing a dialog puts focus back on whatever opened it. After New File,
  Rename or Delete from the project tree's right-click menu, focus lands back in the tree instead of
  being lost. (#91)
- **Recent projects can be opened with the keyboard.** Tab reaches the recent-projects list on the
  Welcome tab, the arrow keys (and Home and End) move between projects, and Enter or Space opens one.
  Each project's remove button now names its project for screen readers, opening a project is
  announced, and removing one keeps focus in the list.
- **Copy, cut and paste no longer act on a folder you clicked earlier.** After clicking a folder in
  the project tree, Cmd/Ctrl+C on text selected elsewhere – a dialog message, for example – copied
  the folder and left the text off the clipboard; Cmd/Ctrl+X and V likewise acted on the folder.
  These shortcuts now act on the tree only while it has focus, and only with the platform's own
  modifier (Cmd on macOS, Ctrl elsewhere) and no Shift or Alt.
- **An editor tab that cannot read its file now says so.** Before, a failed read left the tab
  reading "No file open" with no message. Now the tab names the file and the reason, shows a
  "Try again" button and raises an error toast. A file the user may not read (Windows "Deny
  Read") now says "permission denied" instead of "Cannot verify this path is inside the project
  directory"; it is still refused, and a link keeps the old answer. When two reads race, only the latest one is
  shown, so switching files fast can no longer leave the wrong file's text on screen, and the
  log no longer records the first 100 characters of every opened document.
- **Autosave keeps its 30-second safety save during long typing sessions, and stops retrying a
  save that failed.** After the first periodic save, continuous typing could skip every later one
  until the user paused. No keystrokes were lost, but now each save arms the periodic save again.
  A save that fails is no longer retried every 30 seconds with a fresh error toast each time: the
  next edit tries again. The "auto-saved" indicator's timer is also cleared when the tab closes.
- **Typed characters could be dropped when the app was busy.** While the app was busy (a large file, a heavy preview), a key typed at the wrong moment could vanish and the cursor jumped to the end of the file. The editor now keeps every key you type. A file that changes on disk while its tab is clean also no longer moves your cursor, and you can undo that change in one step.
- **The unsaved dot stayed on after "Reload from Disk".** After choosing "Reload from Disk" in the file-changed bar, the tab kept showing unsaved changes although the editor matched the file. The dot now clears. Undo right after a reload brings your discarded edit back, and autosave then saves it.
- **Escape now closes only the dialog on top.** One press used to close every open dialog at once,
  so dismissing the quit prompt during a transcription or document import also cancelled the job,
  and Escape on a prompt over Settings closed Settings too. Escape on an open context menu no longer
  reaches the terminal underneath it either. (#229)
- **Restart terminal asks first while the terminal is busy.** Restarting ends everything running in
  the terminal, so it now asks for confirmation when Claude Code is running there or the terminal is
  still producing output after you typed in it. The prompt opens with focus on Cancel; an idle
  terminal restarts straight away.
- **Every link that opens outside Erfana now goes through one check.** Clicks, middle-clicks, links
  in the terminal and pages that try to open a new window all use it. Network-share paths, `file:`
  links and `ftp:` links no longer open, and `mailto:` links keep only the address, subject and body.
- **Paths are matched to the project by whole folder names.** A folder that merely starts with the
  project's name, such as `my-project-old` next to `my-project`, is a different folder.
- **Saving a file whose project folder was renamed or removed now says so**, instead of reporting a
  path problem.
- **Git status and the HTML preview's "ignored by git" check work with Git for Windows again.** Git
  for Windows refused the null-device setting the hardened git call used, so every status read fell
  back to the slower built-in reader. The setting now uses a form that every git build accepts.
- **LibreOffice is now detected correctly on Windows, so Office documents can be imported there.**
  Erfana used to launch LibreOffice just to ask its version. On Windows that check never finished and
  left a LibreOffice process running in the background after every start. Erfana now finds LibreOffice
  by its install location and launches nothing. (#329)
- **On Windows, quitting with many terminals open no longer crashes.** (#305)
- **On Windows, quitting no longer leaves console hosts or terminal programs running in the background.** (#305)
- **On Windows, a PowerShell terminal is now one process instead of two, so the quit cleanup can find what you started from it.** Your PowerShell profiles still load, after the terminal has moved to the project folder. (#305)
- **Markdown export to PDF works on Windows when the temp folder has a short name.** The export
  window refused its own page when the Windows temp path held an 8.3 short name such as
  `MARCIN~1`, so every export failed at once. The page is now matched by the file it names.
- **PDF export can no longer hang the app's export queue.** Each step now has a time limit, and a
  stuck export fails cleanly so the next one works. The export page also runs in its own sealed
  session and loads only its own content and `https:` or embedded images.
- **Paths with curly apostrophes now open correctly in PowerShell.** A folder or file name such as
  `Bob’s Files` no longer ends the quoted path early when Erfana starts a PowerShell terminal in it
  or drops a path into one. The typographic single quotes are now escaped like the plain `'`.
- **Drops and inserts now quote paths for the terminal's own shell.** Files dropped onto the
  terminal, items dragged from the project tree and camera photos used the macOS and Linux quoting
  even in PowerShell or Command Prompt terminals. They now use the quoting of the terminal they go to.
- **Images in the Markdown preview show up, and update when the file changes.** An image
  referenced with a path relative to the document, such as `![logo](./assets/logo.svg)`, used to
  show as a broken image; it now renders, and refreshes within about a second when the file is
  rewritten on disk, without reopening the tab. Images outside the project, absolute paths and
  `file:` addresses are not loaded and show their alt text instead. (#71)
- **Smaller HTML preview lifecycle defects.** A discarded still-frame capture is no longer scaled and encoded first, a preview whose page is gone no longer exports, reloads or swaps a stylesheet, a failed start detaches its native view from the window, the window-edge resize hold and repeated growth pushes no longer start a repaint check in the page for every push, and window routing no longer writes onto Electron's live web contents. (#120)
- **A link the previewed page cancels is no longer followed.** When an HTML page in the preview
  cancelled a link click in one of its own later click handlers, Erfana still opened the link.
  The preview now waits until the page's handlers have all run before it acts on a click.
- **Opening the top of a drive (such as `/` or `C:\`) or of a network share as a project is now refused,** because every file on it would count as part of the project. A link or shortcut that leads to such a place is refused as well.
- **On Windows, the Windows, Program Files and ProgramData folders (and your `.ssh`, `.aws` and similar folders) can no longer be opened as projects,** as the equivalent system folders already could not on macOS and Linux.
- **A refused project now says why, the same way everywhere.** Whether you open from the folder dialog, from the recent list or by dropping, the message and the inline error read in plain words, without the internal "Error invoking remote method" text.
- **Quitting with a terminal open no longer crashes on Windows.** When Erfana closed, it killed the
  terminal's shell and exited at once. The shell's exit report could then arrive while the app was
  already shutting down, and the main process aborted. Erfana now waits up to 1.5 s for each shell
  to report its exit before it quits (#214).
- **Opening two projects in quick succession no longer shows a false "Failed to Load Project" error.**
  When a second project was opened before the first had finished loading, the first project's
  folder read could be refused and reported as an error. Erfana now recognises that read as
  superseded and drops it quietly, and the second project opens normally.
- **Two log lines no longer write full folder paths.** A failed save and a folder that disappeared
  while the project tree was read both wrote the full path into the log files. They now write
  `[redacted-path]`, or only the last folder name. The error toast still shows the full path.
- **"Reduce motion" now stops every animation.** With the system setting on (Windows: Settings →
  Accessibility → Visual effects → Animation effects off; macOS: Reduce motion), loading spinners
  kept spinning and taking a photo still flashed the whole window – twelve stylesheets had no
  reduced-motion rule. One rule for the whole app now ends every animation at once: spinners rest
  as a still ring, the camera flash no longer shows, and panels that slid in appear in place.
  Toasts keep their gentle fade. (#96)
- **Small controls are easier to hit.** The close button on editor, image and HTML preview tabs,
  the settings checkboxes, the dialog's keyboard-shortcuts info button and the import dialog's
  checkboxes now each take a pointer target of at least 24 × 24 pixels, the WCAG 2.2 minimum. Icons
  keep their size. (#96)
- **The app window now gets only the permissions it needs.** Only the camera (for photo capture) is
  allowed; every other browser permission is refused. The app page also sees a smaller set of
  functions.
- **An OpenAI key is never stored as plain text.** If the system cannot encrypt it (for example Linux
  without a keyring), Erfana says so and does not save it. Before, a failed save showed nothing.
  Project locks now use a stable random secret, so two windows on Windows recognise each other's lock.
- **No false "Failed to Load Project" when you switch projects quickly.** Opening a second project
  while the first one was still loading could show an error for the first one, even though the
  second one opened correctly.
- **Erfana now opens even when its settings or log files cannot be set up.** Before, a broken
  settings file or log folder could leave a running app with no window and no log. Now the window
  still opens with default settings, a short message explains what happened, and the cause is
  written to `crash.log` in the logs folder. If the settings file could not be read, a copy is kept
  before it is ever replaced.
- **Crashes that used to leave no trace are now recorded.** Unhandled errors in the main process
  are written to the log and to `crash.log` (with file paths and user names removed); the app
  behaves as before.
- **Log files no longer grow without limit.** At most 5 older files are kept per log (was 100,
  up to about 3 GB), old logs are removed oldest-first even when the disk is nearly full, and a
  flood of messages from the app window is capped with a note about what was dropped. Overlong
  messages are shortened, and line breaks and other control characters can no longer fake extra
  log lines.
- **Terminal output and full file paths no longer appear in the logs.** Only the size of terminal
  output and the file or folder name are logged.
- **Git status now runs with the project's own git settings kept out of the way.** Erfana starts git
  from a neutral folder with a short list of environment variables, and turns off every setting that
  could make git start another program (hooks, fsmonitor, filter drivers, lazy fetch). Projects that
  use filter drivers or a partial clone fall back to the built-in git reader. The HTML preview's
  "ignored by git" check now works, and no longer blocks a whole project that sits inside a folder
  another repository ignores.
- **Restarting the terminal, switching projects fast or closing the panel while a terminal is still starting no longer leaves a second shell running.** A start that is overtaken now gives up and ends the shell main created for it, and its late output never reaches the terminal that replaced it. (lens review [18])
- **The terminal can start again after a failed start.** When creating the shell failed, the dead terminal stayed behind and blocked every later attempt, so "Recheck" could not bring the terminal back; a failure while loading the font or opening the terminal also leaked the half-built terminal. Both now clean up after themselves.
- **Opening a good project after a terminal error starts the terminal again.** After a failed start (for example a project folder whose path contains `&` on Windows), switching to another project cleared the error but left the terminal panel black with no prompt, because the new start ran before the terminal area was back on screen. It now starts as soon as the terminal area returns.
- **A new terminal could stay blank until you pressed a key.** A shell that drew its prompt while the
  terminal was still starting had that prompt thrown away. It is now kept and shown. (#302)
- **Error messages no longer disappear before you can read them.** An error toast now stays until
  you close it. Every toast also stops its countdown while the pointer is over it or keyboard focus
  is inside it, so a message is never pulled away while you are reading it or about to press its
  button. Press Escape on a focused toast to close it; focus goes back to where it was.
- **A repeating error no longer fills the screen.** The same message raised again while it is still
  shown now adds a count ("×3") to the toast already on screen instead of stacking a copy, and at
  most five toasts that stay until closed are shown at once – the oldest one goes first, but never
  the one you are on with the keyboard.
- **Video import can download its speech-recognition tools again.** In the installed app, the
  download failed with "Digest method not supported" while checking the signed list of files. The
  check now uses a bundled implementation that works in the app. Signature parsing is also
  stricter: the full signature, including its comment, must now verify.
- **A Whisper download that fails after Cancel is reported as a failure.** An integrity or other
  error that lands after Cancel is now shown and logged as that error, instead of as a cancelled
  download. A cancelled download is still logged, at debug level.
- **The Whisper download Cancel button sends one request.** After the first press it reads
  "Cancelling…" and stays focusable but inactive until the download ends, so repeated presses do
  not send repeated cancel requests. Cancel also stops a download that is still getting ready to
  start, and if the cancel request itself fails, the button can be pressed again.
- **Screen readers follow a Whisper model download.** The progress is announced every 10 % or every
  5 seconds, and so are "Model ready" and "Download cancelled". A failed download is announced as an
  alert. The Download button keeps the keyboard focus while it waits, instead of dropping it.
- **Local transcription model downloads work again.** The model host moved to a new CDN, which made
  downloads fail. Downloads are now checked against pinned hashes, and the large model now downloads
  from its current file.
- **Installed transcription models are checked before use.** A model file with the wrong size or
  content is removed and you are asked to download it again. Half-finished model downloads are
  cleaned up when the app quits or starts a new download.
- **Local speech-to-text now works on macOS.** Erfana now downloads the rebuilt whisper engine
  (`whisper-build-v1.8.4-erfana2`), which carries everything it needs inside one signed and
  notarized file. The previous build could not start on users' Macs, so local transcription
  failed. After updating, Erfana needs an internet connection once: the first local
  transcription replaces the old engine (on macOS and Windows), and the old build is no longer
  accepted.
- **Windows taskbar grouping.** On Windows, the running app now groups with its pinned taskbar
  shortcut instead of showing a second icon.
- **On Windows, relative links in the preview now show when their file is missing, and open the linked file.** Links with percent-escapes such as `my%20file.md` or `#%C3%A9t%C3%A9` now resolve on every platform, and links with backslashes, spaces in `<...>`, or non-ASCII names get the same broken-link styling as any other. A link can no longer reach outside the project, and a link that leaves the project and comes back in (`../<project>/x.md`) is now refused too. Windows device names such as `CON`, `NUL` or `CONIN$` are refused as file paths. (#300)
- **One name for a project on Windows.** A project opened with a different spelling of its path (other letter case, or a short 8.3 name) now shows one consistent name in the title, the recent projects list and the project tree.
- **Folder links show as folders.** Junctions and folder links that lead to another folder inside the project now appear as folders in the project tree and can be expanded. Links that lead outside the project, or that loop back on themselves, are not followed.
- **Faster file access on network projects.** Opening folders and files in a project on a network share makes fewer file-system calls, with the same checks as before.
- **On Windows, closing the window with many terminals open no longer leaves Erfana or its shells running.** When the window closes or the app quits, the terminals and the programs they started are now ended together, and the wait is limited. Closing or restarting a single terminal still ends only its shell. (#296, #303)
- **Typing in a long Markdown file stays fast.** The live preview used to rebuild the whole
  document on every keystroke; in a 3,000-line file that blocked the editor so long that, in our
  typing test, about half of what was typed (22–24 of 50 characters) was dropped and the cursor
  jumped to the end. In the same test no characters are lost now. The preview updates when you
  pause (straight away in short files, and at least once a second while you keep typing), diagrams
  redraw once you stop editing them, and PDF and Word exports wait for the preview to catch up.
- **Links in the Markdown preview catch up with files that appear or disappear.** A link to a file
  created after the preview opened used to stay marked as broken until you edited the links; it is
  now re-checked when the file is added or removed, and otherwise within about 30 seconds. The
  preview also remembers what it already checked, so editing one link in a document with 300 of
  them asks about that one link instead of all 300, and tabs in the background wait until you look
  at them.
- **Restarting the terminal or switching projects no longer leaves listeners from the old terminal behind.** Every way a terminal closes now goes through one teardown that clears its pending timers and removes its start-up, file-drop and input listeners before the next terminal starts. (lens review [51], [52], [53])

### Security

- **The installed app now checks its own code at start-up.** Erfana's JavaScript ships in a single
  `app.asar` archive that Electron compares with a hash embedded at build time, and the app loads
  only from that archive. Until now the code shipped as plain files that any program running as the
  same user could change without anything noticing. On macOS the hash is sealed by the app's code
  signature. On Windows, where Erfana installs per user, the check raises the bar and makes
  tampering visible, but it does not stop a program running as the same user, which can change
  `Erfana.exe` itself; a per-machine install is planned for a later release. Native
  parts (the terminal addon, `ffmpeg`, `ffprobe`, the PDF parser) stay outside the archive and are
  not covered by the check. Cookie encryption stays off, because Erfana keeps no cookies on disk.
- **Import tool checks and conversions never run a program from the open project.** LibreOffice is
  looked up the way the converter looks it up, without spawning a lookup command. A copy from a relative
  PATH entry, a network path, the project folder or a temporary folder is shown as "found in an unsafe
  location", is never run, and makes an Office conversion refuse with a message naming the program. The
  packaged app also stops using the folder it was launched from as its working folder. (#250)
- **Updated the bundled DOMPurify to 3.4.17.** The Mermaid diagram renderer and the Monaco editor
  each bundle DOMPurify, an HTML sanitiser. Both now use the 3.4.17 code, each with its own
  instance, which includes fixes for five published advisories (GHSA-p98j-92pf-mc4p,
  GHSA-6688-9rhm-gjv2, GHSA-cg2g-xh64-v4q7, GHSA-mrv2-3pqr-j5jr and GHSA-c6gr-qvv4-5v3f). The
  build now fails if a second or older copy appears.
- Updated follow-redirects to 1.16.1 (dependency of the Word export).

### Internal

- **The release pre-flight now fails when a doc states a stale version.**
  `npm run check:version-drift` compares the `CLAUDE.md` version banner and the Electron version
  that `SDLC.md`, `CONTRIBUTING.md` and the docs state as current with `package.json` and the
  lockfile, and runs as the `version_drift` gate of the `releasing-erfana` pre-flight. The
  changelog gains a fixed `## [Unreleased]` pointer to `changelog.d/`, and the release audit step
  in `docs/security.md` now diffs against the previous release's exceptions table, whatever its
  version.
- **Source files can no longer grow past 500 lines.** ESLint's `max-lines` rule now holds every
  non-test `src/**/*.{ts,tsx}` file to 500 lines, and each of the 43 files already over it to its
  current size, listed in `scripts/max-lines-baseline.json`: a file may shrink, never grow. A new
  `npm run lint` step, `lint:max-lines`, counts every file's lines itself, so an inline comment
  that switches the ESLint rule off cannot let a file grow. It also fails when a listed file
  shrinks without its entry being lowered, when an entry is no longer needed, or when a file has
  such a comment. `npm run lint:max-lines -- --update` lowers or removes entries and never raises
  one (technical debt #26 in `docs/technical-debt.md`). (lens review finding [65])
- **The bare-name file search's bound tests no longer depend on machine speed.** The folder-cap
  test and the event-loop test in `findByName.test.ts` failed at random under coverage load: the
  search's real 1.5 s deadline cut the walk short, and the event-loop test measured wall-clock
  turns. Both now run with a frozen clock and a generous `timeLimitMs` (a new test-only option;
  production keeps the 1.5 s default), and the event-loop test counts reads and entries handled
  per turn of the loop instead of timing them.
- **The real-pwsh bootstrap test no longer times out under coverage.** The curly-apostrophe
  case in `WindowsTerminalBootstrap.test.ts` spawns a real `pwsh`, whose start-up took 6.5 s
  under coverage on Linux CI and tripped the 5 s default, ejecting pull requests from the merge
  queue. It now has its own 20 s budget; the assertions are unchanged.
- **React hooks lint is now an error, with the last 43 warnings fixed and no change in behaviour.**
  Every `eslint-plugin-react-hooks` rule in the renderer (`exhaustive-deps` and the
  React-Compiler-derived rules) is `error`, so a new stale closure or render-time ref write fails
  `npm run lint` instead of adding to a warning count. The fixes follow #368: `useLatestRef` for
  render-time ref writes (HTML preview hooks, file and directory watchers, git status), the
  `useDockviewValue` hook for the preview panel's visible and active state, resets moved from
  effects into render, and promise chains where an `async` loader was misread as setting state
  synchronously. Four deliberate cases carry an `eslint-disable` comment with its reason.
- **`npm run lint` drops from 107 to 43 react-hooks warnings, with no change in behaviour.** Every
  warning in a file no open pull request touches is resolved: render-time ref writes move to a new
  `useLatestRef` hook (assigned in a layout effect), the dockview "re-read on subscribe" effects
  move to a `useDockviewValue` hook built on `useSyncExternalStore`, resets move from effects into
  render, missing dependencies are added where they are stable, and the deliberate cases carry an
  `eslint-disable` comment with its reason. The 43 left are in files open pull requests change;
  the rule level stays `warn` until a follow-up.
- **The whisper binaries workflow can run again.** `whisper-binaries.yml` now reads the signing
  secrets that actually exist in the `production-signing` environment – the same names
  `release.yml` uses (`MAC_CERT_P12_BASE64`, `MAC_CERT_PASSWORD`, `APPLE_APP_SPECIFIC_PASSWORD`,
  `MINISIGN_SECRET_KEY_BASE64`, `MINISIGN_KEY_PASSWORD`) – and the Windows build lets CMake pick
  the installed Visual Studio instead of pinning Visual Studio 2022, which `windows-latest` no
  longer ships. The runbooks list the real secret names.
- **The macOS whisper build now links its libraries into the binary.** The `Whisper Binaries`
  workflow builds whisper.cpp for macOS with static libraries, fails when `whisper-cli` needs any
  library that is not part of macOS, and runs its smoke test from a clean copy of the packaged
  files. The published `whisper-build-v1.8.4-erfana1` binary needed libraries that were not in its
  download, which is why local transcription on macOS failed to start; the rebuilt binary reaches
  users with the next whisper pin update.
- **`DirectoryWatcherService.ts` is split into layers and back under the 500-line limit.** The
  1,605-line file is now the public lifecycle (420 lines) on top of three layers in
  `src/main/services/watcher/` – shared state and path rules, error recovery and restarts, and
  the event pipeline with pauses – plus small helpers for building the backend watcher, the
  removal listeners, the health line and error classification. No behaviour change: the public
  API, IPC channels and log lines are unchanged and every watcher test passes untouched. Its
  max-lines baseline entry is removed. (lens review finding [65])
- **The repository-isolation control test no longer fails on a stricter git.** Its plain
  `git status` runs a filter process that exits before git's handshake; newer git builds abort with
  exit 128 where older ones carry on. The control now ignores the exit code and still checks that
  the fsmonitor and filter commands ran, so it keeps proving the hardened case is not vacuous.
- **A test now catches a style that names a colour or spacing value that does not exist.** When a
  stylesheet names a design token that is not defined, the browser silently drops that style, so a
  border or background just disappears. The new check reads every app stylesheet, the inline styles
  in the code and the layering names handed to the overlay stack, and fails on any such name. It
  found none today. (#82)

## 0.21.0 – never released

*Prepared 2026-10-18 but never tagged: the owner skipped v0.21.0, and these changes first ship in [v0.22.0](#0220).*

### Changed

- **Erfana now needs macOS 13 (Ventura) or later** ([#165](https://github.com/qodeca/erfana/issues/165)) – Erfana moved from Electron 39 to Electron 44.9.0 (Chromium 152, Node.js 24.22.0), and Electron 44 no longer runs on macOS 12. Windows support is unchanged. Save and open dialogs now start in the folder you last used, instead of the Downloads folder that Electron 44 picks by default.
- **The project tree on macOS uses a new folder watcher** – macOS now watches the project with one native watcher per project, the one Windows has used since v0.20.1, instead of chokidar. The watcher library moved from chokidar 3.6.0 to 5.0.0, which no longer uses macOS's own file-event service and would open one file handle per file; on a large project that runs a Mac out of file handles, the failure the old version pin existed to prevent. Linux keeps chokidar. `ERFANA_DIRECTORY_WATCHER=chokidar` still forces chokidar on every platform, for diagnosis only – on a large macOS project it brings the file-handle problem back.
- **Document import uses LiteParse 2** ([#164](https://github.com/qodeca/erfana/issues/164)) – PDF, Office and image imports now go through `@llamaindex/liteparse` 2.14.7, which no longer depends on `sharp`.

### Fixed

- **Saving a file whose folder was renamed outside Erfana no longer fails silently** – when an open file's folder is renamed, moved or deleted outside the app, its tab now shows `(deleted)` and the "This file was deleted on disk. Save to restore it." banner, as a deleted file already did. Saving that tab with ⌘S / Ctrl+S recreates the folder and writes the file back where it was; autosave and other indirect saves never recreate a folder. Any save that fails now shows an error toast with the reason, and the tab stays marked unsaved, so an edit is never lost without notice.

### Security

- **`npm audit --omit=dev` reports no production advisories** – down from four high and one moderate at v0.20.1:
  - **Zip archives can no longer plant a symbolic link** – the Windows Whisper download is unpacked with `yauzl` 3.4.0 directly, and a pre-pass rejects symbolic-link and other non-regular entries before anything is written (`extract-zip`, GHSA-jmr9-qjv8-65gv and GHSA-7pqw-9j4j-h8q3, is gone).
  - **Electron 44.9.0** also fixes GHSA-hq2x-r82h-9wj4 and GHSA-gr2m-v5gq-v685 (popups that do not inherit a sandbox – not reachable in Erfana, which denies popups everywhere).
  - **LiteParse 2** removes the vulnerable `sharp` (libvips and libheif decoders) from the import path.
  - **chokidar 5** removes `braces` (GHSA-vfj7-8cjw-p6xm, no patched release) from the shipped app, and **`fast-uri` 3.1.8** fixes GHSA-hrr3-gc8f-f4qj.
- **The `@electron/rebuild` 3.7.1 override is lifted** ([#163](https://github.com/qodeca/erfana/issues/163)) – electron-builder moved to 26.16.1 and its own `@electron/rebuild` 4.x, which clears the nine build-time advisories the old pin held in place, the critical `tar` one among them (`npm audit` went from 16 to 7 findings on that change alone).

### Internal

- **Electron 44 API changes** – the clipboard is Promise-based (`clipboard.writeImage` / `readImage` are gone, so image export writes a `ClipboardItem` with an `image/png` Blob), `printToPDF` margins have no `marginType`, and `websql` left the storage list. Electron has no install script any more: `postinstall` and the CI setup action run its `install-electron` bin. `scripts/native-smoke.cjs` accepts the `<platform>--<arch>--<ABI>` `.forge-meta` that @electron/rebuild 4.2.1 writes. A new `lastDialogDirectory` helper backs the seven save and open dialogs. On Electron 44 the first `capturePage` of a fresh preview rejects where Electron 39 returned an empty image, so `PreviewStillFrameCache` treats that rejection like an empty capture and retries it, and a sleeping tab keeps its still picture.
- **chokidar 5** – `WatchOptions` is now `ChokidarOptions` and `disableGlobbing` is gone (chokidar 4+ has no globbing; a real-filesystem test watches `[draft] {v2}.md`). `selectDirectoryWatchBackend` picks `native-recursive` on `darwin` as well as `win32`, and `NativeRecursiveWatcher` takes a `platform` option, so backslash separators and the `\\?\` prefix apply on Windows only. The CI guard is now `Guard - chokidar 5 pinned, no braces in production`. The macOS watcher is covered by unit tests; see [File watching § Watch backends](./file-watching/README.md#watch-backends-211).
- **electron-builder 26.16.1** adds `LICENSE.electron.txt` and `LICENSES.chromium.html` to the Electron-owned resources allowlist in `scripts/fuses.js`, pinned by `scripts/fuses.test.mjs`.

## 0.20.1

*Released 2026-10-01. Tag `v0.20.1`.*

### Added

- **Leave big folders out of Erfana with an exclude list** ([#211](https://github.com/qodeca/erfana/issues/211)) – a new `files.exclude` list takes files and folders out of Erfana entirely: they are not shown in the project tree, not read when the tree loads, and not watched, so changes inside them no longer refresh the tree. Put it in `~/.erfana/settings.json` for every project, or in a project's `.erfana/settings.json`, which adds to the global list. An entry is a path from the project root, such as `.local/test-tmp`, or a pattern such as `**/test-tmp` or `*.log`. The `.erfana` folder can never be excluded. An entry that breaks the rules is skipped with a warning in the log, and a mistake in this section never stops a project from opening. Changes apply the next time the project is opened after being closed – for the global file, after restarting Erfana. Git status still covers the whole repository, so add the folder to `.gitignore` too if git should skip it. There is no Settings screen for the list yet. See [settings reference § Excluded folders](./user-guide/reference/settings.md#excluded-folders).

### Changed

- **A new README and GitHub presentation** ([#139](https://github.com/qodeca/erfana/issues/139)) – the repository page now opens with a banner, a one-line pitch, a Download button, and an 18-second loop of a real Claude Code session in Erfana (a still frame for readers who ask for reduced motion). Features link into the [user guide](./user-guide/README.md); the licence, company, signing and build detail is shorter and links out, with the longer text moved verbatim to [About Erfana and Qodeca](./about.md). The banner and the social preview image are rendered from a design card (`design/product/github-presentation/`) by `npm run docs:brand`, and [TRADEMARKS.md](../TRADEMARKS.md) now names them as Erfana brand assets a renamed fork must replace.

### Fixed

- **Reads of a very large, constantly changing project no longer pile up on Windows** ([#208](https://github.com/qodeca/erfana/issues/208)) – on a project with about 200,000 files and folders that something kept changing, every change started a fresh read of the whole project folder, even while earlier reads, each taking from 25 seconds to over 13 minutes, were still running. The overlapping reads most likely ran Erfana out of memory, which is how it could close without warning and leave nothing in the log. Now only one read of a folder runs at a time: changes that arrive meanwhile are picked up together by one more read straight after it, so the project tree still catches up on its own, and it never jumps back to an older state – not even when you switch or close a project while a read is running. While a project is open, the log now also records Erfana's memory use every two minutes, so a crash of this kind would leave a trail. If a read of a folder never finishes – for example on a network drive that has stopped answering – later refreshes of that folder now wait behind it, so the tree stops updating until that read ends or Erfana is restarted; a warning is logged after 60 seconds.
- **The project tree no longer misses files another program changes while Erfana is changing files** ([#210](https://github.com/qodeca/erfana/issues/210)) – a file or folder that another program (for example, an agent in the terminal) added or removed while Erfana was creating, renaming, moving, copying or deleting an item could stay missing from the tree, or linger in it, until something else refreshed it. Erfana now refreshes the tree once when the operation ends, and only when something else really changed. One narrow case remains: a file another program adds inside a folder Erfana is copying, moving or renaming, after the refresh began, can still be missed until the next change or a manual refresh.
- **Large projects no longer have to compete with the folder watcher while they load on Windows** ([#211](https://github.com/qodeca/erfana/issues/211)) – on a Windows project with about 222,000 files and folders, the first tree took about two and a half minutes, and opening a file, git status and later refreshes stalled while it loaded. Part of the cause was how Windows folders were watched: one watch per folder, set up by scanning the whole project at the same moment the tree was being read. Windows now uses one watcher per project with a small, limited number of watches, and none inside excluded, hidden or ignored folders it knows about. On every platform the watcher now starts only after the first tree has loaded, and changes made only inside excluded, hidden or ignored folders no longer re-read the whole tree or set off a git status refresh. That includes git's own work inside `.git`, which no longer re-reads the tree; git status still follows it through its own git watcher. On the 222,000-entry project from the issue, with no exclude list, the first tree now appears in about 8 s instead of 148 s ([run](./performance/211-large-project-windows-run.md)). Known limits, such as a folder that only starts to match the list after the project opened: [Known issues § Excluded folders](./known-issues.md#excluded-folders-filesexclude-known-limits).
- **⌘W / Ctrl+W right after typing no longer closes the tab without asking** ([#220](https://github.com/qodeca/erfana/pull/220)) – pressing the close shortcut a moment after typing in the editor could close the tab with no "Unsaved Changes" warning, and the typing was lost. The shortcut read a copy of the "unsaved" state that updates a moment after the tab's dot and its close button do. It now reads the same state they read, at the moment of the key press.
- **A project inside a folder named `build`, `out` or `dist` refreshes on its own again** ([#211](https://github.com/qodeca/erfana/issues/211)) – the watcher's ignore list was checked against the whole path on disk, so a project stored somewhere inside a folder with one of those names was never watched, and its tree only changed on a manual refresh. The list is now checked against the path inside the project.

### Internal

- **Windows directory watching moved from chokidar to a native `fs.watch` backend, behind one project path filter** ([#211](https://github.com/qodeca/erfana/issues/211)) – `selectDirectoryWatchBackend` picks `native-recursive` on Windows and chokidar 3.6.0 elsewhere; `ERFANA_DIRECTORY_WATCHER=chokidar` forces chokidar for diagnosis. `NativeRecursiveWatcher` watches the root non-recursively and each child folder recursively, splitting around exclude path entries and the dropped folders the last root tree walk met, with at most 512 handles; links are never watched and every handle opens under `realpathSync.native`. A deleted watched folder's own handle, which the [W0 spike](./spikes/211-windows-fs-watch.md) measured repeating about 70,000 events a second until closed, is closed inside the first callback; a renamed watched folder's handle is retired; lost events become one re-read debounced to 1 s quiet / 5 s maximum. `NativeEventClassifier` maps raw events with at most two `lstat` calls in flight. One `ProjectPathFilter` (exclude, hidden and ignore lists, on project-relative paths) serves the tree walk and both backends, and a backstop in `queueEvent` drops a filtered path before pause accounting and metrics. The exclude matcher uses no `RegExp` and bounds its work per call and per project session, because a cloned repository's settings are untrusted. The watcher waits for the first tree read (`firstReadPending` in `useProjectManagement`). A restart that runs out of attempts now reaches the windows that were watching (`notifyIds`), so its `restart-failed` or `project-deleted` notice is no longer lost. chokidar no longer watches `.git` on macOS either – it is a default hidden name, and `GitWatcherService` owns git state. The main test setup forces the chokidar backend on every host; a Windows-only suite, `NativeRecursiveWatcher.win32.test.ts`, checks the real file system. New log lines and health fields: [Logging § Large projects on Windows](./logging.md#large-projects-on-windows-211); design: [`docs/designs/large-projects/211-large-project-windows-watcher.md`](./designs/large-projects/211-large-project-windows-watcher.md); accepted debt: [technical debt § 65](./technical-debt.md#65-accepted-trade-offs-from-211-2026-09).

- **`npm run test:cov` passes on a Windows host** ([#221](https://github.com/qodeca/erfana/pull/221)) – `scripts/test-cov.mjs` now starts vitest through `node` (`process.execPath` plus vitest's entry file) instead of `npx.cmd`, which Node refuses to spawn without a shell (`EINVAL`), so on Windows every pass had failed before a test ran. `tarArchive.test.ts` builds its hostile archives header by header, so all cases run on every platform (`tarArchive.ts` at 100%), and `scripts/fuses.test.mjs` gates only its POSIX mode-bit assertions on win32. The runner no longer moves `out/` to `temp/.out_backup` and back. No floor was lowered. History: [known flakes § `npm run test:cov`](./windows/known-flakes.md#npm-run-testcov-cannot-pass-on-a-windows-host).

- **Tree reads are single-flight in both processes, and every walk is traceable in `main.log`** ([#208](https://github.com/qodeca/erfana/issues/208)) – a new shared primitive, `createCoalescingRunner` in `src/shared/coalescingRunner.ts`, runs at most one task at a time and folds every call made meanwhile into one trailing run that starts after the running one settles. `FileService.readDirectory` keeps one runner per resolved path (no case folding), and `useProjectManagement.refreshFiles` one per project scope; every tree result carries a generation + sequence ticket, and a stale one is dropped. New `FileService: readDirectory started` / `failed` / `still running` / `joined follow-up read` lines, and the existing `completed` line, carry `pathDigest`, and a `readId` (`behindReadId` on the joined line, which is written once per queued call); the `DirectoryWatcher health` line moved from `debug` to `info` and now carries `mainMemoryMb` and `processMemoryMb`. How to check from the log that no two reads of a project overlapped: [Logging § Tree reads and memory](./logging.md#tree-reads-and-memory-208). Design and limits: [File watching § Tree refresh is single-flight](./file-watching/technical-details.md#tree-refresh-is-single-flight-208).

## 0.20.0

*Released 2026-09-16. Tag `v0.20.0`.*

### Added

- **Pages inside an HTML preview can now show other pages from the same project in frames** ([#124](https://github.com/qodeca/erfana/issues/124)) – an `<iframe>` pointing at another file in the project, or one written inline with `srcdoc`, now runs its own script, styles and images, sealed from the page around it; before, every frame stayed empty. Saving a file a frame uses refreshes the preview. A frame cannot reach outside the project: one pointing at a website, at another preview, at a `data:` or `blob:` address, into `node_modules/` or a dot-folder, or at a missing file stays empty and is now listed in the failure badge, which previously said nothing about frames at all. Frames nest three deep and a page may load 50; past either limit a frame stays empty and is listed. An inline `srcdoc` frame cannot be stopped before it loads, so past a limit it is shown anyway and listed. A remote host blocked inside a frame still reaches the permission strip; a frame that is itself a remote page no longer gets a row there whose Allow could never have worked.
- **Links can open in the same tab, with Back and Forward** ([#124](https://github.com/qodeca/erfana/issues/124)) – a new toggle on the preview toolbar, "Open links in this tab", makes a plain link replace the page on screen, the way a browser does; it is off by default, so links keep opening a new tab. `_blank`, Cmd/Ctrl-click and middle-click always open a new tab, and a tab opened from a link inherits the toggle. A tab that moves takes its title, failure badge, find and PDF file name with it, and any other tab already showing that page closes – asking first about unsaved edits in an editor tab. Each tab keeps its own history, even while it sleeps: a Back button on the toolbar, and Cmd+[ / Cmd+] on macOS or Alt+Left / Alt+Right on Windows, with focus in the page or on its toolbar. Those keys no longer reach the page itself. A Back or Forward onto a page that has since been deleted drops that step. A page's own script cannot fill the history on its own: a hash or `pushState` change with no click or key just before it replaces the current step instead of adding one.
- **"Open in default browser"** ([#124](https://github.com/qodeca/erfana/issues/124)) – on the preview toolbar and in the project tree's right-click menu for any `.html` or `.htm` file, even with HTML execution turned off. The file must be inside the open project and a real HTML file; Erfana opens the file it checked, never a web address. If no default browser can be found, the file goes to whatever app your system uses for `.html` files and a notice says so; a browser that fails to start shows an error. Be aware the page then runs in a real browser – with network access and none of the preview's protections – including files the preview itself refuses to run (inside `node_modules/`, a dot-folder, or gitignored). See [`docs/security.md`](security.md#frames-same-tab-links-and-open-in-browser-124).
- **The keyboard can get into a previewed page and back out** ([#124](https://github.com/qodeca/erfana/issues/124)) – the page area of the active preview tab is now a Tab stop: press Enter or Space to put focus in the page, Escape to come back to the toolbar. Before, a keyboard-only reader could not follow a link in a preview at all. See [Keyboard shortcuts § HTML preview](./keyboard-shortcuts.md#html-preview).

### Fixed

- **An HTML preview no longer drifts over Erfana's toolbar, tree or terminal** ([#124](https://github.com/qodeca/erfana/issues/124)) – the running page could end up drawn in the wrong place: after a panel slid sideways without changing size, over the project tree when the terminal was expanded over a collapsed editor, and at the wrong size and place while a second Erfana window was open, because it took its zoom from the wrong window. All three are fixed. While you drag a splitter or a window edge the page is now hidden behind its still picture and comes back where it belongs when you let go, so it is never drawn over anything mid-drag. Every place the app throws a position update away now leaves a line in the log.
- **Find in an HTML preview finds matches again** ([#124](https://github.com/qodeca/erfana/issues/124)) – since HTML previews arrived, every search in a running page answered "No results", whatever was on screen. The search was handed to Electron with its "new search" and "next match" meaning reversed.
- **A project opened through a symlinked folder shows its first HTML page** ([#124](https://github.com/qodeca/erfana/issues/124)) – opening a project by a path that goes through a link (for example `/tmp` on macOS, which is really `/private/tmp`) made the first preview in each tab a 404; only pages reached afterwards worked. Link clicks in such a project also named the same file two different ways, which could open it in two tabs.
- **The "entry page missing" and "unsupported asset type" failure badges now appear** ([#124](https://github.com/qodeca/erfana/issues/124)) – both depended on a request detail that Electron never supplies for the preview's own address scheme, so they never fired. The preview now learns each request's kind from the network layer instead.

- **Closing a tab with the keyboard no longer closes every other tab, and saving no longer writes files you did not save** – with more than one document open, `Cmd/Ctrl+W` closed *all* of them in one press, and `Cmd/Ctrl+S` wrote *every* open document to disk, not just the one on screen. The save case was the more damaging of the two: unsaved edits in a background tab were committed to disk without being asked for, and a background tab with unsaved changes could raise its own "Unsaved Changes" dialog for a keystroke aimed at a different file. Both shortcuts now act only on the tab you are looking at. The cause was that every open tab stays loaded in the background, and each one was listening for the keypress independently.
- **"Reload from Disk" no longer crashes the app** – when a file you were editing changed on disk, the orange conflict bar offered "Reload from Disk"; clicking it took the whole window down to the "Erfana stopped unexpectedly" recovery screen. Nothing was lost from disk, but the session was. The button now does what it says: your editor shows the version from disk, and your unsaved edits are discarded, as intended. "Keep My Version" and "Dismiss" were never affected.

### Security

- **`npm audit` findings cut from 33 to 16, and the high or critical ones from 26 to 13** – electron-builder moved from 26.8.1 to 26.15.3 (still pinned exactly), and `npm audit fix` applied the patch and minor updates it could make without a major version jump. Fixed on the way: `axios`, `form-data` and `fast-uri` (proxy bypass, header injection, host confusion), `@xmldom/xmldom` (XML injection), DOMPurify, used by the Monaco editor and Mermaid (sanitizer bypasses), electron-builder's own `builder-util-runtime` (credentials leaking on a cross-origin redirect), and `vite`, `js-yaml`, `image-size`, `ip-address`, `brace-expansion` and `browserslist`. What is left, and why: nine findings, including a critical one in `tar`, are held in place by the deliberate `@electron/rebuild` 3.7.1 override that keeps the native `node-pty` build working in CI. No 3.x release avoids them, and that code runs only while dependencies install or the app builds – never inside the shipped app. Four more need major upgrades – Electron 39 to 44, and `@llamaindex/liteparse` 1.x to 2.x, which pulls in a vulnerable `sharp` – and are left for separate work, as are three moderate ones in the test runner, which need Vitest 5.

### Internal

- **The end-to-end test suite grew from 121 to 207 tests** (and to 290 by release day, once the #124 preview specs landed) – seven new specs cover journeys that previously had no end-to-end coverage at all: project-tree file management (create, rename, delete, copy and paste), editor tabs and the unsaved-changes prompt on every close path, autosave and manual save reaching real disk, the file-changed-on-disk conflict, the markdown toolbar and the four view modes, find-in-document, settings surviving a restart, and the workspace panel toggles and empty states. Both fixes above were found while writing them, and each has a regression test that fails without its fix. E2E still runs locally only, so none of it gates a merge - see [ci.md](./ci.md#e2e-tests-e2eyml-disabled).

- **Node 24 is now recorded in `.nvmrc`** – CI has run on Node 24 since the `setup-node-with-retry` action defaulted to it, but nothing in the repository said so, and a local machine could run every check on a different major without noticing. `nvm use` in the project directory now picks 24. Note for npm 11 users: a bare `npm install` drops `encoding@0.1.13` from `package-lock.json` and `npm ci` then refuses the lock – install with `npm ci` and never commit that diff (see [CONTRIBUTING](../CONTRIBUTING.md#local-setup)).
- **The release flow now gates the `package-lock.json` version** – the v0.19.0 bump edited `package.json` only, so the tag shipped with the lock still reading 0.18.0. The field is metadata (no dependency resolution changed and the signed artifacts are correct), but the next `npm install` on any machine rewrote it and produced an unasked-for diff. The lock now reads 0.19.0, and the `releasing-erfana` skill syncs it before staging the version commit (§1.5) and asserts that the two files agree before a tag is cut (§0.3).

## 0.19.0

*Released 2026-09-04. Tag `v0.19.0`.*

### Added

- **Links inside an HTML preview now work, and every `.html` file gets its own tab** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – until now, clicking a link in a previewed page did nothing at all: no navigation, no message, not even an entry in the failure badge. And only one preview could run: opening a second `.html` file showed "A preview is already open." Both are fixed. **Every `.html` file now opens in its own tab and runs independently**, like a Markdown preview. To keep the cost bounded, the three most recently used previews stay running and the rest freeze to a still picture of the page, starting themselves again the moment you click their tab — so a sleeping preview looks like the page you left, not a blank panel. Page state (scroll position, typed text) is lost when a preview sleeps. **Clicking a link opens its target inside Erfana, in a new tab**, reusing the tab if that file is already open, exactly like clicking in the project tree. Be aware this deliberately departs from web convention: on the web a plain link replaces the page you are on and only `target="_blank"` opens a tab, whereas here *every* link opens a tab — so clicking through a generated documentation site accumulates tabs quickly. `target`, `_self` and `<base target>` are read but change nothing; there is no in-page navigation in this version. A link to a `.md`, an image or any other project file opens in its usual panel; a link into `node_modules/`, `dist/` or a gitignored path opens as source; a link to a missing file or one outside the project is refused and listed in the failure badge, so a dead link finally says so instead of doing nothing. An `https:` or `mailto:` link shows you where it goes and asks before handing it to your browser — a click proves you clicked, not that you knew the destination, and a previewed page can move a link under your cursor. Two cases where a link still does nothing, both unchanged: a page whose own JavaScript cancels the click, and a link inside a closed shadow root. See [HTML preview § Links](./html-preview/README.md#links).
- **You can now zoom the previewed page itself** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – Cmd/Ctrl-plus and minus over a preview used to make the text *smaller*, which is the opposite of what anyone wants and left no route to readable text at all. The reason was that zoom was resizing the preview's rectangle rather than the page inside it, so a bigger box held the same-sized text and everything around it shrank in comparison. Zoom now goes to the page, the way it does in a browser: the text grows, 200% is reachable, and Cmd/Ctrl-0 returns to normal. It works from the keyboard over the page and from the **View** menu, and each preview remembers its own zoom – including across a sleep and wake, so returning to a tab you had zoomed does not reset it.
- **Every HTML preview now has a toolbar, with Find and Export to PDF on it** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – the bar along the top of a preview is now a toolbar in the same shape as the one above a Markdown file. **Find** is on it: searching inside a running page already worked from Cmd/Ctrl-F, but nothing on screen said so, so it was invisible unless you knew the shortcut. **Export to PDF** is on it too, and has moved there from a right-click on the tab handle – an export you have to right-click a tab to find is an export nobody finds. It is the same button, in the same place, as the one above a Markdown file. The toolbar also carries the permission chip that counts the remote hosts a page was blocked from reaching and the ones this project already allows, and it is where Erfana asks whether to allow one. That position is deliberate: a previewed page is somebody else's HTML and it paints over everything inside its own panel, so a question about the page is asked above the page, in a strip the page cannot draw on, and it stays there while you answer. Two things the bar used to do and no longer does: it read "Preview – content below is not Erfana", and it had a bright 2px line under it. Both were dropped in favour of the plain toolbar, so **nothing on screen now names the line between Erfana and the page**. Anything that appears *inside* the preview area is still the page rather than Erfana – including a dialog that looks like Erfana's – and Erfana still never asks for a password or an API key inside a preview. See [`docs/security.md`](security.md).

### Changed
- **Approving a remote host in an HTML preview is a completely different experience.** A previewed page that wanted fonts, scripts or images from the internet used to raise one pop-up per host over your file tree, capped at three — so a page reaching four hosts gave you three stacked walls of identical text, and the fourth host **could not be approved at all**, because the app had run out of pop-ups. There is now a strip along the top of every preview showing how many hosts were blocked and how many are already allowed. Click it to see them and approve them one at a time. Nothing pops up.

  What was not possible before:

  - **You can see what a project has already approved.** Previously nothing anywhere showed you — which mattered most for a repository you cloned, since it can arrive with hosts already approved by someone else.
  - **A failed approval says so.** If the settings file cannot be written — a read-only checkout, a full list — the row comes back and tells you, instead of the prompt just disappearing as though it had worked.
  - **Every blocked host is listed**, not the first three.
  - **The question is read once**, on the row it belongs to, and answering it takes two steps: Allow opens it, Confirm answers it. The confirm step says plainly that the grant lets that host run code and send data, is written into the project, travels to anyone who clones it, and cannot be undone from inside Erfana.
  - **Every blocked address can now be allowed, and the permission covers exactly what the page asked for.** Erfana used to grant a bare host name, which meant three things quietly did not work. A page loading from a non-standard port — `example.com:8443` — could not be allowed at all: allowing `example.com` covered only the standard port, so the row disappeared into the allowed list and the resource stayed blocked forever with nothing on screen to say so. Addresses like `localhost`, `127.0.0.1` or a printer on your own network showed **"Cannot be approved"** with no button and no reason. And anything loaded over plain `http://` was refused for a third, invisible reason. All three are gone: a permission is now the whole address — `http://localhost:3000` — so what you allow is what the page tried to reach.

    A row without a button now says why, and says the right why. Two shapes reach it: an IPv6 address, which the browser's security rules have no way to write down, and a name that is not a valid host name at all. Previously every buttonless row blamed IPv6, including ones that had nothing to do with it.

    Approving something over plain `http://` also says what that costs: the connection is not encrypted, so anyone between you and that address can change what the page loads.
  - **No row claims a host was blocked for one kind of thing.** A blocked host is blocked for everything, and an approved one is allowed everything — Erfana cannot narrow a grant. An earlier draft of the list put "style" or "script" beside each host, which is true of what the page asked for but reads as a limit on what you are granting. The confirm step still names it, in the one sentence that also says the limit is not real.
- **Two more checks now have to pass before code can merge**, both inside the existing `Lint` job: a stylesheet linter that fails on a raw colour, a hard-coded stacking order, or a rounded corner; and a check that the design system in `design/` has been rebuilt after a token change. Run `npm run lint:css` and `npm run design -- --check` locally before pushing. See [Continuous integration](./ci.md).
- **`design/` is now the source of truth for how Erfana looks.** It is a set of pages you open in a browser, each deciding one rule – one focus ring, one selected state, one warning colour – and showing it working rather than describing it. Every number in it is calculated from the real code on each run, so it cannot quietly go out of date. [`docs/ui-style-guide.md`](./ui-style-guide.md) has been cut back to the few things the cards do not cover. Start at [`design/index.html`](design-system/index.html).

### Fixed
- **Opening and closing previews no longer leaks operating-system handles** – every preview took a fresh in-memory session that could never be given back, so each open/close cycle left about eleven handles behind for the life of the app (measured on Windows 11). Session partitions are now purged and reused, and a project switch forgets them; 24 open/close cycles now show no growth. An open that fell over part-way through never gave its session back at all, losing about sixteen handles each time on the path most likely to repeat; that path returns it too, a session can no longer be handed back twice, and a project switch can never pass one to the project that follows it. See [Known issues § HTML preview](./known-issues.md#html-preview-links) for the one purge step Windows never completes.
- **A preview whose auto-refresh could not be set up no longer strands file watches or stays stuck on "loading"** ([#112](https://github.com/qodeca/erfana/issues/112), [#83](https://github.com/qodeca/erfana/issues/83)) – a failure part-way through (too many open files, the window closing while the preview was being built) leaked the watches already taken and left the tab loading forever. The page now shows as ready with auto-refresh reported as unavailable, and everything built before the failure is released.
- **A broken allowlist in `.erfana/settings.json` is now shown on the tab** ([#115](https://github.com/qodeca/erfana/issues/115)) – a block the app could not accept (an IPv6 literal, an unsupported version, corrupt JSON) looked exactly like no allowlist at all, with the warning going only to the log file. The failure badge now reads "Invalid allowlist host" or "Unsupported allowlist version" the moment the preview opens.
- **A link with a very long `href` is no longer ignored** - a preview reports both the address the browser worked out and the raw `href` as the page wrote it, the second one only so a refused link can be labelled accurately. A page can pad that attribute past the 2048-character limit while the real address stays short, and the whole click report was then thrown away, so the link did nothing at all. An over-long attribute now costs only the wording on the badge; the click still counts.
- **A refused link is labelled by what actually happened** – found on Windows: a link into `.git/`, a link that climbed out of the project (`../outside.html`) and a missing entry page were all badged "Missing local file". They now read "Excluded path", "Path escaped the project" and the entry page's own reason, and a broken `<img>` is no longer counted twice.
- **On Windows, a frozen preview tab wakes again and shows a real still picture** – opening a fourth preview left the oldest tab as a flat colour block that never came back when clicked: tearing it down waited forever on a cache-clearing step that never finishes on Windows, and no still frame was ever captured. Every teardown step is now time-boxed, and the still frame is captured, retrying once when the first attempt comes back empty.
- **A parked preview tab shows a picture of its page even when you open files quickly** – opening four `.html` files in a burst left the first tab on a flat colour instead of the still picture it is supposed to park with. The picture is taken once, when the page finishes loading, and on macOS that first attempt always comes back blank; the app then waits a quarter of a second and tries again. That retry was abandoned the moment the tab stopped being the one on screen — which, in a burst, it already had — so the tab that most needed a picture was the one guaranteed not to get one. The rule that abandoned it exists to stop a half-finished capture overwriting a good picture, and it still does; it no longer applies when there is no picture to protect, because refusing to write then does not avoid a bad frame, it guarantees no frame at all. Clicking the tab always woke the page correctly; only the parked picture was missing.
- **On Windows, Allow → Confirm no longer sits on "Saving…" for good** – the grant was written and already in force, but the step that clears the preview's cache never settled on Windows, so the band never heard back and Cancel and Escape were dead. Every step is now time-boxed; if the preview still has not confirmed after 10 s the row says "Saved — reload to apply" rather than pretending the host is still blocked.
- **The "open this link outside Erfana?" question now belongs to the app window** – it was a free-floating dialog, not modal to Erfana and not raised with it, and on Windows a click on an `https://` link was once seen to do nothing at all. The dialog is now attached to the window whose preview asked, only one is open at a time in each window - a question waiting in one window no longer refuses a link click in another - every outcome is logged (destination named by origin only, never the full address), and a click can no longer be dropped when the browser's own navigation report arrives a moment before the page's. The PDF save dialog is attached the same way.
- **A file with a very long path can be previewed again** – a path of 249 characters or more (250 on macOS) could not open a preview, because the tab's internal id grew with the path and hit a 256-character limit; nothing appeared on screen and the log said only "unknown error". Long ids are now shortened with a stable digest, and a rejected request is named `PREVIEW_OPEN_INVALID_REQUEST` in the log instead.
- **The terminal now says why it could not start** – on Windows a project whose path is longer than 260 characters cannot host a terminal at all (the operating system refuses the working directory), and it, like every other refusal, read only "Failed to create terminal". The panel now gives the reason in plain words: "This folder's path is longer than Windows allows for a terminal (260 characters). Move the project to a shorter path."
- **`npm run design -- --check` passes on a Windows checkout** ([#104](https://github.com/qodeca/erfana/issues/104)) – two generated design-system files were compared byte-for-byte against a copy whose line endings Git had converted, so the check reported them stale on every Windows machine. They are now pinned to LF, and the advisory Windows CI job runs the check so it cannot regress unseen.
- **A previewed page can no longer be sitting under the buttons that grant it permission.** The page is a separate layer that paints over Erfana's own interface, so when the host list opens, the space those buttons occupy was the page's a moment earlier. Erfana now reserves the space, asks the page to confirm it has moved, and gives it 300 ms. A page stuck in a loop never answers — so it is hidden rather than trusted, and the strip says why. The same applies when the panel is too short to show both.
- **A page asking one host for forty files sent forty identical messages** to the rest of the app. Now it sends one, and the list of blocked hosts has a stated limit instead of an accidental one.
- **Text fields you could not see** – an input's inside was exactly the same colour as the panel behind it, and its border was so faint it measured 1.24:1 against a required 3:1. On a good monitor in a bright room you found the box by clicking where you guessed it was; with low vision you could not find it at all. Fields now draw a boundary you can actually see, on every surface they appear on, and placeholder text went from 2.69:1 to 4.53:1 so it is readable rather than a suggestion of text. This affects every dialog, the rename box, the search bar and the settings panel.
- **Coloured values in document frontmatter came out plain grey** – a `true` or a `42` at the top of a markdown file was supposed to be colour-coded like the strings beside it. The colours were referenced but never defined, so they silently fell back to body text in every document with frontmatter. Numbers and booleans are now coloured, and the window picker's thumbnail frame – missing for the same reason – is back.
- **A flash of light theme on a light-mode Mac or PC** – one toolbar in the diagram view had its own light-mode styling, left over and unmaintained. Erfana is dark-only, but that toolbar followed your operating system instead, so anyone running a light desktop saw it in the wrong colours. Removed.
- **The keyboard focus ring on dialog buttons appeared after mouse clicks too**, which made it look like a rendering fault. It is now shown to keyboard users only, which is who it is for.
- **An HTML file opened to a black, empty tab** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – opening an `.html` file showed nothing at all. The page was running the whole time, at one pixel square, behind a black panel; it only appeared once you clicked around the other tabs and something unrelated nudged it to the right size. Two separate faults, either one enough on its own: the panel measured itself while it was still a hidden tab with no size, and the size it did eventually send arrived before the preview existed and was thrown away without a word. The preview is now sized and visible immediately – measured at 9 ms from opening the tab.
- **Previewed pages were unreadable – near-black text on a near-black background** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – any page that did not set its own background colour was painted on Erfana's dark brand colour while its text stayed the browser default black. Only the parts of a page with a background of their own could be read. A preview now paints the colour the page itself asks for, the way a browser does – white for ordinary HTML, and genuinely dark for a page that declares a dark colour scheme rather than the white-on-white this would otherwise have become. Saving a file or approving a host reloads without a flash of any colour.
- **A notification hid every preview, sometimes for good** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – any message popping up in the corner blanked every running preview for as long as it was on screen, whether or not it was anywhere near one. The worst case was self-inflicted: the "Approve this host?" prompt a preview raises about its own page waits for you and never dismisses itself, so a preview raised a message that hid every preview indefinitely. Messages now move out of the preview's way instead of hiding it, so you can read the page and answer the question at the same time. If a window is genuinely too small for the message to fit clear of the page, the old behaviour returns and the preview hides – a security prompt must never end up underneath somebody else's web page.
- **Previews are now cleaned up when their window closes** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – quitting with previews open wrote one warning per preview to the log file. The warning was pointing at something real: nothing removed a window's previews when the window went away, so with a second window open its previews stayed running after it closed. Previews now follow the same rule as terminals, file watching and git status, all of which were already cleaned up on window close.
- **Closing a preview tab while it was still opening leaked the whole preview** – closing a tab in the moment between clicking an `.html` file and the page appearing left a running preview behind with nothing pointing at it: its browser view, its session, its file watchers and its registry entry all stayed alive for the rest of the session. The close was a no-op in exactly that window, and nothing ever cleaned up afterwards. With one preview that leaked one; with a preview per tab it would have leaked one per tab.
- **A preview tab could become permanently unusable** – if any step of tearing a preview down failed, the teardown stopped there, skipping the part that actually destroys the view. The panel was left marked as destroyed but still holding a live browser view, and that tab could never show a preview again until the app was restarted. Teardown now always completes and always destroys the view, whatever fails along the way.
- **Approving one blocked host made the others disappear** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – on a page that reached for several remote hosts, allowing one wiped the rest from the failure badge and left no way to allow them at all, short of closing the tab and opening it again. Approving reloads the page, and on that reload the remaining hosts were recognised as "already reported" and silently swallowed — while the list they would have appeared in had just been cleared. Every host still blocked after an approval is now listed again, so working through several is a matter of clicking Approve as many times as needed.
- **A busy page could hide one of its own blocked hosts for good** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – a page with many images from one place could use up the budget Erfana keeps for reporting blocked hosts, on repeats of a host it had already listed. A different host mentioned later in the page — a script, say — was then never reported and never offered, and reloading reproduced it exactly. Repeats no longer cost anything.
- **The confirm step says what allowing a host actually does** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – the old prompt said the preview "will reload and may fetch remote content", which reads as unblocking one image. Allowing a host in fact lets it run code in the preview and send data out, and the decision is written into the project's own settings file – so it applies to every preview in that project, survives restarts, reaches anyone who clones the repository, and cannot yet be undone from inside Erfana. The confirm step in the permission band says all of that, and the button that answers it reads **Confirm**.
- **A page with a faintly tinted background was painted solid black** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – a common styling shortcut, a barely-there tint over white, was read as pure black, so the page's own black text became invisible. This was the unreadable-page problem returning by another route.
- **A preview that failed to load could blank the other previews** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – after a failed load, Erfana kept believing a page still occupied that part of the window. Notifications then worked around a rectangle that was not there, and in a large panel gave up and hid every running preview until dismissed — which, for a prompt that waits for you, meant indefinitely.
- **A no-op link (`<a href="#">`) opened the page's own file and stole your place** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – the standard link idiom behind dropdowns, tabs and toggle buttons was treated as a navigation to a different page, re-opening the file already on screen and pulling keyboard focus off the page every time it was clicked. It is now what it always meant: nothing.
- **A sleeping preview could stay asleep** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – returning to a tab whose preview had been put to sleep normally wakes it. If another preview happened to start at the same moment, the wake was abandoned and nothing tried again, leaving a frozen picture of the page with no way back except closing the tab. It now retries.
- **A screen reader read the notification stack backwards** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – dismissing the newest message caused the one beneath it to be announced again as though it had just arrived. With three messages, closing them one by one read all three out in reverse.
- **No host is offered for approval and then refused** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – a hostname with a trailing dot or an underscore, or one seen only over plain `http://`, used to show an Approve button that quietly did nothing when pressed. A trailing-dot name and an `http://` address can now be allowed (see **Changed** above for what each means), and a name that is not a valid host name – an underscore, an empty part – shows no button and says why.
- **A `tel:` link asked "The preview wants to open: null"** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – the one prompt standing between a previewed page and your operating system named nothing at all for phone and SMS links. It now shows the number.
- **Approving a remote host now applies to every open preview of that project**, not just the one that asked. The approval already opened the network gate for all of them, while only the approving preview had its security policy rebuilt — so a second preview could be left forbidding a host its own network filter had already allowed.

### Security
- **A preview's network cage came down before the page did.** Closing a preview, letting one fall asleep, replacing it, switching project or turning previews off all released the network filter, the private file scheme and the permission refusals first, and destroyed the page a second or two later. For up to about three seconds on every one of those paths, somebody else's HTML was still running with nothing left to stop it reaching the internet or answering a permission request - and because a previewed page can read the project's own files through the preview's file scheme, a request the page had queued could carry them out with it. The page is now destroyed first and the cage comes down after it. If that fails, the preview's private session is thrown away instead of being handed to the next preview.

### Internal
- **Four CI jobs had their time limit raised from five to ten minutes** - on 2026-09-04 the dependency install alone took four to five and a half minutes on every runner, against under a minute the day before with the same lockfile, and `Lint`, `Typecheck`, `License compliance` and `npm audit signatures` were cancelled inside it twice in a row. Two of those are required checks, so nothing could merge on a slow registry day. They now match the ten minutes `Unit tests`, `Coverage` and `Build` already had. See [Continuous integration](./ci.md).
- **The three faults found by hand on Windows now have automated tests** ([#111](https://github.com/qodeca/erfana/issues/111)) - an approval that never finished, a sleeping tab that never woke, and an external link whose consent question never appeared each had no test at all. Each now has an end-to-end spec built on one shared page object, with a small local HTTP server for the approval case and a log tail for the link case. The three full-page visual baselines are also clipped to the size the test asks for, so a Windows machine's own window chrome can no longer fail them on size alone.
- **A preview open that gets overtaken now says so in the log** ([#74](https://github.com/qodeca/erfana/issues/74) follow-up) – when a newer action overtakes an in-flight preview open (a project switch, a close, a sleep), the open correctly gives up and correctly shows no banner, because whoever overtook it owns what happens next. But it returned in complete silence, and that silence is a large part of why an invisible preview took so long to find: a genuinely failed open painted a black rectangle and reported nothing anywhere. It now logs a debug line with the file's name only, never its full path.
- **Every IPC channel is now sender-gated by default** – the app has roughly 118 main-process handlers and only eight files checked who was calling, leaving `shell:openExternal`, terminal creation and the file-writing handlers open to any renderer frame that could send. A single guard now sits in front of all of them, so handlers are protected by default rather than by each author remembering, and future handlers are covered automatically.
- **`shell:openExternal` validates URLs by parsing them** instead of comparing text prefixes, rejects embedded credentials, bounds the length, and no longer writes full URLs into log files. Electron's own guidance is that prefix comparison can be fooled; a `javascript:` URL containing the text `https://` would previously have passed.
- **Electron raised to 39.8.10**, which carries a fix for a sandboxed-iframe popup bypass — the preview relies on exactly that restriction.
### Known issues

- Nine accessibility defects found during this work are recorded and filed but **not yet fixed**: the file tree and right-click menu cannot be used with a keyboard, most dialogs do not trap focus, and several controls are smaller than the minimum touch target. See [Known issues § Accessibility](./known-issues.md#accessibility) and issues [#88–#96](https://github.com/qodeca/erfana/issues/88).


## 0.18.0

*Released 2026-08-25. Tag `v0.18.0`.*

### Added

- **HTML preview – see a page's HTML render with its CSS and JavaScript actually running** ([#74](https://github.com/qodeca/erfana/issues/74)) – Erfana can now show a live preview of an HTML page, with styles applied and scripts executing, instead of only its source. The page renders in a sandboxed, isolated view layered over the panel, kept apart from Erfana's own interface, and its local files are served over a private, app-only channel rather than opened directly. A page that reaches out to a remote host is blocked until you approve that host: you are prompted once, and your approvals are remembered per project (up to 200 hosts) so you are not asked again. You can export the live page to PDF and search within it, and there is a single global switch to turn the whole feature off (on by default). See [HTML preview](./html-preview/README.md) and [`docs/security.md`](security.md).
- **You can now save the picture you are looking at as a PNG or a PDF, or copy it straight to the clipboard** ([#73](https://github.com/qodeca/erfana/issues/73)) – an image opened in its own tab was a dead end: you could zoom it and you could look at it, but getting it out of Erfana meant going back to Finder or Explorer and finding the file by hand. The image viewer's toolbar now carries three more buttons – **Export as PNG**, **Export as PDF** and **Copy image** – and they are in the full-screen view too, so you never have to leave it to take something away. PNG and PDF ask where to save with the normal system dialog; cancelling that dialog does nothing at all and says nothing. Copy puts the actual picture on the clipboard, not a file reference, so it pastes into Slack, Word, Figma or a chat window as an image. **What you get is a conversion of the file, not a snapshot of what is on screen.** Zooming in first does not produce a zoomed-in export; panning does not crop it. The file is read again from disk at the moment you click, so if an agent rewrote the diagram a second ago you export the new one, not the one the tab happens to be showing. Each format keeps what it is good at: an SVG is drawn at twice its natural size so the PNG is not soft, an animated GIF exports its first frame, an icon file exports its largest size, and a picture with transparency keeps that transparency in a PNG while the PDF and the clipboard copy get a white background behind them (clipboards on Windows cannot carry transparency, and a "transparent" paste would come out black). Erfana never quietly shrinks an export to make it fit – if a picture is too large for one PDF page, or simply too large to render, it tells you and writes nothing rather than handing you a smaller file than you asked for. It also refuses to save over the image you are exporting. Very large files (over 50 MB) are out of scope. The toolbar now scrolls sideways when the panel is too narrow for all eight controls, so nothing gets clipped off the right-hand edge. See [UI components § Image Viewer Panel](ui-components.md#image-viewer-panel).

### Fixed

- **An image or SVG open in its own tab now updates itself when the file changes on disk** ([#70](https://github.com/qodeca/erfana/issues/70)) – a picture opened from the project tree kept showing the version it was opened with for as long as the tab stayed open. An agent could rewrite a diagram ten times and the tab never moved; closing and reopening it was the only way to see the new drawing. Markdown files, their live preview and Mermaid diagrams were never affected by *this* fault – it was the image viewer alone, which read the file once when it opened and then never listened for changes again. That is not an all-clear for pictures inside a Markdown document: an image *referenced from* Markdown is reported not to render in the live preview at all, and not to refresh when the file changes on disk. That is tracked separately as [#71](https://github.com/qodeca/erfana/issues/71) and is not addressed here. Three separate faults had to be fixed before the symptom went away, and two of them affected the Markdown editor too. **The viewer now watches the file.** When the file changes it re-reads it, decodes the new picture off-screen and swaps it in as one step, so there is no blink, no blank frame and no flash of the old picture at the new size; `Reloaded from disk` appears briefly in the toolbar, alongside an `Updated 14:32:05` stamp that stays. **Your zoom and pan survive a refresh** as long as the picture's own width and height did not change – the flagship case of an agent rewriting an SVG while you are zoomed into a corner – and reset to fit only when the picture genuinely changed size. **A file replaced rather than edited no longer kills the watch.** Most agents and design tools save by writing a temporary file and renaming it over the original; where the operating system reports that as a delete, the old watch was left listening to a file that no longer exists, permanently, and every later edit was invisible. Erfana now recognises that pattern and re-attaches to the new file. **Two tabs on one file no longer deafen each other** – closing the first used to stop the watch for the second. Deleting the file now shows a banner that says so, keeps the last picture on screen instead of blanking it, renames the tab `icon.svg (deleted)`, and offers **Reload** to pick the file back up if you restore it. If auto-refresh is unavailable for any reason – the app-wide 100-file watch limit, or a watcher fault – the toolbar says `Auto-refresh unavailable` rather than quietly showing stale bytes, and the same **Reload** button is the way back. Clicking an image path in the terminal now opens the image viewer as well, instead of opening a binary file in the text editor.
- **Two file-reading channels no longer follow a symlink out of the open project** ([#70](https://github.com/qodeca/erfana/issues/70)) – the boundary check on `file:readFile` and the image read channel (`file:readImage`, which replaced `file:readAsBase64`) compared path text only. Text comparison collapses `..` but does not follow a link, so a symlink planted inside the project pointed at a file outside it and the file was read anyway. Both channels now also compare the fully resolved paths (`fs.realpath` of the file and of the project root). This mattered more after the fix above: a read the user triggers once became a read that repeats on every change to the file. `file:getStats` keeps a deliberate exemption – it has to keep serving the paths you pick in the native file dialog, which are outside the project by definition – and rejects only a path that looks in-project but resolves out of it. See [`docs/api-services.md`](api-services.md#path-confinement-for-the-file-read-ipc-handlers).

### Internal

- **The build now refuses to ship a preload script that cannot load** ([#73](https://github.com/qodeca/erfana/issues/73)) – Erfana's windows each get their own small privileged bridge, and there are three of them now that the image export has a hidden window of its own. If two of those bridges happen to import the same file, the bundler helpfully factors it out into a shared piece — and a sandboxed bridge has no way to load a shared piece, so it fails at startup. The symptom is the worst kind: every test passes, and the packaged app opens on the crash-recovery screen with nothing working. The build now checks for that shape and stops, with a message saying what to do instead. Also of note for anyone building from source: the window layer now has two HTML entry points rather than one, so both need to be verified in a packaged build, not only in development. See [`docs/build/preload.md`](build/preload.md).
- **A picture that has not really changed is no longer re-read, re-encoded and re-sent** ([#70](https://github.com/qodeca/erfana/issues/70)) – now that the viewer re-reads on every disk change, the expensive half of that round trip is turning the file into text the window can display: for a large asset it locks up the whole app – terminal included – for roughly a tenth to a fifth of a second, every time. The viewer now tells the main process which version of the file it is already showing, and an unchanged file is answered with "you are current" instead of tens of megabytes of data. Nothing is decoded, nothing is repainted, and the toolbar deliberately says nothing – announcing a reload that changed nothing would be misleading. The version is recorded together with the picture it belongs to, so if a picture fails to display and the viewer falls back to the previous one, the next change is still noticed. The old unconditional read channel (`file:readAsBase64`) has been removed rather than left behind as a second way in.
- **The image viewer was split into a folder** ([#70](https://github.com/qodeca/erfana/issues/70)) – the 901-line `ImageViewerPanel.tsx` is now a panel shell plus a toolbar, a banner, three hooks (`useImageSource`, `useImageViewerTransform`, `useFullScreenOverlay`) and a pure status module, under `src/renderer/src/components/Panels/ImageViewerPanel/`. Characterization tests were written against the old component first and kept passing untouched through the move. Two new shared pieces came out of the same change: `src/renderer/src/hooks/useFileChangeSubscription.ts`, a read-only watch subscription deliberately separate from the text-coupled `useFileWatcher`, and `src/renderer/src/hooks/fileWatchSlot.ts`, a serialised acquire/release slot that both watcher hooks hold – it removes three ways a subscription could go wrong (starting twice, stopping something it never started, and a stop overtaking its own start). Panel opening now goes through one router, `src/renderer/src/utils/openFileInPanel.ts`, with an ESLint rule that stops panel ids being hand-built anywhere else. See [`docs/file-watching/README.md`](file-watching/README.md#single-file-watch-internals-70).
- **The atomic-save re-arm is dormant on macOS, and that is measured rather than assumed** ([#70](https://github.com/qodeca/erfana/issues/70)) – on macOS with fsevents, chokidar v3 reports `mv tmp target` over a watched file as a `change`, not an `unlink`, and the watch keeps working afterwards. The re-arm branch therefore never runs there; the ordinary debounced change path carries the fix, and the branch matters only on platforms that do report `unlink`. `src/main/services/watcher/singleFileWatch.rename.integration.test.ts` drives the real production watcher against a real rename and asserts that disjunction, so the branch cannot be deleted as dead code and a platform that reports `change` and then goes deaf fails loudly. Watch options moved to `watcher/singleFileWatch.ts` (single-file watches no longer follow symlinks), the unlink branch to `watcher/atomicRearm.ts`, the send loop to `watcher/watchNotifier.ts`, and per-window subscription counting to `watcher/SubscriberCounter.ts`.
- **Three shellcheck findings in the CI workflow files were fixed** – no change to anything the app ships or does. `release.yml` now hashes the release assets with `sha256sum -- *` rather than `sha256sum *`, so a filename beginning with a dash can no longer be mistaken for a command-line option; the recorded names stay bare, which both the release-time verification and the end-user `sha256sum -c` recipe depend on (the `./*` form the linter also suggests would have prefixed every entry with `./` and broken both). In `whisper-binaries.yml`, an unused `IDENTITY` variable was dropped from the macOS code-signing step – that step signs by Team ID and never read it – and the Windows round-trip check now looks for the expected DLLs with a glob instead of `ls | grep`. See [`docs/build/release.md`](build/release.md) and [`docs/ci.md`](ci.md).

## 0.17.2

*Released 2026-08-12. Tag `v0.17.2`.*

### Fixed

- **Erfana no longer crashes to a black window when you open a very large project** ([#60](https://github.com/qodeca/erfana/issues/60)) – opening a project with roughly 100 000 files or more (reported on a 174 000-item folder held on an external drive) turned the whole window black: no message, nothing to click, force-quit the only way out. Building the project tree's internal flat list ran into a hard limit in the JavaScript engine on how many items may be handed to a single function call, and the resulting error tore down the entire interface. That list is now built one item at a time, so the limit cannot be reached – checked against a 200 000-node test tree. In case something else ever fails the same way, the damage is now contained instead of taking the window with it: a failure inside the project tree leaves the rest of the app running and shows "Project tree unavailable" in the sidebar with a Reload button, and a failure anywhere else shows a recovery screen offering **Restart Erfana**, **Copy error details** and **Open logs folder**. Restarting always reopens Erfana on the welcome screen, never the project that just crashed. Crashes and hangs are also written to the log file now – including the case where the window dies outright and no in-app message is possible – so a report can carry evidence rather than a description. Very large projects still open **slowly** (that work is tracked separately as #149/#150); they no longer open fatally. See [`docs/design/design-issue-60.md`](designs/large-projects/design-issue-60.md) and [UI components § Error containment](ui-components.md#error-containment).

### Internal

- **The two Claude Code automation workflows were removed from CI** – `claude-code-review.yml` (automated pull-request review) and `claude.yml` (the `@claude` mention responder) both authenticate through the Claude Code GitHub App, which is not installed on this repository, so every run failed at token exchange and produced nothing but a red tick in the Actions tab. Neither was a branch-protection required check, so nothing is blocked by their absence and no other workflow depended on them. To reinstate: restore the two files from git history and install the [Claude Code GitHub App](https://github.com/apps/claude) on the repository. See [`docs/ci.md`](ci.md).

## 0.17.1

*Released 2026-08-10. Tag `v0.17.1`.*

### Fixed

- **DOCX export no longer lets an exported document trigger a network request from your machine** ([#57](https://github.com/qodeca/erfana/issues/57)) – `@turbodocx/html-to-docx`, the library Erfana uses to build the `.docx` file, fetches any `http(s)` image source it finds during conversion. A document containing `<img src="http://internal-host/...">` — pasted content or an imported file — turned into a server-side request from the main process (SSRF) the moment you clicked **Export to Word**. Erfana now parses the HTML with a real parser (parse5), not a tag regex a crafted attribute could desynchronize, and removes every `<img>`/`<source>` whose `src` or `srcset` names an `http`, `https`, `file`, `ftp`, or protocol-relative address before the library ever sees it; empty, `data:`, and relative sources — including the PNGs Mermaid diagrams already export as — are left untouched, and a toast reports how many images were removed. Conversion itself also now runs in a separate, killable process rather than in-thread, so a malformed image that used to be able to hang the export can no longer freeze the app or exhaust main-process memory. See [`docs/security.md`](security.md#document-export-security) and [`docs/editor/export.md`](editor/export.md#docx-export).
- **Document import now rejects oversized files outright instead of partway through parsing** ([#57](https://github.com/qodeca/erfana/issues/57)) – files above 250 MB are now rejected before any converter runs, closing a gap where a very large PDF or Office file could tie up memory mid-parse. This is a blocking, non-configurable security limit, separate from the existing 50 MB non-blocking size *warning*. See [`docs/security.md`](security.md#document-import-security).
- **The build-time guard that keeps the project's files out of the shipped app now covers two more ways they could slip in** ([#55](https://github.com/qodeca/erfana/issues/55)) – the [#43](https://github.com/qodeca/erfana/issues/43) fix above checks only the main application folder. Two neighbouring copy mechanisms could still place content *beside* or *above* it — for example a stray `from: '.'` or a build-command override that copies the whole repository one directory over — and nothing checked those spots. The build now inspects them too, refusing to sign an app that carries repository or secret-looking files there, and it reads the effective build configuration (including per-platform command-line overrides such as the Windows build uses) rather than only the file on disk, so the same slip cannot sneak through on one platform. A matching check runs on every push, before a build is even attempted. One part of the check — the exhaustive list of expected files sitting beside the app — is enforced strictly on macOS but only warns on Windows for now, until a real Windows build has been measured to confirm the list; the leak-detection itself is strict on both. No change to what the app does or ships; this only tightens the build-time safety net. See [`docs/build/fuses.md`](build/fuses.md#extra-content-destinations--extrafiles--extraresources-issue-55).
- **The installed app no longer carries a copy of the project's own source tree** ([#43](https://github.com/qodeca/erfana/issues/43)) – every file in the repository – documentation, tests, specs, build configuration, and any folders that only ever existed on the machine doing the build – was being copied into the shipped application, uncompressed and readable by anyone who opened the bundle. The packaging configuration listed only what to *leave out*, and the packager reads a list of nothing-but-exclusions as "include everything", so the exclusions were being applied to a sweep of the whole project rather than to a chosen set. It now lists what to include: the built application code and its manifest, nothing else. Measured on a local macOS build, the app bundle drops from 612 MB to 581 MB and the application directory inside it from 350 MB to 319 MB, with 23 top-level items reduced to 3. A stray `.env` or `.npmrc` is now also stripped from anywhere in the tree, including inside bundled dependencies, where the previous rules did not reach. Two guards keep it that way: the wiring and allowlist shape are checked in the required test suite on every push, and the build itself refuses to sign an app whose contents do not match the list. The published `v0.16.3` artifact was audited to bound what earlier releases actually shipped — tracked development files only, **no credentials and no machine-local content**, because releases build from a clean checkout; see [`SECURITY.md`](../SECURITY.md#packaging-scope-of-releases-before-the-43-fix-audited). See [`docs/build/electron-builder.md`](build/electron-builder.md#files-allowlist).
- **The context meter no longer freezes the app after a long Claude Code session compacts** ([#47](https://github.com/qodeca/erfana/issues/47)) – once a Claude Code session grew large enough to auto-compact, the terminal's context meter could stall the whole app in bursts – the editor, the project tree and everything else briefly stopped responding, roughly once a second, for as long as the session stayed compacted. To find your latest usage the meter reads the tail of Claude Code's transcript file; when a compaction pushes that entry out of the last 256 KB, the meter used to fall back to reading and parsing the *entire* transcript – up to ~18.8 MB – and it did so on every refresh, on the thread that keeps the app responsive. That fallback read is now capped at 2 MB and remembered per file version, so it runs at most once until the transcript actually changes instead of on every refresh; the meter keeps showing your last known usage rather than blanking, and it can no longer block the interface regardless of transcript size. See [`docs/designs/context-meter/47-context-meter-freeze.md`](designs/context-meter/47-context-meter-freeze.md).

## 0.17.0

*Released 2026-08-08. Tag `v0.17.0`.*

### Added

- **macOS Screen Recording permission – grant-and-relaunch flow** – when a screenshot capture is denied by macOS, Erfana now shows `ScreenPermissionDialog` instead of a dead-end error toast. It offers *Open settings* (jumps straight to the Screen Recording privacy pane) and *Relaunch* (macOS applies a fresh grant only to a newly-launched process, so restarting is genuinely required). The capture is always attempted first and is never gated by a permission pre-check, so a stale TCC record cannot block a user who does have access. Backed by two sender-gated `system:*` IPC channels. Other platforms keep the toast fallback. See [`docs/terminal/README.md`](terminal/README.md).

### Changed

- **The camera preview is no longer mirrored, and mirroring is now your choice per camera** (#42) – the webcam preview used to be flipped horizontally for every camera, so anything with text in it read backwards and the preview never matched the photo you got. **Your preview will look different after this update**: it now shows the camera's true image. If you prefer the selfie-style mirrored view, tick **Mirror preview (saved photo is never mirrored)** below the preview; the setting is remembered separately for each camera and survives restarts. The saved photo has never been mirrored and still isn't, whichever way the checkbox is set. There is deliberately no automatic front-camera detection – macOS does not tell apps which way a camera faces, so guessing would get it wrong for some people every time.
- **The camera preview now shows the whole photo you are about to take** (#42) – the preview was cropped to a 4:3 window, so parts of the picture that were still captured were hidden while you framed the shot. It is now a 16:9 box that fits the entire frame. Black bars may appear at the sides or top when the camera's own shape differs – an intentional trade for showing everything.

### Fixed

- **A camera plugged in while Erfana is running now shows up reliably** ([#52](https://github.com/qodeca/erfana/pull/52)) – Erfana waits 300 ms after the system reports a device change before rescanning, so that plugging things in quickly does not cause a storm of activity. That pending rescan could be thrown away: if the screen updated during the wait – opening the capture dialog, starting a preview, switching cameras – the scan was cancelled and never rescheduled. The camera then stayed missing from the list, with no error and nothing in the logs, until the dialog was reopened or **Refresh** was clicked, which made it look intermittent. The device-change listener is now registered once for the life of the terminal panel rather than being rebuilt on every render, so it can no longer cancel its own pending rescan. Reported against a Lumens USB document camera on macOS.
- **Pressing Enter on a dialog's Cancel button no longer takes a photo** (#42) – in the camera dialog Enter was captured by the dialog itself and always fired the shutter, even when Cancel had keyboard focus. Enter now does what the focused control says; Capture still fires on Enter or Space while the Capture button is focused, and keyboard focus lands on Capture as soon as the camera is ready.
- **Dialogs are easier to use with a keyboard and a screen reader** (#42) – Tab now cycles inside the camera, document-import and transcription dialogs instead of walking off into the page behind them, and focus is returned to a usable control when the one you were on becomes unavailable (a button greying out no longer strands you). Camera errors and the "Starting camera…" state are announced to screen readers. The same change closed a hard keyboard trap: pressing **Cmd+Q** during a transcription put the quit confirmation on top of the still-open transcription dialog, and the dialog underneath read "focus is in the dialog above me" as "focus escaped to the page", swallowed every Tab and dragged focus back down to its own first control – so neither **Quit** nor **Cancel** could be reached by keyboard at all. Dialogs now agree on which one of them is in front (highest `zIndex` wins; registration order only breaks a tie) and only that one acts on the keystroke.
- **Confirm buttons in dialogs are now legible** (#42) – the label on the violet primary button (Capture, and every other confirm/submit button in a dialog) was too pale against its own background to meet the WCAG AA contrast minimum; it is now dark, taking the contrast from 2.2:1 to 8.4:1. Checkboxes, scrollbars and other controls drawn by the OS now also follow Erfana's dark theme instead of rendering light.
- **Search bar no longer applies stale results after closing** – a pending debounced search survived unmount and wrote into the global search store, so results from a closed find bar could land on whatever was shown next. The debounce helper now exposes `cancel()`, which the search bar calls on unmount. Also removes an intermittent CI test failure.
- **The Claude Code context meter now scales correctly for Opus 5, Sonnet 5 and Fable 5** ([#41](https://github.com/qodeca/erfana/issues/41)) – the terminal status bar showed a 200k context window for models that actually run 1M, so the used percentage climbed about five times too fast and the bar turned red while most of the window was still free. Three separate pieces of code each read the model name with their own pattern, and all three assumed a name shaped like `claude-opus-4-8`; current names drop the last number (`claude-opus-5`), and each one then broke differently: the window detector mis-sized a 1M model to 200k, the name renderer showed the raw identifier instead of "Opus 5", and the `/model` parser matched the `[1m]` marker, stripped it, and then rejected what was left – silently discarding the model you had just selected. They now share a single parser and one capability table, verified 2026-08-07 against Anthropic's published model and Claude Code documentation, so the label and the window can no longer disagree. The table also corrects two entries in the other direction: at the Claude Code layer **Opus 4.6 and Sonnet 4.6 are 200k**, not 1M. Those are the metered defaults rather than ceilings – Opus 4.6 reaches 1M where your plan includes extended context (automatic on Max, Team and Enterprise) and Sonnet 4.6 reaches it with usage credits, which no plan includes by default, Max included – so Erfana shows 200k for both whatever you are entitled to, and re-scales the meter once your real usage crosses 200k. Because the real window also depends on your plan and your provider (Bedrock, Google Cloud and Foundry cap Opus at 200k), a 1M badge resting on the table alone is now marked `(inferred)` in the hover tooltip, announced as such to screen readers, and re-checked on every update instead of sticking for the session. Signals are applied first-match rather than blended: real usage above 200k always wins, then an explicit `/model` selection (which can force either 1M or 200k), then the table, then a `[1m]` model in your `~/.claude/settings.json`. See [the design note](./designs/context-meter/41-model-capability-registry.md).

### Internal

- **The two hand-rolled dialog focus traps were replaced by one in `BaseDialog`** (#42) – `DocumentImportDialog` and `TranscriptionDialog` each carried their own local `handleFocusTrap`. Both were deleted in favour of BaseDialog's opt-in `trapFocus` prop, so Tab cycling, recovery of focus that has already escaped, and the `focusout` rescue for a control that becomes disabled now have exactly one implementation. New dialogs pass the prop rather than writing their own.
- **Guards against the capability table going stale or drifting from the docs** ([#41](https://github.com/qodeca/erfana/issues/41)) – the table carries a `CAPABILITIES_VERIFIED_ON` stamp with a unit test that fails once it is more than 180 days old, and a hand-derived oracle table plus document-parity and key-set guards keep the design note, the shipped table and the tests from disagreeing silently. The spawn-environment rule that forced 200k for a capped deployment was withdrawn in the same change: three of its four signals were unreachable because `TerminalService` strips `CLAUDE_CODE_*` from spawned terminals, the surviving one was a routing fact rather than a capacity fact, and the rule outranked explicit user configuration. A narrowed, settings-based replacement is tracked as [#48](https://github.com/qodeca/erfana/issues/48).

## 0.16.3

*First public open-source release of Erfana. Tag [`v0.16.3`](https://github.com/qodeca/erfana/releases/tag/v0.16.3). (v0.16.1 and v0.16.2 were tagged but never published — Windows code-signing failures: first an Azure cert secret mismatch, then a legacy-encrypted (RC2/3DES) signing PFX that the CI/Node OpenSSL 3.x toolchain rejects. Resolved by re-exporting the PFX with AES-256 (PBES2). See [`docs/release-incidents/`](release-incidents/index.md).)*

### Changed

- **Erfana is now open source under `GPL-3.0-only`** *(2026-06-16)* – the project was relicensed from its prior proprietary ("All rights reserved") terms and published publicly at [github.com/qodeca/erfana](https://github.com/qodeca/erfana). The relicensing act of record is in [`COPYRIGHT`](../COPYRIGHT). Per-file licensing follows the [REUSE](https://reuse.software) specification (SPDX headers on every source file, `REUSE.toml`, `LICENSES/`); bundled third-party notices are in [`THIRD-PARTY-LICENSES.md`](../THIRD-PARTY-LICENSES.md). Added community-health files (`CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `CLA.md`, `TRADEMARKS.md`) and a secret-scan + license-compliance CI gate. The "Erfana"/"Qodeca" names and logos remain Qodeca trademarks — forks must rebrand. Contributions require the project CLA, which preserves Qodeca's dual-licensing option. `package.json` keeps `"private": true` as a desktop-app publish guard (not a license statement).

## 0.16.0 — never released

> **Accuracy correction (2026-08-07).** This section previously read
> "*Released 2026-06-14. Tag `v0.16.0`.*" That is wrong and is corrected rather than
> removed, because the changes below are real and shipped. **No `v0.16.0` tag was ever
> created** (verified against `git tag -l` and `gh release list`: the repository holds only
> `v0.16.1`, `v0.16.2` and `v0.16.3`, of which just `v0.16.3` is published — `v0.16.1` and
> `v0.16.2` are drafts burned by Windows signing failures). 2026-06-14 was the date the
> release was prepared, not a publish date. Everything listed below first reached users in
> **v0.16.3**. The heading is kept at `0.16.0` so the version's own entry stays findable.

### Added

- **Claude Code context status bar now works on Windows** (#217) – the per-terminal status bar (friendly model name, 200k/1M context-window badge, used-percentage meter) that shipped for macOS is now available on Windows. A native `WinClaudeProcessDetector` walks the PTY child-process tree, a shared `AbstractClaudeProcessDetector` base unifies the macOS and Windows detectors, and `encodeCwd` is platform-branched for Windows transcript paths. Context usage now also resets correctly after a `/compact` and tracks mid-session model switches.
- **New home-view background** – the central welcome screen now shows a branded background image, with the controls (Import button, Recent Projects) grouped in a dimmed bottom-right panel and the live app version in the heading. The image is scoped to the welcome view only, never the shared panel background.

### Fixed

- **Preview "Modify"/"Ask" now act on the text you selected, not the frontmatter** – in a file with YAML frontmatter, selecting body text in Preview and choosing Modify or Ask previously sent the document's first frontmatter line instead of your selection. Body element line numbers were tracked relative to the frontmatter-stripped content while the source was read with full-file line numbers; they are now offset to real file lines. This also corrects a latent editor↔preview scroll-sync drift by the frontmatter height.
- **Claude status bar cross-platform hardening** – the Windows detector uses the `win32` path namespace so its tests pass on Linux CI, and transcript parsing is bounded by a parse-attempt cap tied to the locator's candidate limit.
- **No spurious error on quit** – a benign `chokidar` timer race during shutdown is now guarded instead of surfacing as an error.

### Internal

- Claude status-bar documentation synced with the merged #217 work; the home-view background and `.home-bg` scoping rule are documented; the macOS welcome visual-regression baseline was regenerated for the new home view.

## 0.15.1

*Released 2026-06-10. Tag `v0.15.1`.*

### Fixed

- **Project Tree git-status badges update automatically after editing a file** (#241) – previously the `M` indicator only appeared after pressing `Cmd/Ctrl+Alt+R` because `DirectoryWatcherService` listened only to create / delete / rename events, never to chokidar `change`. Monaco autosaves (in-place `fs.writeFile`, same inode) emit `change`, which was silently dropped. The watcher now broadcasts `change` events through the existing throttle / coalesce / IPC pipeline; `.git/` internals are filtered so `GitWatcherService` stays the sole publisher for git-state changes. End-to-end latency is roughly 2.5–3 s on macOS (2 s autosave debounce + ~750 ms pipeline). A 250 ms debounce added to `useDirectoryWatcher` absorbs multi-file write storms (`prettier --write`, snapshot updates, AI multi-file edits) into one tree re-list.
- **Parent-folder git-status dot now shows on Windows** (#237) – a folder's colored git-status indicator in the project tree was missing on Windows because the parent-path lookup only recognised the POSIX `/` separator; it now also recognises the Windows `\` separator, with no change to macOS/Linux behaviour.

## 0.15.0

*Released 2026-06-09. Tag `v0.15.0`.*

### Multi-instance reliability

- **Project locks are now tamper-resistant and self-healing** – when the same project is open in more than one Erfana window, the lock file that coordinates them is signed (HMAC) so a stale or forged lock from another process on the same machine can no longer hijack a project. Each live instance now refreshes a heartbeat, so a crashed or force-quit window's lock is reclaimed automatically once it goes quiet (after 30s) instead of leaving the project blocked. Locks also survive sleep/wake correctly – every held lock is refreshed when the machine resumes, preventing another instance from stealing it after a long sleep. Several edge cases were hardened along the way: symlinked lock directories and lock paths are refused (junction-redirect / CVE-2025-68146 class), interrupted lock writes leave no orphaned temp files behind, and the Windows process-liveness check now fails closed on unknown errors rather than assuming a process is dead.

### Fixed

- **Text is selectable again across the app** (#211) – you can now copy error messages, file paths, status data, dialog text, toast messages, settings descriptions, and chat content, and the markdown-preview prompt-template context menu (Explain / Modify / Ask / Visualize) works again. A dockview panel-chrome style had been disabling selection on nested content; the per-surface rule is now captured in the [Text selection policy](./ui-style-guide.md#text-selection-policy) so future components stay selectable by default where it matters.

### Internal

- **Text-selection policy lives in one file** (#228) – the `user-select: text` override previously repeated across 15 component CSS files (a follow-up to #211). It is now declared once in `src/renderer/src/styles/utilities.css` for 20 selectors, and the cross-cutting audit test (`src/renderer/src/styles/userSelect.audit.test.ts`) reads from the central file. Two CSS-module surfaces (`.metadataItem`, `.errorMessage` in `ImageViewerPanel.module.css`) keep their declarations in-place because build-time class-name hashing prevents the central selector from matching them at runtime; this is documented in [Text selection policy](./ui-style-guide.md#text-selection-policy).
- **E2E terminal-driven tests no longer race the user's `.zshrc`** — `TerminalService`'s POSIX bootstrap pattern now honors `ERFANA_E2E_FAST_SHELL=1` and execs into `/bin/sh -i` instead of `exec -l "$SHELL" -i` when set. Removes the dependency on individual contributors' shell-init speed (a heavy `.zshrc` sourcing >1500 ms used to leave `e2e/directory-watcher.e2e.ts` consistently timing out on some dev machines while passing on CI). `e2e/directory-watcher.e2e.ts` opts in; production behaviour and other tests are unchanged. See [docs/known-issues.md § E2E terminal-driven tests sensitive to user's shell init speed](./known-issues.md#e2e-terminal-driven-tests-sensitive-to-users-shell-init-speed).

## 0.14.0

*Released 2026-06-06. Tag `v0.14.0`.*

### Terminal font

- **The terminal now looks the same on every platform** — Erfana bundles the Cascadia Mono font and uses it in the terminal. Previously the terminal asked for Apple's SF Mono, which only exists on macOS; on Windows it fell back to the dated Courier New. Cascadia Mono (a clean, SF Mono–like programming font) now ships inside the app, so the Windows terminal matches the polished Mac look and renders identically across machines. The font is loaded before the terminal opens so text stays crisply aligned from the first frame.

### Window title

- **The window title now shows the open project and the app version** — with no project open the title reads `ERFANA v{version}`; with a project open it reads `{Project Name} | ERFANA v{version}`, on both Windows and macOS. Previously the title was static and the version never actually showed (the renderer's document title silently overrode the one the app set). The title is now driven from the renderer so it updates as you open and close projects.

### Fixed

- **Project panel header shows the folder name on Windows** — the sidebar header showed the full path (e.g. `C:\Users\…\erfana`) on Windows because the name was derived with a POSIX-only path split. It now shows just the folder name (e.g. `erfana`), matching macOS.
- **More reliable `git status` on Windows** — the project tree no longer reports phantom "modified" files caused by CRLF line-ending handling differences between `isomorphic-git` and the user's `git config core.autocrlf` setting. The git-status worker now prefers the native `git` binary on Windows (and falls back to `isomorphic-git` only when `git` is not on PATH) and detects when a folder becomes or stops being a git repository.
- **Accurate Claude Code context bar on launch** (#225) — a freshly launched `claude` session could briefly display the context percentage of a *previous* session that ran in the same terminal directory. Transcript selection is now floored by the running `claude` process's start time, so a fresh session hides the bar until it writes its own first turn instead of mis-reporting the prior session; `claude --continue` still resolves correctly because resume bumps the reused transcript's mtime above the floor.

## 0.13.0

*Released 2026-06-05. Tag `v0.13.0`.*

### Terminal Claude Code context status bar (macOS)

- **See your Claude Code context usage right in the terminal** (#216) — when you run Claude Code (`claude`) in a terminal panel, a thin status bar appears at the bottom of that panel showing the model (e.g. "Opus 4.8"), a badge for the context-window size (200k or 1M), and how much of the window you've used as a percentage. A progress bar shifts from green to orange to red as you fill the window, so you can see at a glance how much room is left. Hover the bar to see exact token counts (e.g. "84k / 200k"). The bar is display-only and shows only while Claude Code is actively running in that panel; it disappears when Claude exits. Erfana reads this purely from Claude Code's own session files and **never changes your Claude Code configuration**. If anything can't be read, the bar quietly hides rather than showing stale or wrong numbers. **macOS only in this version** — Windows support is planned as a follow-up.

### Fixed

- **Reliable native build on hardened Windows 11** — a fresh `npm ci` now rebuilds the `node-pty` terminal backend successfully on Windows 11 machines with the hardened `NoDefaultCurrentDirectoryInExePath` setting, fixing an install failure that blocked building Erfana from a clean checkout on those systems. See [docs/build/windows.md](./build/windows.md#node-pty-build-failures-on-windows-11).

### Windows enablement (Phase 6)

- **Filenames are no longer written to log files** (#167) — when a file or folder name is rejected as invalid, the on-screen message still shows the name you typed, but Erfana's local log files now record `[redacted-filename]` instead, keeping anything sensitive you might paste into a filename field out of the logs.
- **Internal** — renderer platform detection now routes through a single `window.api.utils.getPlatform()` bridge (retiring scattered `navigator.platform` / `process.platform` checks), the OneDrive and antivirus file-watching contention case is documented in [known issues](./known-issues.md#windows-specific-issues), and an advisory `windows-latest` CI job (typecheck + main-process tests) was added. The camera and project-lock services were verified working on Windows with no code change. See [docs/windows/implementation-plan.md](./windows/implementation-plan.md).

## 0.12.0

*Released 2026-06-04. Tag `v0.12.0`.*

### Windows screenshot capture

- **Terminal screenshot capture now works on Windows** (#164, PR #208) — the terminal screenshot button previously worked only on macOS (native `screencapture`). Windows now captures through Electron's `desktopCapturer`: full-screen and per-window capture use an in-app window picker with live thumbnails, and area capture uses a frameless transparent overlay you drag to select a region (with a keyboard-driven selection mode for accessibility). The captured image path is pasted into the terminal exactly as on macOS, and macOS behaviour is unchanged. This completes Windows enablement Phase 3. (Corrected 2026-08-07: the original entry said "Windows and Linux". `ScreenshotService` routes `darwin` to the native capturer and `win32` to `desktopCapturer`; every other platform gets `UnsupportedCapturer`, and Linux distribution had already been dropped in v0.11.x.)

### Fixes

- **Text selection restored in the markdown preview** — selecting text in the rendered preview pane had stopped inheriting the editor's selection styling; normal click-drag text selection works again in the preview.
- **Large projects no longer risk file-descriptor exhaustion** — pinned the file watcher's `chokidar` dependency to exact v3 (3.6.0). chokidar v4 opens one file descriptor per watched file, which could exhaust the OS limit on large folders (>~10k files) and crash PDF/DOCX export at sandbox init. v3 uses FSEvents (near-zero descriptors per file). Added CI guards to prevent an accidental v4 bump.

### Internal

- **CI on Node 24** — GitHub Actions runners and the project toolchain moved to Node 24.
- **Test-infrastructure hardening** — Playwright, vitest, and ESLint configuration tightened; Windows visual-regression baselines added for the five core UI scenes; POSIX-only fuse-contract tests skip on Windows hosts; the deprecated vitest `basic` reporter replaced with `dot` in `test:ci`; the e2e re-enable strategy documented in the workflow header.

## 0.11.2

*Released 2026-06-01. Tag `v0.11.2`.*

*v0.11.1 (tag `v0.11.1`, published the same day) already carried the clipboard fix (#203) and the slimmer distribution listed below; it has no section of its own and is folded into this entry. Its release notes are in [release-notes/v0.11.1.md](./release-notes/v0.11.1.md).*

### Changes

- **Single build per platform** — macOS now ships only an Apple Silicon (arm64) `.dmg` and Windows only the NSIS installer (`setup.exe`). The Intel (x64) macOS build, the macOS `.zip`, and the Windows portable `.exe` were dropped — auto-update is disabled, so the `.zip` and portable variants served no purpose. **Intel Macs are no longer supported.**
- **Smaller download** — the installed macOS app is roughly 40% smaller (about 1.0 GB → 610 MB) after pruning bundled dependencies and foreign-architecture binaries. No features were removed.
- **Linux builds discontinued** (#206) — Erfana no longer ships Linux packages (AppImage / deb / rpm); releases now target macOS and Windows only. Linux remains usable for local development (`npm run dev`).

### Security

- **Patched axios and fast-uri** — updated `axios` to 1.16.1 (GHSA-pjwm-pj3p-43mv, GHSA-898c-q2cr-xwhg, GHSA-654m-c8p4-x5fp, GHSA-35jp-ww65-95wh: proxy bypass, prototype-pollution DoS / header injection, MITM) and `fast-uri` to 3.1.2 (GHSA-q3j6-qgpj-74h6, GHSA-v39h-62p7-jpjc: path traversal, host confusion). Both are transitive dependencies (document import/export, settings storage); production `npm audit` is now clean.

### Fixes

- **Copy and paste work again in the editor** (#203) — Electron's security sandbox blocked the browser clipboard, so Cmd/Ctrl+C/X/V in the Monaco editor failed silently with a `NotAllowedError`. All clipboard access now goes through a single central service backed by the app's own (main-process) clipboard, so copy, cut, and paste work reliably in the editor, terminal, dialog text fields, the markdown preview, and the file-picker "copy path" action — without weakening the sandbox.

### Internal

- **Central text-clipboard service** (#203) — Every in-scope text surface now routes clipboard read/write through one renderer service (`textClipboard`) over a new async, Zod-validated IPC bridge (`clipboard:readText` / `clipboard:writeText`, `api.clipboard`) to Electron's main-process `clipboard` module. The service is the single transport-error chokepoint (retry-once + debounced, screen-reader-announced error toast); the main handler validates the sender frame and bounds writes to 5 MB. Monaco's keybinding/context-menu overrides extracted to the pure `monacoClipboardCommands.ts`; the per-surface dupes in PromptDialog/FileSystemDialog/ChatBubble were removed (`useTextareaClipboard` rebuilt). Over-limit textarea paste now truncates-and-inserts instead of silently rejecting. The terminal SIGINT-vs-copy decision table (`terminalClipboard.logic.ts`, #28/#122) is unchanged. Project-tree file clipboard (`useClipboardStore`) is out of scope and untouched.
- **Package-size reduction** (#206) — Moved renderer-only libraries (Monaco, Mermaid, xterm, dockview, dnd-kit, markdown plugins) to `devDependencies` so Vite still bundles them but electron-builder no longer copies their raw sources into the packaged app; removed unused runtime dependencies; and pruned foreign-architecture binaries (ffprobe-static, node-pty prebuilds) plus Windows `.pdb` debug files in the `afterPack` hook. ASAR stays disabled (isomorphic-git's transitive `require()` tree). The macOS `Resources/app` payload dropped ~56% (791 MB → 347 MB).
- **CI build workflows aligned with the slim artifact set** — `build_mac.yml` no longer passes `--x64` or uploads `.zip`; `build_win.yml` no longer verifies or uploads the portable `.exe`. Each platform leg now produces and uploads exactly one binary.

## 0.10.1

*Released 2026-05-31. Tag `v0.10.1`.*

### Fixes

- **Restored dragging the editor/terminal divider to resize the panels** — the terminal-maximize feature shipped in v0.10.0 inadvertently broke the sash between the editor and terminal: the divider still highlighted on hover but could not be dragged. Resizing now works again. Added an end-to-end regression test that performs a real sash drag so this can't silently break again.

## 0.10.0

*Released 2026-05-31. Tag `v0.10.0`.*

### Terminal maximize

- **Expand the terminal over the editor** — a new toggle maximizes the terminal panel to cover the editor/tabs area, leaving only the project panel and terminal visible (hide the project panel with Cmd/Ctrl+B for a full-screen terminal). Trigger with **Cmd/Ctrl+Shift+M** or the maximize/restore button in the terminal header. Opening any file automatically restores the editor; maximizing moves focus to the terminal and announces the change to screen readers. Built for heavy terminal work on small screens. Not persisted — every launch and project switch starts collapsed.

### In-app AI prompts apply directly to the document

- **Modify, Visualize, and the diagram prompts now edit your file instead of printing to the terminal** (#202) — the in-app AI prompts previously printed their result into the terminal non-deterministically, forcing manual copy-paste. They now reliably apply the change in place: Modify replaces the selection with the edited version, Visualize inserts the new Mermaid diagram immediately after the selection, and the diagram prompts (Diagram Chat, Bug Report, Change Direction) edit the diagram block directly. Read-only prompts (Explain, Ask) are unchanged.

### Fixes

- **Video transcription works in installed builds** (#199) — packaged builds shipped a single-architecture ffmpeg that failed with ENOENT on video import; ffmpeg is now bundled per-architecture with an integrity-pinned binary, so video audio extraction works on both Intel and Apple Silicon.
- **Quieter, more accurate logging** (#199) — broken markdown links are no longer recorded as errors (~186 false error lines removed per session), and test runs no longer write to the real application log.

## 0.9.6

*Released 2026-05-22. Tag `v0.9.6`.*

### Critical fix – terminal restored on macOS

- **Terminal works again in macOS builds** (`ea3eaf1`) — v0.9.5 shipped with node-pty's `spawn-helper` binary at mode `0644` because `electron-builder` preserves npm-tarball permissions of prebuilt binaries and `npmRebuild: false` skipped the source rebuild that would have produced an executable copy. `pty.fork()` then called `posix_spawnp` against the un-executable helper, returning `EACCES`, so every terminal-spawn in the v0.9.5 macOS DMG failed with `Error: posix_spawnp failed.`. The `afterPack` hook in `scripts/fuses.js` now `chmod 0755`'s every spawn-helper under `node-pty/prebuilds/*/` before code-signing, so the signed bundle carries the executable bit. `requireMatch: true` on the platform-host match fails the build if zero helpers are found, blocking ship of a broken DMG. Dev builds were unaffected because `electron-vite` rebuilds node-pty via `node-gyp` and writes `spawn-helper` at `0755`. Nine new tests in `scripts/fuses.test.mjs` cover happy/idempotent/multi-arch/missing/empty/symlink/EROFS cases. **Anyone on v0.9.5 macOS must upgrade to use the terminal.**

### Internal tooling – `releasing-erfana` skill cleanup

Internal-only refactor of `.claude/skills/releasing-erfana/`. No user-visible changes.

- **Mechanical fixes** — `allowed-tools` corrected (`Agent`→`Task`, `TaskCreate/Update/List`→`TodoWrite`); 3 `Agent(...)` pseudocode call sites replaced with `Task(...)`; frontmatter completed with `capabilities`, `model: opus`, `user-invocable`. Skill is now properly gateable and discoverable.
- **Structure** — `SKILL.md` reduced from 524 to ≤500 lines (Rule #16 BLOCKING resolved); Examples + Anti-patterns + Phase 1.5 git-signing pre-flight extracted to `guides/`. Constants table added as single source of truth for asset count / polling cadence / stuck-leg threshold.
- **Logic hardening** — Phase 3 unknown-signature gate now requires ≥8 words AND `grep -Fc=1` (single-word-bypass closed). Phase 3 polling gains per-leg stuck-leg early warning at 45 min (catches macOS notarize hangs that would otherwise burn the full 88-min ceiling). Phase 4.5 `sha256sums-digest` fetch gains expiry fallback with operator-ack for late audits.
- **Architectural exception** — `release-failure-analyzer` is intentionally project-local; managing-skills Rule #2 exception now formally documented with cookbook-format-contract rationale.
- **Runtime fix** — Phase 5.1 minisign re-verify referenced a nonexistent `$WORK/release.pub`; corrected to `$WORK/release-primary.pub` matching Phase 4.3.

Out of scope (deferred): `release-pretag-runner` agent; CI guard for cookbook-format invariants.

### Project ops

Three operational/metadata shifts on 2026-04-25 with no runtime impact:

- **License switched MIT → proprietary** (`34fd829`) — `LICENSE` now reads "All rights reserved" with Polish governing-law clause; `package.json` set to `license: UNLICENSED` + `private: true`; copyright holder is **Qodeca sp. z o.o.**, not the individual developer. Erfana is a closed-source freemium product; references to MIT in code or docs were corrected. The earlier `d259442` (added MIT `LICENSE`) was reverted by this commit.
- **Workflow display names → Title Case** (`9848451`, preceded by `2bc4ab2`) — Author-controlled GitHub Actions workflows now use Title Case for the `name:` field (e.g. `Quality Checks`, `Build Linux (Reusable)`, `Whisper Binaries (Canary)`). Project-specific override of the global Sentence-case style rule for `name:` fields only; filenames and `workflow_call` references untouched. Documented in `CLAUDE.md` § Continuous integration.
- **E2E Tests workflow disabled** (`997ba65`) — `gh workflow disable "E2E Tests"`. Playwright + Electron tests are unreliable on `macos-latest` hosted runners; the visual suite hangs at `waitForLoadState('domcontentloaded')`. E2E was already excluded from branch-protection required checks, so disabling does not block any merges or releases. Local-only path remains: `npm run test:e2e` / `npm run test:e2e:visual`. Re-enable with `gh workflow enable "E2E Tests"`. Full root-cause analysis in `docs/ci.md` § Visual regression on CI.

### Dependencies

- **`tar` 7.4.0 → 7.5.11** (#170, commit `b0fd9ad`) — Direct prod dep on the Phase 4 trust chain (Whisper macOS tarball extraction in `src/main/utils/tarArchive.ts`). The previous `7.4.0` was npm-marked deprecated with the explicit note "widely publicized security vulnerabilities, fixed in the current version". 7.5.x adds defense-in-depth (sanitize absolute linkpaths, hardlink-ahead-of-target prevention) — additive to the existing reject-symlinks/hardlinks `filter` callback, no API breakage. Upstream license field migrated ISC → BlueOak-1.0.0. Lockfile dedup removed 5 duplicated transitive entries under `node_modules/app-builder-lib/node_modules/{tar,chownr,minipass,minizlib,yallist}`. Pre-existing `WhisperModelManager` chmod-on-win32 test that failed on the original PR run was unrelated and already fixed on develop by `faaee61`; rebase pulled it in. Closes the `tar` rows in #169's Dependabot triage.

### CI

- **`claude-code-review.yml` allows Dependabot** (#192, commit `2c44ff8`) — Added `allowed_bots: 'dependabot'` to the action input. Without it the review job aborted with `Workflow initiated by non-human actor: dependabot` on every Dependabot PR (seen on #170). Scoped to `dependabot` only — the action's [security docs](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md) warn against `'*'` because external Apps could invoke the action with attacker-controlled prompts. Effect takes hold on the next Dependabot PR after merge (GitHub uses base-branch workflow definitions for `pull_request` events).

## 0.9.5

*Released 2026-04-25. Tag `v0.9.5`.*

> *Note added 2026-06-03: Linux distribution references in this entry are historical. The Linux build target was dropped in v0.11.2 (#206). The signed pipeline + signing infrastructure described below remain accurate for macOS + Windows.*

### Multi-platform signed release pipeline (#174)

Single GitHub Actions workflow (`.github/workflows/release.yml`) now produces signed, notarized artifacts for macOS, Windows, and Linux on a single tag push. Replaces the prior tag-only flow used through v0.9.4.

- **Pipeline shape** — `prepare → {build_linux, build_mac, build_win} → finalize → cleanup`. `prepare` asserts a green `checks.yml` run for the tagged commit (lockfile-drift guard). Matrix legs run in parallel on native runners. `finalize` collects sha256s, signs them with minisign, uploads draft assets. `cleanup` deletes the draft if any leg failed (no orphaned half-releases).
- **macOS signing** — Developer ID + notarization via `notarytool submit --wait`, stapled DMG + ZIP. ZIPs are notarized but `xcrun stapler validate` is skipped on them (unsupported by `stapler`). DMG verification uses `spctl -t open` (not `-t install`); standalone `spctl verify` dropped for DMGs in favour of `stapler` + `codesign`.
- **Windows signing** — Azure Trusted Signing via **certificate auth** (X.509 against an app registration). electron-builder 26 doesn't yet support OIDC for Trusted Signing. `signingHashAlgorithms` + `rfc3161TimeStampServer` configured under `win.signtoolOptions`. Signing endpoint trimmed + structural env diagnostics before `electron-builder` invocation.
- **Linux** — AppImage / DEB / RPM ship unsigned; cross-platform authenticity is covered by minisign over `SHA256SUMS`.
- **Trust chain** — `SHA256SUMS` + `SHA256SUMS.minisig` ship with every release. Dual-key minisign acceptance (primary in CI, rotation key offline). Operator verifies via `minisign -V -P <pubkey> -m SHA256SUMS -x SHA256SUMS.minisig`, then re-hashes each asset and diffs against the signed sums.
- **No GitHub Artifact Attestations** — Enterprise-only for private repos. Authenticity is fully covered by minisign + per-platform OS signing.
- **Operator skill** — `.claude/skills/releasing-erfana/` orchestrates pre-flight, tag push, CI polling, cryptographic verification, and the publish checkpoint. The `release-failure-analyzer` agent writes structured incident memos to `docs/release-incidents/` on CI failure, matched against the typed-regex troubleshooting cookbook (`.claude/skills/releasing-erfana/guides/troubleshooting.md`).

### Phase I: branch protection + protected tag ruleset

Both protections went live on `qodeca/erfana`:

- **`main` branch protection** — 6 required status checks, `enforce_admins: true`, no force pushes, no deletions. *(Accuracy correction 2026-08-07, verified via `gh api repos/qodeca/erfana/branches/main/protection`: the required set as shipped at the time was recorded here as `Lint`, `Typecheck`, `Unit tests`, `Build`, `npm audit signatures`, `Release readiness guards` with conversation resolution required. The live set is `Lint`, `Typecheck`, `Unit tests`, `Build`, `License compliance`, `Secret scan` — `npm audit signatures` and `Release readiness guards` run on every push but are **not** required — and `required_conversation_resolution` is `false`. See [`ci.md`](./ci.md).)* **No PR review requirement** (solo-developer workflow — Phase I initially shipped with `count=1`, was reduced to `count=0` during release prep, and was removed entirely on 2026-04-25 after the v0.9.5 release exposed the friction; the release skill verifies the no-PR state at Phase 0.4.5).
- **Protected release tags** (ruleset id `15540259`) — `v*.*.*` semver pattern, signed-tag enforcement, deletion blocked.
- `e2e` is intentionally excluded from required checks until the `macos-latest` hang in `waitForLoadState('domcontentloaded')` is resolved (see `docs/ci.md` § "Visual regression on CI").

### Documentation

- New `docs/build/release.md` — full operator reference (matrix, secrets + rotation calendar, minisign verification, incident response: B.1 federated-cred cleanup, B.2 cert workstation-loss DR, B.3 PFX hygiene).
- New `docs/release-incidents/` — auto-appended incident memos written by the failure analyzer.
- New ADRs under `docs/adrs/` covering the trust-chain decisions inherited from Phase 4 (whisper) and now applied to the release pipeline.

### Notable fixes absorbed from triple review

Three rounds of pre-merge review on the release pipeline produced eight batches of fixes (TIER A blocking, TIER B robustness + cookbook gate, TIER C cleanup, TIER D nits — batches 8.1 through 8.9):

- macOS notarytool JSON parser collapsed to a single-line `python -c` so log-buffer pagination doesn't break parsing.
- Windows env injection moved from YAML macros to `electron-builder --config` CLI to handle empty-string Azure secrets correctly.
- `resign.js` is a no-op on CI (CI signs in-band; resign was a local-dev artefact).
- Stapler retry loop against Apple's ticket-DB lag.
- Multiple Bash-env scoping fixes for OIDC token export paths.
- Pubkey fence markers + spctl correction in the security docs.

Supersedes the tag-only release flow used through v0.9.4. v0.9.5 is the first release cut by the new pipeline.

## 0.9.4

*Released 2026-04-23 (Windows installer; macOS + Linux builds follow on native build hosts). Tag `v0.9.4`.*

> *Note added 2026-06-03: Linux references in this entry are historical. The Linux distribution target was dropped in v0.11.2 (#206).*

### Windows-host test-flake remediation (#172, #173)

Merged 2026-04-23 (`c3cc005`). Clears 5 tests that consistently failed on Windows under Defender + NTFS + V8 GC pressure, while green on Linux/macOS CI. The pool includes one real production perf bug alongside three test-quality issues.

- **`ThrottledWorker` offset-based deque** (production code, closes #173) — Replaced `this.buffer = this.buffer.slice(droppedCount)` with an offset-based deque (`buffer: T[]` + `bufferOffset: number`). Push + eviction + chunk consumption now amortized O(1) via offset advance; periodic compaction reclaims wasted slots (floor = 1024 or ≥50 % waste). 60 k-event stress test: **31 s → 831 ms on Windows (37×)**. Nulls consumed/evicted slots before offset advance so V8 can GC payloads before the next compaction. Production side-effect: directory-watcher bursts during `npm install` / `git checkout` no longer interrupt the Electron main loop via GC sweeps.
- **`FileService.copyItem` MAX_COPY_ATTEMPTS split** — Moved the 1000-conflict boundary test from real-disk I/O (25 s on NTFS + Defender) to mocked-fs in a new `FileService.copyItem.limit.test.ts`. Runs in <200 ms cross-platform. `MAX_COPY_ATTEMPTS` now exported as the source-of-truth constant (test asserts against the import, not a hardcoded `1000` literal).
- **`directory-watcher.e2e.ts` platform-aware budget** — Per-platform timeout: 6000 ms Windows / 2000 ms POSIX. Added `test.describe.configure({ retries: 0 })` so budget regressions can't be masked by a fast retry (same discipline as `visual-regression.e2e.ts`). `test.info().attach('latency-trend', ...)` emits structured JSON for trend tracking.
- **500 ms NFR-001 signal preserved** — New `016-NFR-001: Main-process pipeline latency budget` describe block in `DirectoryWatcherService.pipeline.test.ts` asserts <200 ms virtual latency for single add + atomic-save flows via fake timers. Isolates main-process latency from chokidar + Defender + UI noise.
- **`SettingsOverlay` focus tests** — Replaced wall-clock `waitFor({ timeout: 100 })` with `vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })` + `vi.advanceTimersByTime(11)` wrapped in `act()`. Deterministic cross-platform; ~10× faster.
- **`docs/windows/known-flakes.md`** — New register for Windows-host test flakes with status legend (✅/🟡/🔴/🚫), issue links, remediation-patterns cheat-sheet (fake timers, mocked-fs splits, per-platform e2e budgets, offset-deque), and follow-up audit candidates. Seeded with the 4 fixes + 6 pool entries observed during verification.
- **`.gitattributes`** — Force LF endings on the minisign trust-chain fixtures (`manifest.fixture.json` + `.minisig`) so Windows `core.autocrlf=true` checkouts don't CRLF-corrupt the signed bytes. Makes `verifyManifest.test.ts` pass locally on Windows.

### Local Whisper transcription on macOS + Windows x64 (Phase 4, #165)

Unlock the offline whisper.cpp transcription backend on both macOS and Windows x64. Previously the macOS code path referenced a ggml-org GitHub Release filename that **never existed** (ggml-org publishes Windows zips and a macOS xcframework-for-iOS only — no macOS CLI binary at any recent version), so `Local (whisper.cpp)` had been gated to macOS-only and would 404 on first download. 0.9.4 rebuilds the feature end-to-end by self-hosting signed binaries via a dedicated CI workflow.

**Release streams**
- **App releases** — `v{semver}` tags as usual.
- **Whisper binary releases** — new `whisper-build-<label>-erfana<N>` pre-release tags on the same `qodeca/erfana` repo. Marked pre-release so electron-updater ignores them. Cadence: manual, triggered on whisper.cpp minor bumps (4–6/yr) + security-driven rebuilds.

**Trust chain**
1. **Manifest signature verification** — `manifest.json` at each whisper-build release is minisign Ed25519-signed. Dual embedded pubkeys (primary in CI, rotation offline on hardware token); client accepts either so a single-key compromise is recoverable by ship-patch without a gap. `verifyManifest` supports both legacy Ed25519 (`Ed`) and prehashed BLAKE2b-512 (`ED`) minisign variants.
2. **Artifact SHA-256 pin** — `src/main/services/whisper-assets.ts` pins the release tag + per-platform filename + SHA-256 + per-file sidecar DLL SHAs. Manifest's SHA is cross-checked against the source pin as a source-drift guard.
3. **Pre-spawn re-hash (TOCTOU close)** — `LocalWhisperService.runWhisper()` calls `WhisperModelManager.verifyInstalledBinary()` before every `spawn()`, re-hashing main + all sidecars (<50 ms). Closes the gap where local write access to `{userData}/whisper/bin/` could swap the binary between install-time verification and spawn-time execution.
4. **Monotonic downgrade protection** — `manifest.revisionIndex` enforced against both a source floor (`MIN_REVISION_INDEX`) **and** a persisted `lastSeenRevision` in `{userData}/whisper/.last-seen-revision`. Defeats manifest-replay where an attacker serves a legitimately-signed but superseded manifest.
5. **Pre-flight CPU probe** — `checkCpuSupport()` inspects `os.cpus()[0].model` against pre-SSE4.2 Intel / AMD families (Core 2, Pentium 4/D/III/M, Phenom, Athlon 64, etc.). Fast-fails on unsupported hardware before any download. Runtime SIGILL / STATUS_ILLEGAL_INSTRUCTION detection is the final safety net.
6. **Argv hardening** — `validateAudioPath()` rejects UNC paths, Windows reserved device names (CON/PRN/AUX/NUL/COM1-9/LPT1-9), NTFS alternate-data-stream colons in basenames; canonicalises via `fs.realpath` so ffmpeg/whisper run against the actual target, not a symlink / name-mangled alias.
7. **DLL sideload mitigation** — on Windows, spawn uses `cwd: dirname(binaryPath)` so `LoadLibrary` prefers pinned sidecar DLLs over PATH.
8. **Legacy cruft migration** — one-time cleanup of pre-0.9.4 `{userData}/whisper/bin/` content (broken ggml-org download path left partial artifacts on v0.8.0–v0.9.3 macOS users). Gated by schema-version sentinel.

**CI workflow** — `.github/workflows/whisper-binaries.yml` (`workflow_dispatch` only, gated on `production-signing` GitHub Environment requiring repo-admin approval before any signing secrets are attached). Inputs are regex-validated (`upstream_sha` = 40 lowercase hex, `upstream_label` = `[A-Za-z0-9._-]{1,64}`, `erfana_revision` = non-negative integer) to prevent JSON-injection via crafted inputs. Concurrency group serializes dispatches; `gh release view` pre-check rejects overwrites. macOS: universal build (arm64 + x86_64 via `lipo`), Developer ID signed, notarized (`notarytool submit --wait`), stapled. Windows: x64 MSVC build, **unsigned in 0.9.4** (Phase 5 procures a code-sign cert). Smoke-transcribes a JFK fixture on both platforms before publishing.

**Utility modules** — new `src/main/utils/` helpers with SRP boundaries:
- `zipArchive.ts` / `tarArchive.ts` — split by archive format; both reject traversal, UNC, drive-letter, symlinks, NTFS ADS colons via exported `assertSafeEntry` / tar `filter`.
- `secureDownloader.ts` — hostname allowlist (`github.com`, `huggingface.co`, etc.), `redirect: 'manual'` with 5-hop max, dual Content-Length + live-byte size caps, streaming SHA-256 verification.
- `verifyManifest.ts` — minisign Ed25519 verifier (legacy + prehashed BLAKE2b-512 variants), dual-pubkey acceptance.

**Settings UI**
- Transcription → Backend → "Local (whisper.cpp)" now enabled on macOS (all archs via universal) and Windows x64.
- Windows ARM64 shows a disabled option with ARM64-specific copy directing users to the OpenAI API backend. Upstream whisper.cpp has no ARM64 Windows binary.
- First-use disclosure updated to reflect ~8 MB verified whisper.cpp binary download on first transcription (in addition to the selected model).
- New `api.utils.getArch()` preload helper exposes `process.arch` to the renderer for arch-based gating.

**Known limitations (0.9.4)**
- Windows binary is **unsigned**. SHA-256 + MOTW-strip are the current trust anchors; Phase 5 procures a code-sign cert.
- Windows ARM64 unsupported — OpenAI API only.
- Pre-SSE4.2 CPUs (Intel pre-Haswell / AMD pre-Zen) rejected with `WHISPER_CPU_UNSUPPORTED`.
- Cancellation on Windows is abrupt (TerminateProcess); `${audioPath}.txt` orphans are cleaned up post-close.
- Whisper updates are manual — no in-app auto-update loop. Cadence ~4–6 rebuilds/yr.

See [`docs/build/whisper-binaries.md`](./build/whisper-binaries.md) for the operational runbook, cert-revocation procedures, and upstream-SHA diff-review checklist.

**Test coverage pre-merge** — D12 resolved 2026-04-23: `WhisperModelManager.test.ts` rewritten from scratch against Phase 4 mock boundaries (`downloadToFile`, `verifyManifest`, `zipArchive`, `tarArchive`). 41 tests, 0 skipped, 0 platform-gated. Removes the pre-Phase-4 `describe.skipIf(darwin)` block that hid the entire `ensureBinary()` suite on ubuntu-latest CI. Workspace total: 7852 → 7868 passed, 94 → 78 skipped. See [`docs/windows/deferred-work-phase4.md`](./windows/deferred-work-phase4.md) §D12 for the resolution note.

## 0.9.3 (test build, never publicly released)

> **Status note (2026-04-25):** `v0.9.3` was a test build — the GitHub release artifact and `v0.9.3` git tag were deleted on 2026-04-25 because the binary distribution was a dry-run for the multi-platform release pipeline, not a customer-facing release. The Phase 0–2 codebase work documented below is real and shipped to `develop` on 2026-04-22; **the first publicly released Windows-capable version is v0.9.4** (which contains Phase 0–2 + Phase 4). This entry is preserved for development-history continuity.

### Platform support (Windows)

Phase 0 + Phase 1 + Phase 2 of the Windows enablement roadmap landed on `develop` in the 0.9.3 development cycle (merged from `windows` branch on 2026-04-22). See [`docs/windows/implementation-plan.md`](./windows/implementation-plan.md) for canonical status / [`docs/windows/deferred-work.md`](./windows/deferred-work.md) for tracked deferrals (D1–D8). Summary:

- **Phase 0 (#153 closed)** — portable `test:cov` + `prebuild` scripts, `docs/build/windows.md` prerequisites, test path portability (#157), `app.setJumpList` mock (#156), SearchBar focus-trap fix, NSIS installer (316 MB, fused + signed; requires Developer Mode on build host).
- **Phase 1 (#154 closed)** — terminal parity: cmd.exe `@echo off` bootstrap, PowerShell `Set-Location -LiteralPath`, `resolveWindowsShell()` fallback chain, cwd validation deny-list, `WindowsBootstrapBuilder` strategy. 128+ tests (Phase-2 UAT hardening added a dedicated `WindowsTerminalBootstrap.test.ts` with 60 unit tests for the strategy layer).
- **Phase 2 (#155 umbrella closed)** — sub-issues:
  - **#160 git allowlist** — Program Files (64+32), Chocolatey, Scoop paths + `git --version` liveness probe (fixes Windows `fs.access(X_OK)` existence-only degradation).
  - **#161 reserved-filename guard** — shared `validateFilename` util with Unicode bidi-override stripping (Trojan Source defence); wired into `FileService` (throws) + Pdf/DocxService (transform). Friendly error toasts via `INVALID_FILENAME_MARKER` shared constant.
  - **#162 LibreOffice Windows detection** — DependencyDetector probes Program Files paths with `--version` liveness.
  - **#163 long-path activation** — deferred to Phase 6 with promotion criteria recorded inline at `PlatformConfig.ts:194-201` (comment block above `isWindowsLongPath` at `:203`).
- **#159 CameraDialog timer cleanup** + **`flakeGuard.ts`** shared post-teardown error catcher across all 3 vitest projects (no more invisible "Errors 1 error" reports).
- **Phase-2 UAT hardening (2026-04-21 session)** — surfaced and closed during dev-build UAT on the `windows` host:
  - **Windows terminal bootstrap parity (Git Bash support + ConPTY reflow fix).** `resolveWindowsShell` already honored `$SHELL=…\bash.exe`, but the dispatcher had no Git Bash builder — bash fell through to the cmd.exe catch-all and exited with code 126. New `GitBashBootstrapBuilder` emits the POSIX bootstrap and is registered ahead of the cmd.exe fallback. Separately, Windows ConPTY re-emits its screen-buffer contents through the PTY on every resize; the marker handshake cleared xterm.js but not ConPTY's own buffer, so resizes replayed pre-bootstrap `pwd`+marker as a "phantom header". Each of the three builders now appends a post-marker screen-clear (`printf '\033[2J\033[3J\033[H'` / `[Console]::Write([char]27 + '2J' …)` / `cls`) so ConPTY is wiped before the interactive shell takes over. cmd.exe can only clear the viewport (not scrollback) from a bootstrap script – documented caveat in `known-issues.md`.
  - **Log-spam cleanup (two Windows-specific noisy paths).** `TerminalService.resize()` swallows the node-pty `"Cannot resize a pty that has already exited"` race (demotes `!terminal` missing-id path to debug); `GitPollingService.hasIndexChanged()` detects `ENOENT` explicitly and logs once at debug on non-git projects (polling continues so a mid-session `git init` is still caught).
  - **`C:\Program Files (x86)\…` project paths are no longer rejected as unsafe.** `UNSAFE_WINDOWS_CWD_CHARS` dropped `(` and `)` — parens are cmd metacharacters only outside quotes and are literal inside `cd /d "<cwd>"`. 8-entry deny-list still covers every real injection vector.
  - **Test-suite additions** — new `WindowsTerminalBootstrap.test.ts` (60 cases: `canHandle` patterns, dispatch precedence, script shape per builder including the ConPTY clear, escape rules, loosened deny-list, `normalizeWindowsCwd`); fixed `e2e/settings-logs.e2e.ts` path-sep assertion so both Windows `\` and POSIX `/` hosts pass.
- **Security**: `@xmldom/xmldom` resolves at 0.8.13 (transitive via `electron-builder → app-builder-lib → plist@3.1.0` which declares `^0.8.8`; npm resolution picks the highest matching 0.8.x which is 0.8.13). Dev-time only — the DOCX export path goes through `@turbodocx/html-to-docx@1.20.1` which does NOT depend on `@xmldom/xmldom`. Earlier CHANGELOG copy attributing the dep to the DOCX path was incorrect; corrected on 2026-04-21 (Phase 4 B5e audit follow-up). Pre-empts Dependabot PR #145 regardless.
- **Phase 3-6 + deferred-work tracked on GitHub**: [#164 (screenshot parity), #165 (local Whisper Windows binary), #166 (distribution + signing), #167 (polish + CI guard), #168 (D1-D8 meta), #169 (Dependabot triage + 28 security alerts).

Known gaps (deferred to Phases 3–6): screenshots, local Whisper, auto-updater URL, code signing, long-path `\\?\` activation, structured-error IPC serialization (D4).

### Post-Phase-2 hygiene (14576cd, 5a89844)

- **Lint cleanup** — 11 test-file errors resolved (unused consts, `require()`→import, useless regex escapes). `playwright-report/`, `test-results/`, `coverage/` added to `eslint.config.mjs` ignores so E2E artifacts on disk don't poison lint runs.
- **SearchBar flake harden** — first-keystroke-drop under CPU contention. `'executes search'` + `'debounces search'` tests both now gate on observable state via `await waitFor(() => expect(document.activeElement).toBe(input))`. Evidence: 10/10 consecutive runs green.
- **Visual regression determinism** — `visualTestProject` fixture split into outer `mkdtemp('visual-')` parent + fixed inner `visual-project` leaf so tree/terminal labels are deterministic across runs (prevents random suffix from leaking into snapshots). `(b) editor-loaded` masks extended to `TERMINAL_INSTANCE` + `TOAST_CONTAINER`; mask specificity now matches `(c) terminal-open`. Cleanup wrapped in try/finally with `maxRetries:3` rm (Windows EBUSY) + symlink guard on `.e2e-temp`.
- **Lodash CVE (GHSA-1115805/6/9/10)** — pinned `lodash`/`lodash-es` to **exact** `4.18.1` in `package.json` overrides. Production high-severity advisories 7 → 0. Provenance note in [`docs/security.md`](./security.md#dependency-overrides-packagejson) — 4.18.x is a community fork by `magic-akari`, not OpenJS.

---

## 0.9.2

### Fixed
- **App crash after ~42 minutes of use** – The git status worker thread accumulated isomorphic-git internal V8 heap objects in a persistent `statusCache` Map across polling cycles, triggering a V8 cppgc thread-safety assertion (`EXC_BREAKPOINT/SIGTRAP`) that killed the entire Electron process. Fix: replaced persistent cache with fresh `cache: {}` per `statusMatrix()` call. Removed the now-dead `clearCache` chain across `IGitStatusWorker`, `GitStatusWorkerAdapter`, `GitStatusService`, and IPC handlers. Simplified `dispose()` in adapter. Corrected pre-existing inaccuracy in `GitStatusStrategySelector` docs (described caching that never existed). Added 42 regression tests (`GitStatusWorkerAdapter.test.ts`, `git-status-cache.test.ts`).

## 0.9.1

### Fixed
- **Autosave race condition – data loss during typing** (#124): Typing during autosave could lose keystrokes due to stale closure overwrites and self-save echo misdetection. Fix adds three-layer defense in `useFileWatcher`: `isSavingRef` guard, content comparison via `isEchoEvent()` (with CRLF normalization), and `hasLocalChangesRef` mirror. `MarkdownEditorPanel.handleSave` now reads content from Monaco editor model (not React state), calls `notifySaveComplete(savedContent)` after write, and performs post-save dirty re-detection to re-mark as modified if the buffer diverged during save. 15 new tests.
- **Terminal file links – @-prefixed paths and line ranges** (#123): Terminal now detects `@/absolute/path` and `@src/relative/path` as clickable file links (from Claude Code CLI output), stripping the `@` prefix to open the underlying file. The `:line-line` range notation (e.g., `:22-24`) is recognized, navigating to the first line of the range. CLI-wrap joining handles @-prefixed paths across multiple terminal lines. Existing `@scope/package` detection (e.g., `@types/node`) is preserved.

## 0.9.0

### Added
- **LiteParse document import** – Import 50+ document formats (PDF, Office, images) with local OCR via Tesseract.js, spatial text extraction, YAML frontmatter, and optional page screenshots. Full stack: backend converter (#132), IPC layer (#133), frontend UI (#134). Spec #021 fully implemented and archived
- **Logs folder shortcut** – Settings overlay Logging section shows clickable logs directory path with "Open" button that opens Finder (#137)
- **GitWatcherService diagnostics** – Diagnostic logging with `raceResolved` guard, late-ready handler, and lifecycle fixes for reliable git status indicators (#136)
- **Git status worker thread offloading** – Moved `isomorphic-git statusMatrix()` from main thread to `worker_threads` Worker for responsive UI during git status computation. Includes native `git status --porcelain` fallback for large repos (>.git/index 5 MB), per-project circuit breaker (3 crashes in 60 s → disable, half-open after 5 min), strategy selector based on repo size, timing instrumentation with structured logging, and cache clearing on project switch. Spec #022 implemented (#147)
  - New files: `IGitStatusWorker` interface, `git-status.worker.ts` worker script, `GitStatusWorkerAdapter`, `GitStatusCircuitBreaker`, `GitStatusStrategySelector`
  - Modified: `GitStatusService` refactored to delegate via `IGitStatusWorker`, `electron.vite.config.ts` worker entry, dispose on `before-quit`, cache clearing in file handlers, `GIT_STATUS` constants in shared
- **Diagnostic logging instrumentation** – ~37 structured log entries across 15 files for large-project performance debugging (#151). Covers `statusMatrix()` and `readDirectory()` timing, project switch stage logging, watcher health snapshots (120s intervals), ThrottledWorker buffer pressure (80%/50% hysteresis), and EMFILE rate-limited logging via new `RateLimitedLogger` utility
- **Large-project performance plan** – Implementation order document for issues #146–#151 based on dependency analysis of the git status → tree render pipeline

### Fixed
- **EMFILE cascade in DirectoryWatcherService** – chokidar EMFILE errors reset the restart timer indefinitely (4,497 errors in 4 min). Fix: close watcher immediately on EMFILE before scheduling restart, guard against late errors from removed watchers, increment `switchVersion` to invalidate in-flight events (#146)
- **FD exhaustion fallback** – When native git's `execFile` fails with EBADF/EMFILE, the worker now returns a transient error instead of falling back to isomorphic-git (which opens thousands of FDs via `fs.stat()`, worsening the cascade). Non-FD errors still fall back. Status and branch `execFile` calls serialized to halve peak FD usage (#147)
- **Diagnostic logging review fixes** – Extract `checkBufferPressure()` for ThrottledWorker `workMany()`, `.unref()` health logger intervals to prevent blocking shutdown, normalize `errorCounts` field, demote non-critical logs to debug level (#151)

### Changed
- Version bump from 0.8.3 to 0.9.0

---

## Earlier versions (archived)

Entries for **v0.8.0 through v0.8.3** are archived in [`docs/archive/changelog-v08.md`](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/archive/changelog-v08.md). Entries for **v0.3.0 through v0.5.4** are in [`docs/archive/changelog-v03-v05.md`](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/archive/changelog-v03-v05.md). v0.6.x–v0.7.x are missing historical entries; they predate the current changelog discipline.

Archival criterion: once a major version is two releases behind the current shipped version AND the CHANGELOG file exceeds the 500-line cap, move the oldest major-version block to an archive file and leave a one-line pointer here.

Earlier 0.8.x entries moved to archive on 2026-04-23 during the Phase 4 doc-sweep (#165).
