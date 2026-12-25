<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Browser tab

Cases for the browser inside Erfana: addresses, tools, zoom, Select mode, permissions, pop-ups, sign-in, certificates, clearing, stored data, downloads and crashes. The rules come from the guide, [Built-in browser](../../user-guide/reference/built-in-browser.md) and [Browser data handling](../../user-guide/reference/browser-data-handling.md). How to run and report: [Manual test scenarios](./README.md).

**Before you start.** Serve the folder `web` of the test project: `python3 -m http.server 8124 --bind 127.0.0.1 --directory web`. The test server of the [HTML preview chapter](./html-preview.md) uses the same port, so stop it first. For the prompt cases type `cat` in the terminal and press <kbd>Enter</kbd>: it is a safe program that only prints what it gets. In this chapter "the test page" is `http://127.0.0.1:8124/`.

## BRW-S1 – Open a browser tab

**Start:** the test project is open. **Covers:** BRW-01, KEY-08.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S1.1 | 1 | Agent | Select the globe button in the tab strip | A new empty tab opens. The cursor is in the address field, so you can type at once |
| BRW-S1.2 | 1 | Agent | Press <kbd>⌘T</kbd> / <kbd>Ctrl+T</kbd>, then use **File > New browser tab** | Each opens one more empty tab |
| BRW-S1.3 | 2 | Agent | Read the empty tab | It says "Type an address such as localhost:5173 in the address bar." and has the hint about **Select mode** |
| BRW-S1.4 | 1 | Agent | Start the web server in Erfana's terminal and click the address it prints (or `echo http://127.0.0.1:8124/`) | The page opens in a browser tab of Erfana |
| BRW-S1.5 | 2 | Agent | In a new empty tab, look under **Local servers seen in your terminals** | The address of the server is there. A click opens it |
| BRW-S1.6 | 2 | Agent | In the HTML preview of `index.html` select **Open index.html in a browser tab** | A browser tab shows the page. Its address starts with `file://` |
| BRW-S1.7 | 1 | Agent | Click in the page and press <kbd>⌘W</kbd> / <kbd>Ctrl+W</kbd> | Only this tab closes. The window stays open |
| BRW-S1.8 | 2 | Agent | Close the project and open it again | Only **Home** is open. Browser tabs and file tabs do not come back |

## BRW-S2 – Type an address

**Start:** an empty browser tab. **Covers:** BRW-02.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S2.1 | 1 | Agent | Type `127.0.0.1:8124` and press <kbd>Enter</kbd> | The test page opens with `http://`. A badge **Not secure** is before the address |
| BRW-S2.2 | 2 | Agent | Type the full `file://` address of `index.html` in the project | The page opens. The badge says **File** |
| BRW-S2.3 | 1 | Agent | Type `two words` in the field and read the first row of the list; do not press <kbd>Enter</kbd> | The row offers a DuckDuckGo search for "two words" |
| BRW-S2.4 | 1 | Agent | Type `javascript:alert(1)` and press <kbd>Enter</kbd> | "Browser tabs can't open javascript: addresses. Type an address that starts with http://, https:// or file://." No page opens |
| BRW-S2.5 | 2 | Agent | Type `C:\test\page.html` and press <kbd>Enter</kbd> | "That's a Windows file path. Type it as file:///C:/… to open it." |
| BRW-S2.6 | 1 | Agent | Type `file://server/share/page.html` and press <kbd>Enter</kbd> | "Browser tabs can't open files on a network share. …" No network request is made |
| BRW-S2.7 | 1 | Agent | Type the `file://` address of `.git/config` in the project | "Browser tabs can't open this file." |
| BRW-S2.8 | 2 | Agent | In a new tab press <kbd>↓</kbd> in the empty address field | Up to 8 recent addresses are listed. <kbd>↓</kbd> and <kbd>Enter</kbd> open one |
| BRW-S2.9 | 2 | Agent | On the test page press <kbd>⌘L</kbd> / <kbd>Ctrl+L</kbd>, type `abc`, press <kbd>Esc</kbd> | The address of the page is back in the field. The page did not change |

## BRW-S3 – Move between pages

