<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Images, import, transcription and export

Test the image viewer, the import of documents and text files, the transcription of recordings, and every export.

Read [the rules](./README.md) first. Three notes for this chapter:

- **System dialogs.** Imports and exports open a file dialog of the system. If your tool cannot use it, mark the case **Person**.
- **Run the echo agent.** Each finished import sends the **Organize Import** prompt. Type `tee ../prompt.log` in the terminal before you import, so that no real agent moves your files. See [terminal](./terminal.md).
- **Privacy.** With the **OpenAI** backend the recording leaves the computer. Use only the test recordings, and use a real key only in the cases marked **Person**.

Save every export in the folder `../exports`, so that you can check it and delete it.

## IMG-S1 – Open an image and read its details

**Start:** the project is open and no image tab is open. **Covers:** IMG-01, IMG-02

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| IMG-S1.1 | 1 | Agent | Click `images/photo.png` in the tree | The picture opens in the image viewer in its own tab |
| IMG-S1.2 | 2 | Agent | Read the left part of the toolbar | It shows 1200 and 800 as dimensions, the file size, the format PNG and the time of the last update |
| IMG-S1.3 | 2 | Agent | Open `photo.jpg`, `photo.webp` and `photo.bmp`, one by one | Each one shows the same picture |
| IMG-S1.4 | 2 | Agent | Open `anim.gif` | The picture shows and moves |
| IMG-S1.5 | 2 | Agent | Open `logo.svg` | The drawing shows with sharp edges, also after a zoom |
| IMG-S1.6 | 2 | Agent | Open `multi.ico` | The icon shows |
| IMG-S1.7 | 2 | Agent | Open `broken.png` | An error shows with **Reload**, in place of the picture |
| IMG-S1.8 | 3 | Agent | Make the editor area narrow | The buttons and the details stay usable; nothing covers the picture |

## IMG-S2 – Zoom, move and full screen

**Start:** `images/photo.png` is open and the picture was clicked. **Covers:** IMG-03, IMG-06, KEY-18, KEY-22

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| IMG-S2.1 | 2 | Agent | Click **Zoom in** two times, then **Zoom out** | The percentage and the picture grow, then shrink |
| IMG-S2.2 | 2 | Agent | Click the percentage | The zoom is 100% |
| IMG-S2.3 | 2 | Agent | Zoom in, then click **Fit to view** | The whole picture is visible |
| IMG-S2.4 | 2 | Agent | Press <kbd>+</kbd>, <kbd>=</kbd>, <kbd>-</kbd> | The zoom goes in, in, out |
| IMG-S2.5 | 2 | Agent | Press <kbd>0</kbd>, then <kbd>F</kbd> | 100%, then the picture fits; <kbd>F</kbd> does not open full screen |
| IMG-S2.6 | 2 | Agent | Put the pointer on one corner of the picture and turn the wheel | The corner stays under the pointer while the picture grows |
| IMG-S2.7 | 2 | Agent | Zoom in, then drag the picture | The picture moves with the pointer |
| IMG-S2.8 | 2 | Agent | Zoom in and press the four arrow keys | The picture moves in four directions |
| IMG-S2.9 | 2 | Agent | Double-click the picture two times, with a pause | It changes between fit and 100% |
| IMG-S2.10 | 3 | Agent | Click **Zoom in** until the button is greyed out | The zoom stops at 1000% |
| IMG-S2.11 | 2 | Agent | Click **Full screen**. Press <kbd>Esc</kbd> | The picture fills the window with its own toolbar, then the tab is back |
| IMG-S2.12 | 3 | Agent | Open full screen and click **Exit full screen** | The tab is back |

## IMG-S3 – The file changes on disk

