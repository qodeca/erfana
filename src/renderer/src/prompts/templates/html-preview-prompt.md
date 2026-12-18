---
id: html-preview-prompt
area: html-preview
name: Prompt
icon: square-terminal
targetPanel: terminal
autoExecute: true
requiresInput: true
inputLabel: Enter your prompt
order: 4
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
{{userInput}}
</task>

<instructions>
- The task above is about the element the user picked in the HTML preview
- Start from the file and the line Erfana names above the ERFANA-UNTRUSTED block in <where_to_look>: open the file there to see the element in its source
- The element, its DOM path and its outer HTML locate it in the rendered page, which scripts may have changed; when <where_to_look> names Selected text, the user means those words
</instructions>
