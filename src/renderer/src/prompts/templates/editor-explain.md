---
id: editor-explain
area: code-editor
subArea: context-menu
name: Explain
icon: lightbulb
targetPanel: terminal
autoExecute: true
order: 1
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
Explain and expand on the selected text in <input> in 2-3 focused paragraphs. Do NOT edit or modify the source file.
</task>

<instructions>
- Explain what the code does and why it works that way
- Cover relevant aspects: purpose, logic flow, design patterns, edge cases, or potential improvements
- Adapt explanation style to the content type (code, comments, configuration)
- Reference surrounding context only if the selection is unclear
</instructions>

<constraints>
- 200-300 words maximum
- Clear and concise language
- No preamble or meta-commentary
- Do NOT edit, modify, or rewrite the source file – respond in the terminal only
</constraints>

<output_format>
Respond in the terminal only. Direct explanation text. No headings or formatting unless content requires it.
</output_format>
