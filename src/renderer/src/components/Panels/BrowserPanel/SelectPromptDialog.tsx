// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser's prompt dialog (#509; spec 025, 025-FR-031, 025-FR-036,
 * 025-FR-050, 025-FR-053, 025-FR-061; plan D9, D31, D32): the shared
 * {@link PromptDialogBody} – the same words, field, inline empty error,
 * Cmd/Ctrl+Enter and busy rule as the previews' prompt dialog – hosted inside
 * the browser panel, over the page's still image, **non-modal**:
 *
 * - `role="dialog"` with no `aria-modal`, no focus trap, no portal or
 *   backdrop, no overlay-stack entry and no occluder. The terminal and the
 *   rest of Erfana stay reachable, so an Esc typed in the terminal never
 *   reaches it; Esc and Cancel act on the dialog's own `onKeyDown`
 *   (Dialog/CLAUDE.md: a dialog never claims a modality it does not
 *   enforce; this is the in-panel pattern the instruction dialog shipped).
 * - **Tab past either end goes to the tab's toolbar** (`onTabOut`, design
 *   UX-02): the dialog stays open, F6 brings focus back to it, and Esc in the
 *   toolbar returns to it. It is not a trap – the toolbar, the status bar and
 *   the rest of Erfana are a press away.
 * - It renders only while its tab is visible, and the typed text lives in the
 *   pick store, so a hidden tab holds no focus and the text is back with it.
 * - The message is the element's label, never page text (025-FR-036).
 * - The banner slot holds the pre-warning or the shell guard's answer
 *   (025-FR-061), and the page's reload or move since the pick (plan D32).
 * - After Explain, a guard opens it in its field-less form: the banner and
 *   the buttons only (plan D31). There is no "← Actions" (#509).
 */
import { useId } from 'react'
import { MessageSquare } from 'lucide-react'
import { PromptDialogBody } from '../../Dialog/PromptDialogBody'
import type { AfterNavigation, PickSummary } from '../../../stores/useBrowserPickStore'
import type { SendAction } from './browserSend'
import { NOTE_TEXT } from './pickRow.logic'
import { isGuardBanner, type TargetBanner, type TargetBannerAction } from '../../terminalTarget/targetWords'
import { selectMenuLabel } from './SelectMenu'
import { BROWSER_TEST_IDS } from './browserTestIds'
import '../../Dialog/Dialog.css'
import './SelectPromptDialog.css'

/** Each dialog's words (moved from the instruction dialog; `explain` is the field-less guard form). */
export const DIALOG_COPY: Readonly<Record<SendAction, { title: string; label: string; hint: string; empty: string }>> = Object.freeze({
  explain: {
    title: 'Explain this element',
    label: '',
    hint: '',
    empty: ''
  },
  ask: {
    title: 'Ask about this element',
    label: 'Your question',
    hint: 'The agent answers in the terminal.',
    empty: 'Type your question before sending.'
  },
  change: {
    title: 'Change this element',
    label: 'What to change',
    hint: 'A fix, a style change or new text.',
    empty: 'Say what to change before sending.'
  },
  prompt: {
    title: 'Prompt about this element',
    label: 'Your prompt',
    hint: 'Sent as you write it, with the screenshot and page details.',
    empty: 'Type your prompt before sending.'
  }
})

/** The note after a reload under the open dialog: the capture still sends (025-FR-053, plan D32). */
export const PAGE_RELOADED_NOTE = 'The page reloaded – the capture shows the page as you selected it'

const BANNER_BUTTON: Readonly<Record<TargetBannerAction, string>> = {
  showTerminal: 'Show terminal',
  openTerminal: 'Open terminal',
  sendAnyway: 'Send anyway'
}

/** Props for {@link SelectPromptDialog}. */
export interface SelectPromptDialogProps {
  readonly action: SendAction
  readonly summary: PickSummary
  /** The tab's typed instruction (the pick store's draft). */
  readonly text: string
  readonly onText: (text: string) => void
  readonly busy: boolean
  readonly banner: TargetBanner | null
  /** Counts the guard's answers: each new one – the same words again included – takes focus to its button. */
  readonly bannerAnswer?: number
  /** How the page navigated since the pick, or `null` (plan D32). */
  readonly afterNavigation: AfterNavigation
  /** The editor tab shows: a hidden tab renders nothing. */
  readonly visible: boolean
  readonly onSend: () => void
  readonly onCancel: () => void
  readonly onBannerAction: (action: TargetBannerAction) => void
  /** Tab past the dialog's last control, or Shift+Tab past its first: focus goes to the tab's toolbar (UX-02). */
  readonly onTabOut?: () => void
}

/** What can take focus inside the dialog, in Tab order. */
const TABBABLE = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex="0"]'

/** Whether a Tab from `target` leaves `dialog` past its last (or, with Shift, its first) control. */
function tabsOut(dialog: HTMLElement, target: EventTarget, back: boolean): boolean {
  const controls = [...dialog.querySelectorAll<HTMLElement>(TABBABLE)]
  return controls.length > 0 && target === (back ? controls[0] : controls[controls.length - 1])
}

/**
 * Renders the dialog, or nothing while its tab is hidden.
 *
 * @param props - {@link SelectPromptDialogProps}
 * @returns The dialog
 */
