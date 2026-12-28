### Added

- **A menu of hidden tabs.** When the tabs do not fit, the list of the rest looks and works like the other menus.
- **Save in the question about unsaved text.** Closing a tab, closing several and quitting now offer **Save**,
  **Don't save** and **Cancel**. Several files get one question, with their names.

### Changed

- **Hidden folders work in the HTML preview.** A page in a folder such as `.claude` runs, and a page can load files from
  it. Files that can hold secrets, such as `.env`, `.git`, `.ssh` and keys, stay closed, and so does `.erfana`.
- **A web page's message box no longer locks Erfana.** In a browser tab it shows as a row above the page. In a
  pop-up it is a box on that window only. From the third box on you can stop them. A white dot marks a tab whose page waits.
- **Replace moves the old file or folder to the Trash**, also for files from Finder or Explorer. The question says so.
- **A drag in the project tree asks before it replaces**, like a paste does.
- **An open tab follows its file** when you rename or move the file or its folder.
- **The smallest window is 860 × 500**, so that all panels stay usable.
- **Esc closes a full-screen diagram**, unless its edit panel is open.

### Fixed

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

### Internal

- **Four patches to the Markdown parser keep its work in line with the length of the text.** See
  `docs/build/dependencies.md`.
