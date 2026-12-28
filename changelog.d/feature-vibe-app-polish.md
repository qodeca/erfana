### Added

- **Source code tabs.** Every text file that has no preview opens as source, with colours for its language. The tab
  saves by itself and has a **Wrap lines** button. **Open as source** is in the toolbar of the Markdown, HTML and SVG
  previews, at the same place in each, on the screen of a page or an SVG that cannot be shown, and in the project tree's menu for every text file; **Open preview** in the source tab goes back.
- **Full width Markdown preview.** A button above the page fills the pane, for that tab only, and keeps your reading place. **Settings > Editor** has
  the default.
- **Terminal font size.** **Settings > Terminal** sets it from 10 to 24 px; an open terminal changes at once.
- **File > Open project and File > Change project.** They work with a minimized window too.

### Changed

- **The Home tab shows as many recent projects as fit.** Erfana keeps 50 instead of five, and a taller window shows more.
- **A tab is as wide as its name** while there is room, and a link to a picture in a Markdown preview opens the image
  viewer.
- **In a narrow HTML preview the two buttons that open the page in a browser leave the toolbar.** Find and Open as
  source stay.
- **A slow file says that it loads.** The source and Markdown preview tabs show the file's name after a short wait.

### Removed

- **The Editor Only, Split Horizontal and Split Vertical views of a Markdown file**, with their linked scrolling. The
  preview and the source are two tabs now.

### Fixed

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

### Internal

- **The manual test projects live in `.local/erfana-manual`** of the checkout, not in the home folder.
