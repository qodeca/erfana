<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Terminal, agent status and prompts

Test the terminal, its links, captures and drops, the Claude Code status bar, and the prompts that Erfana sends to an agent.

Read [the rules](./README.md) first. Three notes for this chapter:

- **The echo agent.** Most prompt cases need no real agent. Type `tee ../prompt.log` in the terminal and press <kbd>Enter</kbd>. Erfana sees a running program and sends the prompt to it. `tee` shows each prompt and saves it in `../prompt.log`, so you can read on disk what was sent. Marks such as `[200~` around the text are normal. Stop it with <kbd>⌃C</kbd> / <kbd>Ctrl+C</kbd>.
- **Links.** `./print-links.sh` prints one line for each kind of link. A link shows an underline when the pointer is on it.
- **Once per session.** Two warnings come only one time. Scenarios TERM-S4 and TERM-S6 must start in a fresh Erfana window.

## TERM-S1 – Open the terminal and run a command

**Start:** the test project is closed; its terminal was not closed by hand. **Covers:** TERM-01, KEY-02, KEY-03

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TERM-S1.1 | 1 | Agent | Open the test project | The **Terminal** panel opens on the right and shows a shell prompt |
| TERM-S1.2 | 1 | Agent | Type `pwd` (Windows: `Get-Location`) and press <kbd>Enter</kbd> | The terminal prints the project folder |
| TERM-S1.3 | 2 | Agent | Click the editor area. Press <kbd>⌘J</kbd> / <kbd>Ctrl+J</kbd> two times, and take a screenshot after each press | The terminal hides, then shows again with the old output |
| TERM-S1.4 | 2 | Agent | Click **Terminal** in the right activity bar | The terminal hides |
| TERM-S1.5 | 2 | Agent | Close the terminal. Open `docs/guide.md` from the tree | The terminal stays closed |
| TERM-S1.6 | 2 | Agent | Close the terminal. Open another project | The terminal opens for the new project |
| TERM-S1.7 | 3 | Agent | Type `echo "┌─┐ zażółć 0O 1lI"` and press <kbd>Enter</kbd> | Box lines join, Polish letters are correct, and all letters have the same width |
| TERM-S1.8 | 2 | Agent | Print a long line: `printf 'word %.0s' {1..80}`. Drag the left edge of the panel to make it narrow, then wide | The text wraps again to the new width; no letters are cut |
| TERM-S1.9 | 1 | Agent | Run `sleep 60`. With nothing selected, press <kbd>⌃C</kbd> / <kbd>Ctrl+C</kbd> | The command stops and the prompt is back |

## TERM-S2 – Use the header buttons

**Start:** the terminal is open and wide, with a shell prompt. **Covers:** TERM-02, TERM-12, KEY-03

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TERM-S2.1 | 3 | Agent | Put the pointer on each header button and wait | Tooltips: **Capture screen**, **Capture window**, **Capture area**, **Capture photo**, **Lock scroll to bottom**, **Restart terminal**, **Scroll to bottom**, and **Maximize terminal** with its shortcut |
| TERM-S2.2 | 2 | Agent | Run `seq 1 500`. Scroll up to the first lines. Click **Scroll to bottom** | The last line, 500, and the prompt show |
| TERM-S2.3 | 2 | Agent | Click **Lock scroll to bottom**. Run `seq 1 500`. Turn the mouse wheel up | The view stays at the last line |
| TERM-S2.4 | 2 | Agent | With the lock on, put the pointer on the button; click **Disable scroll lock**. Turn the wheel up | The view scrolls up |
| TERM-S2.5 | 2 | Agent | Click **Maximize terminal**; click it again | The terminal covers the editor, then the old layout is back |
| TERM-S2.6 | 2 | Agent | Close the terminal. Press <kbd>⇧⌘M</kbd> / <kbd>Ctrl+Shift+M</kbd> | The terminal opens maximized |
| TERM-S2.7 | 2 | Agent | With the terminal maximized, click `docs/guide.md` in the tree | The editor layout is back and the file shows |
| TERM-S2.8 | 2 | Agent | Make the panel narrow step by step | **Scroll to bottom**, **Restart terminal** and **Lock scroll to bottom** move first into the **More actions** (…) menu |
| TERM-S2.9 | 2 | Agent | In the narrow panel, open **More actions** and choose **Scroll to bottom** after a scroll up | The menu item works as the button does |
| TERM-S2.10 | 2 | Agent | Wait 25 seconds at an idle prompt. Click **Restart terminal** | A new, empty shell starts with no question |
| TERM-S2.11 | 1 | Agent | Run `ls`. Click **Restart terminal** at once | **Restart terminal?** opens and says that the terminal was in use moments ago |
| TERM-S2.12 | 1 | Mac | Run `sleep 300`. Wait 25 seconds. Click **Restart terminal** | **Restart terminal?** opens and says that a program is running |
| TERM-S2.13 | 1 | Mac | In the dialog of TERM-S2.12, press <kbd>Enter</kbd> and touch nothing else | **Cancel** had the focus: the dialog closes and `sleep` still runs |
| TERM-S2.14 | 2 | Mac | Open the dialog again. Click **Restart** | The program ends and a new shell starts |
| TERM-S2.15 | 1 | Person | Start `claude` and wait for the status bar. Click **Restart terminal**, then **Cancel** | The question names Claude Code; after **Cancel** the session goes on |
| TERM-S2.16 | 3 | Win | Run `Start-Sleep 300`. Wait 25 seconds. Click **Restart terminal** | The terminal restarts with no question (a known limit on Windows) |

