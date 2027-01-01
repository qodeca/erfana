<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
-->

# Test the screen with ui-driver

`ui-driver` is the MCP server for tests on a real screen (Cua Driver, in `.mcp.json`). An AI agent uses it to look at the Erfana window, click and type. This page is the way of working for the [ten short scenarios](./test-scenarios.md) and the [manual test cases](./manual/README.md). The [stop rules](./manual/README.md#stop-rules) hold for both.

The steps were tried on Windows 11 with Cua Driver 0.86.0. Nobody has tried them on macOS and Linux yet.

For a manual test use `npm run manual -- do` ([the hands](./manual/README.md#the-hands)): it calls the same driver, and it refuses a doubtful name and the window of another program. This page is for the direct calls.

## The loop

1. **Find** the window: `list_windows({ pid })`, with the process number of the Erfana that you started. Another Erfana can run on the same computer, so never search by name only.
2. **Size** it: `set_window_frame` to 1400 × 900.
3. **Look**: `get_window_state` gives a picture and a list of the controls with their role and name. Use `query` to read only a part.
4. **Act**: `run_steps`, with a control by role and name, and `expect` for the result that you wait for.
5. **Check** three things: the list of controls, a new picture, and the file on the disk when the step saves something.

Give each call the same `session` name. A picture of one session is not valid in another.

```json
{
  "session": "test", "pid": 4242, "window_id": 1234, "delay_ms": 600,
  "steps": [
    { "tool": "click", "args": { "role": "TreeItem", "name": "edit.md" },
      "expect": [{ "role": "Button", "name": "Open as source" }] },
    { "tool": "click", "args": { "role": "Button", "name": "Open as source" },
      "expect": [{ "role": "Button", "name": "Bold" }] }
  ],
  "observe": { "include_screenshot": true, "max_image_dimension": 0 }
}
```

## What to know about Erfana

| Job | How |
|---|---|
| Click a button, a file, a tab or a menu item | By role and name. This works in the background |
| Type text, press a key, click a point | `delivery_mode: "foreground"`. The background mode refuses it. The window comes to the front, so nobody else can use the mouse or the keyboard |
| Click in the text of the editor | By a point from the newest picture. The list of controls does not show the text. After a click by name, take a new picture before the next point |
| Open a right-click menu | `click` with `button: "right"` on the `TreeItem`. The items have the role `MenuItem` |
| Go to a source code tab | `click` on the `Text` with the name `– source code`. The preview tab and the source tab have the same file name |
| Wait for the save | `expect` the text `Unsaved changes`, then `wait_for` the same text with `gone: true` |
| Choose a folder in the system dialog | It is a second window of the same process. `set_value` on the `Edit` with the name `Folder:`, click **Open Project**, and look: the first click can only go into the folder |

## False results

- **"Sent, effect not verified" is not a pass.** It says only that the input went out. Look at the result.
- **A picture can be too early.** After a panel, a dialog or typed text, wait 1 second and take a new picture before you write **FAIL**.
- **A hidden panel stays in the list of controls.** Use the picture to see if a panel is open or closed.
- **Do not `expect` a bare number.** The check also reads the row numbers of the list, so `28` can match row 28. Read a number in the picture.
- **"Nothing happened" needs a second proof.** Show that the same kind of input works somewhere else.
- **A drag can miss.** On Windows, two drags of the terminal border did not move it. After two tries write **NOT RUN** (resize).

To run code inside the app, or to repeat a check on each change, write a Playwright test: [E2E testing](./e2e-testing.md).
