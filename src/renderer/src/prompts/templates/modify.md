---
id: modify
area: markdown-preview
subArea: context-menu
name: Change
icon: pencil
targetPanel: terminal
autoExecute: true
requiresInput: true
inputLabel: How should this be modified?
inputPlaceholder: e.g., make more concise, add examples, use simpler language...
order: 3
mutatesDocument: true
markdownPreviewCapture: true
---
<context>
The user picked a block in Erfana's Markdown preview of a file in this project.
{{#if fileRef}}Source lines: {{fileRef}}
{{/if}}</context>

<where_to_look>
{{markdownPreviewCapture}}
</where_to_look>

<task>
Replace the source lines in <where_to_look> in place with a modified version that applies: {{userInput}}
</task>

<instructions>
- Maintain the same format and style unless modification specifically requests otherwise
- When <where_to_look> names Selected text, focus the change on those words and keep the rest of the lines as they are, unless the change needs more
- Read the surrounding lines of the file only if the block is unclear
</instructions>

<constraints>
- Keep the modified text roughly 200-300 words unless the change requires otherwise
- Preserve original meaning unless change is requested
</constraints>
