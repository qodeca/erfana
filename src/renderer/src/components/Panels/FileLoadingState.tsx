// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * What a file tab shows while its file is read: nothing at first, then one line
 * that names the file. Words only, no spinner: how long the wait is cannot be
 * estimated (docs/design-system/system/patterns/states, frame b).
 *
 * @module components/Panels/FileLoadingState
 */
import { useEffect, useState } from 'react'
import { getBasename } from '../../utils/fileUtils'
import { FILE_LOADING_COPY, FILE_LOADING_DELAY_MS } from './fileLoadingCopy'

/** Props for {@link FileLoadingState}. */
export interface FileLoadingStateProps {
  /** The file being read */
  filePath: string
  /** The wait is known to be long: the line shows at once and says why (default false) */
  isLong?: boolean
}

/**
 * The loading state of a file tab. Mount it when the read starts and unmount it
 * when the read ends: the delay counts from the mount.
 */
export function FileLoadingState({ filePath, isLong = false }: FileLoadingStateProps): JSX.Element {
  const [isSlow, setIsSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), FILE_LOADING_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])

  const words = isLong ? FILE_LOADING_COPY.longMessage : FILE_LOADING_COPY.message
  // The live region is there from the start: one that mounts with its text is not announced (WCAG 2.2 4.1.3)
  return (
    <div className="editor-empty" role="status">
      {(isSlow || isLong) && <p>{words(getBasename(filePath) || 'file')}</p>}
    </div>
  )
}