**Start:** the test page. **Covers:** BRW-03.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S3.1 | 1 | Agent | Select **Page two**, then **Back**, then **Forward** in the toolbar | Page two, the test page, page two |
| BRW-S3.2 | 2 | Agent | Click in the page, press <kbd>⌘[</kbd> / <kbd>Alt+←</kbd>, then <kbd>⌘]</kbd> / <kbd>Alt+→</kbd> | The same with keys |
| BRW-S3.3 | 2 | Agent | In a new tab with one page point at **Back** and **Forward** | They are grey. The tooltips say "Back – no earlier page" and "Forward – no later page" |
| BRW-S3.4 | 1 | Agent | Press <kbd>⌘R</kbd> / <kbd>Ctrl+R</kbd> | The time after "Loaded" is new. The project stays open |
| BRW-S3.5 | 2 | Win | Press <kbd>F5</kbd> | The page loads again |
| BRW-S3.6 | 2 | Agent | Open `http://127.0.0.1:8125/slow` (test server below) and select **Stop loading** while it loads | Loading stops and the button is **Reload** again |
| BRW-S3.7 | 1 | Agent | Open `127.0.0.1:9` | An error page of Erfana says that the server refused the connection and has **Reload**. The tab is not empty |
| BRW-S3.8 | 2 | Agent | Open `http://nothing.invalid/` | The error page says "Can't find nothing.invalid" |
| BRW-S3.9 | 2 | Agent | Open the `file://` address of `missing.html` in the project | The error page says "Can't find missing.html" |
| BRW-S3.10 | 2 | Agent | Select **New tab link** | Page two opens in a new browser tab |
| BRW-S3.11 | 2 | Agent | Look at the tab name, press <kbd>⌘R</kbd> / <kbd>Ctrl+R</kbd>, and look again | The tab keeps the name of the page |

## BRW-S4 – The toolbar

**Start:** the test page in a wide window. **Covers:** BRW-03.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S4.1 | 2 | Agent | Point at each button of the two rows | Row 1: Back, Forward, Reload, address. Row 2 starts with **Select mode**, then **Find in page**, page width, **Open last capture**, DevTools, **Open in system browser**, clear data, zoom. Each has a tooltip over the page |
| BRW-S4.2 | 2 | Agent | Point at **Select mode** and at **Find in page** | The tooltips have the keys <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd> and <kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd> |
| BRW-S4.3 | 2 | Agent | Make the panel narrow | Tools move into **More actions**. The three zoom buttons stay. Each moved tool works from the menu |
| BRW-S4.4 | 1 | Agent | Select **Open in system browser** | The test page opens in the default browser |
| BRW-S4.5 | 2 | Agent | Press <kbd>F12</kbd> two times | The developer tools open, then close |
| BRW-S4.6 | 3 | Agent | Select **Open last capture** in a project where nothing was sent | It cannot be used. The tooltip says "Nothing sent from this browser tab yet" |
| BRW-S4.7 | 2 | Agent | In an empty tab look at the tools | Select mode, find and system browser are grey, with a reason such as "Load a page to use Select mode" |

## BRW-S5 – Find and zoom

**Start:** **Long page** (40 sections with "needle"). **Covers:** BRW-01, BRW-03, KEY-09, KEY-11, KEY-24.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S5.1 | 1 | Agent | Press <kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd> and type `needle` | The find bar is over the page and shows a count, such as **1 of 40** |
| BRW-S5.2 | 1 | Agent | Press <kbd>Enter</kbd> two times, then <kbd>⇧Enter</kbd> / <kbd>Shift+Enter</kbd> | The count goes to 2, 3, then 2. The page scrolls to the match |
| BRW-S5.3 | 2 | Agent | Type `zzz` | The bar says **No results** |
| BRW-S5.4 | 2 | Agent | Press <kbd>Esc</kbd> | The bar closes, the marks go, and the page has the focus |
| BRW-S5.5 | 1 | Agent | Press <kbd>⌘+</kbd> / <kbd>Ctrl++</kbd> two times, then <kbd>⌘0</kbd> / <kbd>Ctrl+0</kbd> | The number in the toolbar grows, then is **100%**. Only the page changes its size |
| BRW-S5.6 | 2 | Agent | Zoom to 150%, then open a second tab with the test page | The second tab is also at 150%: zoom belongs to the site. Set it to 100% |
| BRW-S5.7 | 3 | Agent | Select **Zoom out** until it is grey | The number is **25%** and the tooltip says "Already at the smallest zoom" |

