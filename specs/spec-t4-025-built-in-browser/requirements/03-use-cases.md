# Use cases

## Use case registry

| ID | Title | Actor | Priority |
|----|-------|-------|----------|
| 025-UC-001 | Fix an element found in review | Reviewer | High |
| 025-UC-002 | Open a dev server from a terminal link | Reviewer | High |
| 025-UC-003 | Sign in to a staging site behind basic auth | Reviewer | High |
| 025-UC-004 | Pick a hover-only menu item | Reviewer | Medium |
| 025-UC-005 | Review the mobile layout | Reviewer | Medium |
| 025-UC-006 | Clear the project's browsing data | Reviewer | Low |

"Reviewer" is the primary user of the overview: a person reviewing a CLI agent's web work in Erfana.

Fixed sentences quoted in the flows ("The page reloaded – …", "No agent is running in …") show on screen with a full stop; tests match them without it (02-requirements, preamble).

---

## 025-UC-001: Fix an element found in review

**Actor:** Reviewer

**Priority:** High

**Description:** The reviewer sees a wrong element on a page and has the agent fix it.

*Updated 2026-12-17 to the current flow (#509 Select mode, #530 owner decisions D4 and D6): a click selects, the "…" bubble opens the Select menu, and the selection stays after a send.*

**Preconditions:**
- A project is open and a CLI agent (Claude Code) runs in Erfana's terminal, the most recently focused terminal of the project (025-FR-061).
- The reviewer opened a browser tab (025-FR-001), which showed recent addresses and the Select mode hint (025-FR-063), and loaded the page from the address bar (025-FR-002).

**Main flow:**
1. The reviewer presses Ctrl/Cmd+E, or clicks the **Select mode** toggle; Select mode starts, the violet frame and label show and the page keeps focus (025-FR-025, 025-FR-065).
2. The reviewer moves the mouse; the element under it gets the violet outline, and the label names it (025-FR-026).
3. The reviewer clicks the element. It is selected: it keeps its outline and gets a "…" bubble at one corner; no menu opens and no link is followed (025-FR-027, 025-FR-030). To take the parent button instead of its text, the reviewer presses Up once, which moves the selection and its bubble to the parent (025-FR-027).
4. The reviewer clicks the "…" bubble (or presses Enter, Shift+F10 or the Menu key). Erfana takes the capture, pauses the page and opens the **Select menu** under the bubble (025-FR-028, 025-FR-030, 025-FR-054); the reviewer chooses **Change**.
5. The prompt dialog opens (025-FR-031); the reviewer types "the label is cut off on the right" and presses Ctrl/Cmd+Enter or clicks **Send**.
6. Erfana writes the outlined screenshot, the close-up and the context file (025-FR-033, 025-FR-034, 025-FR-036, 025-FR-037, 025-FR-038).
7. Erfana sends the rendered prompt to the target terminal and submits it (025-FR-032). The prompt carries the page address and title, the element, its selector chain, the selected text, its position and the source file inside its own untrusted fence, and names the screenshot, the close-up and the context file (025-FR-032, 025-FR-036).
8. The agent reads the prompt, the context file and the pictures, and edits the source.

**Postconditions:**
- The capture files exist in `.erfana/browser/captures/`.
- The menu and dialog are closed and the page runs again; Select mode stays on, and the same element stays selected with its outline and "…" bubble, so the next action needs one click (025-FR-060).
- The prompt was submitted to the agent once.
- Nothing new shows over the page; the prompt reaches the target terminal (025-FR-060) (changed 2026-12-20: screen-reader support removed, owner decision).

**Alternative flows:**
- A1: At step 4 the reviewer chooses **Explain**; no dialog opens and step 6 follows at once. The menu stays open and unchanged while it sends (025-FR-031).
- A2: The element sits in an iframe; steps 2–7 work the same and the context file records the frame chain (025-FR-029).
- A3: The element is partly off-screen; the screenshot is clipped and the context file says so (025-FR-035).
- A4: The page is a production build; the context file says "source not found" and the send proceeds (025-FR-037).
- A5: While the **Change** dialog is open the page reloads on its own; the dialog stays open with the instruction and the note "The page reloaded – the capture shows the page as you picked it", and **Send** uses the capture taken when the menu opened (025-FR-053).
- A6: The reviewer works with the mouse alone: clicks the **Select mode** toggle (step 1), moves the mouse (step 2), clicks the element to select it (step 3), clicks its "…" bubble and then **Change** (step 4), types the instruction – the only key use – and clicks **Send** (step 5). Steps 6–8 follow (025-FR-027, 025-FR-030, 025-FR-031, 025-NFR-011). A right-click on the page outside Select mode with **Select this element** replaces steps 1–3 and the click on the bubble: Select mode turns on with the element selected and the Select menu opens at once (025-FR-057; owner decision, 2026-12-25). In Select mode a right-click on the selected element opens the menu at the pointer, in place of the click on its bubble (025-FR-030).
- A7: The reviewer selects words on the page by dragging; the bubble shows after the last word, and steps 4–8 act on the selected text (025-FR-030).
- A8: Esc acts in steps: it closes the menu or the dialog, then takes the selection away, then leaves Select mode (025-FR-025, 025-FR-030).
- A9: Under Wayland, where Erfana cannot draw the bubble, the click at step 3 opens the menu at once, as before (025-FR-030).

**Error flows:**
- E1: The reviewer submits an empty instruction; the dialog stays open with an inline error (025-FR-031).
- E2: No terminal is open, or the target terminal runs a bare shell; Erfana types nothing and the dialog shows "No agent is running in …" with **Open terminal** (no terminal open) or **Show terminal** (a bare shell); the dialog keeps the instruction and focus moves to the banner's button (025-FR-061).
- E3: Writing the capture fails (disk full, permission); no prompt is sent and an error toast names the reason (025-FR-046).
- E4: A right-click in Select mode anywhere but on what is selected does nothing – it opens neither the page menu nor the Select menu, and the selection stays (025-FR-030, 025-FR-057; owner decision, 2026-12-25).

**Traces to:** 025-FR-001, 025-FR-002, 025-FR-025, 025-FR-026, 025-FR-027, 025-FR-028, 025-FR-029, 025-FR-030, 025-FR-031, 025-FR-032, 025-FR-033, 025-FR-034, 025-FR-035, 025-FR-036, 025-FR-037, 025-FR-038, 025-FR-046, 025-FR-053, 025-FR-054, 025-FR-057, 025-FR-060, 025-FR-061, 025-FR-063, 025-FR-065, 025-NFR-011

---

## 025-UC-002: Open a dev server from a terminal link

**Actor:** Reviewer

**Priority:** High

**Description:** The agent starts a dev server, which prints its address in the terminal; the reviewer opens it inside Erfana.

**Preconditions:**
- The terminal shows a line such as `Local: http://localhost:5173/`.

**Main flow:**
1. The reviewer clicks the link (025-FR-009).
2. A new browser tab opens in the editor area and loads the address (025-FR-004, 025-FR-005).
3. The tab shows the page title and site icon.
4. The reviewer changes code through the agent and clicks Reload (025-FR-003).

**Postconditions:**
- One new browser tab shows the dev server page.

**Alternative flows:**
- A1: The reviewer Ctrl/Cmd-clicks the link; the address opens in the OS default browser and no tab opens.
- A2: The link is a GitHub URL; a plain click still opens a browser tab.
- A3: The reviewer right-clicks a link on the page and selects **Open link in system browser** (025-FR-057).

**Error flows:**
- E1: The dev server is not running yet; the tab shows Erfana's load-error page (025-FR-059) and **Reload** works once the server is up.

**Traces to:** 025-FR-003, 025-FR-004, 025-FR-005, 025-FR-009, 025-FR-057, 025-FR-059

---

## 025-UC-003: Sign in to a staging site behind basic auth

**Actor:** Reviewer

**Priority:** High

**Description:** The reviewer opens a staging site guarded by HTTP basic auth and a self-signed certificate, signs in once and stays signed in for the project.

**Preconditions:**
- The staging host uses HTTPS with a self-signed certificate and basic auth.

**Main flow:**
1. The reviewer types the staging address in the address bar.
2. The certificate warning page appears; after its input guard of 500 ms, the reviewer selects **Proceed anyway** (025-FR-021).
3. The sign-in box appears; the reviewer enters credentials, ticks **Remember for this project** and selects **Sign in** (025-FR-022).
4. The site's own login page opens a GitHub sign-in popup; the reviewer signs in and the popup reports back (025-FR-011).
5. The reviewer closes Erfana and opens the project again the next day.
6. The reviewer opens the staging address; the page loads signed in, with no warning and no sign-in box (025-FR-015, 025-FR-017).

**Postconditions:**
- The certificate exception, credentials and cookies are stored in the project profile, encrypted where 025-FR-017 and 025-FR-022 require.

**Alternative flows:**
- A1: The reviewer leaves **Remember for this project** unticked; the sign-in box appears again in the next session.

**Error flows:**
- E1: The saved credentials were changed on the server; the sign-in box appears again with an error line (025-FR-022).
- E2: The site uses Google sign-in and Google refuses the browser; the reviewer uses another sign-in method (025-FR-024, overview § Out of scope).
- E3: At step 2 the reviewer selects **Back to safety**; the tab leaves the warning page and nothing is saved (025-FR-021).
- E4: At step 3 the reviewer selects **Cancel**; the tab shows the site's "401 Unauthorized" response and nothing is saved (025-FR-022).

**Traces to:** 025-FR-011, 025-FR-015, 025-FR-017, 025-FR-021, 025-FR-022, 025-FR-024

---

## 025-UC-004: Pick a hover-only menu item

**Actor:** Reviewer

**Priority:** Medium

**Description:** The reviewer picks an item of a dropdown menu that exists only while the mouse hovers.

**Preconditions:**
- Pick mode is off; the page has a hover menu; keyboard focus is in the page (025-FR-002 moves it there after a load).

**Main flow:**
1. The reviewer hovers the menu so it opens, and hovers the wrong item.
2. The reviewer presses Ctrl/Cmd+E; pick mode starts, the pick banner shows and the menu stays open (025-FR-025, 025-FR-065).
3. The reviewer presses Ctrl/Cmd+E again; Erfana freezes the page, picks the item under the mouse and opens the prompt-actions menu (025-FR-028).
4. The reviewer selects **Change**, types the new label and submits.

**Postconditions:**
- The screenshot shows the open menu with the item outlined; the page resumes after the dialog closes.

**Alternative flows:**
- A1: The reviewer presses Up before choosing an action to select the whole menu (025-FR-027).
- A2: The reviewer works with the mouse alone: clicks **Pick element**, hovers the menu open and clicks the wrong item; the menu stays open while picking, because the page keeps focus emulation, and the click picks the item (025-FR-025, 025-FR-028). **Parent element** then selects the whole menu, as A1 does, and **Change**, typing and **Send** follow as in the main flow (025-NFR-011).

**Error flows:**
- E1: The reviewer presses Esc at step 3; the actions menu closes, the page resumes, pick mode is still on (025-FR-030) and nothing is sent.
- E2: The capture cannot be written; no prompt is sent, the dialog stays open with the text and an error toast names the reason (025-FR-046).
- E3: At step 2 the reviewer presses F6 instead; focus moves to the address bar, the page logs nothing and pick mode stays on, and the banner changes to its toolbar-focus text (025-FR-047, 025-FR-048, 025-FR-051).
- E4: At step 3 the menu is open and the reviewer presses Ctrl/Cmd+L; the menu closes with nothing sent and the page resumes (025-FR-049). In the dialog at step 4, F6 moves nothing (025-FR-050); a click on another editor tab leaves the dialog as 025-FR-052 states.
- E5: At step 4 the target terminal runs a shell; the guard banner shows, nothing is typed and focus moves to the banner button (025-FR-061).

**Traces to:** 025-FR-025, 025-FR-026, 025-FR-027, 025-FR-028, 025-FR-030, 025-FR-031, 025-FR-032, 025-FR-033, 025-FR-034, 025-FR-046, 025-FR-047, 025-FR-048, 025-FR-049, 025-FR-050, 025-FR-051, 025-FR-052, 025-FR-053, 025-FR-054, 025-FR-061, 025-FR-065, 025-NFR-011

---

## 025-UC-005: Review the mobile layout

**Actor:** Reviewer

**Priority:** Medium

**Description:** The reviewer checks a page the way a phone or tablet shows it and reports a broken element.

**Preconditions:**
- A browser tab shows the page.

**Main flow:**
1. The reviewer selects the **Phone width (390px)** preset (025-FR-012).
2. Erfana switches the tab to the iPhone 12 Pro device mode and reloads the page once, so the site receives the iPhone user agent; a site that picks its layout by user agent, viewport tag or touch support now sends its phone layout. The page is 390 × 844 CSS pixels, drawn smaller when the panel is smaller, with the scale shown in percent (025-FR-012).
3. The reviewer picks an overflowing element; touch emulation is off while picking, so the highlight follows the mouse (025-FR-025), and sends **Change**.
4. The context file records the **Phone width** preset, the device ("iPhone 12 Pro, portrait, 390 × 844, pixel ratio 3, mobile user agent, touch"), the page's pixel ratio and the image scale (025-FR-033); the screenshot shows the page at the device's size, 1170 pixels wide (025-FR-034).

**Postconditions:**
- The context file records the **Phone width** preset and the iPhone 12 Pro device line.

**Alternative flows:**
- A1: The reviewer uses DevTools device mode with another device; the context file records preset `none`, "set by DevTools" and the size the page reports (025-FR-013, 025-FR-033). With the same device as the preset, it records the preset.
- A2: The reviewer selects **Tablet width (768px)**; the device is the iPad Mini, 768 × 1024, pixel ratio 2, and the screenshot is 1536 pixels wide. A real iPad identifies as a Mac, so a site may show a tablet layout here that a real iPad would not (025-FR-012).
- A3: The reviewer selects **Full width**; Erfana removes the emulation, restores its own browser identity and reloads once. A site that redirected the phone to a mobile address stays there (025-FR-012).
- A4: The page asks before it may be left (a leave-page prompt). The reviewer chooses **Stay**; the old preset stays and nothing reloads (025-FR-058).
- A5: Device mode cannot start; the tab shows the page at the preset width only, with the note **Width only**, and the context file says so (025-FR-012, 025-FR-033).
- A6: The reviewer rotates the device: they select **Phone landscape (844px)** (or, from Tablet width, **Tablet landscape (1024px)**). Erfana turns the same device in place without reloading, as Chrome does: the page receives its orientation and resize events, its zoom, scroll and form contents stay, and pick mode ends without sending. The page is 844 × 390; a send records **Phone landscape**, the device line "iPhone 12 Pro, landscape, 844 × 390, …" and a screenshot 2532 pixels wide (2048 at Tablet landscape) (owner decision, 2026-11-27; 025-FR-012, 025-FR-033, 025-FR-034).

**Error flows:**
- E1: The capture cannot be written at step 3; no prompt is sent and an error toast names the reason (025-FR-046).

**Traces to:** 025-FR-012, 025-FR-013, 025-FR-025, 025-FR-033, 025-FR-034, 025-FR-046

---

## 025-UC-006: Clear the project's browsing data

**Actor:** Reviewer

**Priority:** Low

**Description:** The reviewer wants to test a first visit with no cookies.

**Preconditions:**
- The project profile holds cookies for a site.

**Main flow:**
1. The reviewer runs **Clear browsing data** (025-FR-023).
2. The reviewer leaves only **Cookies and other site data** ticked and selects **Clear**.
3. Open browser tabs reload; the site shows its signed-out state.

**Postconditions:**
- Cookies and the address history of this project are gone; other projects' profiles and this project's other data are unchanged (025-FR-023, 025-FR-015).

**Alternative flows:**
- A1: The reviewer selects **Cancel**; nothing changes.

**Error flows:**
- E1: A profile file is locked and clearing fails; an error toast names the reason, and data whose checkbox was not ticked stays untouched (025-FR-023).

**Traces to:** 025-FR-015, 025-FR-023
