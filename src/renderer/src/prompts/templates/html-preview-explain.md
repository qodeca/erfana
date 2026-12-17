---
id: html-preview-explain
area: html-preview
name: Explain
icon: lightbulb
targetPanel: terminal
autoExecute: true
order: 1
enabled: true
mutatesDocument: false
htmlPreviewCapture: true
---
<context>
The user picked an element in Erfana's HTML preview of a file in this project.
</context>

<where_to_look>
{{htmlPreviewCapture}}
</where_to_look>

<task>
Explain the element the user picked in the HTML preview: what it is, what it does and how it fits into the page. Do NOT edit any file.
</task>

<instructions>
- Start from the file and the line Erfana names above the ERFANA-UNTRUSTED block in <where_to_look>: open the file there to see the element in its source
- The element, its DOM path and its outer HTML locate it in the rendered page, which scripts may have changed; when <where_to_look> names Selected text, the user means those words
</instructions>

<constraints>
- 200-300 words maximum
- No preamble or meta-commentary
- Do NOT edit, create or delete files – respond in the terminal only
</constraints>
