---
area: markdown-preview
subArea: context-menu
name: Ask
icon: message-circle-question-mark
targetPanel: terminal
autoExecute: true
requiresInput: true
inputLabel: What would you like to know about this text?
inputPlaceholder: e.g., What does this mean? Why is this important? How does this relate to...?
order: 2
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
Think about the question, then answer: {{userInput}}
</task>

<instructions>
- Answer in relation to the content in <where_to_look>; when it names Selected text, the user means those words
- Use the section and the surrounding lines of the file if helpful for answering
- Provide clear, focused response
</instructions>

<constraints>
- 200-300 words maximum
- Direct answer without preamble
- No meta-commentary
</constraints>

<output_format>
Direct answer to the question.
</output_format>
