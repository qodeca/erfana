// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The context box under a prompt or comment dialog's title (#530 slice 6,
 * QG F11; design frames #dialog-ask, #dialog-change, #dialog-new-comment;
 * Routine choice "Context box"): a picture of what was selected, beside its
 * name, its place and – for a prompt – the terminal Send goes to, so the user
 * sees what they are asking about without looking away.
 *
 * - The picture is decorative: an `<img alt="">` (the browser's crop, the HTML
 *   preview's thumbnail) or an `aria-hidden` node (the Markdown preview's
 *   block clone), fitted into a 168 × 96 frame. The name, place and target are
 *   real text beside it. No picture (the editor): the text alone.
 * - A comment thread adds its count under the place ("2 comments").
 * - With a bare shell or no terminal, the target line is the pre-send warning
 *   (`sendWords.preWarning`), with the warning glyph – never colour alone. A
 *   wrapper in front warns the same way (`sendWords.sendsToWrapper`).
 *
 * Its own component with no dialog state: everything comes in as props.
 */
import type { ReactNode } from 'react'
import { renderIcon } from '../../utils/iconRegistry'
import './ContextBox.css'

/** Where the selection sits in a picture, as fractions (0–1) of it: the violet outline is drawn there. */
export interface PictureOutline {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/**
 * The picture: an image URL (`data:image/png`) – with the selection's outline
 * when the image does not already show it – or a node drawn in its place.
 */
export type ContextPicture =
  | { readonly kind: 'image'; readonly src: string; readonly outline?: PictureOutline }
  | { readonly kind: 'node'; readonly node: ReactNode }

/** The target line: where a prompt goes, or why it would not go. */
export interface ContextTarget {
  readonly text: string
  /** A bare shell, a wrapper or no terminal: the line warns. */
  readonly warn: boolean
}

/** Props for {@link ContextBox}. */
export interface ContextBoxProps {
  readonly picture?: ContextPicture | null
  /** What was selected: "article.card", "Paragraph", the selected words. */
  readonly name: string
  /** Where it is: "344 × 193 · styled.html", "README.md, line 14". */
  readonly place?: string
  /** One more fact under the place: a thread's "2 comments" (#530 #dialog-thread). */
  readonly detail?: string
  readonly target?: ContextTarget | null
  readonly testId?: string
}

/**
 * Renders the box.
 *
 * @param props - {@link ContextBoxProps}
 * @returns The picture and the lines beside it
 */
export function ContextBox({ picture = null, name, place, detail, target = null, testId }: ContextBoxProps): JSX.Element {
  return (
    <div className={`erf-context-box${picture === null ? ' erf-context-box--text' : ''}`} data-testid={testId}>
      {picture !== null && (
        <div className="erf-context-box__picture" aria-hidden="true">
          {picture.kind === 'image' ? <PictureImage src={picture.src} outline={picture.outline} /> : picture.node}
        </div>
      )}
      <div className="erf-context-box__meta">
        <span className="erf-context-box__name" dir="auto">
          {name}
        </span>
        {place !== undefined && place !== '' && (
          <span className="erf-context-box__line" dir="auto">
            {place}
          </span>
        )}
        {detail !== undefined && detail !== '' && <span className="erf-context-box__line">{detail}</span>}
        {target !== null && (
          <span className={`erf-context-box__line${target.warn ? ' erf-context-box__line--warn' : ''}`}>
            {target.warn && renderIcon('alert-triangle', { 'aria-hidden': true })}
            <span>{target.text}</span>
          </span>
        )}
      </div>
    </div>
  )
}

/** An image fitted into the frame, with the outline over it at the selection. */
function PictureImage({ src, outline }: { readonly src: string; readonly outline?: PictureOutline }): JSX.Element {
  return (
    <span className="erf-context-box__frame">
      <img className="erf-context-box__image" src={src} alt="" draggable={false} />
      {outline !== undefined && (
        <span
          className="erf-context-box__outline"
          style={{
            left: `${outline.x * 100}%`,
            top: `${outline.y * 100}%`,
            width: `${outline.width * 100}%`,
            height: `${outline.height * 100}%`
          }}
        />
      )}
    </span>
  )
}
