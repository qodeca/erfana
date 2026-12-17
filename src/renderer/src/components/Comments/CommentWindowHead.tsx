// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Comments – the comment dialog's head (#530 slice 7; design frames
 * #dialog-new-comment, #dialog-thread; § Dialogs):
 *
 * - the Dialog card's header: the action's menu icon in grey, the title – the
 *   action only, "Add comment" or "Comment thread", the same in every tab –
 *   then, in a thread, the stepper (‹ 3 of 12 ›, C-13), and the close button;
 * - under it the context box (`ContextBox`): a picture of the target when the
 *   preview has one, its name ("Paragraph", 'H2 heading “Next steps”'), its
 *   place ("README.md, line 14") and, for a thread, how many comments it holds;
 * - the note the HTML Preview adds (a frame's file, a script-built element).
 *
 * The name and place come from the page: they are drawn with their bidi and
 * invisible characters as visible tokens (S-L-B, M9) – `visibleString`.
 *
 * @module components/Comments/CommentWindowHead
 */
import type { ReactNode, RefObject } from 'react'
import { renderIcon } from '../../utils/iconRegistry'
import { ContextBox, type ContextPicture } from '../Dialog/ContextBox'
import { ADD_COMMENT_ICON, ADD_COMMENT_TITLE, COMMENT_THREAD_ICON, COMMENT_THREAD_TITLE, commentCount } from '../Dialog/dialogWords'
import { CONTEXT_BOX_TEST_ID } from '../Dialog/dialogTestIds'
import { COPY, IDENTITY_COPY } from './commentCopy'
import { visibleString } from './commentFormat'
import type { Heading } from './commentWindowHeading'
import { VisibleText } from './CommentParts'
import { TEST_IDS } from '../../constants/testids'

/** Props for {@link CommentWindowHead}. */
export interface CommentWindowHeadProps {
  /** What the window opened for: a new comment or a thread. */
  readonly kind: 'new' | 'threads'
  readonly identityStep: boolean
  readonly titleId: string
  readonly titleRef: RefObject<HTMLHeadingElement>
  readonly heading: Heading
  readonly picture: ContextPicture | null
  /** A thread's comment count; `null` for a new comment. */
  readonly count: number | null
  /** The stepper, in a thread (C-13). */
  readonly stepper?: ReactNode
  readonly onClose: () => void
}

/**
 * The head: header row, context box and note.
 *
 * @param props - {@link CommentWindowHeadProps}
 * @returns The head of the dialog.
 */
export function CommentWindowHead({ kind, identityStep, titleId, titleRef, heading, picture, count, stepper, onClose }: CommentWindowHeadProps): React.JSX.Element {
  const title = identityStep ? IDENTITY_COPY.title : kind === 'new' ? ADD_COMMENT_TITLE : COMMENT_THREAD_TITLE
  return (
    <>
      <div className="dialog-header-with-icon erf-comment-window__head" data-target={heading.target}>
        <div className="dialog-icon">{renderIcon(kind === 'new' ? ADD_COMMENT_ICON : COMMENT_THREAD_ICON, { size: 20, strokeWidth: 2, 'aria-hidden': true })}</div>
        <h3 className="dialog-title erf-comment-window__title" id={titleId} tabIndex={-1} ref={titleRef} data-testid={TEST_IDS.COMMENT_WINDOW_TITLE}>
          {title}
        </h3>
        {!identityStep && stepper}
        <button type="button" className="erf-comment-icon-btn" aria-label={COPY.close} onClick={onClose} data-testid={TEST_IDS.COMMENT_WINDOW_CLOSE}>
          {renderIcon('x', { size: 16, 'aria-hidden': true })}
        </button>
      </div>
      {!identityStep && (
        <ContextBox
          picture={picture}
          name={visibleString(heading.name)}
          place={heading.context === null ? undefined : visibleString(heading.context)}
          detail={count === null ? undefined : commentCount(count)}
          testId={CONTEXT_BOX_TEST_ID}
        />
      )}
      {!identityStep && heading.note !== null && (
        <p className="erf-comment-note">
          <VisibleText text={heading.note} />
        </p>
      )}
    </>
  )
}
