### Fixed

- **A file changed again right after its last change shows sooner.** An open editor or image tab waited up to 250 ms and then checked the file a second time; it now waits at most 200 ms, and skips the second check when nothing has written since. ([#727](https://github.com/qodeca/erfana/issues/727))
- **The first key after a click in a web page is not lost.** The browser tab could show that the page has the keyboard and still drop what you typed, for example the first Ctrl+C. ([#721](https://github.com/qodeca/erfana/issues/721))
- **A selected element in the browser tab gets its "…" button also when the page is slow to say where the element is.** Before, the page was paused too early and the button did not come. ([#720](https://github.com/qodeca/erfana/issues/720))
- **Erfana leaves the page size alone while DevTools is open.** A late answer from the page could still send Erfana's phone or tablet values again. ([#710](https://github.com/qodeca/erfana/issues/710))
- **The pin of a saved comment shows a little sooner in the HTML preview.** The page reloads as soon as the comment is saved, not when the file watcher reports it. ([#683](https://github.com/qodeca/erfana/issues/683))
- **An open file is followed on when a program deletes and writes it several times in a row**, as a branch switch can do. Before, a file that was missing at the wrong moment counted as deleted at once. ([#701](https://github.com/qodeca/erfana/issues/701))
- **The Refresh button of the project tree keeps the keyboard focus** while Erfana reads the files or the Git state in the background.
