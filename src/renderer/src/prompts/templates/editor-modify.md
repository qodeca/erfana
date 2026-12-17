---
id: editor-modify
area: code-editor
subArea: context-menu
name: Change
icon: pencil
targetPanel: terminal
autoExecute: true
requiresInput: true
inputLabel: How should this be modified?
inputPlaceholder: e.g., refactor to use async/await, add error handling, simplify logic...
order: 3
enabled: true
mutatesDocument: true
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
Replace the selected text in <input> in place with a modified version that applies: {{userInput}}
</task>

<instructions>
- Maintain the same coding style and conventions unless modification specifically requests otherwise
- Preserve existing functionality unless change is explicitly requested
- Reference surrounding context only if the selection is unclear
</instructions>

<constraints>
- Keep changes minimal and focused on the requested modification
- Preserve original formatting and indentation style
</constraints>