## BRW-S6 – Menu of the page

**Start:** the test page; Select mode is off. **Covers:** BRW-01, KEY-26.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S6.1 | 1 | Agent | Right-click an empty place | **Back**, **Forward**, **Reload**, **Copy**, **Paste**, **Select all**, **Select this element** and **Inspect**. **Copy** is grey |
| BRW-S6.2 | 1 | Agent | Double-click a word, right-click it, **Copy**, paste into a file | The word is pasted |
| BRW-S6.3 | 2 | Agent | Right-click **Page two** and select **Open link in new tab** | Page two opens in a new tab |
| BRW-S6.4 | 2 | Agent | Right-click **Page two**, select **Copy link address**, paste into a file | The text is `http://127.0.0.1:8124/two.html` |
| BRW-S6.5 | 1 | Agent | Right-click the field "type here" and select **Paste** | The text of the clipboard is in the field |
| BRW-S6.6 | 2 | Agent | Right-click the heading and select **Select this element** | Select mode is on and the heading is selected |
| BRW-S6.8 | 2 | Agent | Right-click the picture in `files.html`, select **Copy image**, paste in another program | The picture is pasted |
| BRW-S6.9 | 2 | Agent | Right-click the picture and select **Open image in new tab** | The picture opens in a new browser tab |
| BRW-S6.7 | 2 | Agent | Press <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd> in the page, then <kbd>↓</kbd>, then <kbd>Esc</kbd> | The menu opens, the highlight moves, and the menu closes |

## BRW-S7 – Select an element

**Start:** the test page. **Covers:** BRW-04.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S7.1 | 1 | Agent | Select **Select mode** and point at the heading | A violet outline and a label with the name and size, such as `h1 640 × 40` |
| BRW-S7.2 | 1 | Agent | Click **Page two** | The link is selected and gets **…**. Page two does not open |
| BRW-S7.3 | 2 | Agent | Open the page `live.html` below, select its clock | The clock stops while the element is selected. <kbd>Esc</kbd> starts it again |
| BRW-S7.4 | 1 | Agent | Press <kbd>↑</kbd>, <kbd>↓</kbd>, <kbd>→</kbd>, <kbd>←</kbd> | Parent, first element inside, next, previous. The outline moves to each |
| BRW-S7.5 | 2 | Agent | Press <kbd>↑</kbd> until nothing changes | `html` is selected and a short note says **Top of the page** |
| BRW-S7.6 | 2 | Agent | Select a heading with only text and press <kbd>↓</kbd> | The note says **Nothing inside to select** |
| BRW-S7.7 | 1 | Agent | Select **…** | The menu has **Explain**, **Ask**, **Change**, **Prompt**. There is no **Add comment**, because the page is not a file of the project |
| BRW-S7.8 | 2 | Agent | Press <kbd>Esc</kbd> three times | The menu closes, the selection goes, the mode ends |
| BRW-S7.9 | 1 | Agent | Click in the page, press <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd>, an arrow key, <kbd>Enter</kbd> | The whole way works without the mouse: mode, selection, menu |
| BRW-S7.10 | 2 | Agent | Right-click the selected element, press <kbd>Esc</kbd>, then right-click another place | On the selected element the Select menu opens. In another place nothing opens |
| BRW-S7.11 | 2 | Agent | Select an element, then press <kbd>⌘R</kbd> / <kbd>Ctrl+R</kbd> | The page loads again and nothing is selected |

## BRW-S8 – Send an element to the agent