## TERM-S3 – Copy and paste

**Start:** a shell prompt; `web/clipboard.html` is open in a browser tab of Erfana. **Covers:** TERM-09, TERM-15, KEY-15, KEY-26

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TERM-S3.1 | 2 | Agent | Select no text. Right-click an empty place in the terminal | The menu has **Copy** (greyed out) and **Paste**, each with its shortcut |
| TERM-S3.2 | 1 | Agent | Run `echo copy-me`. Double-click `copy-me`. Right-click it and choose **Copy**. Right-click and choose **Paste** | `copy-me` is typed at the prompt |
| TERM-S3.3 | 1 | Agent | Select a word. Press <kbd>⌘C</kbd> / <kbd>Ctrl+C</kbd>, then <kbd>⌘V</kbd> / <kbd>Ctrl+V</kbd> | The word is typed one time |
| TERM-S3.4 | 2 | Agent | Select a word. Press <kbd>⌃⇧C</kbd> / <kbd>Ctrl+Shift+C</kbd>, then <kbd>⌃⇧V</kbd> / <kbd>Ctrl+Shift+V</kbd> | The word is typed one time |
| TERM-S3.5 | 2 | Win | Copy a word. Press <kbd>Shift+Insert</kbd> in the terminal | The word is typed |
| TERM-S3.6 | 2 | Agent | Click the terminal. Press <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd>. Press <kbd>↓</kbd>, then <kbd>Enter</kbd> | The menu opens at the terminal cursor and **Paste** works from the keyboard |
| TERM-S3.7 | 3 | Agent | Open the menu with <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd>. Press <kbd>Esc</kbd>. Type `a` | The menu closes and the letter arrives in the terminal |
| TERM-S3.8 | 1 | Agent | In `clipboard.html` click **Copy two lines**. Paste in the terminal | **Paste text a web page copied?** opens; the line break shows as `⏎`; nothing is typed yet |
| TERM-S3.9 | 1 | Agent | In that dialog click **Cancel** | Nothing is typed in the terminal |
| TERM-S3.10 | 1 | Agent | Paste again and click **Paste** | The text is typed |
| TERM-S3.11 | 2 | Agent | In `clipboard.html` click **Copy one line**. Paste in the terminal | The text is typed with no question |
| TERM-S3.12 | 2 | Agent | In another app copy two lines of text. Paste in the terminal | The text is typed with no question, because no web page in Erfana wrote it |
| TERM-S3.13 | 1 | Agent | In another app select two lines of text and drag them onto the terminal | **Drop text from outside Erfana?** opens with **Drop** and **Cancel** |
| TERM-S3.14 | 3 | Agent | Run `vim docs/guide.md`, type `:set mouse=a` and press <kbd>Enter</kbd>. Drag over some words. Right-click them | **Copy** is not greyed out; it copies the words that vim shows as selected |

## TERM-S4 – Open web links