export function SelectPromptDialog(props: SelectPromptDialogProps): JSX.Element | null {
  const { action, summary, busy, banner, afterNavigation } = props
  const uid = useId().replace(/[^\w-]/g, '')
  if (!props.visible) return null
  const copy = DIALOG_COPY[action]
  const fieldless = action === 'explain'
  const titleId = `erf-brw-select-dialog-title-${uid}`
  const messageId = `erf-brw-select-dialog-message-${uid}`
  const navigationId = `erf-brw-select-dialog-navigation-${uid}`
  const bannerId = `erf-brw-select-dialog-banner-${uid}`
  // A banner present as the dialog opens is in no live region's change, so it would go unsaid:
  // the dialog's description reads it with the message as focus enters (QG-8 UX-04).
  const describedBy = [messageId, afterNavigation !== null ? navigationId : null, banner !== null ? bannerId : null].filter(id => id !== null).join(' ')
  // In the field-less form "Send anyway" is the primary button itself, not a second one in the banner.
  const anyway = fieldless && banner?.kind === 'sendAnyway'
  const submitLabel = busy ? 'Sending…' : anyway ? 'Send anyway' : 'Send'

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey && props.onTabOut !== undefined) {
      if (!tabsOut(event.currentTarget, event.target, event.shiftKey)) return
      event.preventDefault()
      props.onTabOut()
      return
    }
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    props.onCancel()
  }

  const slot = (
    <>
      {afterNavigation !== null && <NavigationNote id={navigationId} kind={afterNavigation} />}
      {banner !== null && <BannerSlot textId={bannerId} banner={banner} onAction={props.onBannerAction} hideButton={anyway} />}
    </>
  )
  return (
    <div
      /* deviates: docs/design-system/system/patterns/dialog/index.html – not on BaseDialog: a
         non-modal in-panel dialog over the page's still (no portal, scrim, focus trap,
         aria-modal or overlay-stack entry), so the terminal stays reachable while it is open
         (#509, plan D9). Recorded in the card's Exceptions and in Dialog/CLAUDE.md. */
      role="dialog"
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      className="dialog-container erf-brw-select-dialog erf-brw-select-surface"
      data-testid={BROWSER_TEST_IDS.SELECT_DIALOG}
      onKeyDown={onKeyDown}
    >
      <div className="dialog-header-with-icon">
        <div className="dialog-icon">
          <MessageSquare size={20} strokeWidth={2} aria-hidden="true" />
        </div>
        <h2 id={titleId} className="dialog-title">
          {copy.title}
        </h2>
      </div>
      <PromptDialogBody
        // A new form (field or field-less) is a new body: it focuses its field, or Cancel.
        key={fieldless ? 'fieldless' : 'field'}
        config={{
          message: selectMenuLabel(summary),
          inputLabel: copy.label,
          inputPlaceholder: copy.hint,
          minLength: 1
        }}
        messageId={messageId}
        value={props.text}
        onTextChange={props.onText}
        // The field-less "Send anyway" answers the guard: it sends past it, as the banner's button would.
        onSubmit={() => (anyway ? props.onBannerAction('sendAnyway') : props.onSend())}
        onCancel={props.onCancel}
        banner={afterNavigation === null && banner === null ? undefined : slot}
        bannerFocusKey={banner !== null && isGuardBanner(banner) ? `${banner.kind}:${props.bannerAnswer ?? 0}` : null}
        busy={busy}
        submitLabel={submitLabel}
        emptyError={fieldless ? undefined : copy.empty}
        fieldless={fieldless}
      />
    </div>
  )
}

/** The page reloaded (the capture still sends) or moved elsewhere (Send answers "select again"), plan D32. */
function NavigationNote({ id, kind }: { readonly id: string; readonly kind: 'reload' | 'elsewhere' }): JSX.Element {
  const elsewhere = kind === 'elsewhere'
  return (
    <p className={`erf-brw-banner erf-brw-banner--${elsewhere ? 'error' : 'info'}`} role={elsewhere ? 'alert' : 'status'}>
      <span id={id} className="erf-brw-banner__text">
        {elsewhere ? NOTE_TEXT.pageChanged : PAGE_RELOADED_NOTE}
      </span>
    </p>
  )
}

/** Props for {@link BannerSlot}. */
interface BannerSlotProps {
  /** The text's id, which the dialog's description and the button name it by. */
  readonly textId: string
  readonly banner: TargetBanner
  readonly onAction: (action: TargetBannerAction) => void
  /** The button is the dialog's own primary one (the field-less "Send anyway"). */
  readonly hideButton?: boolean
}

/**
 * A warning or a guard with its one button (025-FR-061). A guard takes focus
 * to its button at once (the body's `bannerFocusKey`), which can cut the
 * alert short: the button carries the reason.
 */
function BannerSlot({ textId, banner, onAction, hideButton = false }: BannerSlotProps): JSX.Element {
  const error = isGuardBanner(banner)
  return (
    <div className={`erf-brw-banner erf-brw-banner--${error ? 'error' : 'warning'}`} role={error ? 'alert' : 'status'}>
      <p id={textId} className="erf-brw-banner__text">
        {banner.text}
      </p>
      {!hideButton && (
        <button type="button" aria-describedby={textId} className="erf-brw-banner__button" onClick={() => onAction(banner.action)}>
          {BANNER_BUTTON[banner.action]}
        </button>
      )}
    </div>
  )
}