**Start:** the test page, the heading is selected. The terminal shows only the shell. **Covers:** BRW-04, BRW-07, KEY-20.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S8.1 | 1 | Agent | Select **…**, **Explain** | **Prompt not sent** and how to start the agent. Nothing is in the terminal |
| BRW-S8.2 | 1 | Agent | Run `cat`, then choose **Explain** again | The prompt is sent with <kbd>Enter</kbd>. It names the page and the path of a capture file in `.erfana/browser/captures/` |
| BRW-S8.3 | 1 | Agent | Open this folder | There is a context file with the page address and the HTML of the element, and a screenshot |
| BRW-S8.4 | 1 | Agent | Read the context file and the screenshot | They hold only the selected element, its place and the page. Nothing of other tabs |
| BRW-S8.5 | 1 | Agent | Choose **Ask**, type `Why is it large?`, press <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd> | The dialog closes and the question is in the terminal. The element is still selected |
| BRW-S8.6 | 2 | Agent | Choose **Change** and press <kbd>Esc</kbd> | Nothing is sent and the page is as before |
| BRW-S8.7 | 2 | Agent | Select **Open last capture** | The last context file opens |
| BRW-S8.8 | 1 | Agent | Run `git status` | No file of `.erfana/browser` is listed |

## BRW-S9 – Comment on a project page

**Start:** `comments.html` of the project is open with its `file://` address. **Covers:** BRW-04.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S9.1 | 1 | Agent | Select a paragraph, **…** | **Add comment** is the first item |
| BRW-S9.2 | 1 | Agent | Add the comment `From the browser` | The block is in `comments.html`. The HTML preview of the page shows its icon |
| BRW-S9.3 | 2 | Agent | Select "A script built this element." and open the menu | **Add comment** is grey |

## BRW-S10 – Page width

**Start:** the test page, which prints its width and "touch". **Covers:** BRW-03.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S10.1 | 1 | Agent | Open the page width menu | **Full width**, **Phone width** (390px), **Phone landscape** (844px), **Tablet width** (768px), **Tablet landscape** (1024px) |
| BRW-S10.2 | 1 | Agent | Select **Phone width** | The page loads again. It says width 390 and touch yes. The page is narrow, with empty space at its sides |
| BRW-S10.3 | 2 | Agent | Select **Phone landscape** | The page area is wider and the time after "Loaded" did not change: a turn does not load the page again. After <kbd>⌘R</kbd> / <kbd>Ctrl+R</kbd> the page says width 844 |
| BRW-S10.4 | 2 | Agent | Open a new tab | It has **Full width** |
| BRW-S10.5 | 2 | Agent | Select **Full width** | The page uses the whole panel again and touch is no |

## BRW-S11 – Questions of a page

**Start:** the test page; no permission is stored for it. **Covers:** BRW-05.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S11.1 | 1 | Agent | Select **Microphone** and wait | A row over the page: "127.0.0.1:8124 wants to use your microphone" with **Block**, **Allow once** and **Allow**. Result still waits |
| BRW-S11.2 | 1 | Agent | Select **Block** | The page says that it was refused. The microphone is not used |
| BRW-S11.3 | 2 | Agent | Select **Microphone** again | It is refused without a question, because Block is remembered |
| BRW-S11.4 | 1 | Person | Clear the permissions (BRW-S15), select **Microphone**, **Allow once**, and answer the question of the system | The page gets the microphone. After <kbd>⌘R</kbd> / <kbd>Ctrl+R</kbd> it must ask again |
| BRW-S11.5 | 2 | Agent | With the question on the screen, select its close button | The page is refused. The question comes again only after a reload |
| BRW-S11.6 | 1 | Agent | Select **Alert** | A row shows the text of the page with the button **Close**. The rest of Erfana works |
| BRW-S11.7 | 1 | Agent | Select **Confirm**, then **Decline**; again with **Confirm** | The page says false, then true |
| BRW-S11.9 | 1 | Person | In `ask.html` select **Camera**, then **Clipboard** (copy a word first) | Rows say "wants to use your camera" with **Allow once**, and "wants to see what you copy" without it. **Block** refuses each |
| BRW-S11.10 | 1 | Person | Select **Screen** and allow it. Select **Screen** again | "wants to see your screen" shows each time: the answer is never kept |
| BRW-S11.11 | 2 | Mac | Select **Location** | No question shows and the page says that it failed: Erfana blocks it on macOS |
| BRW-S11.12 | 2 | Win | Select **Location**, then **Allow** | "wants to know your location" shows with **Block** and **Allow** |
| BRW-S11.13 | 1 | Agent | Select **Full screen** and read the screen. Press <kbd>Esc</kbd> | For about 4 seconds a notice names the page and says "is now full screen. Press Esc to exit." The app is back after <kbd>Esc</kbd> |
| BRW-S11.14 | 2 | Agent | Select **Hide pointer** and press <kbd>Esc</kbd> | The notice says "has hidden your pointer. Press Esc to exit." The pointer is back after <kbd>Esc</kbd> |
| BRW-S11.8 | 2 | Agent | Open `leave.html`, type a letter in the field, then press <kbd>⌘R</kbd> / <kbd>Ctrl+R</kbd> | "Leave this page? Changes may not be saved." **Stay** keeps the page and the letter |