**Start:** a fresh Erfana window; the page server runs; `./print-links.sh` was run. **Covers:** TERM-14, KEY-26

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TERM-S4.1 | 1 | Agent | Click the address in the line `web` | The page opens in a new browser tab of Erfana |
| TERM-S4.2 | 2 | Agent | Hold <kbd>⌘</kbd> / <kbd>Ctrl</kbd> and click the address | The page opens in the default browser of the system; Erfana opens no tab |
| TERM-S4.3 | 2 | Agent | Select no text. Right-click the address | Below **Copy** and **Paste** the menu has **Open link in new tab**, **Open link in system browser** and **Copy link address**; no page opens |
| TERM-S4.4 | 2 | Agent | In that menu choose **Copy**, then paste in the terminal | The whole address is typed |
| TERM-S4.5 | 2 | Agent | Right-click the address; choose **Open link in new tab** | The page opens in a new browser tab |
| TERM-S4.6 | 2 | Agent | Right-click the address; choose **Open link in system browser** | The page opens in the default browser of the system |
| TERM-S4.7 | 3 | Agent | Put the pointer on the last letter of the address, then one letter to the right | The underline covers exactly the address and stops at its last letter |
| TERM-S4.8 | 1 | Agent | Click **Open the report** in the line `hyperlink` | A question names the real address, `http://127.0.0.1:8124/target.html`, and warns that the link could be dangerous |
| TERM-S4.9 | 1 | Agent | In the question choose **Cancel**. Click the link again | No page opened, and the question comes again |
| TERM-S4.10 | 2 | Agent | Accept the question. Close the tab. Click the link again | The page opens each time; the second click does not ask |
| TERM-S4.11 | 2 | Agent | Right-click **Open the report**; choose **Copy link address**; paste in the terminal | The real address is typed, not the words "Open the report" |
| TERM-S4.12 | 2 | Agent | In a fresh window print the links again. Right-click **Open the report** and choose **Open link in new tab** | The same question comes before the page opens |

## TERM-S5 – Open project files from the output

**Start:** `./print-links.sh` was run; no file tab is open. **Covers:** TERM-07, IMG-07, KEY-21, KEY-22

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TERM-S5.1 | 1 | Agent | Click the path in the line `file` | `docs/guide.md` opens in the editor |
| TERM-S5.2 | 2 | Agent | Click the path in the line `at` (`@docs/guide.md`) | `docs/guide.md` opens |
| TERM-S5.3 | 2 | Agent | Click the path in the line `range` (`docs/guide.md:3-5`) | `docs/guide.md` opens |
| TERM-S5.4 | 2 | Agent | Click the path in the line `image` | `photo.png` opens in the image viewer |
| TERM-S5.5 | 2 | Agent | Click the path in the line `missing` | It has no underline and nothing opens |
| TERM-S5.6 | 2 | Agent | Click the name in the line `same` | A dialog titled **Multiple files match "same-name.md"** lists the files in `docs` and `notes` |
| TERM-S5.7 | 2 | Agent | In the dialog press <kbd>↓</kbd>, then <kbd>Enter</kbd> | The second file opens |
| TERM-S5.8 | 3 | Agent | Open the dialog again. Press <kbd>⌘C</kbd> / <kbd>Ctrl+C</kbd>. Click **Cancel**. Paste in the terminal | The full path of the selected file is typed and no file opened |
| TERM-S5.9 | 2 | Agent | Open the dialog again. Press <kbd>Esc</kbd> | The dialog closes and no file opens |
| TERM-S5.10 | 2 | Agent | Select no text. Right-click the path in the line `file` | The menu adds **Open** and **Reveal in Finder** / **Reveal in Explorer**; the file does not open |
| TERM-S5.11 | 2 | Agent | In that menu choose **Reveal in Finder** / **Reveal in Explorer** | The file manager shows `guide.md` selected |
| TERM-S5.12 | 3 | Agent | Right-click the name in the line `same`; put the pointer on **Reveal in Finder** / **Reveal in Explorer** | The item is greyed out and says "Erfana doesn't know yet which file this is. Open it first." |
| TERM-S5.13 | 2 | Agent | Make the panel so narrow that the path in the line `file` breaks over two rows. Click the part in the second row | The underline covers both rows and `docs/guide.md` opens |
| TERM-S5.14 | 2 | Agent | Run `cp docs/guide.md docs/gone.md; echo docs/gone.md`. Put the pointer on the path. In another terminal app delete `docs/gone.md`. Click the path within 30 seconds | The message **File not found** says "The file no longer exists." |

## TERM-S6 – Open files outside the project