**Start:** `images/live.png`, a copy of `photo.png`, is open. Use another terminal app for the commands. **Covers:** IMG-05, IMG-07

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| IMG-S3.1 | 1 | Agent | Run `cp images/other.png images/live.png` | The new picture shows with no click, and **Reloaded from disk** shows for a moment |
| IMG-S3.2 | 1 | Agent | Run `rm images/live.png` | A banner says "live.png was deleted, renamed or moved on disk." and the tab title has **(deleted)** |
| IMG-S3.3 | 2 | Agent | Run `cp images/photo.png images/live.png` | In about 2 seconds the banner goes away and the picture shows |
| IMG-S3.4 | 2 | Agent | Delete the file again. Click **Close tab** in the banner | The tab closes |
| IMG-S3.5 | 2 | Agent | Open `small.bmp`. Run `cp ../sources/big.bmp images/small.bmp` | A notice says that the file is too large (limit 50 MB) and the old picture stays |
| IMG-S3.6 | 3 | Agent | Run `cp images/photo.bmp images/small.bmp`. If the notice stays, click **Reload** | The picture shows and the notice is gone |
| IMG-S3.7 | 3 | Agent | Open all 101 pictures of `images/many`. Look at the last one | A notice says that too many files are open to follow this one live |
| IMG-S3.8 | 3 | Agent | Close one of the other tabs. Change the file of the last picture | The last tab shows the change live |
| IMG-S3.9 | 3 | Person | Open a project on a network drive and open an image | A notice says that live refresh is limited, with **Dismiss** |
| IMG-S3.10 | 2 | Agent | In the terminal run `echo images/photo.png` and click the path | The image viewer opens the picture |

## EX-S1 – Export Markdown to PDF and Word

**Start:** `docs/export.md` is open in **Split Vertical (Side by Side)**. **Covers:** EX-01

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| EX-S1.1 | 1 | Agent | Click **Export to PDF**, choose `../exports` and save | The dialog offers `export.pdf`; then **PDF exported** says "Saved as export.pdf" |
| EX-S1.2 | 1 | Agent | Open `export.pdf` | It has the heading, the list, the table, the picture and the diagram; the text is dark on white; nothing is cut |
| EX-S1.3 | 1 | Agent | Click **Export to Word** and save | **DOCX exported** says "Saved as export.docx" |
| EX-S1.4 | 1 | Agent | Open `export.docx` in a word processor | It has the heading, the list, the table, the picture, and the diagram as a picture |
| EX-S1.5 | 2 | Agent | Click **Export to PDF**, then **Cancel** in the system dialog | No file is made and no message shows |
| EX-S1.6 | 2 | Agent | Choose **Editor Only**. Put the pointer on both export buttons | Both are greyed out and say "switch to preview or split mode" |
| EX-S1.7 | 2 | Agent | Choose **Preview Only** and export to PDF | The export works |
| EX-S1.8 | 1 | Agent | In split view type `LAST WORDS` at the end and click **Export to PDF** at once | The new words are in the PDF |
| EX-S1.9 | 2 | Agent | Export again to the same name. Choose to replace the file | The PDF is replaced and `docs/export.md` is not changed |
| EX-S1.10 | 2 | Agent | Export `docs/remote.md` to Word | **Remote images skipped** says that 1 remote image was not embedded |
| EX-S1.11 | 2 | Mac | Run `chmod 555 ../exports`. Export to PDF into it. Run `chmod 755 ../exports` | There is no new file, and a message says that it failed |
| EX-S1.12 | 2 | Agent | Make the editor narrow. Open **More actions** (…) | **Export to PDF** and **Export to Word** are in the menu and work |
| EX-S1.13 | 3 | Agent | Add a comment in the preview of `docs/export.md`. Export to PDF and to Word | No comment mark or comment text is in the files |

## EX-S2 – Export an HTML page to PDF