## BRW-S12 – Pop-ups

**Start:** the test page; no pop-up exception is stored. **Covers:** BRW-05.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S12.1 | 1 | Agent | Select **Open pop-up** | A small window opens, because you clicked |
| BRW-S12.2 | 1 | Agent | Select **Late pop-up** and wait without a click | The window opens after 4 seconds, because this is less than 5 seconds after your click |
| BRW-S12.3 | 1 | Agent | Open `popup.html`, which opens a window by itself after 7 seconds | "Pop-up blocked – 127.0.0.1:8124 tried to open a new tab or window." with **Allow once** and **Always allow for this site** |
| BRW-S12.4 | 2 | Agent | Select **Always allow for this site** and load the page again | The window opens without a question. Clear the exception after the case |
| BRW-S12.5 | 1 | Agent | Do BRW-S12.3 and select **Allow once**. Then press <kbd>⌘W</kbd> / <kbd>Ctrl+W</kbd> | The new tab closes. The first tab stays open |

## BRW-S13 – Sign in and certificates

**Start:** the test server below runs on 8125, the certificate server on 8126. **Covers:** BRW-05.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S13.1 | 1 | Agent | Open `http://127.0.0.1:8125/private` | A row asks for **Username** and **Password** and says that the connection is not encrypted |
| BRW-S13.2 | 1 | Agent | Type `test` and `wrong`, then **Sign in** | "That username and password weren't accepted. Check them and sign in again." |
| BRW-S13.3 | 1 | Agent | Type `test` and `test`, then **Sign in** | The page "Private page" opens |
| BRW-S13.4 | 2 | Agent | In a new project session open the page and select **Cancel** | The private text is not shown |
| BRW-S13.5 | 2 | Agent | Sign in with **Remember for this project**. Start Erfana again and open the page | It opens without a question, or with the fields filled. The logs do not contain the password |
| BRW-S13.6 | 2 | Person | On Linux without a keyring, sign in with **Remember for this project** | Erfana explains that the password cannot be stored safely, and does not store it as text |
| BRW-S13.7 | 1 | Agent | Open `https://127.0.0.1:8126/` | A page says "127.0.0.1:8126 has a certificate Erfana can't trust", with **Back to safety**. The site is not shown |
| BRW-S13.8 | 1 | Agent | Select **Back to safety** | The site is not opened |
| BRW-S13.9 | 2 | Agent | Open it again and select **Proceed anyway** | The site opens. The address does not look secure |

## BRW-S14 – A page that hangs

**Start:** the test page; no unsaved work. **Covers:** BRW-05.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S14.1 | 1 | Agent | Open **Hang page**, press its button, then click in the page and wait 30 seconds | A row says "This page is not responding." with **Wait** and **Reload**. Other tabs and the terminal work |
| BRW-S14.2 | 2 | Agent | Select **Wait** | The row goes. It comes back while the page still hangs |
| BRW-S14.3 | 1 | Agent | Select **Reload** | The page is back and can be used |
| BRW-S14.5 | 1 | Person | Open the test page and end its process in Activity Monitor or Task Manager (an Erfana renderer process) | The tab says "This page crashed" with **Reload**. The window and other tabs work. **Reload** brings the page back |
| BRW-S14.4 | 1 | Agent | Hang the page again and press <kbd>⌘W</kbd> / <kbd>Ctrl+W</kbd> | The tab closes. The window and the project stay open |

## BRW-S15 – Clear and forget