**Start:** a fresh Erfana window; `./print-links.sh` was run; the files in `../outside` exist. **Covers:** TERM-07

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TERM-S6.1 | 1 | Agent | Click the path in the line `outside` | A system question asks **Open a file outside this project?**, shows the full path and says that your changes are saved to the file |
| TERM-S6.2 | 1 | Agent | Press <kbd>Enter</kbd> and touch nothing else | **Cancel** had the focus: the file does not open |
| TERM-S6.3 | 1 | Agent | Click the path again and choose **Open** | The question came again; now `plain.md` opens |
| TERM-S6.4 | 2 | Agent | Click the path in the line `home` (`~/erfana-manual-test.md`) | The file opens with no second question |
| TERM-S6.5 | 1 | Agent | In the tab of `plain.md` type `edited outside`. Wait 3 seconds. Read `../outside/plain.md` in another terminal app | The new words are in the file on disk |
| TERM-S6.6 | 2 | Agent | In another terminal app add a line to `../outside/plain.md` | The open tab shows the new line |
| TERM-S6.7 | 2 | Agent | Click the address in the line `fileurl` (`file://…`) | `plain.md` opens in Erfana, not in a browser |
| TERM-S6.8 | 2 | Agent | Click the path in the line `spaces` | The underline covers the whole name with its space, and `my notes.md` opens |
| TERM-S6.9 | 2 | Agent | Click the path in the line `polish` | `zażółć gęślą.md` opens |
| TERM-S6.10 | 2 | Agent | Click the path in the line `brackets` | `draft [v1] (old).md` opens |
| TERM-S6.11 | 2 | Agent | Click the path in the line `noext` | `NOTES`, a file with no extension, opens |
| TERM-S6.12 | 2 | Agent | Click the second row of the path under the line `broken` | The underline covers both rows and `broken-over-two-rows.md` opens |
| TERM-S6.13 | 1 | Mac | Click `/etc/hosts` in the line `system` | Nothing opens |
| TERM-S6.14 | 2 | Agent | Select no text. Right-click the path in the line `spaces` and choose **Copy**. Paste in the terminal | The full path is typed, with the space |
| TERM-S6.15 | 2 | Agent | In a fresh window print the links again. Right-click the path in the line `outside` and choose **Reveal in Finder** / **Reveal in Explorer** | The file manager shows the file, with no question |
| TERM-S6.16 | 1 | Agent | Accept the question in one window. Quit Erfana, start it again and click the path in the line `outside` | The question comes again: the answer was only for that session |

## TERM-S7 – Drop files into the terminal

**Start:** an empty shell prompt; a file manager window shows the project folder. **Covers:** TERM-08

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TERM-S7.1 | 2 | Agent | Drag `docs/guide.md` from the file manager over the terminal and hold it there | The terminal shows that it takes the drop |
| TERM-S7.2 | 1 | Agent | Release the file | The full path is typed in quotes; the command does not run |
| TERM-S7.3 | 1 | Agent | Type `cat`, then a space. Drop `../outside/my notes.md`. Press <kbd>Enter</kbd> | The content of the file prints, so the space was escaped |
| TERM-S7.4 | 2 | Agent | Start the echo agent. Drop two files together | Both paths arrive |
| TERM-S7.5 | 3 | Agent | Drag a file over the terminal, then out of it, and release it on the desktop | The drop mark goes away and nothing is typed |

## TERM-S8 – Capture the screen

