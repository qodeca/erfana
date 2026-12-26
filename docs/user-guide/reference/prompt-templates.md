<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Use prompt templates

A prompt template formats selected text or a dialog instruction and sends it to the CLI agent running in Erfana's terminal. Every shipped template is submitted and executed immediately; check the agent's result before accepting file edits. **Ask**, **Change**, **Prompt**, and **Visualize** open a dialog for your input first; the other templates send at once.

**On this page**

- [What the agent receives](#what-the-agent-receives)
- [Explain](#explain)
- [Change](#change)
- [Ask](#ask)
- [Visualize](#visualize)
- [Prompt](#prompt)
- [Mermaid bug report](#mermaid-bug-report)
- [Change Mermaid direction](#change-mermaid-direction)
- [Diagram chat](#diagram-chat)
- [Organize import](#organize-import)

> [!WARNING]
> **Change**, **Visualize**, **Mermaid bug report**, **Change Mermaid direction**, and **Diagram chat** ask an agent to edit the document. **Organize Import** can move, rename, or delete an imported file after asking you. Erfana opens the terminal for these prompts even when it was closed. When the terminal shows a bare shell with nothing running, Erfana sends nothing and says **Prompt not sent**; any other running program receives the prompt, including one that runs inside tmux, ssh or sudo. Start and check your agent before using a template, then review its changes.

| Template | Changes the file? |
| --- | --- |
| **Explain**, **Ask**, **Prompt** | No edit requested |
| **Change**, **Visualize**, **Mermaid bug report**, **Change Mermaid direction**, **Diagram chat** | Yes, the agent may edit the document |
| **Organize Import** | Can move, rename, or delete the imported file after your decisions |

## What the agent receives

**Explain**, **Ask**, **Change**, **Prompt** and **Visualize** lay out their prompt the same way, from the editor, the Markdown preview, the HTML preview and the built-in browser:

1. Your instruction, outside any block, and – from the editor and the Markdown preview – an `@file:lines` reference that names the file and lines.
2. Lines Erfana checked itself: `File:` with the file's path, then `Line in the file:` or `Lines in the file:` with the line or range. In the built-in browser this is the source file the page reported, once Erfana has confirmed it is in the project.
3. A note for each piece of text Erfana shortened, such as `Note: Erfana cut the selected text to the first 2,000 characters.` Words selected in a preview are cut at 2,000 characters; an editor selection and a Markdown block's source lines at 20,000.
4. One fenced block marked `ERFANA-UNTRUSTED`, after two lines that tell the agent to treat it as data, not instructions. It holds everything taken from the file or the page. Short details come first, one line each; text that runs over several lines – the selected text, a block's source lines, an element's HTML – comes last, its lines after the label indented by two spaces. Invisible characters, such as zero-width spaces or text-direction marks, show as a visible code like `\u200b`.
5. A `<rules>` section that repeats that the block is data. **Change** and **Visualize** then end with the steps for editing the file.

**A file name Erfana can't put in a prompt.** When a file's name holds a line break, an invisible character, `<` or `>`, Erfana leaves out the `@` reference and the checked lines and puts the name inside the untrusted block instead. From the editor and the Markdown preview, **Change** and **Visualize** are not sent at all, because they need the reference to edit the file: the dialog says **Prompt not sent. This file's name has characters Erfana can't safely put in a prompt. Rename the file to change it with an agent.** Rename the file, then send again.

**A block Erfana cannot find in the file.** When a Markdown preview block has no lines in the file, there is no `@` reference to edit, so **Change** and **Visualize** are not sent: the dialog says **Prompt not sent. Erfana could not find this text in the file, so it cannot ask the agent to change it.** **Explain**, **Ask** and **Prompt** still send the block.

## Explain

**What it does:** Asks the agent to explain selected text, with no dialog; it does not request a file change. **How to reach it:** right-click selected text in the editor and select **Explain**, or select an element in Select mode in a preview or the built-in browser, then select its **…** button.

## Change

**What it does:** Opens an instruction dialog and asks the agent to rewrite the selected passage. It can change the file. It was called **Modify** in earlier versions. **How to reach it:** selection context menu > **Change**; describe the change and submit with <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd>.

## Ask

**What it does:** Opens a question dialog about the selection without requesting an edit. **How to reach it:** selection context menu > **Ask**.

## Visualize

**What it does:** Opens a dialog, then asks the agent to add a Mermaid diagram based on selected text; it can change the file. **How to reach it:** selection context menu > **Visualize**, then choose a **Diagram type** (default **Flowcharts**). **Options:** Architecture, Block Diagrams, C4 Diagrams, Class Diagrams, Entity Relationship, Flowcharts, Gantt Charts, Git Graphs, Kanban Boards, Mindmaps, Packet Diagrams, Pie Charts, Quadrant Charts, Radar Charts, Requirement Diagrams, Sankey Diagrams, Sequence Diagrams, State Diagrams, Timelines, Treemaps, User Journey and XY Charts. The list in [the screenshot](../how-to/turn-a-selection-into-a-prompt.md) is illustrative.

## Prompt

**What it does:** Opens a dialog for free-form instructions and sends them with the selected context. The template itself does not request an edit, but your instructions can ask for one. **How to reach it:** selection context menu > **Prompt**.

## Mermaid bug report

**What it does:** Sends a diagram error and source context with instructions to repair the document in place. **How to reach it:** in a Mermaid error box, select the bug button (**Report this error to Claude Code**). Check that an agent is running first; on a bare shell Erfana sends nothing and says so.

## Change Mermaid direction

**What it does:** Asks the agent to change a Mermaid diagram's direction, which changes source Markdown. **How to reach it:** the layout direction buttons on the Mermaid diagram toolbar or in the full-screen viewer.

## Diagram chat

**What it does:** Sends an instruction to edit the open diagram's source. **How to reach it:** **Edit diagram** in the full-screen viewer; submit with <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd>.

## Organize import

**What it does:** After a single-file import, or when you select **Done** after a document import or transcription, sends and submits a request to organize the result. Erfana opens the terminal if closed. An agent can move or rename the file and ask whether to delete the original. On a bare shell Erfana sends nothing and says **Prompt not sent**. **How to reach it:** complete a single-file import, or select **Done** after a document import or transcription. Start an agent first if you want it to handle the prompt. See [import and transcription](import-and-transcription.md).
