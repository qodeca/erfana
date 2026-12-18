---
area: markdown-preview
subArea: context-menu
name: Explain
icon: lightbulb
targetPanel: terminal
autoExecute: true
order: 1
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
Explain and expand on the content in <where_to_look> in 2-3 focused paragraphs. Do NOT edit or modify the source file.
</task>

<instructions>
- Cover relevant aspects: background, supporting details, examples, connections to related concepts, or practical implications
- Adapt explanation style to the content type
- When <where_to_look> names Selected text, focus on those words within the block
- Use the section to place the content in the document; read the surrounding lines of the file only if the block is unclear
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