**Start:** a shell prompt; no private window is on the screen; the system already allows screen capture, except in TERM-S8.8 to TERM-S8.11. **Covers:** TERM-03, TERM-04, TERM-05, KEY-22

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TERM-S8.1 | 2 | Agent | With one display, click **Capture screen** | **Screenshot captured** shows, and the path of a PNG file in quotes is typed; it does not run |
| TERM-S8.2 | 2 | Agent | Open the PNG file from TERM-S8.1 | It shows the whole screen |
| TERM-S8.3 | 2 | Person | With two displays, click **Capture screen**. Choose the second display and click **Capture** | **Select display** lists both displays with their sizes; the PNG shows the second one |
| TERM-S8.4 | 2 | Mac | Click **Capture window** and click a window | The system picker is used, and the PNG shows only that window |
| TERM-S8.5 | 2 | Agent | Click **Capture area** and drag a rectangle | The PNG shows only that area |
| TERM-S8.6 | 2 | Agent | Click **Capture area** and press <kbd>Esc</kbd> | Nothing is typed and no message shows |
| TERM-S8.7 | 2 | Agent | In a second Erfana window start the echo agent and capture an area there | The path arrives only in the terminal of that window |
| TERM-S8.8 | 1 | Person | On macOS remove the Screen Recording permission of the app and start it again. Click **Capture screen** | **Screen Recording permission needed** opens with **Close**, **Relaunch Erfana** and **Open Screen Recording settings** |
| TERM-S8.9 | 2 | Person | Click **Open Screen Recording settings** | System Settings opens at Screen Recording |
| TERM-S8.10 | 2 | Person | Allow the app. Click **Relaunch Erfana**. Capture again | Erfana starts again and the capture works |
| TERM-S8.11 | 3 | Person | Open the dialog without permission. Click **Close** | The dialog closes and nothing is typed |
| TERM-S8.12 | 2 | Win | Click **Capture window** | **Pick a window to capture** shows the windows with small pictures |
| TERM-S8.13 | 2 | Win | Choose a window with the arrow keys and press <kbd>Enter</kbd> | The PNG shows that window |
| TERM-S8.14 | 2 | Win | Open the picker. Close the window that you will choose. Choose it and click **Capture** | The message **Window unavailable** shows and nothing is typed |
| TERM-S8.15 | 3 | Win | Open the picker and click **Cancel** | The picker closes and nothing is typed |

## TERM-S9 – Take a camera photo

**Start:** a shell prompt; a camera that the app may use. **Covers:** TERM-06, KEY-22

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TERM-S9.1 | 2 | Person | Click **Capture photo**. Wait for the picture. Click **Capture** | **Photo captured** shows, and the path of a JPG file in quotes is typed |
| TERM-S9.2 | 2 | Person | Hold a page with text. Turn **Mirror preview (saved photo is never mirrored)** on. Capture | The preview is mirrored, but the text in the saved JPG reads normally |
| TERM-S9.3 | 2 | Person | With two cameras, choose the other one under **Camera** | The preview changes to that camera |
| TERM-S9.4 | 3 | Person | Turn the mirror on for one camera and off for the other. Close the dialog, open it and change between them | Each camera has its own mirror setting |
| TERM-S9.5 | 1 | Person | Open the dialog. Click **Cancel** | Nothing is typed and the light of the camera goes off |
| TERM-S9.6 | 2 | Person | Refuse the camera permission in the system. Click **Capture photo** | "Camera access denied. Please grant camera permission in your system settings." shows with **Refresh**; **Capture** is greyed out |
| TERM-S9.7 | 2 | Person | Unplug a USB camera while the preview runs | The dialog says that the camera is disconnected and offers **Refresh** |
| TERM-S9.8 | 3 | Person | Open the dialog, move the focus to **Cancel** with <kbd>Tab</kbd> and press <kbd>Enter</kbd> | The dialog closes and no photo is taken |

## TERM-S10 – Environment and error panels

**Start:** see each case. **Covers:** TERM-10, TERM-11

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TERM-S10.1 | 1 | Agent | Start Erfana from a shell with `CLAUDECODE=1` and `CLAUDE_CODE_TEST=1` set. In its terminal run `env` | Neither `CLAUDECODE` nor `CLAUDE_CODE_TEST` is in the list |
| TERM-S10.2 | 2 | Person | In a test copy of the source, make the `node-pty` package unusable (rename its folder in `node_modules`) and start the app | The panel says **Terminal not available** and has **Recheck** and **Copy fix command** |
| TERM-S10.3 | 3 | Person | In that panel click **Copy fix command** and paste in a text editor | The text is `npm rebuild node-pty --build-from-source` |
| TERM-S10.4 | 3 | Person | Click **Recheck** two times fast | The button is greyed out for about one second after a click |
| TERM-S10.5 | 2 | Win | Open a project in a folder named `R&D` | **Terminal error** says `cwd contains unsupported character "&"` |
| TERM-S10.6 | 2 | Win | From that project open a normal project | The terminal starts in the new project |

## TERM-S11 – The shell ends