**Start:** `web/index.html` is open in the HTML preview. **Covers:** EX-02, KEY-07

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| EX-S2.1 | 1 | Agent | Click **Export to PDF** and save | **Preview exported** names the file |
| EX-S2.2 | 1 | Agent | Open the PDF | It shows the page with its text and its picture |
| EX-S2.3 | 2 | Agent | Press <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd> | The same save dialog opens; the HTML file is not changed |
| EX-S2.4 | 2 | Agent | Cancel the save dialog | No file is made and no message shows |

## EX-S3 – Export and copy an image

**Start:** `images/photo.png` is open. **Covers:** EX-03, IMG-04

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| EX-S3.1 | 2 | Agent | Open `photo.jpg`. Click **Export as PNG** and save | **PNG exported** says "Saved as photo.png"; the file is a PNG of 1200 × 800 |
| EX-S3.2 | 2 | Agent | Click **Export as PDF** and save | **PDF exported** shows; the PDF has one page with the whole picture |
| EX-S3.3 | 2 | Agent | Click **Copy to clipboard**. Paste in an image or text program | **Copied to clipboard** shows and the picture is pasted |
| EX-S3.4 | 2 | Agent | Open `anim.gif` and export it as PNG | The message has "first frame of 10" and the PNG is the first frame |
| EX-S3.5 | 2 | Agent | Open `logo.svg` and export it as PNG | The message has "rendered at 2x (400 x 200)" and the PNG has that size |
| EX-S3.6 | 2 | Agent | Open `multi.ico` and export it as PNG | The message has "64 x 64 of 2 sizes" and the PNG has that size |
| EX-S3.7 | 1 | Agent | Open `photo.png`. Export it as PNG over the same file | "That would overwrite the image you are exporting" shows and the file is not changed |
| EX-S3.8 | 2 | Agent | Click **Export as PDF** and cancel the save dialog | No file is made and no message shows |
| EX-S3.9 | 2 | Agent | Zoom in, open full screen and export as PNG | The whole picture is exported in its own size, not the part on the screen |
| EX-S3.10 | 2 | Agent | Keep the tab open, delete the file on disk and click **Export as PNG** | An error shows, and no file is made |

## IMP-S1 – Import a document

**Start:** the echo agent runs; the folder `import` does not exist; Erfana was started again. **Covers:** IMP-01, IMP-02, IMP-05, KEY-22

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| IMP-S1.1 | 1 | Agent | Click **Import a file** above the tree. Choose `../sources/report.pdf` | **Import document** opens with the name, the size and the type of the file |
| IMP-S1.2 | 2 | Agent | Read the options | **Enable OCR text recognition** is on, the language is English, **Generate page screenshots** is off and **Screenshot DPI** is greyed out at 150 DPI |
| IMP-S1.3 | 2 | Agent | Open **OCR language** | The list has 31 languages |
| IMP-S1.4 | 2 | Agent | Turn OCR off | **OCR language** is greyed out |
| IMP-S1.5 | 2 | Agent | Turn **Generate page screenshots** on. Open **Screenshot DPI** | The choices are 72, 150 and 300 DPI, and a line says that only the first 100 pages get a screenshot |
| IMP-S1.6 | 1 | Agent | Click **Cancel** | The dialog closes and there is no folder `import` |
| IMP-S1.7 | 1 | Agent | Import `report.pdf` with page screenshots on. Wait | Progress shows, then **Import complete** with the path `import/report.md` |
| IMP-S1.8 | 1 | Agent | Click **Done** | `report.md` opens and has the text of the PDF |
| IMP-S1.9 | 2 | Agent | Look at the terminal after **Done** | The prompt with the path of `report.md` was sent |
| IMP-S1.10 | 2 | Agent | Look in `import/screenshots/report` | There is one picture for each page |
| IMP-S1.11 | 2 | Agent | Import `report.pdf` again | The first `report.md` is not changed; the new file has another name |
| IMP-S1.12 | 2 | Agent | Open the dialog for another PDF | The choices of the last import are still set |
| IMP-S1.13 | 3 | Agent | Quit Erfana and start it again. Open the dialog | The choices are the default again |
| IMP-S1.14 | 2 | Agent | Import `scan.png` with OCR on | The text of the picture is in the Markdown file |
| IMP-S1.15 | 2 | Agent | Import `scan.png` with OCR off | An error starts with "Document has no text content."; **Retry** and **Dismiss** show |
| IMP-S1.16 | 3 | Agent | Import `pages.pdf` (101 pages) with page screenshots on | The Markdown file has the text of page 101, and there are 100 pictures |
| IMP-S1.17 | 2 | Agent | Start the import of `pages.pdf` and press <kbd>Esc</kbd> or click **Cancel** at once | The import stops and the dialog shows no result |
| IMP-S1.20 | 3 | Person | Import an Office document that needs more than 60 seconds | An error says "Document conversion timed out" and the name of the file. No cut file is in `import` |
| IMP-S1.18 | 2 | Person | Import a PDF with a password | "Document is password protected" shows, with **Retry** and **Dismiss** |
| IMP-S1.19 | 2 | Agent | Right-click the folder `docs` and choose **Import...**. Import `report.pdf` | The result is in the folder `import`, not in `docs` |

