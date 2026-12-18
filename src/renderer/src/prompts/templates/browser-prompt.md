---
id: browser-prompt
area: browser
name: Prompt
icon: square-terminal
targetPanel: terminal
autoExecute: true
requiresInput: true
inputLabel: Enter your prompt
order: 4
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

<task>
{{userInput}}
</task>

<instructions>
- The task above is about the element the user picked on this web page
- Start from the source file Erfana names above the ERFANA-UNTRUSTED block in <where_to_look>, when it names one; otherwise from the page URL and the element inside the block. The context file has the full facts
- Open the screenshot to see the element in place (outlined in violet) and the crop to see it up close
</instructions>
