<!-- SPDX-License-Identifier: GPL-3.0-only -->
<!-- SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o. -->

# Engine-switch quality fixtures

**Owner:** Qodeca team.

The pages the engine-switch quality runs load in a browser tab – engine PLAN M1, task Q1 of [05-quality-a11y-ime.md](../../../docs/engine/plan/05-quality-a11y-ime.md). They are served by the browser fixture servers as the `quality` site (`quality.test`, [`../browser/README.md`](../browser/README.md)); the runs live in [`e2e/quality/`](../../quality/) and write results in the schema of [`scripts/quality/result-schema.mjs`](../../../scripts/quality/result-schema.mjs). No binary media and no third-party content: the video is generated in the page.

| Page | Used by | What it is |
|---|---|---|
| `ime-keys.html` | K0–K11, A12 | Text field, `<textarea>`, `contenteditable`, `<select>`, button, link, a text field at the right edge, a video – in that Tab order |
| `frames.html` | P1–P6 (frame analyzer, PLAN M3), S2 and S4 | Frame-counter strip, edge lines and an outline target, painted every animation frame (below) |
| `static.html?n=` | S1, S2 | A plain article; `n` only makes each tab's URL distinct |
| `heavy.html?seed=` | S2, S3 | News-like: 400 cards with vector thumbnails, a 20 000-row script model kept alive, a ticker that changes the DOM every second |
| `video.html` | S2 | One looping, decoded video |
| `quality-log.js` | every page | `window.__quality` – the event log and reads (below) |
| `generated-video.js` | `ime-keys.html`, `video.html` | Records 3 s of a canvas with `MediaRecorder` (WebM), then loops it in every `<video data-generated>`; `<html data-video-state>` is `recording`, `playing` or `failed:<reason>` |

## `window.__quality`

Logged in the capture phase, oldest first: `keydown`, `keyup` (with `key`, `code`, `isComposing`, `repeat`, modifiers, `isTrusted`), `beforeinput` and `input` (`data`, `inputType`, `isComposing`), `compositionstart/update/end` (`data`), `focusin`, `focusout`, `pointerdown` and `click` (client point, `isTrusted`).

| Call | Returns |
|---|---|
| `events()` / `take()` | the log; `take()` also empties it |
| `active()` | the focused element as `#id`, a tag name, or `null` |
| `hasFocus()` | `document.hasFocus()` |
| `value(id)` | the text of a field (`value`, or `textContent` for `contenteditable`) |
| `rect(id)` | the element's viewport rect in CSS px |
| `caretRect()` | the caret rect of the current selection (IME row K2) |
| `frames()` | (`frames.html` only) the frame number painted last |

`<html data-quality-ready="true">` marks a page whose log is installed; `heavy.html` also sets `data-heavy-ready` to its element count once built.

## Frames fixture

The frame analyzer (PLAN M3, not built yet) looks for these colours; they are defined once, as CSS custom properties at the top of `frames.html`.

| Marker | Where | Colour |
|---|---|---|
| Frame counter | top-left, 16 cells of 8 × 8 CSS px, least significant bit on the left; frame number modulo 65 536 | on `#ffffff`, off `#000000` |
| Edge lines | 1 CSS px along the right and the bottom edge of the page | `#ff00ff` |
| Outline target | 120 × 60 CSS px box at 40 % / 40 %, 1 CSS px ring | `#00ffff` |
| Moving box | 48 × 48 CSS px, CSS animation | `#c62828` |
