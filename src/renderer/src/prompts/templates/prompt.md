---
area: markdown-preview
subArea: context-menu
name: Prompt
icon: square-terminal
targetPanel: terminal
autoExecute: true
requiresInput: true
inputLabel: Enter your prompt
inputPlaceholder: e.g., summarize in bullet points, translate to Spanish, explain like I'm 5...
order: 4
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
{{userInput}}
</task>

<instructions>
- The task above is about the content in <where_to_look>; when it names Selected text, the user means those words
</instructions>

<constraints>
- Respond directly without preamble
- Keep response focused and actionable
</constraints>
