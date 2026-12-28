// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Keeps the UTF-8 byte order mark of a file the source editor saves.
 *
 * The editor drops the mark from the text it gives back (Monaco's `getValue()`),
 * so a save would remove it. Main puts it back when the file on the disk has one.
 */
import { BOM_CHAR } from '../../../shared/comments/encoding'
import { fileStamper, type FileStamper } from './fileStamp'

const UTF8_BOM = Buffer.from(BOM_CHAR, 'utf8')

/** Whether the file starts with a UTF-8 byte order mark; `false` for one that cannot be read. */
async function hasByteOrderMark(realPath: string, stamper: Pick<FileStamper, 'open'>): Promise<boolean> {
  try {
    const handle = await stamper.open(realPath)
    try {
      const start = Buffer.alloc(UTF8_BOM.length)
      const { bytesRead } = await handle.read(start, 0, start.length, 0)
      return bytesRead === start.length && start.equals(UTF8_BOM)
    } finally {
      await handle.close()
    }
  } catch {
    // Missing (a restore) or unreadable: the write that follows reports a real problem
    return false
  }
}

/**
 * The text to write: `content`, with the mark the file has now in front.
 *
 * @param realPath - The file's real path (confinement is the caller's job)
 * @param content - The editor's text; one that has the mark is returned as it is
 */
export async function keepByteOrderMark(
  realPath: string,
  content: string,
  stamper: Pick<FileStamper, 'open'> = fileStamper
): Promise<string> {
  if (content.startsWith(BOM_CHAR)) return content
  return (await hasByteOrderMark(realPath, stamper)) ? BOM_CHAR + content : content
}
