<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Use the built-in browser

A browser tab shows a web page, your dev server or a project HTML file inside Erfana, next to the terminal where your agent runs. You can select an element on the page and send it to the agent with your instruction. Erfana has no built-in AI – the page and your instruction go to the CLI agent you run in the terminal. What the browser stores, sends and logs is on [browser data handling](browser-data-handling.md).

**On this page**

- [Opening a browser tab](#opening-a-browser-tab)
- [Address bar](#address-bar)
- [Navigation and the page tools](#navigation-and-the-page-tools)
- [Select mode and send](#select-mode-and-send)
- [Page width presets](#page-width-presets)
- [Permissions and sign-in](#permissions-and-sign-in)
- [Keyring notices on Linux](#keyring-notices-on-linux)
- [Message boxes of a page](#message-boxes-of-a-page)
- [Pop-ups](#pop-ups)
- [Certificates](#certificates)
- [A page that stops responding](#a-page-that-stops-responding)
- [Clear and forget browsing data](#clear-and-forget-browsing-data)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Known limits](#known-limits)

## Opening a browser tab

**What it does:** Opens an empty browser tab with the address bar focused. **How to reach it:** the **New browser tab** button after the last tab of an editor strip, **File > New browser tab**, or <kbd>⌘T</kbd> / <kbd>Ctrl+T</kbd>. Two more ways open a page directly:

- Selecting a web link in the [terminal](terminal.md#web-links) opens it in a new browser tab; <kbd>⌘</kbd>-click / <kbd>Ctrl</kbd>-click opens your system browser instead.
- In an [HTML preview](html-preview.md), **Open in browser tab** (the window icon in the toolbar) opens the previewed file in a browser tab. Selecting an HTML file in the project tree still opens the preview.

Browser tabs are not restored when you reopen a project or restart Erfana. A tab hidden behind another keeps its page loaded.

## Address bar

**What it does:** Loads what you type when you press <kbd>Enter</kbd>. An address with `http://`, `https://` or `file://` loads as written. `localhost` and IP addresses, with or without a port, and a name with a port such as `app.localhost:3000` or `devbox:3000` load over `http://`. Any other name with a dot, such as `github.com`, loads over `https://`. Anything else, including text with a space, is searched with DuckDuckGo. Nothing you type is sent anywhere before you press <kbd>Enter</kbd>. **How to reach it:** the **Address and search** field, or <kbd>⌘L</kbd> / <kbd>Ctrl+L</kbd>.

**Recent addresses.** While you type, the field suggests matching addresses you opened before. With the field empty, selecting it or pressing <kbd>↓</kbd> lists your 8 most recent addresses; so does clearing the text. Focus alone does not open the list, so a new empty tab shows them only on its page.

Other kinds of address, such as `javascript:`, `chrome:` or a Windows path like `C:\site\index.html`, are refused with a message and are never searched. A network path starting with `\\` or `//` is refused too.

A local file shows as a `file://` address. Erfana serves it from your computer only, to that tab, and the page may load images, styles and scripts from its own folder and the folders below it. A file in a folder or with a name that starts with a dot is refused.

## Navigation and the page tools

**What it does:** The toolbar has two rows of icon buttons; each button's name shows in a tooltip when you point at it or reach it with the keyboard. The first row holds **Back**, **Forward**, **Reload** and the address field. **Back**, **Forward** and **Reload** work as in other browsers; **Reload** becomes **Stop loading** while a page loads. The second row holds the page tools: **Select mode**, **Find in page**, **Page width**, **Open last capture**, **DevTools**, **Open in system browser**, and **Clear browsing data** with **Forget this project's browser data** under it. **Zoom out**, the zoom level and **Zoom in** sit at the right end of the row. **How to reach it:** the two rows above the page. In a narrow tab the second row puts the actions that do not fit under a **More actions** button; zoom always stays.

There is no status bar under the page. Zoom steps from 25% to 500% and is kept per site in the project, as in Chrome; select the zoom level to reset it to 100%. **Find in page** opens a small find bar that floats over the top-right corner of the page, as in the previews. It highlights every match and moves with <kbd>Enter</kbd> and <kbd>⇧Enter</kbd> / <kbd>Shift+Enter</kbd>.

## Select mode and send

**What it does:** Sends one element of the page to the agent in a terminal, with a screenshot and a context file. **How to reach it:** **Select mode** (the pointer-in-a-square icon) in the toolbar, or <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd>. The same mode, with the same keys and words, is in the [Markdown preview](markdown-preview.md#comments) and the [HTML preview](html-preview.md#comments).

1. Select **Select mode**, the first button of the second row. A solid violet frame goes round the page, and a violet label at the top of the page reads **Select mode · Esc to leave**, with the outlined element's tag and size in the middle. The element under the pointer gets a violet outline. The pointer stays the normal arrow.
2. Select the element, or press <kbd>Enter</kbd>. This selects it: it keeps its outline and gets a small **…** button at one corner, and the page pauses (see below). A press inside the selected element selects the element under the pointer. Selecting an element in Select mode never follows a link. A right-click (macOS: also Ctrl-click) on the selected element opens the same menu as the **…** button; a right-click anywhere else does nothing.
3. Select the **…** button, or press <kbd>Enter</kbd>, <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd> or the Menu key. Erfana opens the **Select menu** under the button, over the page, which stays on screen but is paused. The menu holds only actions: **Add comment** (on a project file only, see below), then **Explain**, **Ask**, **Change** and **Prompt**.
4. Choose an action. **Explain** sends at once. **Ask**, **Change** and **Prompt** open a dialog in the middle of the window. It shows a picture of the element, its name, the page, and the terminal the prompt goes to, above a field for your words. **Send** (or <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd>) sends it, **Cancel** or <kbd>Esc</kbd> closes it. What you typed is kept for that action until you send.

Every prompt is pasted into the terminal and sent with <kbd>Enter</kbd>. After a send, nothing new appears on the page: the prompt shows in the terminal, Select mode stays on, and the element stays selected, so the next action on it takes a single press on **…**. **Open last capture** in the second row opens the context file of the tab's last send. <kbd>Esc</kbd> works in steps: it closes the menu or the dialog first, then clears the selection, and then leaves Select mode. The **Select mode** button, leaving the tab and loading another page leave it too. While Select mode is on, <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd> opens the Select menu instead of turning the mode off.

**What the agent gets.** The prompt carries as much as Erfana knows about the element: the page address and title, the element and its selector, any selected text, its position, and the source file for a local page. It also points to two pictures – a screenshot of the page with the element outlined, and a close-up of the element. Text from the page always sits inside a fenced block marked as untrusted, apart from your instruction: one line for each detail, and the selected text last, every further line indented by two spaces. The source file goes above the block, on a line of its own, only once Erfana has confirmed it is in the project; otherwise it stays inside. Layout: [What the agent receives](prompt-templates.md#what-the-agent-receives).

**Text on the page.** In Select mode a drag selects text and opens nothing. The **…** button appears just after the last selected word; select it to open the Select menu for the text. Selecting outside the text clears the highlight and selects the element under the pointer.

**Add comment on a project file.** On a `file://` page from your project, the Select menu starts with **Add comment**, and the comment is saved into that HTML file, as in the [HTML preview](html-preview.md#comments). When the element is not in the file as written – a script built it – **Add comment** is greyed out. On any other page the menu starts with **Explain**.

**With the keyboard only.** With nothing selected, the first arrow key selects the outlined element – the one under the pointer, or else the element that has focus in the page, or else the first element in view. Each later arrow moves the selection, its outline and its **…** button: <kbd>↑</kbd> to the parent element, <kbd>↓</kbd> always to the first element inside, and <kbd>←</kbd> and <kbd>→</kbd> to the previous and next sibling. The top is the `<html>` element. <kbd>↓</kbd> does not go into a frame or a shadow root; <kbd>↑</kbd> out of a frame selects its `<iframe>`. At an end nothing changes and the violet label says why for a few seconds, such as **Nothing inside to select**. Moving the pointer moves only the outline, never the selection, and the page does not scroll to the selection. <kbd>Enter</kbd>, <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd>, the Menu key or a second <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd> opens the Select menu for the selected element with one press; when the pointer has outlined another element, <kbd>Enter</kbd> selects that one first. Inside the open menu the arrow keys move between its items. <kbd>Tab</kbd> takes focus out of the page to the next part of the window.

Starting Select mode keeps hover content open, whether you start it with the button or with <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd>: a menu or tooltip the pointer is over stays shown, so you can hover it open, select the item and then select its **…** button.

**Selecting pauses the page.** The mouse press or key that selects an element also pauses the page, so a menu that opens only on hover stays open while you move the pointer to the **…** button and on into the Select menu. While something is selected the page does not react to the pointer and does not scroll, and its timers and animations stop. Erfana's outline still follows the pointer, and a press elsewhere selects that element instead. The page runs again when you clear the selection with <kbd>Esc</kbd> or leave Select mode. Closing the Select menu or the dialog keeps the element selected, so the page stays paused until that <kbd>Esc</kbd>.

**The violet label.** It shows only in Select mode and follows where you are: **Esc closes the menu** while the menu is open, a short note such as **the page moved – click again** for 4 seconds, and **Select mode · click the page to continue** while focus is in another panel. A dialog hides it. In a narrow tab it first drops the element's classes and id; it never cuts a word and always keeps **Esc to leave**. Outside Select mode there is no label: the page width shows on the **Page width** button, the zoom on its own control, and pop-ups and site requests in their rows above the page.

**Which terminal.** The prompt goes to the terminal you used last. Erfana stops only when that terminal shows a bare shell – such as zsh, bash or fish with nothing running – because the shell would run your prompt as commands. Then nothing is pasted, and a message in the bottom-left corner says **Prompt not sent** and how to start your agent. With no terminal open, the message says so and offers to open one. Any running program gets the prompt: Claude Code, Qwen Code, Codex or anything else, including a program that runs your agent inside tmux, ssh or sudo, where Erfana cannot see what runs. In a prompt dialog, the line that says where **Send** goes shows a warning while such a program is in front – tmux, ssh, sudo, a container shell such as `docker exec`, and similar – so check your agent is there before you send. Erfana does not notice an agent that is busy or waiting on a permission question – select the terminal where your agent waits for input before you send. If the prompt reached the terminal but <kbd>Enter</kbd> did not, the message says **Prompt pasted, not sent**: press <kbd>Enter</kbd> in the terminal yourself.

The **Page width** button in the second row sets the page to **Phone width (390px)**, **Phone landscape (844px)**, **Tablet width (768px)**, **Tablet landscape (1024px)** or **Full width**, so you can select in that layout. Phone and Tablet copy Chrome's device mode – see [Page width presets](#page-width-presets).

**What Erfana adds to the page.** For now, the selected element's outline and its **…** button are drawn inside the page, so they stay on the element while the page scrolls. Erfana adds them while something is selected and takes them out before every screenshot, so they never appear in a capture. The page itself can notice that something is selected, and where. A later version will draw the outline in the browser engine instead and add nothing to the page. The pointer outline, the Select menu and the dialogs are never part of the page.

The text of a page goes to the agent as data, inside a fenced block, never as part of your instruction. A page can still carry hidden instructions – see [browser data handling](browser-data-handling.md#risks).

## Page width presets

**Phone width (390px)** and **Tablet width (768px)** make the page behave like Chrome's device mode for one fixed device each; **Phone landscape (844px)** and **Tablet landscape (1024px)** are the same devices turned sideways. **Full width** is the normal browser.

| Preset | Device | Screen (CSS pixels) | Pixel ratio |
|---|---|---|---|
| Phone width (390px) | iPhone 12 Pro | 390 × 844 | 3 |
| Phone landscape (844px) | iPhone 12 Pro, turned | 844 × 390 | 3 |
| Tablet width (768px) | iPad Mini | 768 × 1024 | 2 |
| Tablet landscape (1024px) | iPad Mini, turned | 1024 × 768 | 2 |

At Phone and Tablet the page gets the device's user agent (the name a browser gives sites) and the matching client hints, a mobile layout that follows the page's `viewport` tag, the device's screen size and pixel ratio, and touch support. Your mouse then works like a finger: a press of the mouse button is a tap and a drag scrolls the page. Hovering without a button does nothing, and the mouse wheel still scrolls. Many sites use these to choose their phone layout.

**What happens when you choose a preset.** Erfana switches the tab and reloads the page once, so the site sends what it sends to that device. If the page asks before you leave it, answer **Stay** to keep the old preset. On a page that came from a submitted form, Erfana changes the preset without reloading, because a reload would not send the form again – reload the page yourself to see what the server sends to the new device. On an empty tab or one of Erfana's own pages, the preset applies to the next page you load. A preset change also resets the page zoom to 100%.

Switching between Phone width and Phone landscape, or between the two Tablet presets, turns the device without reloading the page, as Chrome does – the page gets its orientation and resize events, and its zoom stays. For a moment while it turns, the page can look cropped at the edge of its area. Each item in the Page width menu says what choosing it will do: reload the page, turn the device without a reload, or apply to the next page.

New tabs and pop-ups opened from the page start at **Full width**, and presets are not kept when you restart Erfana.

**Fit to the panel.** When the panel is smaller than the device, Erfana draws the whole device smaller to fit, and the **Page width** button's tooltip shows the scale in percent. The page still sees the full device size. Resizing the panel changes only the scale and does not reload the page.

**Full width** removes the emulation, goes back to Erfana's normal browser identity and reloads once. A site that sent the phone to a mobile address (for example one starting with `m.`) keeps you there – open the desktop address yourself.

**Tablet is an older iPad.** A real iPad with iPadOS 13 or later tells sites it is a Mac. Chrome's iPad Mini device, which Erfana copies, uses the older iPad identity, so a site may show a tablet layout here that a real iPad would not.

**Not emulated.** This is Chrome's engine with a device's values, not Safari:

- Safari-only features, such as `GestureEvent`, `navigator.standalone` and `-webkit-touch-callout`.
- `navigator.vendor` and `window.chrome` stay Chrome's, and `navigator.platform` stays your computer's.
- Browser toolbars: the page's height is the full device height.
- The on-screen keyboard and multi-touch.
- Other devices.
- A page's own orientation lock (`screen.orientation.lock()`): Erfana turns the device anyway.
- The notch and the safe-area insets: they are 0 in both orientations.
- Text sizing as iOS does it (Chrome's own text autosizing stays on).

**Select mode at Phone and Tablet.** While Select mode is on, touch is switched off, as in Chrome's element picker, so the outline follows the mouse and hover menus open. A page can show its mouse layout instead of its touch layout while you select; the capture records the page as it is when you select. Touch comes back when Select mode ends. The Select menu opens where you selected, on the page as drawn at its scale. The screenshot is at the device's size and pixel ratio – 1170 pixels wide at Phone width, 2532 at Phone landscape, 1536 at Tablet width and 2048 at Tablet landscape – whatever the panel size and screen. The context file names the device and the preset.

**Linux limit.** On Linux the device-size screenshot does not work: the capture keeps the picture of the page as the panel shows it, smaller than the device's size, and the context file still names the device, its pixel ratio and the scale of that picture. The first capture in a tab waits a few seconds for the device-size picture before it falls back; later captures in the same tab skip that wait.

**Workers.** A page's own web workers carry the device's user agent. A service worker's requests carry the identity last set by any tab of its site, but the worker's own `navigator.userAgent`, and every shared worker (its script request carries the opening tab's identity), show the desktop identity (the same Chrome identity as **Full width**) at every preset, never the device's.

**DevTools device mode.** If you turn on DevTools device mode with a different device, the context file records the preset as `none`. The same device turned in DevTools is recorded as its other preset – iPhone 12 Pro turned sideways at Phone width records **Phone landscape**. When you close DevTools, Erfana sets its preset again.

**Width only.** If Erfana cannot start device mode, the page is shown at the preset's width only, scaled to the panel as before, and the **Page width** button's tooltip shows **Width only**. The note clears at the next page load once device mode works. If the debugger connection was lost, it stays for the life of the tab; open a new tab to get device mode back.

## Permissions and sign-in

**What it does:** When a site asks for the camera, the microphone, screen sharing, your location or clipboard read, a row at the top of the tab names the site and offers **Allow** and **Block**; camera and microphone also offer **Allow once**. Erfana remembers your answer for this site in this project. Screen sharing always asks. On macOS, Erfana blocks location requests without asking, and the site gets an error. **How to reach it:** answer the row; to undo answers, use **Clear browsing data…**.

A site that asks you to sign in with a browser box shows **Username**, **Password** and **Remember for this project**. A saved sign-in is stored encrypted with your system's keyring in the project's browser data.

## Keyring notices on Linux

**What it does:** On Linux without a keyring, the first browser tab of a project after each start shows **No keyring – cookies and other site data on this computer are stored with weak protection**. **Dismiss** hides it for that project for good. While there is no keyring:

- **Remember for this project** is unticked and disabled, and reads **No keyring – cannot store passwords safely**.
- Your answers to permission requests, certificate exceptions, allowed pop-ups, saved sign-ins and zoom levels last until Erfana closes.

If the keyring changes and stored cookies can no longer be read, the tab says once **Logins were reset because the keyring changed**. Sign in to your sites again.

## Message boxes of a page

**What it does:** A page's message box shows as a row above the page, with **Close**, or **Decline** and **Confirm**. The page waits, and you can use the rest of Erfana. From the third box on, the row offers **Don't let this page show more dialogs**. In a pop-up window the box opens on that window only. **How to reach it:** answer the row.

## Pop-ups

**What it does:** A page may open a tab or window only right after you select something or press a key on it, and at most 5 per tab in a minute. A link to a new tab opens a browser tab; a page that keeps a handle to its window opens a separate pop-up window, 800 × 600 unless the page asks for a size. Other attempts are blocked and the tab shows **Pop-up blocked** with **Allow once** and **Always allow for this site**. **How to reach it:** answer the row.

## Certificates

**What it does:** A page with a certificate that is self-signed, expired, for another site or otherwise not valid is not shown. Erfana's own warning page names the host, with **Back to safety** and **Proceed anyway**. **Proceed anyway** loads the page and remembers the choice for that host and certificate for 7 days, or until you clear browsing data. **How to reach it:** the warning page.

## A page that stops responding

**What it does:** When a page's script keeps the page busy, the tab shows **This page is not responding.** with **Wait** and **Reload**. Reloading loses anything not saved on the page. **How to reach it:** answer the row.

## Clear and forget browsing data

**What it does:** **Clear browsing data** opens a dialog with five kinds of data for this project: **Cookies and other site data**, **Cached files**, **Site permissions, certificate exceptions and pop-up exceptions**, **Saved sign-in credentials** and **Captures**. **Clear** removes the ticked kinds and reloads this project's browser tabs; kinds you did not tick are left alone. **Forget this project's browser data** closes the project's browser tabs and deletes the `.erfana/browser` folder and the project's cookies, storage and cache in Erfana's data folder (see [Browser data handling](./browser-data-handling.md#where-data-goes)), after you confirm with **Forget browser data**; the button reads **Forgetting…** until it is done. **How to reach it:** **Clear browsing data** (the eraser) in the second row.

## Keyboard shortcuts

These work while a browser tab is active, including while the page has focus.

| Action | macOS | Windows and Linux |
| --- | --- | --- |
| New browser tab | <kbd>⌘T</kbd> | <kbd>Ctrl+T</kbd> |
| Focus the address bar | <kbd>⌘L</kbd> | <kbd>Ctrl+L</kbd> |
| Back | <kbd>⌘[</kbd> | <kbd>Alt+←</kbd> |
| Forward | <kbd>⌘]</kbd> | <kbd>Alt+→</kbd> |
| Reload | <kbd>⌘R</kbd> | <kbd>Ctrl+R</kbd> or <kbd>F5</kbd> |
| Close the tab | <kbd>⌘W</kbd> | <kbd>Ctrl+W</kbd> |
| Select mode on or off; the Select menu for the outlined element | <kbd>⌘E</kbd> | <kbd>Ctrl+E</kbd> |
| In Select mode: select the outlined element | <kbd>Enter</kbd>, or the first arrow key | <kbd>Enter</kbd>, or the first arrow key |
| In Select mode: the Select menu for the selected element | <kbd>Enter</kbd>, <kbd>⇧F10</kbd> | <kbd>Enter</kbd>, <kbd>Shift+F10</kbd> or the Menu key |
| In Select mode: close the menu, then clear the selection, then leave | <kbd>Esc</kbd> | <kbd>Esc</kbd> |
| In Select mode, before the menu: select the parent element; the first element inside | <kbd>↑</kbd>; <kbd>↓</kbd> | <kbd>↑</kbd>; <kbd>↓</kbd> |
| In Select mode, before the menu: select the previous and next sibling | <kbd>←</kbd>, <kbd>→</kbd> | <kbd>←</kbd>, <kbd>→</kbd> |
| Find in page | <kbd>⌘F</kbd> | <kbd>Ctrl+F</kbd> |
| Zoom in, out, reset | <kbd>⌘+</kbd>, <kbd>⌘-</kbd>, <kbd>⌘0</kbd> | <kbd>Ctrl++</kbd>, <kbd>Ctrl+-</kbd>, <kbd>Ctrl+0</kbd> |
| DevTools | <kbd>F12</kbd> | <kbd>F12</kbd> |
| Next and previous area | <kbd>F6</kbd>, <kbd>⇧F6</kbd> | <kbd>F6</kbd>, <kbd>Shift+F6</kbd> |

## Known limits

- **Framed or linked local pages are limited.** Only the local file you opened gets its folder's storage. A local page shown in a frame, or reached by a link from a local page, opens without storage, without module scripts and without access to the page that opened it. For a local app that needs them, run a dev server and open its `http://localhost` address.
- **Local storage lasts one run.** A local file's storage is tied to an address that changes at every start of Erfana, so it is gone after a restart.
- **Text pasted or dropped into the terminal may ask first.** See [copy and paste](terminal.md#copy-and-paste).
- **Google sign-in may not work** in a browser tab.
- **No … button on Linux with Wayland.** There, a press of the mouse button in Select mode opens the Select menu at once, and the arrow keys move only the outline.
