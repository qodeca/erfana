---
id: editor-prompt
area: code-editor
subArea: context-menu
name: Prompt
icon: square-terminal
targetPanel: terminal
autoExecute: true
requiresInput: true
inputLabel: Enter your prompt
inputPlaceholder: e.g., summarize in bullet points, translate to Spanish, explain like I'm 5...
order: 4
editorCapture: true
---
<context>
The user selected text in a file open in Erfana's editor, in this project.
{{#if fileRef}}Selected lines: {{fileRef}}
{{/if}}</context>

<input>
{{editorCapture}}
</input>

<task>
{{userInput}}
</task>

<constraints>
- Respond directly without preamble
- Keep response focused and actionable
</constraints>