## IMP-S2 – Import text files

**Start:** the echo agent runs. **Covers:** IMP-02, IMP-04, IMP-05, KEY-05

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| IMP-S2.1 | 1 | Agent | Click **Import a file** and choose `../sources/note.txt` | **File imported** shows, there is no options dialog, and `import/note.txt` has the same text |
| IMP-S2.2 | 2 | Agent | Look at the terminal after IMP-S2.1 | The **Organize Import** prompt was sent one time |
| IMP-S2.3 | 2 | Agent | Import `empty.txt` | **Import failed** says "File has no content to import" |
| IMP-S2.4 | 2 | Agent | Import `huge.txt` (51 MB) | **Large file warning** offers **Import anyway** and **Skip** |
| IMP-S2.5 | 2 | Agent | Click **Skip** | There is no `import/huge.txt` |
| IMP-S2.6 | 2 | Agent | Import `huge.txt` again and click **Import anyway** | The file is in `import` |
| IMP-S2.7 | 3 | Agent | Import `toobig.txt` (251 MB) | **Import failed** says "File exceeds the maximum import size" |
| IMP-S2.8 | 2 | Agent | Select a folder in the tree. Press <kbd>⇧⌘I</kbd> / <kbd>Ctrl+Shift+I</kbd>. Choose two text files, then **Import** | A dialog offered **Move**, **Copy** and **Import**; **Import complete** says "Imported 2 files" |
| IMP-S2.9 | 2 | Agent | Look at the terminal after IMP-S2.8 | No **Organize Import** prompt was sent, because there were two files |
| IMP-S2.10 | 2 | Agent | With the same shortcut import `note.txt`, `report.pdf` and `speech.mp3` together | Messages say that the document and the media file were skipped; only `note.txt` is imported |
| IMP-S2.11 | 3 | Agent | With the same shortcut import only `speech.mp3` | **Media files not supported in batch** shows and nothing is imported |
| IMP-S2.12 | 2 | Agent | From the file manager drag the 101 files of `images/many` onto a folder in the tree | **Too many files** shows and nothing is added |

## IMP-S3 – Office files and LibreOffice

**Start:** see each case. **Covers:** IMP-02, IMP-03

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| IMP-S3.1 | 2 | Agent | With LibreOffice installed, import `report.docx` and click **Done** | The Markdown file has the text of the document |
| IMP-S3.2 | 2 | Person | On a computer without LibreOffice click **Import a file** | Office files are not in the list; on macOS the dialog says why |
| IMP-S3.3 | 1 | Person | There, choose the type **All Files** and `report.docx` | **LibreOffice required** opens with **Open import tools** and **Close** |
| IMP-S3.4 | 2 | Person | Click **Open import tools** | Settings opens at **Import tools** |
| IMP-S3.5 | 1 | Person | Put the only copy of LibreOffice in a temporary folder that is in `PATH`. Import `report.docx` | **LibreOffice in an unsafe location** opens and says why; the copy is not run |