**Start:** the terminal shows a shell prompt. **Covers:** TERM-01, TERM-02, PT-10.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TERM-S11.1 | 1 | Agent | Type `exit` and press <kbd>Enter</kbd>. Type `ls` | You can see that the shell ended. If nothing on the screen says so, report it: the user types into a dead terminal |
| TERM-S11.2 | 1 | Agent | Click **Restart terminal** | A new shell starts in the project folder |
| TERM-S11.3 | 1 | Agent | End the shell again, then send **Explain** from the editor | **Prompt not sent** shows. No prompt is lost without a word |
| TERM-S11.4 | 2 | Agent | Run `python3 -c "import os; os.kill(os.getppid(), 9)"` | The result is as in TERM-S11.1. The app works |

## TERM-S12 – Shells on Windows

**Start:** Windows; Erfana is closed. Set `$env:SHELL` to the shell before each start. **Covers:** TERM-01, TERM-08, TERM-09.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TERM-S12.1 | 1 | Win | Start Erfana with PowerShell, with Git Bash and with `cmd.exe`, one after the other. Print the current folder in each | Each shell starts in the project folder and shows its prompt |
| TERM-S12.2 | 1 | Win | In each shell drop a file with a space in its name after a print command (`cat`, `cat`, `type`) and press <kbd>Enter</kbd> | The file prints in each: the path is quoted for this shell |
| TERM-S12.3 | 2 | Win | In each shell make the panel narrow and wide some times | The text wraps correctly. Known limit: `cmd.exe` can show old start text again |
| TERM-S12.4 | 2 | Win | In each shell run a program and press <kbd>Ctrl+C</kbd> with nothing selected | The program stops |

## CC-S1 – See the context meter

**Start:** Claude Code is installed and signed in; a shell prompt in the project folder. These cases use a paid service. **Covers:** CC-01, CC-02, CC-03

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| CC-S1.1 | 2 | Agent | Look below the terminal at an idle prompt. Run `python3` and look again | No status bar shows |
| CC-S1.2 | 2 | Person | Run `claude`. Send `Say hello`. Wait for the answer | A bar shows the model name, a **200k** or **1M** badge, a coloured meter and a percentage |
| CC-S1.3 | 2 | Person | Compare the percentage with the answer of `/context` in Claude Code | The two values are close |
| CC-S1.4 | 2 | Person | Put the pointer on the bar and wait | The tooltip shows tokens and window, such as `84k / 200k` |
| CC-S1.5 | 3 | Person | Use a model whose window size Erfana had to work out, such as Opus 5 with no `[1m]` setting. Read the tooltip | The tooltip ends with **(inferred)** |
| CC-S1.6 | 2 | Person | Let Claude Code read large files until the meter passes 30 %, then 60 % | The colour changes at 30 % and again at 60 % |
| CC-S1.7 | 2 | Person | Change the model with `/model`. Send one message | The bar shows the new model name |
| CC-S1.8 | 2 | Person | Leave Claude Code with `/exit` | The bar goes away and the terminal gets its space back |
| CC-S1.9 | 1 | Person | Before and after a session run `shasum ~/.claude/settings.json` in another terminal app; change nothing in Claude Code | The two sums are the same: Erfana did not write the file |

## CC-S2 – Known limits of the meter

**Start:** as CC-S1. **Covers:** CC-04

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| CC-S2.1 | 3 | Person | Use a model with a 1M window. Start it with `CLAUDE_CODE_DISABLE_1M_CONTEXT=1 claude` and send one message | The badge still says **1M** (known limit, issue 48) |
| CC-S2.2 | 3 | Person | On Windows run `cd docs`, then `claude`, and send one message | No bar shows, and the session works (known limit on Windows) |
| CC-S2.3 | 2 | Person | Run Claude Code in two Erfana windows with two projects | Each bar shows the values of its own session |

## PT-S1 – Send a prompt from the editor

