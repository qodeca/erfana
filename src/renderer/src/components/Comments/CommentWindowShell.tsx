// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Comments – the frame of the comment window: the one prompt and comment
 * dialog (#530 slice 7, § Dialogs; UAT 3, A8), in every tab – the Markdown
 * Preview, the HTML Preview and the conformance previews.
 *
 * Composes on `BaseDialog` at the prompt dialog's standard width
 * (`.dialog-prompt`): centred and modal over its scrim, on the dialog stack,
 * `aria-modal` with a real focus trap, Escape first (it backs out of the
 * newest inner step before it closes – `onDismiss`), and the `dialog`
 * occluder that freezes a native page to its still image while it is open
 * (HtmlPreviewPanel/CLAUDE.md "The comment window is an occluder"). Nothing is
 * anchored beside an element any more, so the terminal pane or the project
 * tree can never cut it off; the context box shows what the comment is about.
 *
 * Focus goes back where it was on close – the opener, else the opener's region
 * (BaseDialog) – and, when neither can take it, to `home`: the preview the
 * window was opened from, never `<body>` (the focus-return table, D-59). The
 * HTML Preview hands NATIVE focus back to its page itself
 * (`closeReturnsToPage`), so it passes no `home`.
 *
 * @module components/Comments/CommentWindowShell
 */
import { useEffect, useState, type ReactNode } from 'react'
import { BaseDialog } from '../Dialog/BaseDialog'
import { useLatestRef } from '../../hooks/useLatestRef'
import { readZIndexToken } from '../../utils/overlayStack'
import { TEST_IDS } from '../../constants/testids'

/** Props for {@link CommentWindowShell}. */
export interface CommentWindowShellProps {
  readonly titleId: string
  readonly describedBy?: string
  readonly initialFocusRef?: React.RefObject<HTMLElement | null>
  /** Changes when `initialFocusRef` may have a better target: focus still on the old one follows (a list that arrived). */
  readonly focusKey?: string
  /** Esc and an outside click: back out of the newest inner step, else close. */
  readonly onDismiss: () => void
  readonly windowRef: React.RefObject<HTMLDivElement>
  /** Where focus goes on close when neither the opener nor its region can take it: the preview. */
  readonly home?: () => HTMLElement | null
  readonly onKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void
  readonly view: string
  readonly children: ReactNode
}

/**
 * After a real close, focus that fell to `<body>` goes `home`. Checked one
 * task later, so BaseDialog's own return – to the opener or its region – and
 * an action that moved focus on by itself ("Go to tab") both win.
 */
function useFocusHome(home: (() => HTMLElement | null) | undefined): void {
  const homeRef = useLatestRef(home)
  useEffect(
    () => () => {
      setTimeout(() => {
        const active = document.activeElement
        if (active !== null && active !== document.body) return
        homeRef.current?.()?.focus()
      }, 0)
    },
    [homeRef]
  )
}

/**
 * The window's frame.
 *
 * @param props - {@link CommentWindowShellProps}
 * @returns The dialog.
 */
export function CommentWindowShell(props: CommentWindowShellProps): React.JSX.Element {
  const { titleId, describedBy, initialFocusRef, focusKey, onDismiss, windowRef, view, children } = props
  // The dialog rung, read from the stylesheet: the Layering card forbids mirroring a z-index token into TypeScript.
  const [zIndex] = useState(() => readZIndexToken('--z-dialog'))
  useFocusHome(props.home)
  return (
    <BaseDialog
      isOpen
      onClose={onDismiss}
      zIndex={zIndex}
      className="dialog-prompt erf-comment-shell"
      ariaLabelledBy={titleId}
      ariaDescribedBy={describedBy}
      initialFocusRef={initialFocusRef}
      initialFocusKey={focusKey}
    >
      <div ref={windowRef} className="erf-comment-window" data-testid={TEST_IDS.COMMENT_WINDOW} data-view={view} onKeyDown={props.onKeyDown}>
        {children}
      </div>
    </BaseDialog>
  )
}