## TR-S1 – The transcription dialog

**Start:** the backend is **OpenAI** and no key is saved ([settings](./settings.md)). No case here sends audio. **Covers:** TR-01, TR-02, KEY-22

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TR-S1.1 | 2 | Agent | Click **Import a file** and choose `speech.mp3` | **Transcribe audio** opens with the name of the file |
| TR-S1.2 | 2 | Agent | Open **Language** | The list has 31 choices and **Auto-detect** is first |
| TR-S1.3 | 1 | Agent | Click **Start transcription** | An error says that no API key is configured and tells you to add it in Settings |
| TR-S1.4 | 2 | Agent | Click **Retry**, then **Dismiss** | The same error shows, then the dialog closes; `import` has no new file |
| TR-S1.5 | 2 | Agent | Choose `clip.mp4` | **Transcribe video** opens |
| TR-S1.6 | 2 | Agent | Choose `Polish` and click **Start transcription**. Click **Dismiss**. Open the dialog again | **Polish** is still selected |
| TR-S1.7 | 2 | Agent | Open the dialog and press <kbd>Esc</kbd> | The dialog closes and nothing starts |
| TR-S1.8 | 2 | Agent | Choose `speech.wav`, `speech.m4a`, `speech.ogg` and `speech.flac`, one by one. Click **Cancel** each time | The dialog opens for each format |
| TR-S1.9 | 2 | Agent | Choose `notaudio.mp3` | **Invalid audio file** shows and the dialog does not open |

## TR-S2 – Transcribe on this computer

**Start:** the backend is **Local (whisper.cpp)** and the **Tiny** model is ready; the echo agent runs. macOS or Windows x64. **Covers:** TR-01, TR-02, TR-03, TR-04

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TR-S2.1 | 1 | Agent | Transcribe `speech.mp3` | Progress shows, then **Transcription complete** with the path in `import` |
| TR-S2.2 | 1 | Agent | Click **Done** | `speech.md` opens; it has the spoken words and `transcription_backend: local` at the top |
| TR-S2.3 | 2 | Agent | Look at the terminal after **Done** | The **Organize Import** prompt was sent |
| TR-S2.4 | 1 | Person | Turn the network off. Transcribe `speech.wav` | It works, so no audio left the computer |
| TR-S2.5 | 2 | Agent | Transcribe `clip.mp4` | The Markdown file has the words and `type: video` |
| TR-S2.6 | 2 | Agent | Transcribe `long.mp3` (9 minutes) | The progress names a chunk, such as "chunk 1 of 2" |
| TR-S2.7 | 1 | Agent | Start `long.mp3` again and click **Cancel** | The work stops and `import` has no new file for it |
| TR-S2.8 | 2 | Agent | Transcribe `silent.mp4` | An error says that the video has no audio track |
| TR-S2.9 | 2 | Agent | In Settings choose a model that is not downloaded. Transcribe `speech.mp3` | An error says that the model is not there; nothing is sent to OpenAI |

## TR-S3 – Transcribe with OpenAI

**Start:** a real key with a small budget is saved; the backend is **OpenAI**. These cases cost money. **Covers:** TR-03, TR-04

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TR-S3.1 | 1 | Person | Transcribe `speech.mp3` | The transcript is correct and its top part has `transcription_backend: openai` |
| TR-S3.2 | 1 | Person | Watch the network with a monitor. Transcribe one file with **OpenAI** and one with **Local** | Audio goes to `api.openai.com` only for the first one |
| TR-S3.3 | 2 | Person | Transcribe `long.mp3` | The progress names the chunks and the text has no gap at 8 minutes |
| TR-S3.4 | 2 | Person | Save a wrong key and transcribe | An error says that the key is not valid and points to Settings |
| TR-S3.5 | 2 | Person | Turn the network off and transcribe. Turn it on and click **Retry** | First an error with **Retry**; then the transcript |
| TR-S3.6 | 1 | Person | Search `~/.erfana/logs/combined.log` for the key and for words of the transcript | Neither is in the log |