**Start:** `cookie.html` was opened two times and says "Visits: 2". One capture exists. **Covers:** BRW-06.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S15.1 | 1 | Agent | Select the eraser button, then **Clear browsing data** | A dialog with five kinds. Cookies, cached files and captures are ticked. Permissions and saved sign-ins are not |
| BRW-S15.2 | 1 | Agent | Select **Cancel** | Nothing is deleted: the page says "Visits: 3" after a reload |
| BRW-S15.3 | 2 | Agent | Clear all ticks | The dialog says "Tick at least one kind of data." and **Clear** cannot be used |
| BRW-S15.4 | 1 | Agent | Tick the first kind and captures, select **Clear** | **Browsing data cleared**. The open tab loads again and says "Visits: 1". The captures are gone |
| BRW-S15.5 | 1 | Agent | Select **Forget this project's browser data**, then **Cancel** | A question names what is deleted. Cancel changes nothing |
| BRW-S15.6 | 1 | Agent | Do it again and select **Forget browser data** | The browser tabs close. The folder `.erfana/browser` is gone. File tabs stay |

## BRW-S16 – Stored and logged data

**Start:** some pages of this chapter were used. **Covers:** BRW-07.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S16.1 | 1 | Agent | Open `cookie.html` in a second Erfana project | It says "Visits: 1": projects do not share cookies |
| BRW-S16.2 | 1 | Agent | Search the files of today in `~/.erfana/logs/` for `Private page` and for the password | Nothing is found |
| BRW-S16.3 | 2 | Agent | Open `file://` address of `missing-name-123.html`, then search the logs | At most the name of the file is there, not its folder |
| BRW-S16.4 | 2 | Agent | In the project folder run `git status --ignored` | The data of the browser is in `.erfana/browser`, which git ignores |

## BRW-S17 – Use only the keyboard

**Start:** the test page has the focus. **Covers:** BRW-01, BRW-03.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S17.1 | 1 | Agent | Press <kbd>F6</kbd> again and again | The focus goes to the toolbar, then to the page, in a circle. It is always visible |
| BRW-S17.2 | 2 | Agent | Press <kbd>⇧F6</kbd> / <kbd>Shift+F6</kbd> | The focus goes the other way |
| BRW-S17.3 | 2 | Agent | Press <kbd>Esc</kbd> with the focus on a toolbar button | The page has the focus |
| BRW-S17.4 | 1 | Agent | Press <kbd>⌃Tab</kbd> / <kbd>Ctrl+Tab</kbd> in the page | The next tab of Erfana is shown |
| BRW-S17.5 | 2 | Agent | Press <kbd>⌘L</kbd> / <kbd>Ctrl+L</kbd> | The whole address is selected |

## BRW-S18 – Download a file

**Start:** `http://127.0.0.1:8127/` of the download server below is open. **Covers:** BRW-08.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| BRW-S18.1 | 1 | Agent | Select **Text file** | A save dialog opens in the Downloads folder with the name `notes.txt`. After **Save**, a message **Downloaded notes.txt** has the button **Show in folder** |
| BRW-S18.2 | 2 | Agent | Select **Show in folder** | The file manager shows the file. It has the text of the page |
| BRW-S18.3 | 1 | Agent | Select **Text file** and cancel the dialog | No file is saved and no error shows |
| BRW-S18.4 | 1 | Agent | Select **Program** | The dialog warns that `tool.command` can run programs on your computer. Cancel it. The file never runs by itself |
| BRW-S18.5 | 2 | Agent | Select **Strange name** | The suggested name has no folder in it, and it is not saved outside the folder that you choose |
| BRW-S18.6 | 1 | Agent | Select **Slow file**, save it, and stop the server while it loads | **Couldn’t download slow.bin** says "The download was interrupted. The partial file was deleted." No partial file stays |
| BRW-S18.7 | 1 | Agent | Select **Text file** and save it in the `.erfana` folder of the project | "Erfana doesn’t save downloads inside a .erfana folder." No file is there |
| BRW-S18.8 | 2 | Mac | Save **Text file** in a folder without write permission (`chmod 555`), if the dialog lets you | "Erfana can’t write to that folder." shows, or the dialog of the system refuses it |
| BRW-S18.9 | 1 | Agent | Select **Many files** and wait 12 seconds without a click | After the first file a row says "This site wants to download several files." **Block** stops the others |
| BRW-S18.10 | 2 | Agent | Load the page again, select **Many files**, then **Allow** | A save dialog comes for each file |
| BRW-S18.11 | 2 | Agent | Start **Slow file**, save it and close the tab | The download goes on, and its message shows at the end |
| BRW-S18.12 | 2 | Agent | Search `~/.erfana/logs/` for `notes.txt` | Nothing is found: names of downloads are not logged |

