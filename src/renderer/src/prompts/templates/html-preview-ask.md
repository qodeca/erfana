---
id: html-preview-ask
area: html-preview
name: Ask
icon: message-circle-question-mark
targetPanel: terminal
autoExecute: true
requiresInput: true
inputLabel: What would you like to know about this element?
order: 2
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

<question>
{{userInput}}
</question>

<task>
Answer the user's question above about the element they picked in the HTML preview. Do NOT edit any file.
</task>

<instructions>
- Start from the file and the line Erfana names above the ERFANA-UNTRUSTED block in <where_to_look>: open the file there to see the element in its source
- The element, its DOM path and its outer HTML locate it in the rendered page, which scripts may have changed; when <where_to_look> names Selected text, the user means those words
- Answer in relation to the picked element; look at the project's source when that helps
</instructions>

<constraints>
- Clear, focused answer without preamble
- Do NOT edit, create or delete files – respond in the terminal only
</constraints>
