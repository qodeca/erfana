<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Manual test scenarios

Scenarios and test cases for testing the whole app by hand, on a real screen, with the mouse and the keyboard. No list of cases is ever complete, so it ends with [free sessions](./system-and-risks.md#free-sessions) that look for what the cases miss. An agent with a computer-use tool (it sees screenshots, moves the mouse and types) can run them; so can a person.

These tests find what unit and end-to-end tests miss: a menu under a page, a wrong size, a message that confuses. They do not replace the automated tests. The older [test scenarios](../test-scenarios.md) are for the Circuit Electron MCP.

## Chapters

| Chapter | Features ([inventory](../../user-guide/feature-inventory.md)) |
|---|---|
| [App, windows and projects](./app-and-projects.md) | APP, MENU, DLG, the window-wide keys |
| [Project tree](./project-tree.md) | TREE |
| [Editor](./editor.md) | ED |
| [Markdown preview and Mermaid](./markdown-preview.md) | PV, MM |
| [HTML preview](./html-preview.md) | HP |
| [Browser tab](./browser-tab.md) | BRW |
| [Terminal, agent status and prompts](./terminal.md) | TERM, CC, PT |
| [Images, import, transcription and export](./images-import-export.md) | IMG, IMP, TR, EX |
| [Settings](./settings.md) | SET |
| [Same look and behaviour](./consistency.md) | compares all parts |
| [The system, and what can go wrong](./system-and-risks.md) | install, crash, full disk, sleep, displays, languages, stopped jobs, long work |

Every feature ID of the inventory is in at least one scenario, except the two that were removed (`TERM-13` and `SET-14`). When a feature is added, add its row to the inventory and its case here in the same pull request.

## How a case is written

- A **scenario** is one job a user does. It has an ID such as `TREE-S3`, a start state and the feature IDs it covers.
- A **case** is one row in the scenario's table: `TREE-S3.2`. It has the steps and the result you must see. IDs are never reused.
- **P** is the priority. **1**: people lose work, are blocked or are less safe when it fails. **2**: a main feature. **3**: detail and look.
- **Tool** says who can run it. **Agent**: a computer-use agent. **Person**: a step that the tool cannot or must not do (a password, a real camera, a system permission). **Win** and **Mac**: only on that system.

## Before you start

On a new machine do [Set up the machine](./machine-setup.md) first: programs, accounts, permissions, test folders and servers, with a check at the end. Then, before each round:

1. Start the app under test. For a development build: `npm run dev`. Do not test in the installed Erfana that you work in.
2. Put the test data in its first state: run `git status` in the test project, and undo what an older round changed. Each chapter ends with a **Test data** section that names its files.
3. Start the server that the chapter names. Each server answers only on this computer.
4. Never use a real project. Some cases delete, move and overwrite files.
5. Write down the commit, the system, the window size and the settings that are not the default.

## Rules for a computer-use agent

- Give the app the front before each group of steps. Another window can take it; then the clicks go to the wrong app.
- Take a screenshot after each step that changes the screen. Compare it with the expected result, not with what you think the code does.
- Move the pointer away before you judge a hover or a tooltip.
- Check the disk, not only the screen: a saved comment, a moved file, an exported file.
- Test web links only with pages on this computer. Do not open pages of other people, do not sign in and do not type real passwords or keys.
- Some tools cannot send <kbd>Esc</kbd> to the app. Then close a menu with a click outside it, and mark the <kbd>Esc</kbd> case **not run**.
- Native dialogs (open, save, a system question) belong to the system. If the tool cannot use them, mark the case **Person**.
- A failure must be seen two times. Then write the exact steps, the expected and the seen result, and a screenshot.
- Put every setting back at the end, and delete the exported files.

## Write the results

Use **PASS**, **FAIL**, **PARTLY** or **NOT RUN** with the reason. Never write PASS for a case that you did not see.

```markdown
| Case | Result | What I saw |
|---|---|---|
| TREE-S3.2 | FAIL | The file moved, but the tree shows it in the old folder until Refresh |
```

Keep the results and the screenshots in `.local/`. Put the summary in the pull request comment that starts with `## QA` ([SDLC](../../../SDLC.md#the-qa-gate)). Each fault that nobody fixes at once becomes an issue.

## Which cases to run

| When | Cases |
|---|---|
| Every build that somebody else will use | [The smoke set](#the-smoke-set) |
| A change in one part | The smoke set, that chapter, and [Same look and behaviour](./consistency.md) |
| Before a release | All priority 1 and 2 cases, on macOS and on Windows, with the installed app for `SYS-S1`. Then two [free sessions](./system-and-risks.md#free-sessions) |
| A full round | All |

### The smoke set

These cases show in a short time if the main parts work. When one fails, stop and report it before you test more.

| Part | Cases |
|---|---|
| Projects and windows | `APP-S1.2`, `APP-S2.1`, `APP-S6.2` |
| Project tree | `TREE-S1.2`, `TREE-S3.6`, `TREE-S7.3` |
| Editor | `ED-S2.1`, `ED-S7.1`, `ED-S8.2` |
| Previews | `PV-S1.1`, `PV-S7.6`, `MM-S1.1`, `HP-S1.1`, `HP-S5.1`, `HP-S9.1` |
| Browser tab | `BRW-S1.4`, `BRW-S2.1`, `BRW-S8.2`, `BRW-S18.1` |
| Terminal and prompts | `TERM-S1.2`, `TERM-S4.1`, `TERM-S5.1`, `PT-S1.2`, `PT-S2.1` |
| Images, import, export | `IMG-S1.1`, `EX-S1.1`, `EX-S1.3`, `IMP-S1.7`, `TR-S2.1` |
| Settings | `SET-S1.1` |
