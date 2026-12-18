---
id: browser-explain
area: browser
name: Explain
icon: lightbulb
targetPanel: terminal
autoExecute: true
order: 1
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
Explain the element the user picked on this web page: what it is, what it does and how it fits into the page. Do NOT edit any file.
</task>

<instructions>
- Start from the source file Erfana names above the ERFANA-UNTRUSTED block in <where_to_look>, when it names one; otherwise from the page URL and the element inside the block. The context file has the full facts
- Open the screenshot to see the element in place (outlined in violet) and the crop to see it up close
- If a file in this project renders the element, name it
</instructions>

<constraints>
- 200-300 words maximum
- No preamble or meta-commentary
- Do NOT edit, create or delete files – respond in the terminal only
</constraints>
