<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
-->

# Missions

A case has fixed steps. A mission has only a person and a goal, and you choose the next step from what you see. It finds the faults that nobody wrote a case for. All [stop rules](./README.md#stop-rules) and the limits of a [free session](./system-and-risks.md#free-sessions) hold.

Do a mission for one part of Erfana at a time, such as the terminal. **Each line is one check:** try it in this part, and write what you tried, where, and what you saw. Name a line that this part cannot have as not tried, with the reason. Do not repeat a written case; `npm run manual -- cases TERM` lists them.

**Contents:** [Somebody in a hurry](#somebody-in-a-hurry) · [Somebody who uses only the keyboard, or large text](#somebody-who-uses-only-the-keyboard-or-large-text) · [Somebody curious](#somebody-curious) · [A strict reader](#a-strict-reader) · [Somebody who presses everything](#somebody-who-presses-everything) · [Somebody with an agent that never rests](#somebody-with-an-agent-that-never-rests) · [Screens and states](#screens-and-states)

## Somebody in a hurry

- Click two times fast on each button that saves, sends, exports, imports or deletes.
- Press <kbd>Esc</kbd>, or close the tab, in the middle of a dialog, an import, an export and a page that loads.
- Switch the tab, the project or the window before the last action has ended.
- Do things in the wrong order, such as an answer to a dialog about a file that is deleted by now.
- Undo and redo across a rename, a reload from the disk and a project switch.

## Somebody who uses only the keyboard, or large text

- Reach each control of the part with the keyboard. Is the focus visible at each step, and does it come back after a dialog closes?
- Close each dialog and menu with <kbd>Esc</kbd>. Does anything else close too?
- Zoom the window in two steps and make it as narrow as it goes. Is a button or a text cut, or out of reach?
- Read the names of the controls with `npm run manual -- do list all`. A button without a name is silent for a screen reader.

## Somebody curious

Only with test data, harmless effects and addresses on this computer. A fault here is about safety: mark it so, and it stands first in what you tell the owner.

- Look for private text in the log, in `.erfana`, in an export, in a prompt and in the name of a file.
- Look at what stays after **Clear**, a project switch and a restart: pages, sign-ins, pictures, drafts.
- Write a page, a file name, a link and a comment that try to run, open or send something without a question.

## A strict reader

- Read each text of the part letter by letter: labels, tooltips, messages, empty states, errors. Is it true at this moment? Does it say what to do next?
- Do two places use two words for one thing? The [design system](../../design-system/README.md) and the [user guide](../../user-guide/README.md) decide.
- For each count, name, date and state that shows: do each action that must change it, one at a time. Read all places that show it, without a refresh.
- Give each field very long text, only spaces, emoji, Polish letters, an apostrophe, and pasted text with line breaks.

## Somebody who presses everything

- Write a list of each button, link, menu item and key of the part, in each state. Press those that no case pressed, and name each one that stayed unpressed.
- Use the right mouse button, the middle one and a double click where only one click is expected.
- In each state ask: is a button missing that a user needs now? Is one there that does nothing?

## Somebody with an agent that never rests

- Let a loop in the terminal change, add, rename and delete files while you read, type, search, comment and export the same files.
- Let the terminal print thousands of lines while you work in the other parts. Does typing stay fast?
- Send a prompt while the agent writes, and after it ended.

## Screens and states

For the look: open each screen in each state that it can have, and compare it with its card in the [design system](../../design-system/index.html). Write the expected look before you open the screen.

| Part | Screens | States |
|---|---|---|
| Home | Welcome, **Recent Projects** | No project; six projects; a project whose folder is gone |
| Project panel | Tree, filter, Git bar, dialogs for names | Empty folder; changed, new and deleted files; an item that is cut; a very long name; 10,000 files |
| Editor | Toolbar, text, find bar, statistics, notices | Empty; unsaved; changed on the disk; deleted; a file that cannot be shown; **Wrap lines** on and off |
| Markdown preview | Page, find bar, Select mode, comments, diagrams | Empty; a broken diagram; a picture that is missing; no comments; open, changed and resolved comments |
| HTML preview | Page, toolbar, issues, comments | Works; a refused host; a page that hangs; turned off in the settings |
| Browser tab | Start page, toolbar, find bar, questions of a page | Loads; no connection; a certificate that is wrong; a page that asked; a pop-up |
| Terminal | Panel, its buttons, agent status | Empty prompt; busy; ended; the shell is missing |
| Images | Viewer, full screen | Very small, very large, broken, changed on the disk |
| Import and export | Dialogs, progress, messages | Waits; done; refused; stopped |
| Settings | Each section | First values; changed; a wrong value; of this project only |
| Messages | Toasts and dialogs | One; several; a long text |

Three sizes of the window: 1400 × 900, as narrow as it goes, and the full screen.
