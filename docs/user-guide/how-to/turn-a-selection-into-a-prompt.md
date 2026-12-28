<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Turn a selection into a prompt

Select text in the editor, or an element in a preview's Select mode, then use its menu to send a prompt template to the terminal. **Change** and **Visualize** can change the document; **Explain**, **Ask**, and **Prompt** do not.

**Before you start:** open a project and start the agent that should receive the prompt.

## Send a prompt from the editor

1. In the [source code tab](../reference/editor.md#source-code-tab), select the text to discuss or change. From a preview of a text file, **Open as source** takes you there.
2. Right-click the selection.
3. Select **Explain**, **Ask**, **Change**, **Prompt**, or **Visualize**.
4. If a dialog opens, type your instruction and select **Send**, or press <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd>.

**Explain** sends its prompt straight away. The other four open a dialog in the middle of the window first. The dialog shows the selected words, the file and lines, and the terminal the prompt goes to. What you typed is kept for that action until you send it.

In the Markdown preview, the prompt actions are in Select mode: turn on **Select mode** (<kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd>), then select a block or drag across some words, and select the small **…** button that appears. Its **Select menu** holds **Add comment**, then the same five actions. In Select mode a right-click on what is selected opens the same menu; anywhere else it does nothing; outside it, a right-click in the preview offers only **Copy** and **Select all**. The [built-in browser](../reference/built-in-browser.md#select-mode-and-send) and the [HTML preview](../reference/html-preview.md#comments) use the same Select mode.

![Screenshot of the editor selection context menu.](../images/turn-a-selection/editor-menu.png)
![Screenshot of the preview selection context menu.](../images/turn-a-selection/preview-menu.png)
![Screenshot of the Change dialog with an instruction.](../images/turn-a-selection/modify-dialog.png)
![Screenshot of the Visualize dialog with its diagram-type list open.](../images/turn-a-selection/visualize-dialog.png)

In the **Visualize** dialog, choose one diagram from the **Diagram type** list. The **Your input** box is optional there.

![Screenshot of a prompt arriving in the terminal while the agent works.](../images/turn-a-selection/prompt-in-terminal.png)

## What happens next / If something goes wrong

Erfana pastes the prompt into the active terminal and presses Enter for you, from every tab. Read the prompt in the terminal before accepting an edit. The file and lines come first, on lines Erfana checked; the selected text follows inside a block marked `ERFANA-UNTRUSTED`, indented by two spaces, so the agent treats it as data, not instructions. Text over the limit is cut, with a note that says so – see [What the agent receives](../reference/prompt-templates.md#what-the-agent-receives).

If a file's name has a line break, an invisible character, `<` or `>`, **Change** and **Visualize** are not sent: the dialog says **Prompt not sent. This file's name has characters Erfana can't safely put in a prompt. Rename the file to change it with an agent.** Rename the file, then send again. **Explain**, **Ask** and **Prompt** still send, with the name inside the untrusted block.

If the terminal shows a bare shell – such as zsh or bash with nothing running – Erfana pastes nothing, because the shell would run the prompt as commands. A message in the bottom-left corner says **Prompt not sent**: start your agent, then send again. From an open dialog, the message shows inside the dialog instead, and your words stay. If the prompt reached the terminal but Enter did not, the message says **Prompt pasted, not sent**: press Enter in the terminal yourself.

Mermaid errors are covered in [troubleshooting](../reference/troubleshooting.md).

## Related

- [Prompt templates reference](../reference/prompt-templates.md)
- [Work with Mermaid diagrams](work-with-mermaid-diagrams.md)
