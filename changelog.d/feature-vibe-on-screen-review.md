### Added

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

- **In Select mode a right-click on the selected part opens its menu,** in the browser tab and in both previews.
  A right-click anywhere else still does nothing. The "…" button stays in view while the menu is open and
  moves with the page.
- **A new browser tab puts the cursor in the address field,** and the address text is larger.
- **Find closes when you leave a Markdown or HTML preview tab,** so another tab no longer shows its words and count.

### Fixed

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

### Internal

- **Manual test cases for the whole app, written for an agent with a computer-use tool.** `docs/testing/manual/`
  has the rules, the setup of a machine, a map of the screen, a short smoke set and a chapter for each
  part. `npm run manual` makes and resets the test projects, runs the test servers, keeps the tester's
  settings and saved key, and prints only the cases that a tester asks for.