**Start:** `docs/guide.md` is open in the editor; the echo agent runs. **Covers:** PT-01, PT-02, PT-03, PT-04, PT-05, PT-10, KEY-20, KEY-22

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| PT-S1.1 | 2 | Agent | Right-click in the editor with nothing selected | **Explain**, **Ask**, **Change**, **Prompt** and **Visualize** are greyed out |
| PT-S1.2 | 1 | Agent | Select lines 3 to 5. Right-click and choose **Explain** | The prompt arrives in the terminal at once, with no dialog, and is submitted |
| PT-S1.3 | 1 | Agent | Read `../prompt.log` | It has `File:`, `Lines in the file:` with 3 and 5, and the selected text inside a block marked `ERFANA-UNTRUSTED` |
| PT-S1.4 | 2 | Agent | Select lines 3 to 5 and choose **Ask** | A dialog **Ask** shows the selected words, "guide.md, lines 3–5" and "Sends to Terminal · tee" |
| PT-S1.5 | 2 | Agent | In the dialog leave the field empty and click **Send** | "Type an instruction first." shows under the field and nothing is sent |
| PT-S1.6 | 1 | Agent | Type `What is this?` and press <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd> | The dialog closes and the prompt with the question is in `../prompt.log` one time |
| PT-S1.7 | 2 | Agent | Select a line, choose **Change**, type `Make it shorter` and click **Send** | The prompt asks for an edit and holds an `@` reference with the file and the line |
| PT-S1.8 | 2 | Agent | Select a line, choose **Prompt**, type `Translate to Polish` and click **Send** | The prompt holds your words and the selected text |
| PT-S1.9 | 2 | Agent | Select a line and choose **Visualize**. Open **Diagram type** | The list has 22 types and **Flowcharts** is selected |
| PT-S1.10 | 2 | Agent | Choose **Pie Charts**, leave the text field empty and click **Send** | The prompt is sent and asks for a `pie` diagram |
| PT-S1.11 | 2 | Agent | Choose **Ask** and type `draft words`. Press <kbd>Esc</kbd>. Choose **Ask** again on the same lines | Nothing was sent, and the field still has `draft words` |
| PT-S1.12 | 2 | Agent | Choose **Prompt** and paste a text of 5,000 characters | The field takes only 4,000 characters and the counter shows `4,000 / 4,000` |
| PT-S1.13 | 2 | Agent | Open `docs/long.md`, select all and choose **Explain**. Read the log | A note says that Erfana cut the selected text to the first 20,000 characters |
| PT-S1.14 | 2 | Agent | Close the terminal panel while the echo agent runs. Send **Explain** from the editor | The terminal opens and shows the prompt |
| PT-S1.15 | 2 | Agent | Select a line. Press <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd>, type `As`, press <kbd>Enter</kbd> | The **Ask** dialog opens with no mouse |

## PT-S2 – A prompt that Erfana must not send

**Start:** `docs/guide.md` is open; the terminal shows a bare shell. **Covers:** PT-10, PT-02, PT-04

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| PT-S2.1 | 1 | Agent | Select a line and choose **Explain** | **Prompt not sent** shows and says to start your agent; nothing is typed in the shell |
| PT-S2.2 | 1 | Agent | Choose **Ask** | The dialog warns that Terminal is running the shell, not an agent |
| PT-S2.3 | 1 | Agent | Type `keep my words` and click **Send** | "Prompt not sent." shows under the field, the dialog stays and the words are still there |
| PT-S2.4 | 2 | Agent | Click **Cancel**, start the echo agent, choose **Ask** on the same line and click **Send** | The kept words are sent |
| PT-S2.5 | 2 | Agent | Run `script /dev/null`. Choose **Ask** | The dialog warns that Erfana can't see what runs inside `script` |
| PT-S2.6 | 2 | Mac | Open `docs/bad<name.md`, select a line, choose **Change**, type `x` and click **Send** | The dialog says that the name of the file has characters Erfana can't safely put in a prompt; nothing is sent |
| PT-S2.7 | 2 | Mac | In the same file, with the echo agent, choose **Explain**. Read the log | The prompt is sent, and the name of the file is only inside the `ERFANA-UNTRUSTED` block |

## PT-S3 – Prompts from the preview and from diagrams

**Start:** `docs/diagrams.md` is open in **Preview Only**; the echo agent runs. **Covers:** PT-01, PT-02, PT-03, PT-04, PT-05, PT-06, PT-07, PT-08, KEY-20

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| PT-S3.1 | 2 | Agent | Turn **Select mode** on (<kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd>). Click the paragraph. Click its **…** button | The menu has **Explain**, **Ask**, **Change**, **Prompt** and **Visualize** after **Add comment** |
| PT-S3.2 | 2 | Agent | Choose **Explain** | The prompt has the file and the lines of the paragraph in the source |
| PT-S3.3 | 2 | Agent | Choose **Change** on the paragraph, type `Shorter` and click **Send** | The prompt asks for an edit of those lines |
| PT-S3.4 | 2 | Agent | Leave Select mode. In the box **Mermaid Diagram Error:** click the bug button | The prompt with the error text and the source is sent at once |
| PT-S3.5 | 2 | Agent | On the good flowchart click **LR** | A prompt asks to change the direction to LR; the diagram changes only when an agent edits the file |
| PT-S3.6 | 2 | Agent | Click **View fullscreen**, then **Edit diagram**. Type `Add a step` and press <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd> | The prompt with `Add a step` and the source of the diagram is sent |
| PT-S3.7 | 1 | Agent | Stop the echo agent, so that a bare shell shows. Click **LR** again | **Prompt not sent** shows and the shell gets nothing |
| PT-S3.8 | 1 | Person | Start a real agent. Send **Change** with `Make it one sentence` for the paragraph | The agent edits only that paragraph and the preview shows the new text |

