---
id: editor-ask
area: code-editor
subArea: context-menu
name: Ask
icon: message-circle-question-mark
targetPanel: terminal
autoExecute: true
requiresInput: true
inputLabel: What would you like to know?
inputPlaceholder: e.g., What does this function do? Why is this pattern used? How can I test this?
order: 2
enabled: true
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
Think about the question, then answer: {{userInput}}
</task>

<instructions>
- Answer in relation to the code or content above
- Reference surrounding context if helpful for answering
- Provide clear, focused response with code examples if appropriate
</instructions>

<constraints>
- 200-300 words maximum
- Direct answer without preamble
- No meta-commentary
</constraints>

<output_format>
Direct answer to the question.
</output_format>