## Test data

| File | Content |
|---|---|
| `web/index.html` | "Browser test"; "Loaded" with the time, `innerWidth` and touch yes or no; links **Page two**, **New tab link** (`target="_blank"`), **Long page**, **Hang page**; buttons **Open pop-up** (`window.open("two.html", "", "width=400,height=300")`), **Late pop-up** (the same after 4 seconds), **Microphone** (`getUserMedia({ audio: true })`), **Confirm**, **Alert**; a line "Result"; a field "type here" |
| `web/two.html` | "Page two" and a link back |
| `web/long.html` | 40 sections, each with the word "needle" one time |
| `web/hang.html` | A button with `onclick="while(true){}"` |
| `web/live.html` | A clock that a script writes each second |
| `web/leave.html` | A field and `window.onbeforeunload = e => e.preventDefault()` |
| `web/popup.html` | `setTimeout(() => window.open("two.html"), 7000)` |
| `web/cookie.html` | A script reads a cookie `n`, adds 1, writes it with `max-age=86400` and shows "Visits: n" |
| `web/files.html` | A small picture from the same folder |
| `web/ask.html` | Buttons that show their result in the page: **Camera** (`getUserMedia({ video: true })`), **Clipboard** (`navigator.clipboard.readText()`), **Screen** (`getDisplayMedia()`), **Location** (`geolocation.getCurrentPosition()`), **Full screen** (`documentElement.requestFullscreen()`), **Hide pointer** (`body.requestPointerLock()`) |
| `comments.html`, `index.html` | See the [HTML preview chapter](./html-preview.md) |

The server for sign-in and slow pages. Save it in the test project as `tools/auth.py`, start it with `python3 tools/auth.py`:

```python
import base64, http.server, time

class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/slow":
            time.sleep(20)
        good = "Basic " + base64.b64encode(b"test:test").decode()
        if self.path == "/private" and self.headers.get("Authorization") != good:
            self.send_response(401)
            self.send_header("WWW-Authenticate", 'Basic realm="Test"')
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(b"<h1>Private page</h1>")

http.server.ThreadingHTTPServer(("127.0.0.1", 8125), H).serve_forever()
```

The download server. Save it as `tools/files.py`, start it with `python3 tools/files.py`:

```python
import http.server, time

PAGE = b"""<h1>Downloads</h1>
<a href="/get/notes.txt">Text file</a> <a href="/get/tool.command">Program</a>
<a href="/get/strange">Strange name</a> <a href="/get/slow.bin">Slow file</a>
<button onclick="for (let i = 1; i < 4; i++) setTimeout(() => {
  const a = document.createElement('a'); a.href = '/get/many' + i + '.txt'; a.click() }, 6000 + i * 1500)">Many files</button>"""

class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        name = self.path.rsplit("/", 1)[-1]
        self.send_response(200)
        if not self.path.startswith("/get/"):
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(PAGE)
            return
        shown = "../../strange.txt" if name == "strange" else name
        slow = name == "slow.bin"
        self.send_header("Content-Type", "application/octet-stream")
        self.send_header("Content-Disposition", f'attachment; filename="{shown}"')
        self.send_header("Content-Length", str(60000 if slow else 5))
        self.end_headers()
        for _ in range(60 if slow else 0):
            self.wfile.write(b"x" * 1000)
            self.wfile.flush()
            time.sleep(1)
        if not slow:
            self.wfile.write(b"text\n")

http.server.ThreadingHTTPServer(("127.0.0.1", 8127), H).serve_forever()
```

The certificate server. Make the files outside git, and delete them after the tests:

```bash
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=127.0.0.1 -keyout key.pem -out cert.pem
openssl s_server -accept 8126 -key key.pem -cert cert.pem -www
```