## PT-S4 – Organize an imported file

**Start:** the test project is open. **Covers:** PT-09

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| PT-S4.1 | 2 | Agent | Start the echo agent. Import `../sources/note.txt` with **Import a file** | The prompt with the path of the imported file arrives and is submitted |
| PT-S4.2 | 1 | Agent | Stop the echo agent. Import the file again at a bare shell | **Prompt not sent** shows, and the shell runs no part of the prompt |
| PT-S4.3 | 2 | Person | Start a real agent and import the file | The agent asks where to put the file and how to name it before it moves it |

## Test data

Make a folder with this shape. The project is `manual-test`; `outside` and `sources` are next to it.

| File | Content or how to make it |
|---|---|
| `manual-test/docs/guide.md` | A heading and ten short lines of text |
| `manual-test/docs/same-name.md`, `manual-test/notes/same-name.md` | One different line in each |
| `manual-test/docs/long.md` | `python3 -c "print('A line of forty characters for the test.\n' * 800)" > docs/long.md` |
| `manual-test/docs/bad<name.md` | macOS only: `echo "One line" > 'docs/bad<name.md'` |
| `manual-test/docs/diagrams.md` | One paragraph; one good `mermaid` code block with the lines `flowchart TB` and `A[Start] --> B[End]`; one broken `mermaid` code block with `flowchart TB` and `A[Start --> B` |
| `manual-test/images/photo.png` | See [images, import and export](./images-import-export.md#test-data) |
| `manual-test/web/index.html`, `target.html` | Small pages with different titles. Serve the folder on port 8124 |
| `manual-test/web/clipboard.html` | Below. Open it at `http://127.0.0.1:8124/clipboard.html` |
| `manual-test/print-links.sh` | Below. Run `chmod +x print-links.sh` |
| `outside/plain.md`, `outside/my notes.md`, `outside/zażółć gęślą.md`, `outside/draft [v1] (old).md`, `outside/NOTES`, `outside/broken-over-two-rows.md` | One different line in each |
| `~/erfana-manual-test.md` | One line. Delete it after the test |
| `sources/note.txt` | One line |
| `prompt.log` | The echo agent makes it next to the project. Delete it before each scenario |

`clipboard.html`:

```html
<!doctype html>
<title>Clipboard</title>
<button onclick="navigator.clipboard.writeText('echo first\necho second')">Copy two lines</button>
<button onclick="navigator.clipboard.writeText('echo one')">Copy one line</button>
```

`print-links.sh` (on Windows run it in Git Bash, or print the same lines with `Write-Output`):

```bash
#!/bin/bash
# Run it in the project folder.
out="$(cd ../outside && pwd)"
broken="$out/broken-over-two-rows.md"
cut=$((${#broken} - 11))
echo "web http://127.0.0.1:8124/index.html"
printf 'hyperlink \e]8;;http://127.0.0.1:8124/target.html\e\\Open the report\e]8;;\e\\\n'
echo "file docs/guide.md:3"
echo "at @docs/guide.md"
echo "range docs/guide.md:3-5"
echo "image images/photo.png"
echo "missing docs/no-such-file.md"
echo "same same-name.md"
echo "outside $out/plain.md"
echo 'home ~/erfana-manual-test.md'
echo "fileurl file://$out/plain.md"
echo "spaces $out/my notes.md"
echo "polish $out/zażółć gęślą.md"
echo "brackets $out/draft [v1] (old).md"
echo "noext $out/NOTES"
echo "system /etc/hosts"
echo "broken:"
printf '%s\n%s\n' "${broken:0:cut}" "${broken:cut}"
```
