### Changed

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

### Removed

- **The browser's status bar and More menu.** Their contents moved to the toolbar's second row, the
  label and the messages. (#530)
- **The comment window beside the page, and F6 to move between it and the page.** (#530)

### Internal

- **One write path for prompts.** The renderer hands a prompt to `terminal:sendPrompt`; main checks the
  terminal, pastes, waits for the paste to settle, checks again and presses Enter. The terminal header's
  unused `TerminalToolbar`, the unused `new-on-thread` comment command, and a few test-only words are
  gone. `ERFANA_MENU_LAYER=0` / `1` turns the menu layer off or on. (#530)
