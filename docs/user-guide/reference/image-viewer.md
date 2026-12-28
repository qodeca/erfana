<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# View an image

The image viewer opens project images in a tab, reports file details, and offers zoom, fit, full screen and export.

**On this page**

- [Supported formats and information](#supported-formats-and-information)
- [Zoom, pan and full screen](#zoom-pan-and-full-screen)
- [Export](#export)
- [File changes](#file-changes)

## Supported formats and information

**What it does:** Opens PNG, JPEG, GIF, WebP, SVG, BMP and ICO. The toolbar shows dimensions, file size, format and last-updated information. **How to reach it:** Select a supported image in the tree, or select a linked image path in the terminal.

An SVG is a picture written as text. Its toolbar ends with **Open as source**, which opens that text in the [source code tab](editor.md#source-code-tab). The button is not there in full screen.

## Zoom, pan and full screen

**What they do:** Use toolbar zoom and fit controls, the wheel to zoom around the pointer, drag to pan, or double-select to toggle fit and 100%. <kbd>+</kbd> or <kbd>=</kbd> zooms in, <kbd>-</kbd> out, <kbd>0</kbd> resets to 100%, <kbd>F</kbd> fits, arrows pan, and <kbd>Esc</kbd> exits full screen. **How to reach them:** Focus the image tab. **Limits:** <kbd>F</kbd> is Fit, not full screen; <kbd>Home</kbd> does not reset.

## Export

**What it does:** Save the image with **Export as PNG** or **Export as PDF**, or copy it with **Copy to clipboard**. **How to reach it:** The image viewer toolbar; see [export images](../how-to/view-and-export-images.md).

## File changes

**What it does:** An open image refreshes when its file changes and shows **Reloaded from disk**. Deleting the file adds **(deleted)** to its tab and a banner with **Close tab**. **How to reach it:** The viewer watches open images. **Limits:** Erfana watches at most 100 files at a time; an image opened past that waits, but it still updates when you switch to it, and starts refreshing live when another tab closes. A file on a network drive or in WSL shows a notice that live refresh is limited and is checked when you switch to its tab or window. An image over 50 MB shows a notice and keeps the last picture; **Reload** tries again. If Erfana stops following a file, a notice says "Auto-refresh stopped" and **Reload** starts again. See the [walkthrough](../how-to/view-and-export-images.md).
