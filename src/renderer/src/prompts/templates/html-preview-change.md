---
id: html-preview-change
area: html-preview
name: Change
icon: pencil
targetPanel: terminal
autoExecute: true
requiresInput: true
inputLabel: What should change – a fix, a style change or new text?
order: 3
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

<change>
{{userInput}}
</change>

<task>
Locate the source in this project that renders the element the user picked in the HTML preview, and edit it to make the change above.
</task>

<instructions>
- Start from the file and the line Erfana names above the ERFANA-UNTRUSTED block in <where_to_look>: open the file there to see the element in its source
- The element, its DOM path and its outer HTML locate it in the rendered page, which scripts may have changed; when <where_to_look> names Selected text, the user means those words
- If a script or another file produces the element, search the project for it
- Keep the change minimal and follow the project's existing conventions
- When done, say in one or two sentences which files you changed
</instructions>
