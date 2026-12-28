<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Understand how Erfana works with your agent

Erfana is a Markdown workspace with an integrated terminal. It runs the shell and CLI agent you choose; the agent supplies its own model, account and edit decisions. Erfana does not include an AI assistant.

## Start your own agent

Open a project, open **Terminal** (<kbd>⌘J</kbd> / <kbd>Ctrl+J</kbd>), and type your installed agent's command. The terminal starts in the project folder. If you close the terminal, reopen it from the right activity bar when you need it. The [terminal controls](reference/terminal.md) let you select **Restart terminal** or **Maximize terminal**.

## Send selected text

Select text in the [source code tab](reference/editor.md#source-code-tab) and right-click, or select an element in Select mode in a preview or the built-in browser and select its **…** button. Then choose a [prompt template](reference/prompt-templates.md). **Explain** sends at once; the other templates first ask for your input. Erfana then pastes the prompt into the terminal and presses Enter for you, from every tab. It stops only when the terminal shows a bare shell with nothing running, where the prompt would run as commands. **Explain** and **Ask** request information; **Change** and **Visualize** can lead to file edits; **Prompt** sends whatever instruction you type. The file and lines go on lines Erfana checked; the text you selected, which may come from a file or page you did not write, goes in a block marked as untrusted data ([what the agent receives](reference/prompt-templates.md#what-the-agent-receives)). The agent may still make other changes according to its own permissions, so review its output and your files.

## Read Claude Code status

While Claude Code runs, its [context meter](reference/claude-code-status-bar.md) can show model and context use. It reads Claude Code's transcripts and settings file, and never writes to them. Other CLI agents run in the same terminal without that meter.
