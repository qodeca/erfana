### Changed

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

### Removed

- **The browser's actions panel, its Parent element and Child element buttons, and the target
  chooser.** Arrow keys refine the outline before the menu opens; inside the menu they move between its
  items. A send goes to the terminal you used last. (#509)
