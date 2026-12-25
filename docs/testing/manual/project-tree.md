<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Manual tests: project tree

Cases for the project tree: files and folders, drag and drop, git badges, the keyboard and large folders. The rules and the columns are in the [README](./README.md). The files are in [Test data](#test-data).

Put the test project back before each scenario: `git -C tree-test restore . && git -C tree-test clean -fd`. Do this only in the test project.

"On the disk" means: check in a terminal outside Erfana, with `ls` or `cat`. The **selected folder** is the row with the lime edge.

## TREE-S1 – Toolbar and filter

**Start:** `tree-test` is open and no folder is selected. **Covers:** TREE-01, TREE-02.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TREE-S1.1 | 2 | Agent | Point at each icon in the project header. | The tooltips are **Change project**, **Close project**, **Create new markdown file**, **Create new folder**, **Import a file** and **Refresh** with its shortcut |
| TREE-S1.2 | 1 | Agent | Select **Create new markdown file**, type `fresh` and press <kbd>Enter</kbd>. | `fresh.md` is in the project folder on the disk, and it opens in a tab |
| TREE-S1.3 | 2 | Agent | Select the folder `docs`, then **Create new markdown file**. Type `in-docs.md`. | The dialog says **in /docs**, and the file is in `docs` on the disk |
| TREE-S1.4 | 2 | Agent | Select `docs`, then **Create new folder**. Type `sub`. | `docs/sub` is in the tree and on the disk |
| TREE-S1.5 | 1 | Agent | Create a file with the name `README.md` in the project folder. | An error says **A file with this name already exists**, and the text of `README.md` on the disk did not change |
| TREE-S1.6 | 2 | Agent | Select **Import a file**, choose `outside/table.pdf` and finish the dialog. | The imported Markdown file shows in the tree |
| TREE-S1.7 | 2 | Agent | Select the funnel button in the panel header, then **Markdown only**. | Only Markdown files and the folders that lead to one show. The header says **Markdown only** |
| TREE-S1.8 | 2 | Agent | With **Markdown only** on, quit and start the app, and open the project. | The filter is still on, and the header still says so |
| TREE-S1.9 | 3 | Agent | Open `no-md` with **Markdown only** on. | The panel says **No markdown files found** |
| TREE-S1.10 | 3 | Agent | Focus the filter choice and press <kbd>→</kbd>, then <kbd>←</kbd>. | The filter changes, then changes back |
| TREE-S1.11 | 1 | Agent | In a terminal outside Erfana run `echo x > docs/agent.md`, then `rm docs/agent.md`. Wait 3 seconds after each. | The file shows in the tree, then goes away, without **Refresh** |

## TREE-S2 – Open files and find your place

**Start:** `tree-test` is open. **Follow the active tab** is on in **Settings > Project tree**. **Covers:** TREE-05, TREE-11.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TREE-S2.1 | 2 | Agent | Select `docs` with the mouse, two times. | The folder opens, then closes. It is the selected folder |
| TREE-S2.2 | 2 | Agent | Open `docs/deep/note.md` and `README.md`. Close all folders, then select the tab `note.md`. | The tree opens `docs` and `deep` and underlines `note.md`. The selected folder does not change |
| TREE-S2.3 | 3 | Agent | Then select the tab `README.md`. | The folders that the tree opened by itself close again |
| TREE-S2.4 | 2 | Agent | Look at `.env.example` and `server.key`. Point at each name. | Each has a warning icon and the tooltip **Sensitive file - may contain credentials** |
| TREE-S2.5 | 2 | Agent | Look at `link.md`. | It has a link icon before its name |
| TREE-S2.6 | 2 | Agent | Right-click `page.html` and select **Open as source**. | The HTML text opens in the editor |
| TREE-S2.7 | 2 | Agent | Right-click `page.html` and select **Open in default browser**. | The page opens in the web browser of the system |
| TREE-S2.8 | 3 | Agent | Look at the project folder and `.git` on the disk, then at the tree. | The tree does not show `.git` and `node_modules` |

## TREE-S3 – Right-click menus, rename and reveal

**Start:** `tree-test` is open. Nothing was copied in the tree since the start. **Covers:** TREE-10, TREE-11, TREE-12.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TREE-S3.1 | 2 | Agent | Right-click the folder `docs`. | The items are **Cut**, **Copy**, **New File**, **New Folder**, **Rename**, **Import...**, **Delete** and **Reveal in Finder** (Windows: **Reveal in Explorer**). There is no **Paste** |
| TREE-S3.2 | 2 | Agent | Right-click `README.md`. | The items are **Cut**, **Copy**, **Rename**, **Delete** and the **Reveal** item |
| TREE-S3.3 | 2 | Agent | Right-click `page.html`. | **Open as source** and **Open in default browser** are above the other items |
| TREE-S3.4 | 3 | Agent | Right-click the project folder's own row. | **Cut**, **Copy** and **Delete** show no shortcuts there |
| TREE-S3.5 | 1 | Agent | Select **Delete** in the menu of the project folder's own row and confirm. Do this only with a copy of the test project. | The app refuses it with an error, and the whole project is still on the disk |
| TREE-S3.6 | 1 | Agent | Rename `README.md` to `GUIDE.md`. | **Item renamed successfully**, and on the disk the file has the new name and the same text |
| TREE-S3.7 | 1 | Agent | Rename `docs/a.md` to `b.md`, which exists. | An error says that an item with this name already exists. Both files have their own text on the disk |
| TREE-S3.8 | 2 | Agent | Rename the folder `docs` to `papers`. | The folder has the new name, and all its files are in it |
| TREE-S3.9 | 1 | Agent | Open `docs/a.md` in **Editor Only**. Rename it in the tree to `a2.md`. Type a word in the old tab and wait 5 seconds. | The old tab shows **(deleted)**, and `a.md` does not come back on the disk by itself |
| TREE-S3.10 | 2 | Agent | Select **New File** in the menu of `docs` and type `from-menu`. | `docs/from-menu.md` is on the disk |
| TREE-S3.11 | 2 | Agent | Select **Reveal in Finder** / **Reveal in Explorer** on `docs/a.md`. | The file manager opens the folder `docs` with the file selected |
| TREE-S3.12 | 3 | Agent | Right-click the last visible row at the bottom of a small window. | The whole menu is inside the window |

## TREE-S4 – Cut, copy and paste

**Start:** `tree-test` is open. **Covers:** TREE-09, KEY-06.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TREE-S4.1 | 1 | Agent | Copy `docs/a.md` with its menu. Select **Paste** in the menu of `target`. | `target/a.md` has the same text, and `docs/a.md` is still there |
| TREE-S4.2 | 1 | Agent | Paste into `target` one more time. | `target/a (1).md` is made. No file is written over |
| TREE-S4.3 | 2 | Agent | Cut `docs/b.md`. | The row is dimmed, and the file is still in `docs` on the disk |
| TREE-S4.4 | 1 | Agent | Then paste into `target`. | `b.md` is only in `target` on the disk |
| TREE-S4.5 | 3 | Agent | Read the message after TREE-S4.4. | It says that the item was **moved**, not copied |
| TREE-S4.6 | 1 | Agent | Cut `docs/clash.md` and paste into `target`, which has another `clash.md`. | **Replace Item** asks, with **Cancel** and **Replace**. Nothing changed on the disk yet |
| TREE-S4.7 | 1 | Agent | Press <kbd>Enter</kbd> at once in that dialog. | The dialog closes. Both `clash.md` files keep their own text |
| TREE-S4.8 | 1 | Agent | Do TREE-S4.6 again and select **Replace**. | `target/clash.md` has the text of the file from `docs`, and `docs/clash.md` is gone |
| TREE-S4.9 | 1 | Agent | Cut `docs/a.md` and paste it into `docs`. Select **Replace** if the app asks. | `docs/a.md` is still there with its text |
| TREE-S4.10 | 1 | Agent | Cut the folder `docs` and paste it into `docs/deep`. | An error shows, and `docs` with all its files is unchanged |
| TREE-S4.11 | 2 | Agent | Copy the folder `docs` into `target`. | `target/docs` has all files and folders of `docs` |
| TREE-S4.12 | 2 | Agent | Focus the row `docs/a.md` with the keyboard. Press <kbd>⌘C</kbd> / <kbd>Ctrl+C</kbd>, focus `target/clash.md` and press <kbd>⌘V</kbd> / <kbd>Ctrl+V</kbd>. | The copy is in `target`, the folder of the focused file |
| TREE-S4.13 | 1 | Agent | Select the folder `docs` in the tree. Then select text in the editor, press <kbd>⌘C</kbd> / <kbd>Ctrl+C</kbd> and paste in the editor. | The text is pasted. No file is copied |
| TREE-S4.14 | 2 | Agent | Copy `docs/a.md`, delete it on the disk, then paste into `target`. | An error message shows, and no empty file is made |
| TREE-S4.15 | 2 | Agent | Copy `link.md` and paste into `target`. | The warning **Symlink Copied** shows |

## TREE-S5 – Drag inside the tree

**Start:** `tree-test` is open, with `docs` and `target` visible. **Covers:** TREE-06.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TREE-S5.1 | 1 | Agent | Drag `docs/a.md` onto `target`. | **Item moved successfully**, and on the disk the file is only in `target` |
| TREE-S5.2 | 3 | Agent | Drag a file slowly over `target` and hold it. Take a screenshot before you let go. | The folder that will get the file is marked |
| TREE-S5.3 | 2 | Agent | Close `docs`. Drag `README.md` over it and hold for 2 seconds. | The folder opens by itself |
| TREE-S5.4 | 2 | Agent | Drag `docs/a.md` onto `docs/b.md`, then onto `docs`. | Nothing happens: no message and no change on the disk |
| TREE-S5.5 | 1 | Agent | Drag `docs/clash.md` onto `target`, which has another `clash.md`. | No file is written over without a question. Both files keep their own text |
| TREE-S5.6 | 1 | Agent | Drag the folder `docs` onto `docs/deep`. | **Invalid Move** says **Cannot move folder into its own subfolder** |
| TREE-S5.7 | 2 | Agent | Drag `docs/deep/note.md` onto the project folder's own row. | The file is now in the project folder |
| TREE-S5.8 | 2 | Agent | Drag `README.md` onto the terminal. | The path of the file is in the terminal, no command runs, and the file did not move |
| TREE-S5.9 | 2 | Agent | Start to drag a file and let go outside the tree and the terminal. | Nothing moves |

## TREE-S6 – Drop files from Finder or File Explorer

**Start:** `tree-test` is open beside a Finder / File Explorer window that shows `outside`. **Covers:** TREE-07, TREE-08.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TREE-S6.1 | 2 | Agent | Drag `outside/in1.md` onto `target`. | **Add files** says **Choose how to add "in1.md" to your project:** and offers **Move** and **Copy** |
| TREE-S6.2 | 1 | Agent | Select **Copy**. | The file is in `target` and still in `outside` |
| TREE-S6.3 | 1 | Agent | Drop `outside/in2.md` onto `target` and select **Move**. | A system box asks **Move "in2.md" into the project?** and names the folder it comes from. Nothing moved yet |
| TREE-S6.4 | 1 | Agent | Select **Cancel** in the system box. | The file is still in `outside` and not in `target` |
| TREE-S6.5 | 1 | Agent | Do TREE-S6.3 again and select **Move** in the system box. | The file is in `target` and no longer in `outside` |
| TREE-S6.6 | 2 | Agent | Drop `outside/table.pdf`. Then drop `outside/data.xyz`. | **Import** is offered for the PDF and not for `data.xyz` |
| TREE-S6.7 | 2 | Agent | Drop two files and select **Cancel** in **Add files**. | Nothing is added |
| TREE-S6.8 | 1 | Agent | Drop `outside/clash.md` onto `target` and select **Copy**. In **File already exists** select **Skip**. | `target/clash.md` keeps its text |
| TREE-S6.9 | 1 | Agent | Do the same and select **Keep both**. | The old file keeps its text, and the new one has another name in `target` |
| TREE-S6.10 | 1 | Agent | Do the same and select **Replace**. | `target/clash.md` has the text from `outside`, and the file in `outside` is still there |
| TREE-S6.11 | 1 | Agent | Do the same and press <kbd>Enter</kbd> at once in **File already exists**. | `target/clash.md` is not written over: the first key press must not remove work |
| TREE-S6.12 | 2 | Agent | Select all 101 files in `outside/lots` and drop them. | **Too many files** shows at once, with no question before it. No file is added |
| TREE-S6.13 | 1 | Agent | Drop 12 files of `outside/lots` and select **Move**. Select **Move** in the first system box and **Cancel** in the second. | All 12 files are still in `outside/lots` |
| TREE-S6.14 | 2 | Agent | Drop the folder `outside/lots` itself and select **Copy**. | An error says that directories cannot be imported, and nothing is added |

## TREE-S7 – Delete

**Start:** `tree-test` is open. **Covers:** TREE-13.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TREE-S7.1 | 1 | Agent | Select **Delete** in the menu of `docs/a.md`. | **Delete File** says that the file will be moved to the Trash (Windows: the Recycle Bin). The file is still on the disk |
| TREE-S7.2 | 1 | Agent | Press <kbd>Enter</kbd> at once. | The dialog closes and the file is still there |
| TREE-S7.3 | 1 | Agent | Delete `docs/a.md` and select **Move to Trash** / **Move to Recycle Bin**. | The file is gone from the project and is in the Trash / Recycle Bin |
| TREE-S7.4 | 1 | Person | Put the file back from the Trash / Recycle Bin. | The file shows in the tree again with its text |
| TREE-S7.5 | 1 | Agent | Delete the folder `docs`. | The dialog **Delete Folder** says **and everything in it**. After you confirm, the whole folder is in the Trash / Recycle Bin |
| TREE-S7.6 | 1 | Agent | Open `docs/b.md` in **Editor Only**, delete it in the tree, type a word in the tab and wait 5 seconds. | The tab shows **(deleted)**, keeps the text, and the file does not come back by itself |
| TREE-S7.7 | 1 | Person | Open a copy of the project on a network drive or in WSL and delete a file. | **Delete permanently?** asks a second time. **Cancel** keeps the file |
| TREE-S7.8 | 1 | Person | Do TREE-S7.7 again and select **Delete permanently**. | The file is gone |
| TREE-S7.9 | 2 | Win | In the Erfana terminal run `cd docs`. Delete `docs` in the tree. | An error says that `docs` is in use, and no permanent delete is offered |
| TREE-S7.10 | 1 | Agent | Delete `link.md`, which is a link to `README.md`. | The link is gone, and `README.md` is still there with its text |

## TREE-S8 – Keyboard only

**Start:** `tree-test` is open, all folders are closed, and the focus is in the project header. **Covers:** TREE-14, KEY-05, KEY-26.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TREE-S8.1 | 2 | Agent | Press <kbd>Tab</kbd> until a tree row has focus. Press <kbd>Tab</kbd> once more. | The tree is one stop: the second press leaves it |
| TREE-S8.2 | 2 | Agent | Press <kbd>↓</kbd> to `docs`, <kbd>→</kbd>, <kbd>→</kbd>, <kbd>←</kbd>, <kbd>←</kbd>. | The folder opens, focus goes to its first item, back to `docs`, then the folder closes |
| TREE-S8.3 | 3 | Agent | Press <kbd>End</kbd>, then <kbd>Home</kbd>. | Focus goes to the last row, then to the first |
| TREE-S8.4 | 2 | Agent | Type `rea` quickly. | Focus is on `README.md`. No text is typed into another field |
| TREE-S8.5 | 2 | Agent | Press <kbd>Enter</kbd> on a file, then on a folder. | The file opens in a tab. The folder opens and gets the lime edge |
| TREE-S8.6 | 2 | Agent | Select `docs` with <kbd>Enter</kbd>, then move the focus to `target` with the arrows. Select **Create new markdown file**. | The dialog says **in /docs**: the arrows do not change the selected folder |
| TREE-S8.7 | 1 | Agent | Focus `docs/a.md`. Press <kbd>⌘⌫</kbd> / <kbd>Delete</kbd>. | The delete question shows, with focus on **Cancel** |
| TREE-S8.8 | 1 | Agent | Focus the project folder's own row and press the delete key. | Nothing happens |
| TREE-S8.9 | 1 | Agent | Open a rename dialog, put the text cursor in the name and press the delete key of the tree. | Only text in the field changes. No delete question shows |
| TREE-S8.10 | 2 | Agent | Select the folder `target`. Press <kbd>⇧⌘I</kbd> / <kbd>Ctrl+Shift+I</kbd> and choose `outside/in1.md`. | **Add files** opens, and after **Copy** the file is in `target` |
| TREE-S8.11 | 3 | Agent | Close and open the project, so that no folder is selected. Click a file row and press the import key. | No file dialog opens |
| TREE-S8.12 | 2 | Agent | Delete the focused file and confirm. | Focus is on a row near it, so the arrows still work |

## TREE-S9 – Git badges and the git status bar

**Start:** `tree-test` is open and has no changes (`git status` is clean). **Covers:** TREE-03, TREE-04.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TREE-S9.1 | 2 | Agent | Look at the bar under the tree. | It shows the branch name and **Clean** |
| TREE-S9.2 | 2 | Agent | Change `docs/a.md` in the editor and wait 5 seconds. | The file has a badge, the folder `docs` has a dot, and the bar shows `M1` |
| TREE-S9.3 | 2 | Agent | Make a new file `docs/new.md`. | The bar also shows `U1` |
| TREE-S9.4 | 2 | Agent | In the terminal run `git add -A && git commit -m test`. Wait 8 seconds. | The badges go away and the bar says **Clean** |
| TREE-S9.5 | 2 | Agent | Run `git switch -c other`. | The bar shows `other` |
| TREE-S9.6 | 2 | Agent | Run `git switch --detach`. | The bar shows **HEAD (detached)** |
| TREE-S9.9 | 2 | Agent | Delete `docs/b.md` outside Erfana. | The bar shows `D1` |
| TREE-S9.10 | 2 | Agent | Run `git add docs/new2.md` for a new file, then `git mv docs/a.md docs/moved.md`. | The new file and `moved.md` have the badge **A**, and the bar shows `A2` and `D1`: Erfana shows a move as a deleted and an added file |
| TREE-S9.11 | 1 | Agent | Make a merge conflict: change the same line of `docs/a.md` on two branches and run `git merge other`. | The file has the badge **!**, its folder has a dot, and the bar shows `!1`. The conflict marks show in the editor |
| TREE-S9.7 | 3 | Agent | Open `no-md`, which is not a git project. | There is no git bar and no error |
| TREE-S9.8 | 3 | Agent | Open `git-many` and point at the warning icon in the bar. | It says **Too many changes - showing first 10,000 files** |

## TREE-S10 – Hidden, ignored and excluded files

**Start:** the project is closed. Edit `tree-test/.erfana/settings.json` in another program, then open the project. **Covers:** TREE-15, TREE-16.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TREE-S10.1 | 2 | Agent | Write `{"tree":{"hiddenPatterns":{"mode":"extend","patterns":["notes.tmp"]}}}` and open the project. | `notes.tmp` is not in the tree, and it is still on the disk. `node_modules` is also hidden |
| TREE-S10.2 | 2 | Agent | Change `extend` to `replace` and open the project again. | `node_modules` shows, and `notes.tmp` does not |
| TREE-S10.3 | 3 | Agent | Use `"patterns":["*.tmp"]`. | `notes.tmp` shows: hidden names are exact, `*` is not a wildcard here |
| TREE-S10.4 | 2 | Agent | Write `{"watcher":{"ignoreList":{"mode":"extend","patterns":["quiet"]}}}`. Open the project and the folder `quiet`. Outside Erfana run `echo x > quiet/new.md` and wait 5 seconds. | The file does not show. After **Refresh** it shows |
| TREE-S10.5 | 2 | Agent | Write `{"files":{"exclude":["target","**/*.log"]}}` and open the project. | `target` and each `.log` file are not in the tree, also in subfolders |
| TREE-S10.6 | 2 | Agent | Then change a file in `target` outside Erfana. | The tree does not show it, but the git bar counts it |
| TREE-S10.7 | 2 | Agent | Exclude `deep` (without `**/`). | `docs/deep` still shows: a name without a pattern means the project folder only |
| TREE-S10.8 | 2 | Agent | Exclude `.erfana` and `**/*.json`. | `.erfana/settings.json` still shows in the tree |
| TREE-S10.9 | 2 | Agent | Quit Erfana. Copy `~/.erfana/settings.json` to a safe place. Add `docs/deep` to `files.exclude` there, start, and open the project with `target` excluded in its own file. | Both `docs/deep` and `target` are left out |
| TREE-S10.10 | 2 | Agent | In the project file use `{"files":{"exclude":["../outside","","target"]}}`. | The project opens, `target` is left out, and the bad entries do nothing |
| TREE-S10.11 | 3 | Agent | With the project open, change `files.exclude`. Look at the tree, then close and open the project. | The change works only after the project opens again |

Put `~/.erfana/settings.json` back after this scenario, while Erfana is closed.

## TREE-S11 – Large folders

**Start:** `tree-big` is open. **Covers:** TREE-17.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| TREE-S11.1 | 2 | Agent | Open the folder `flat` (5,000 files) and scroll to its end and back. | The window answers at once, and there are no empty gaps in the rows |
| TREE-S11.2 | 2 | Agent | Open the folder `dist`. | Its files show after you open it. **Loading…** can show for a moment |
| TREE-S11.3 | 3 | Agent | Turn **Markdown only** on in a newly opened project. | `dist`, which was not opened, does not show |
| TREE-S11.4 | 2 | Mac | Run `chmod 000 build` and open the folder `build` in the tree. | **Could not read this folder** shows under it, and the rest of the tree works. Run `chmod 755 build` after the case |
| TREE-S11.5 | 2 | Agent | Open `tree-huge` (more than 50,000 files) and open its last folder. | The project opens, and the files of the folder show |
| TREE-S11.6 | 2 | Agent | In `tree-big` run `for i in $(seq 1 300); do echo x > flat/new$i.md; done` in the terminal. Scroll and open a file during it. | The window does not freeze, and all new files show at the end |
| TREE-S11.7 | 1 | Agent | Open `tree-huge`, and at once change to `tree-test`. | Only the files of `tree-test` show, also after 30 seconds |

## Test data

Make a base folder, for example `~/erfana-manual`. Run `git init` and commit in `tree-test`.

| File or folder | Content |
|---|---|
| `tree-test/README.md` | `# Tree test` |
| `tree-test/docs/a.md`, `docs/b.md` | `text a`, `text b` |
| `tree-test/docs/clash.md`, `target/clash.md` | `clash from docs`, `clash from target` |
| `tree-test/docs/deep/note.md` | `# Deep note` |
| `tree-test/page.html` | `<!doctype html><title>Page</title><h1>Page</h1>` |
| `tree-test/.env.example`, `server.key` | `NOT_A_SECRET=1`, `not a real key` |
| `tree-test/link.md` | A link: `ln -s README.md link.md` |
| `tree-test/notes.tmp`, `docs/run.log`, `run.log` | One line each |
| `tree-test/quiet/one.md` | One line |
| `tree-test/node_modules/x/index.js` | `// x` |
| `tree-test/.erfana/settings.json` | `{}` |
| `no-md/data.txt` | One line, in a folder that is not a git project |
| `outside/in1.md`, `in2.md`, `clash.md` | `one`, `two`, `clash from outside` |
| `outside/table.pdf` | Any small PDF with text, for example one that Erfana exported |
| `outside/data.xyz` | One line |
| `outside/lots/` | 101 files: `for i in $(seq 1 101); do echo $i > lots/f$i.txt; done` |
| `git-many/` | A git project with 10,100 new files: `mkdir f; for i in $(seq 1 10100); do : > f/$i.txt; done`. Do not commit them |
| `tree-big/flat/`, `tree-big/dist/`, `tree-big/build/` | 5,000 small `.md` files in `flat`, three files each in `dist` and `build` |
| `tree-huge/` | 60 folders with 1,000 empty files each |
