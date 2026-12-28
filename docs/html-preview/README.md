# HTML preview

Erfana previews `.html` files as a **running page** – a live view that executes the file's real CSS and JavaScript, refreshes as you edit, and stays sealed off from your machine and from Erfana itself. This page explains what previews, what does not, how the network allowlist works, and where the accepted risks are written down.

For the full threat model and the risks knowingly accepted, see [Security § HTML preview](../security.md#html-preview). This page cross-references that section rather than repeating it.

> **Planned change – approved, partly built.** Built: files in dot folders preview and load, except [the closed paths](#closed-paths). The rest of [spec 026](../../specs/spec-t4-026-open-preview-limits/requirements/01-overview.md) will replace more rules on this page. Every project `.html` will preview, including gitignored and build folders; one in `.git` or another secret folder asks first. A page will be able to read every project file except a secret block list ([026-FR-003](../../specs/spec-t4-026-open-preview-limits/requirements/02-requirements.md#026-fr-003-secret-block-list)). HTML outside the project will preview after a per-folder confirm. It also covers web frames, the live-preview limit, the on/off setting and SVG. Until it ships, this page describes the current behaviour. Build against the spec's rules (026-FR-001 to 026-FR-030 in [02-requirements.md](../../specs/spec-t4-026-open-preview-limits/requirements/02-requirements.md)), not against this page.

## What previews, what does not

**`.html` runs.** Opening an `.html` file from the project tree renders the live page full width in the editor area, with its CSS applied and its JavaScript executed. Relative `.css`, `.js` and image references resolve against the project folder, and remote subresources load once their host is approved (see [Network allowlist](#network-allowlist)).

**Every `.html` file gets its own tab.** Previews run independently, like Markdown previews. To keep the cost bounded, only the **3 most recently used** previews stay running: the rest freeze to a still picture of the page and start themselves again the moment you click their tab. Page state (scroll position, typed text, counters) is lost when a preview sleeps.

**`.md` stays static.** Markdown keeps its existing static, sanitized preview – it never executes scripts. `.html` is the single format Erfana runs; that line is deliberate and does not change here.

**Build-dependent projects do not fully preview.** A page that needs a build step – `npm install`, a bundler, TypeScript, JSX, `node_modules` resolution – does not render its build-output parts. Those parts fail to load, and the failures are reported in the error badge rather than crashing the preview. This is documented behaviour, not a bug: the page runs as-is, with no build tooling behind it.

**Some paths only ever open as source.** Files under `node_modules`, `dist`, `out` and `coverage`, the closed paths below, and gitignored files open as source in the Monaco editor and never execute – including when opened from search results or the project tree. A page in a dot folder such as `.claude/` previews like any other, also when git ignores it. Source viewing of any `.html` is also available as a separate, explicit action, with html, css and js each highlighted by file type.

### Closed paths

No page may open, frame or load these files. A folder name closes everything below it. The name that was asked for and the real file behind it are both checked. The rules are in `src/shared/previewClosedPaths.ts`.

| Closed | Label in the failure badge |
|---|---|
| Secrets: `.git`, `.aws`, `.ssh`, `.npmrc`, `.yarnrc.yml`, `.netrc`; names that start with `.env` or `id_rsa`; keys and certificates such as `.pem`, `.key` and `.crt` | Blocked secret file |
| Sign-in files, such as `.git-credentials`, `.mcp.json`, `.docker/config.json`, `.terraform/terraform.tfstate`, and the start files and history of a shell (`.zshrc`, `.bash_history`) | Blocked secret file |
| Erfana's own `.erfana` folder | Excluded path, or Excluded frame |

## Links

Clicking a link inside a previewed page opens its target **inside Erfana**. By default it opens **in a new tab** – reusing the tab if that file is already open, exactly like clicking in the project tree – which matches how a Markdown preview behaves.

**A tab can open links in place instead.** The **Open links in this tab** toggle at the left of the preview's toolbar switches that one tab to same-tab mode: a plain link to another previewed page in the project then replaces the page in this tab, the way a browser does. Its tooltip says which mode is on. The mode is per tab and kept in memory only – after a restart every tab opens links in new tabs again – and a tab opened by a link inherits the mode of the tab it came from.

What a link's own markup and the click decide, in either mode:

| Link or click | Where it opens |
|---|---|
| Cmd-click (macOS), Ctrl-click (Windows, Linux), or any button other than the main one | a new tab |
| `target="_blank"` or a named target | a new tab |
| `target="_self"`, `_top` or `_parent`, including through `<base target>` | this tab |
| no `target` | the tab's mode decides |
| the page on screen with another `?` part, such as `page.html?lang=pl` | this tab, whatever the markup or the keys; Back steps between files, not between `?` parts |

Only a page that runs as a preview can open in place. A link to anything else – a `.md`, an image, or an `.html` that opens as source – opens in its usual panel in a new tab, whatever the mode says.

**One file, one tab.** When a page opens in place, any other tab in the window that shows the same file closes – editor tabs included. If one of those editors has unsaved changes, Erfana asks first (Save, Don't save, or Cancel), and Cancel leaves everything as it was. Nothing closes until the new page has been accepted.

| Link | What happens |
|---|---|
| `#section` on the same page | scrolls, as normal |
| another `.html` in the project | opens as a running preview – in a new tab, or in this tab per the rules above |
| a `.md`, an image, any other project file | opens in its usual panel |
| a file under `node_modules/`, `dist/`, `out/` or `coverage/`, or gitignored outside a dot folder | opens as **source** |
| a [closed path](#closed-paths) – anything under `.git/`, a `.env` file | refused, and listed in the failure badge |
| a path outside the project, or a missing file | refused, and listed in the failure badge |
| `https:`, `http:`, `mailto:`, `tel:` | Erfana shows you the destination and asks before handing it to the operating system (your browser, mail or phone app) |
| anything else, and `<a download>` | blocked, and listed in the failure badge |

That question is a native message box **owned by the window whose preview asked**, so it is modal to that window and raised with it, and only one such question is open per window at a time – a second external link clicked while the first is still waiting is refused rather than queued, and listed in the failure badge as a blocked link.

Every path is re-checked by Erfana itself before anything opens: the page's own idea of where a link points is never trusted.

**A link the page cancels is not followed.** Erfana waits until all of the page's own click handlers have run before it acts on a click, so a page that calls `preventDefault()` in any of them – including a handler on `window` that runs after Erfana's – keeps the link closed. Before v0.22.0 a cancel in one of the page's later handlers was missed and the link opened anyway. (The preview preload, `src/preload/previewPage.ts`, tells main about the click at once, then sends the link – or a "cancelled" note – one task later, after the whole click has been dispatched; a microtask was not enough, because the browser runs microtasks after each listener.)

**Two cases where a link stays dead**, both the same as before this feature existed:

- a page whose own JavaScript calls `stopPropagation()` on the click, which hides it from Erfana;
- a link inside a **closed** shadow root, which nothing outside the page can see.

## Back and Forward

Each preview tab keeps its own history of the pages it has shown, up to 50 entries. It lives in Erfana, not in the page, so it survives a preview going to sleep and waking again.

- **Back** is a button at the left of the toolbar; its tooltip names the page it goes back to. It is greyed out when the tab has no earlier page.
- **Keys**: Cmd+[ and Cmd+] on macOS, Alt+Left Arrow and Alt+Right Arrow on Windows and Linux. **Forward has a key but no button.** The keys work only while focus is in that preview – its toolbar, find bar, banner, or the page itself – so they never reach the page's own scripts, and Cmd+[ in the editor still outdents. They match the physical key, whatever character it types on your keyboard layout.
- **A page that was deleted** is dropped from the history the first time Back or Forward reaches it: a notice says it was removed, the tab stays where it is, and the next press goes one entry further.
- **Script steps.** A page's own `#hash` change or `pushState` adds an entry only right after a real click or key press; without one it replaces the entry you are on, so a page that rewrites its address in a loop cannot flood the history.

If a page that was opened in place cannot be shown – it was moved or deleted in the meantime – the tab says so and offers a button back to the page before it.

## Frames

A page can show other pages from the same project in an `<iframe>`.

- **`<iframe src>` pointing at a project file runs**, with its own CSS and JavaScript. Every frame is sealed off like the page: the page and its frames cannot read each other.
- **`<iframe srcdoc>` runs too** – the frame's markup lives inside the page and follows the page's rules.
- **Links inside a frame** move that frame, not the tab: the tab's title and Back stay as they were. A link inside a frame with `target="_top"` or `_blank` does nothing, and because nothing outside the page sees that click, it is not listed in the failure badge either.
- **Remote hosts used by a frame** – a script, stylesheet or font from a CDN – are blocked and listed in the permission band like the page's own, and **Allow** works for them the same way.

**What is refused, and listed in the failure badge:**

| Frame | Badge label |
|---|---|
| a remote page (`https:` and so on), even from an approved host – hosts are approved for subresources, never as frames | Blocked remote frame |
| a `data:` or `blob:` address | Blocked remote frame (only the scheme is listed) |
| a path outside the project, or another preview's page | Frame escaped the project |
| a file under `node_modules/`, `dist/` or another always-excluded folder, or under `.erfana/` | Excluded frame |
| a secret or sign-in file ([closed paths](#closed-paths)) | Blocked secret file |
| a missing file | Missing local file |
| a link inside a frame that already shows a page, to a remote or `data:` / `blob:` address | Blocked link in frame (scheme and host only) |

**Limits.** A frame may nest at most 3 levels below the page, and a page may hold at most 50 frames. An `<iframe src>` past either limit stays empty and is listed ("Frame nested too deep", or "12 frames over the limit of 50 were left empty").

**The `srcdoc` rule.** A `srcdoc` frame cannot be stopped before it loads, so one past a limit is **shown anyway** and listed once per page load – "srcdoc frame – shown anyway; the depth limit covers src frames only", or "10 srcdoc frames over the limit of 50 are shown anyway". This is accepted: the limits guard responsiveness, not security, and a `srcdoc` frame can load nothing its page could not load itself.

**Gitignored pages can run inside a frame.** The gitignore rule decides only how a click in the tree or a link opens a file. A gitignored `.html` framed by a page runs there, while a link to the same file still opens it as source, unless it is in a dot folder.

**A file that is itself a symlink is not served.** A frame whose `src` names a symlink is refused either way, and a stylesheet, script or image the page asks for by a symlinked name does not load either. A symlinked *folder* inside the project works, and one that leads out of the project is still refused as an escape.

**The label differs by platform, and both are correct.** On macOS, `O_NOFOLLOW` stops the open outright, so the frame is listed as a **Missing local file** whichever way the link points and the target is never read. Windows has no `O_NOFOLLOW`: it follows the link, resolves the target, and measures it against the project root – so a leaf symlink pointing OUT of the project is listed as **Frame escaped the project**, which names the real problem more accurately. Confirmed on both platforms on 2026-09-15; `previewFrames.integration.test.ts` asserts the macOS labelling and skips that one case on win32 for this reason. The in-project leaf-symlink case on Windows has not been checked.

Markdown previews still show no frames at all.

## Network allowlist

Remote subresources – scripts, CSS, fonts, images from other addresses – are **blocked by default**. A page that references an address absent from the project's allowlist has that subresource blocked, and the address is listed in the **permission band** along the top of the preview, with an **Allow** button on its row.

The unit of a permission is an **origin**: scheme, host and port together. `https://cdn.example.com`, `https://cdn.example.com:8443` and `http://cdn.example.com` are three different permissions, because they are three different things to reach. `http://` is allowable and works, and the confirm step says what it costs – the connection is not encrypted, so anyone in between can change what the page loads.

Every blocked address gets a button, `localhost` and IP literals included – including a hostname ending in a dot, which is a *different* grant from the same name without one (measured: a CSP host-source matches only its own spelling), so the row draws the dot rather than hiding it.

A row without a button says **why**, and the reason is derived from the address rather than assumed. Two shapes reach it. An **IPv6 literal** cannot be allowed at all, because the browser's Content-Security-Policy grammar has no way to write one (`host-char` is `ALPHA / DIGIT / "-"`). A name that is **not a valid host name** – an underscore, an empty part – cannot have a permission written for it either. The row used to give the IPv6 reason for both.

- **Approving records the origin** in `.erfana/settings.json` inside the open project, under `htmlPreview.allowlist.origins`. (An older `hosts` field may sit beside it: it is a projection kept for builds that predate origins, and `origins` is the truth.) That file is the only source of truth for what is allowed. The preview reloads and the approved origin's subresource loads.
- **You can see what is approved, but not yet revoke it in-app.** The permission band lists every origin the project has already allowed alongside the blocked ones, so a cloned repository that arrives with approvals shows them. Removing one is still a manual edit – open `.erfana/settings.json` and delete the entry. In-app revoke is tracked as [#86](https://github.com/qodeca/erfana/issues/86) (see also [Security § HTML preview](../security.md#html-preview) and the technical-debt ledger).

The allowlist controls *which* origins a page may reach, never *what* it sends. It raises the cost of an attack; it is a speed bump, not a wall – the accepted risks section spells out why.

## Auto-refresh

The preview watches the page plus every local file it links, and re-subscribes when the link set changes, so newly linked files start triggering updates and removed ones stop.

- **CSS saves swap in place.** Saving a CSS-only change updates styling without a reload, preserving page state – scroll position, form values, in-memory JavaScript state.
- **HTML or JS saves fully reload.** Saving an HTML or JavaScript change performs a full page reload.
- **Frames are watched too.** A frame's own `.html` file and the files it links are part of the page's watch set, so saving any of them reloads the page. A stylesheet that a frame uses reloads the whole page rather than swapping in place, so the frame is never left showing the old styling; a stylesheet only the top page uses still swaps in place.
- **After a page opens in place**, the watch set follows the new page: saving the old page's files no longer reloads the tab.
- **A deleted page that comes back reloads by itself.** Deleting the page shows "The preview stopped running." When the file returns – a branch switch, a merge – the preview notices within about 2 seconds, reloads and shows the page again; no Reload click is needed (#450).

**At most 16 files are watched per preview.** The page's own links come first, then the frames' files by depth. A file past that budget is left out and counted, so a framed page with many files can report a non-zero "not watched" count – expected, not a fault. Saving an unwatched file does not refresh the preview. All previews together share a ceiling of 64 watches (the `preview` bucket); a file past it waits in line and starts when a slot frees, and until then the preview's safety net covers it.

**The preview follows its files through the shared watch layer (#478).** The page file and the files it loads are watched by `FileWatcherService`, the one layer every tab type uses, with the `preview` timing profile (50 ms write-finish wait, 30 ms coalesce before a reload – unchanged). That gives the preview what the other tabs have:

- **A safety net.** The page file is checked against the disk when the tab is shown, when the window gets focus and after a wake from sleep; a check compares the file's stamp, so a missed event or a copy that keeps the modified time still reloads the page, and an unchanged page is not reloaded.
- **It survives the app's own events.** A failed project open, a wake from sleep and a folder that is deleted and created again restart the watch; the page catches up with a write made meanwhile.
- **It says when it cannot follow.** The failure badge lists "Auto-refresh stopped – changes on disk no longer show here", "Too many files open to follow this page live – it updates when you switch to it", "Page file cannot be read right now", or, for a page on a network drive or WSL, "Live refresh is limited for files on network drives and WSL – Erfana checks for changes when you switch to this tab or window". The badge text is in `htmlPreview.logic.ts`.

**Finding the linked files has a fixed cost, paid in the background.** Erfana reads each page's markup once, start to end, without building the page, on a background thread of its own, so a hostile or very large page cannot stall Erfana's windows (#124). A tag keeps its first 1,024 attributes, a page is read up to its first 4 MiB and hands back at most 4,096 linked files, and one preview reads at most 16 MiB of markup across the page and its frames; a link past any of these bounds is not watched, and Erfana's log records which bound was reached and how many frame documents were skipped. If the background read fails – it times out, say – that page's linked files are not watched until the page loads again, and the log says why. Markup a browser repairs while building the page – content inside `<select>` or `<frameset>`, a repeated `<body>` – can add a watched file or change which 16 come first.

**A save made while the linked files are still being found is not lost.** The page loads its files before Erfana has finished finding them, so a file can be saved before anything watches it. When Erfana starts watching a newly found file, it checks the file's modification time: if it changed after the page began loading, the preview refreshes once the watch is live, exactly as a save would – a stylesheet swaps in place, anything else reloads. A save between that check and the watch going live is caught too, by the file's stamp. A file that has not changed causes no refresh. The check reads one timestamp per newly watched file, so it stays within the 16-file budget, and it allows 50 ms either way for the coarser clock file times use; a file stamped in the future does not count as a save. The page's own `.html` file does not wait for the search: it is watched from the moment the preview opens.

Speed is kept, not changed, by #478: the gate is that the median save-to-visible-change stays within a recorded reference plus a margin of 15 % or 20 ms, whichever is larger (`e2e/file-freshness-latency.timing.e2e.ts`, Windows, run locally). Before #478 the acceptance corpus stayed under 300 ms.

## Colours, zoom, and the preview toolbar

- **A page is painted in its own colours.** A preview uses the background the page itself resolves to – white for ordinary HTML, dark for a page declaring `color-scheme: dark` – exactly as a browser would. Erfana's own dark colour appears only before the page has painted anything, so the seam between Erfana's panel and the page never flashes.
- **Zoom applies to the page, not the panel.** Cmd/Ctrl-plus, minus and 0 over a preview, or the **View** menu, zoom the previewed page the way a browser does. Each preview keeps its own zoom level, including across a sleep and wake.
- **Every live preview carries a toolbar above the page.** It is Erfana's own interface, in the same shape as the toolbar above a Markdown file, and it sits in an area the page cannot draw on – the page is laid out below it, not over it. From left to right it holds **Select mode** (when comments are on – since #530 the first icon, as in the other two tabs), **Back** and the **Open links in this tab** toggle (see [Links](#links)), a **Find** button, the other comment button (**Comments**, when comments are on – see [Comments](#comments)), the permission chip described under [Network allowlist](#network-allowlist), the **Open in a browser tab**, **Open in default browser** and **Export to PDF** buttons, and **Open as source**, always last; in a narrow panel (below 510px) Export to PDF and the two browser buttons leave the row, while Find and Open as source stay. It is also where Erfana asks you about the page: "Approve this host?" is asked in the toolbar, above the page, rather than in a message beside it. The toolbar used to name itself – it read "Preview – content below is not Erfana" and had a bright 2px line under it. Both were removed when it became a conventional toolbar, so **nothing on screen now tells you where Erfana stops and the previewed page starts**. What you can still rely on: Erfana never asks for a password or an API key inside a preview, and anything that appears *inside* the page area – including a dialog that looks like Erfana's – is the page, not Erfana.
- **Notifications move rather than hide the page.** A message in the corner shifts itself clear of a running preview instead of blanking it, so you can read the page and answer a prompt at the same time. If the window is too small for it to fit clear, the preview hides instead – a prompt must never sit underneath somebody else's page.

## Message boxes of a page

`alert`, `confirm` and `prompt` do nothing in a preview. The page runs in a sandbox that does not allow message boxes, so the call returns at once, as if you had cancelled the box. This is on purpose: a message box would lock the whole Erfana window.

## Find, export, and the off-switch

- **Find-in-page.** The existing search UI matches text inside the running page, reports match counts, and steps through matches – it drives the view's own find, not a DOM search. It opens from Cmd/Ctrl-F as it always did, and now also from the **Find** button in the preview's toolbar, so it can be found without knowing the shortcut.
- **PDF export.** The **Export to PDF** button in the preview's toolbar produces a PDF of the page as rendered *after* its JavaScript has run. It used to be a right-click on the tab handle, which nobody found; it is now where the Markdown editor keeps the same button. The save dialog suggests the name of the page the tab shows now, and the button greys out while a save dialog is open, so a second click cannot stack another one behind it.
- **Keyboard entry into the page.** The page is drawn by a separate view, so Tab alone cannot reach inside it. Tab to the preview area, then press **Enter** or **Space** to put focus in the page – from there Tab reaches its links and fields, and the preview's shortcuts (Find, Back, Forward) keep working. **Escape** brings focus back to the toolbar's permission chip. Only the active tab, with a page running and on screen, can be entered; the area's accessible name says so: "HTML preview of page.html – press Enter to enter the page, Escape to come back".
- **Global off-switch.** A single setting disables HTML execution entirely. With it off, `.html` files open as source only and no preview process is ever created – existing previews are torn down when the toggle flips: an open preview tab then shows a message with **Open settings** and **Open as source**, and runs its page again when the setting comes back on.
- **Reload.** Cmd/Ctrl+R (View > Reload), and with Shift Force Reload, reload the page of the active preview tab, never Erfana's window – also while the page is hidden behind its message, a menu or a dialog, by key and by mouse alike. When "Run HTML files" is off, they do nothing. When the page could not open, the key, the menu item and the **Reload** button of the message open it again. All of them end Select mode. With no preview tab active, the menu item reloads the window, as before; the key does so only in a development build and does nothing in the installed app.
- **A page that stopped.** When the page hangs, crashes or its file is deleted, Erfana hides it and shows a message with **Reload** in its place. Reload first ends the process of a page that hangs, because a stuck page never answers a plain reload. A page that was only slow comes back by itself.

## Open in default browser

A page can also be opened outside Erfana, in your own web browser – for browser devtools, or to check it without the preview's seal.

- **Where**: right-click an `.html` or `.htm` file in the project tree and choose **Open in default browser** (second in the menu, after Open as source), or press the **Open in default browser** button in a preview's toolbar. The toolbar button opens the page the tab shows now, including after a link opened another page in place. The tree offers it for every `.html` / `.htm` file – gitignored files, excluded folders and HTML execution turned off included.
- **What opens is the file**, not an address: no `#section` is passed on, and the browser gets the real file behind any symlink.
- **Only project files open.** The file must sit inside the open project, still exist, be a regular file, and be an `.html` / `.htm` file both by the name you clicked and by the file a symlink leads to. On Windows, a name that points at an NTFS alternate data stream (`page.exe:x.html`) is refused as not an HTML page. A refused file gets an error notice titled "Could not open in browser"; the codes are listed in [Error codes § Open in default browser](../error-codes.md#open-in-default-browser-6-codes).
- **Success is silent.** While the request runs, the toolbar button is dimmed and further presses are ignored.
- **When your default browser cannot be found**, the file goes to the app your system uses for `.html` files instead, and a notice says so ("Opened in the app for .html files"). That app may be an editor rather than a browser. On **Linux**, Erfana asks `xdg-settings` for the default browser and starts it with `gtk-launch`; without either tool, this is what happens. If the browser was found but did not start, nothing else is tried: the notice "Could not open in browser" suggests Reveal in Finder, Explorer or File Manager instead.

**This page runs unsealed.** In a real browser the page has no sandbox, no host allowlist and open network access. It is started only from Erfana's own interface – a previewed page cannot trigger it – and this is recorded as an accepted risk in [Security § HTML preview](../security.md#html-preview).

## Comments

You can leave comments on the sections of a previewed page. A comment is saved **inside the `.html` file**, as an ordinary HTML comment right before the section. Browsers do not show it, it travels with the file through git, and a coding agent that reads the file sees your request next to the markup it is about. The file format is described in [HTML comments format v1](../html-comments/format-v1.md).

**Select mode.** Turn it on with the **Select mode** button in the preview's toolbar, or press **Ctrl+E** (macOS: **Cmd+E**); **Ctrl+Alt+M** (macOS: **Cmd+Option+M**) still toggles it for one more release. While it is on, the page is frozen for clicking: hovering outlines a section with a violet line and fill and shows its label (the mode label reads "Select mode · Esc to leave"), and a click selects the section instead of running the page's own click handlers: it keeps its outline and gets a "…" button at one corner. That button, or **Enter** on the selected section, opens the Select menu, and so does a right-click on what is selected; anywhere else a right-click does nothing. Wheel scrolling still works. A second **Ctrl+E** opens the menu for the element under the pointer; Up and Down move the outline to the parent and back. **Esc** closes a menu first, then clears the selection, then leaves the mode. The selection stays after a send. A reload you start yourself ends Select mode; the automatic reload after you save the file keeps it.

- **Click** a section to open the comment window. **Right-click** opens a small menu with **Add comment**.
- **Selected words** (spec 024): drag across words and select the **Comment** button that appears, or in Select mode press Enter, to comment on those words; the right-click menu then offers **Comment on selection** and **Comment on the whole section**. The comment window's **Comment on specific words** picks fewer of them. Erfana keeps the words only when it finds them in the file as written – words a script added are dropped and the comment is saved on the whole section, with a notice.
- **Outside Select mode** (spec 024, OD-01): a right-click the page does not handle itself opens Erfana's menu with one comment item, or **Comment on selection** when words are selected. The **Comment** button also appears after you select words with the mouse (D-10); it moves or stays away if the page has a button in that spot, and a page that blocks selecting shows none. A click on underlined words opens their thread (D-09), unless the page reacts to the click, the click lands on a link or control, or the page changes while handling it – then the page keeps the click and nothing opens. For this, every page is served with Erfana's element markers while comments are on, not only pages that already have comments.
- **Keyboard** (#530 owner decision D8, 2026-12-17): every move key moves the selection – the outline and its "…" bubble; with nothing selected the first one selects the outlined section. Right Arrow or Tab and Left Arrow or Shift+Tab select the next or previous section at the same level and stop at either end, Up Arrow selects the parent (up to `<body>`; from the top of a frame, the frame element), Down Arrow always the first child – Alt+Up and Alt+Down are aliases for one release. The new selection scrolls into view; at an end nothing changes and a sentence is said. Enter, Shift+F10 or the Menu key opens the Select menu for the selection in one press. Hover moves only the outline.
- **The comment window** takes the text (up to 4,000 characters) and saves with **Save** or Ctrl+Enter (Cmd+Enter on macOS). It also shows the thread of a section that already has comments, where you can reply, edit, resolve, re-open or delete. Your text is kept if a save fails.

**Icons.** A section with comments shows a small speech-bubble icon in the page. Click it to open its thread. The **Show comment icons** button hides or shows the icons for this tab only; the choice is not saved. Icons are left out of a PDF export.

**The drawer.** The **Comments** button in the toolbar (its name says how many are open, for example "Comments, 3 open, 1 needs attention") opens a drawer that lists every comment in the page and in its same-project frames, filtered by **Open**, **Resolved** and **Problems** (damaged comments and ones written by a newer Erfana; a comment whose section is gone counts as Open), and sorted by **File order**, **Changed first** or **Latest activity** (spec 024, comments-v2 OD-04 and C-15). A comment whose section's text changed since it was written is tagged **Changed**, and the window shows what it was and what it is now. In the comment window, **Previous comment** and **Next comment** (Alt+F9 and Alt+Shift+F9) step through the open comments. **Show in preview** scrolls to the section and flashes it. A comment whose section is hidden right now is tagged **Hidden right now**; one whose section is gone is tagged **Not found** and stays in the file. A very long list shows only the rows near the screen.

**Folded sections.** A comment inside a collapsible section (`<details>`) shows its icon only while the section is open. Sections you opened stay open when saving a comment reloads the page. **Show in preview**, and a row's **Open**, unfold the sections around the commented section so its icon shows; in a group where only one section can be open at a time, that folds the other one. A section hidden in any other way – on another slide or tab of the page – stays hidden and keeps **Hidden right now**.

**Identity.** The first time you comment, Erfana asks for your name (and an optional email) and tells you who can read them: anyone who can open the file, in the page source and in git history once pushed. A script in a page you preview can read them too. Both are stored in Erfana's own settings (`~/.erfana/settings.json`), never in the project, and you can change them in **Settings > Comments**. Changing your name affects new comments only. Erfana does not check who a name belongs to.

**Where comments are stored.** In the `.html` file itself. Deleting a comment removes its block, and git history keeps earlier versions. If the same file is open in an editor tab with unsaved changes, Erfana asks you to save those first ("Save your edits first"), so the two writes cannot overwrite each other. Erfana writes the file in one step and only if it is still exactly the file it read; if it changed in the meantime, the save is refused and your text stays in the window.

**When comments are unavailable.** The toolbar tooltip says why. The usual reasons:

| Reason | What happens |
|---|---|
| The file is over **25 MB** | The preview does not show a file that large, so there is nothing to comment on. A file that grows past 25 MB while it is open keeps its comments read-only |
| The file is not UTF-8 | Comments are unavailable: existing ones are not listed and no new ones can be added |
| The file holds an unresolved git conflict | Read-only until you resolve it |
| The file is a link to another file, or has other hard links | Erfana will not write to it |
| The page has too many elements (over 640,000) | Comments are unavailable for that page |
| The page keeps removing Erfana's overlay | Comments are unavailable for that page |
| An `<iframe srcdoc>` or a remote frame | You cannot comment inside it; you can comment on the `<iframe>` element itself |

A comment block that has been damaged (for example by a hand edit) or was written by a newer Erfana is shown read-only. You can open it in the source or delete a damaged block. When only its readable lines were edited and its data line is intact, **Repair comment…** rewrites the readable lines from the data after showing both (spec 024, OD-05).

**Framework pages.** Pages that a framework hydrates from server-rendered markup (Vue, Svelte, Angular) do not tolerate an extra comment inside the markup they hydrate. For those pages Erfana places the block **before the app's root container** and remembers the section you clicked by its path inside it. The comment still attaches to the right section. **Limitation:** a page script that walks `childNodes` can see comment blocks anywhere in the document, because that is what they are. React pages are not affected.

**Other limits.** A page `<dialog>` or popover opened later sits above Erfana's icons; while a page modal is open the icons cannot be clicked. A page can read the comments in its own file, names and emails included; see [Security § HTML Preview comments](../security.md#html-preview-comments). The unsaved-changes guard on an HTML comment sees editor tabs in this window only, so a tab in another Erfana window is not seen; the check of the file's contents at Save still prevents a stale overwrite. Since spec 024 a Markdown comment's write is refused for a tab in any window, while the paused band and paused buttons cover this window only (024-FR-015).

**The off-switch.** **Settings > Comments > Comments in HTML preview** (`htmlPreview.comments.enabled`, on by default). With it off, previews behave exactly as before: no Select mode, no icons, no instrumented page. Turning it off never touches comment blocks already in your files.

## Failure reporting

Failures – script errors, missing local files, network timeouts, blocked hosts, blocked links, unsupported asset types, refused frames (see [Frames](#frames)) – accumulate quietly into a badge that carries a count. Opening the badge lists the individual failures with enough detail to identify the cause. Blocked addresses additionally appear in the permission band described above. Nothing interrupts the page; the badge is the single place failures gather. A page on a network drive or in WSL adds one entry saying live refresh is limited there: changes made from another machine or inside Linux may raise no event, so Erfana checks the page when you switch to it or back to the window, and every 2 seconds while it is visible.

The badge belongs to the page on screen. When a link opens another page in the same tab, or a reload finishes, the badge shows that page's failures only; a `#section` jump within the page keeps it as it is.

## Accepted risks

Shipping a format that executes real code is a deliberate trade-off with risks that are accepted rather than eliminated – the allowlist being a speed bump not a wall, known breakage on external/network volumes and same-project-in-two-windows, a permanent Chromium security surface, and exfiltration channels no chokepoint can observe. These are stated plainly in [Security § HTML preview](../security.md#html-preview); consult that section before relying on the sealed box for anything sensitive.
