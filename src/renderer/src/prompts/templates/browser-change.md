---
id: browser-change
area: browser
name: Change
icon: pencil
targetPanel: terminal
autoExecute: true
requiresInput: true
inputLabel: What should change – a fix, a style change or new text?
order: 3
enabled: true
mutatesDocument: false
browserCapture: true
---
<context>
The user picked an element on a web page in Erfana's built-in browser.
Screenshot of the visible page, with the picked element outlined in violet: {{screenshotRef}}
{{#if cropRef}}Close-up crop of the element: {{cropRef}}
{{/if}}Context file (element facts, styles, page logs): {{contextRef}}
</context>
{{#if browserWhere}}
<where_to_look>
{{browserWhere}}
</where_to_look>
{{/if}}

<change>
{{userInput}}
</change>

<task>
Locate the source in this project that renders the element the user picked on this web page, and edit it to make the change above.
</task>

<instructions>
- Start from the source file Erfana names above the ERFANA-UNTRUSTED block in <where_to_look>, when it names one; otherwise from the page URL and the element inside the block. The context file has the full facts
- When the context file names a resolved source file, start there; otherwise search the project for the component, markup or styles that produce the element
- Open the screenshot to see the element in place (outlined in violet) and the crop to see it up close
- Keep the change minimal and follow the project's existing conventions
- When done, say in one or two sentences which files you changed
</instructions>
