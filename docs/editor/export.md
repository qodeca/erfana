# Export (PDF & DOCX)

Export markdown documents to PDF and DOCX formats with Mermaid diagram support. Unsaved changes in the file's source code tab are saved first, and the export waits until the preview shows them; if that is not possible, it stops with an error message.

## PDF export

Converts markdown preview to print-optimized PDF using Electron's print-to-PDF.

### Features

- **A4 page size** with print margins (`margin: 20mm 15mm 25mm 15mm` – 20mm top, 25mm bottom, 15mm sides; `PdfService.ts`)
- **Print-friendly styling**: White background, serif fonts, dark text
- **Vector Mermaid diagrams**: Diagrams remain scalable (not rasterized)
- **Page break control**: Headings stay with following content
- **Orphan/widow control**: Minimum 3 lines at page breaks

### Workflow

1. Click **Export to PDF** in the Markdown preview toolbar (the source code tab has no export)
2. Native save dialog opens
3. Preview content rendered with print stylesheet
4. PDF generated via `BrowserWindow.webContents.printToPDF()`
5. File saved to selected location

### Limitations

- Print colors may vary by system (uses `-webkit-print-color-adjust: exact`)
- External images must be accessible during export

## DOCX export

Converts markdown preview to Word document using `@turbodocx/html-to-docx`. The conversion runs in a **killable Electron `utilityProcess` child**, so a malformed image cannot freeze the main process — a hung conversion is terminated at the timeout. Remote `http(s)`/protocol-relative images are stripped from the HTML before conversion (SSRF prevention), and the conversion process refuses the network; `data:` URIs and local/relative images are kept.

### Features

- **Word-compatible format**: Opens in Microsoft Word, Google Docs, LibreOffice
- **Mermaid as PNG**: Diagrams converted to high-resolution images before export
- **Paragraph formatting**: Headings, lists, code blocks preserved
- **Isolated conversion**: runs in a killable `utilityProcess` with a conversion timeout
- **Remote images stripped**: `http(s)` image sources removed before export (SSRF prevention); a warning toast reports how many were skipped
- **Export lock**: Prevents concurrent exports

### Workflow

1. Click **Export to Word** in the Markdown preview toolbar
2. Mermaid diagrams pre-converted to PNG in renderer
3. Native save dialog opens
4. Remote `http(s)` images stripped from the HTML (parse5); content wrapped in a document shell
5. HTML converted to DOCX in the isolated `utilityProcess` child (killed on timeout)
6. File written to disk; a warning toast appears if any remote images were skipped

### Limitations

- Complex layouts may not translate perfectly
- Some CSS styling not supported in DOCX format
- Remote (`http(s)`) images are not embedded — they are stripped before export; use local or embedded (`data:`) images

### Before you change or replace the library

[#759](https://github.com/qodeca/erfana/issues/759) tracks the replacement.

- **Keep both guards.** `docxImageStrip.ts` removes remote images and counts them for the toast, but it is not enough alone. `refuseNetwork.ts` is the guard that holds. Why: [security.md § Document export security](../security.md#document-export-security).
- **In the child process `fs.existsSync` always answers `false`.** `refuseNetwork()` does this, so that a style sheet cannot `@import` a file. A library that needs `existsSync` breaks there without a clear error.
- **Do not set `skipHTMLMinify`.** The minify step removes the white space between the tags. A replacement must do that too, but not with `html-minifier-terser`, which has open advisories. Without the step the Word file was about 45% larger and had many empty paragraphs (one trial on 1 January 2027).
- **A network test against `127.0.0.1` proves nothing for the library.** It refuses private addresses by itself. Use a made-up public host name and record the connection attempts. First show that the attempt happens without the guard. Extend `refuseNetwork.test.ts` before you write a new test.
- **The end-to-end tests check little.** `e2e/source-code-tab.e2e.ts` reads the text of the Word file. The specs in `e2e/guide-tasks/` check only that a file is written. None checks tables, lists, images or diagrams; `docx-convert.tableBorders.test.ts` is a unit test for the table borders. After a change, also run the `EX-S1` cases about Word in the [manual test book](../testing/manual/images-import-export.md). `EX-S1.15` needs a person, who opens the file in a word processor.

## Toolbar icons

| Icon | Action | Keyboard |
|------|--------|----------|
| PDF icon | Export to PDF | - |
| Word icon | Export to DOCX | - |

## Implementation

| Component | Location |
|-----------|----------|
| PDF Service | `src/main/services/PdfService.ts` |
| DOCX Service | `src/main/services/DocxService.ts` |
| DOCX conversion (main-side prep) | `src/main/services/HtmlToDocxConverter.ts` (strips remote images, wraps, delegates) |
| DOCX conversion (isolated) | `src/main/services/docx/` — `docxImageStrip.ts` (parse5 SSRF strip), `DocxConvertProcessAdapter.ts` (utilityProcess lifecycle), `docx-convert.process.ts` (child entry), `refuseNetwork.ts` (closes the network for the child) |
| Export handlers hook | `src/renderer/src/components/Editor/fileTab/hooks/useExportHandlers.ts` |
| IPC handlers | `src/main/ipc/pdf-handlers.ts`, `src/main/ipc/docx-handlers.ts` |

---

See: [Editor](./README.md) | [Mermaid Viewer](./mermaid-viewer.md)