## Test data

The folder `sources` is outside the project, next to it. `ffmpeg` and LibreOffice (`soffice`) make most files.

| File | Content or how to make it |
|---|---|
| `images/photo.png` | `ffmpeg -f lavfi -i testsrc=s=1200x800 -frames:v 1 photo.png` |
| `images/photo.jpg`, `photo.bmp`, `small.bmp`, `live.png` | `ffmpeg -i photo.png photo.jpg`, and the same for `.bmp`; copy `photo.bmp` to `small.bmp` and `photo.png` to `live.png` |
| `images/photo.webp` | `soffice --headless --convert-to webp photo.png` |
| `images/other.png` | `ffmpeg -f lavfi -i color=c=blue:s=600x400 -frames:v 1 other.png` |
| `images/anim.gif` | 10 frames: `ffmpeg -f lavfi -i testsrc=s=320x240:r=5:d=2 anim.gif` |
| `images/multi.ico` | Two sizes: `ffmpeg -i photo.png -map 0 -map 0 -s:0 16x16 -s:1 64x64 multi.ico` |
| `images/logo.svg` | `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="green"/><circle cx="50" cy="50" r="30" fill="white"/></svg>` |
| `images/broken.png` | `echo "not a picture" > broken.png` |
| `images/many/` | `for i in $(seq 1 101); do cp images/photo.png images/many/p$i.png; done` |
| `docs/export.md` | A heading, a list, a table, `![photo](../images/photo.png)` and a small Mermaid flowchart |
| `docs/remote.md` | One line of text and `![remote](https://example.com/a.png)` |
| `web/index.html` | A page with a heading, some text and a local picture |
| `sources/note.txt`, `note2.txt` | One line in each |
| `sources/empty.txt` | An empty file: `touch empty.txt` |
| `sources/huge.txt` | 51 MB: `python3 -c "open('huge.txt','w').write(('x'*99+'\n')*540000)"` |
| `sources/toobig.txt` | 251 MB: `python3 -c "open('toobig.txt','w').write(('x'*99+'\n')*2640000)"` |
| `sources/big.bmp` | 60 MB: `ffmpeg -f lavfi -i color=c=red:s=5000x4000 -frames:v 1 -pix_fmt bgr24 big.bmp` |
| `sources/report.docx`, `report.pdf`, `scan.png` | Write a few lines in `report.txt`; then `soffice --headless --convert-to docx report.txt`, the same with `pdf`, and with `png` (rename that one to `scan.png`) |
| `sources/pages.pdf` | 101 pages: `python3 -c "open('pages.txt','w').write('\f'.join('Page %d of the test' % i for i in range(1,102)))"`, then `soffice --headless --convert-to pdf pages.txt` |
| `sources/speech.mp3` | macOS: `say -o t.aiff "This is a short test recording."`, then `ffmpeg -i t.aiff speech.mp3`. Make `.wav`, `.m4a`, `.ogg` and `.flac` from it with `ffmpeg` |
| `sources/long.mp3` | 9 minutes: `ffmpeg -stream_loop 400 -i speech.mp3 -t 540 long.mp3` |
| `sources/clip.mp4` | `ffmpeg -f lavfi -i testsrc=d=3 -i speech.mp3 -shortest clip.mp4` |
| `sources/silent.mp4` | No sound track: `ffmpeg -f lavfi -i testsrc=d=3 silent.mp4` |
| `sources/notaudio.mp3` | `echo "not audio" > notaudio.mp3` |
