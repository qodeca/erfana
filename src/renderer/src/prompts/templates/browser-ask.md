---
id: browser-ask
area: browser
name: Ask
icon: message-circle-question-mark
targetPanel: terminal
autoExecute: true
requiresInput: true
inputLabel: What would you like to know about this element?
order: 2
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

<question>
{{userInput}}
</question>

<task>
Answer the user's question above about the element they picked on this web page. Do NOT edit any file.
</task>

<instructions>
- Start from the source file Erfana names above the ERFANA-UNTRUSTED block in <where_to_look>, when it names one; otherwise from the page URL and the element inside the block. The context file has the full facts
- Open the screenshot to see the element in place (outlined in violet) and the crop to see it up close
- Answer in relation to the picked element; look at the project's source when that helps
</instructions>

<constraints>
- Clear, focused answer without preamble
- Do NOT edit, create or delete files – respond in the terminal only
</constraints>
