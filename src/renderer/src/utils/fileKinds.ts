// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * What a file is, by its name: which tab shows it, and whether its source can
 * be shown. The one place to add a file type that gets a preview of its own.
 */
import type { FilePanelKind } from '../../../shared/ipc/preview-types'
import { getBasename, isMarkdownFile } from './fileUtils'
import { isImageFile } from './imageUtils'

/** Files that hold no text, by extension. The read in main has the last word; this list only keeps the menus honest. */
const BINARY_EXTENSIONS: ReadonlySet<string> = new Set(
  (
    '7z a aac ai aiff apk app avi avif bin bmp bz2 class db dll dmg doc docx dylib eot exe flac gif gz heic ico icns ' +
    'iso jar jpeg jpg lib lz4 m4a m4v mkv mov mp3 mp4 mpeg mpg msi node numbers o odp ods odt ogg opus otf pages ' +
    'pdf pkg png ppt pptx psd pyc rar rtfd so sqlite sqlite3 tar tgz tif tiff ttc ttf war wasm wav webm webp wma wmv ' +
    'woff woff2 xls xlsx xz zip zst'
  ).split(' ')
)

function extensionOf(fileName: string): string {
  const name = getBasename(fileName)
  const dot = name.lastIndexOf('.')
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase()
}

/** An SVG: a picture that is written as text. */
export function isSvgFile(fileName: string): boolean {
  return extensionOf(fileName) === 'svg'
}

/** Whether the source code tab can show the file, as far as its name tells. */
export function isTextFile(fileName: string): boolean {
  return !BINARY_EXTENSIONS.has(extensionOf(fileName))
}

/**
 * The tab a file opens in on a plain click: its preview, or the source code tab
 * (`editor`) for a type without one. HTML answers `editor` here: whether a page
 * may run is asked in main (`resolvePanelKind`).
 */
export function defaultPanelKind(filePath: string): Exclude<FilePanelKind, 'preview'> {
  if (isImageFile(filePath)) return 'image'
  return isMarkdownFile(filePath) ? 'markdown' : 'editor'
}
