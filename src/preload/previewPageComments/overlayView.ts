// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What the overlay draws inside its closed shadow root
 * (docs/designs/comments/html-preview-comments.md §10.1, §10.2, §10.5, §10.8;
 * #530 "The HTML preview").
 *
 * - the hover / picker outline, with no label of its own on the element
 *   (#530 UAT 7: the target is named once, in the mode tab);
 * - one speech-bubble pin per commented element (`pins.ts`);
 * - transparent click-shields over iframes that are not commentable inside;
 * - in the top frame in Select mode, the 2 px mode frame and the one violet
 *   label – the mode tab, "Select mode · {target} · Esc to leave" – which moves
 *   to the bottom edge while the pointer is near the top. Its words are the
 *   first of its forms that fits, measured here with the page's own fonts
 *   (#530 QG F14): the window's forms when it sends them, else this page's own
 *   for its outlined target ({@link modeTabForms});
 * - the reveal flash (a static highlight, so reduced motion needs nothing);
 * - comment marks over the words comments are about (spec 024 C-12), which
 *   take clicks only in comment mode (C-17).
 *
 * No floating Comment chip over a selection, in or out of Select mode (#530
 * UAT 8, 10): the Select menu is the one way to comment on words.
 *
 * Pins and marks are visual only (C-11, differences table D-07): their layer
 * is `aria-hidden`, and a pin has no role, name or tab stop. Assistive tech
 * reaches comments through the picker's announcements, the drawer and the
 * comment stepper.
 *
 * No text node in it (E-022, §10.2): Find in page counts text in a shadow
 * root, closed or not, so every word the overlay shows – the mode tab, a pin's
 * number – is CSS generated content read from a `data-text` attribute
 * (`TEXT_ATTRIBUTE`), which Find does not search. Nor does it hold a live
 * region: what the keyboard picker reaches is said by the tab's polite region,
 * through main (`StepSender`).
 *
 * DOM is built with `createElement` and attributes only – nothing the page
 * wrote is ever parsed as markup here – and positioned through `el.style`.
 */
import { drawPin, showText, type PinPlacement } from './pins'
import type { MarkPlacement } from './marks'
import { NO_HOVER, type LinkedHover } from './overlayHits'
import { boxOf, outlineBox, type Box, type Viewport } from './geometry'
import { labelOf, type LabelParts, type LabelSuffix } from './label'
import { ACTION_BUBBLE_LABEL } from '../../shared/comments/overlayCore/actionBubble'

/** The outlined element, already clipped and snapped. */
export interface OutlineModel {
  readonly box: Box
  readonly selected: boolean
  /** The element's words, for the mode tab – never drawn on the element (#530). */
  readonly label: LabelParts
}

/**
 * The outline of `element` in `viewport` with its words (§10.2); `null` when
 * it is off screen.
 *
 * @param comments - Open comments on the element's pin, for its words.
 */
export function outlineModelOf(
  element: Element,
  selected: boolean,
  viewport: Viewport,
  dpr: number,
  suffix: LabelSuffix,
  comments: number
): OutlineModel | null {
  const box = boxOf(element)
  const outlined = outlineBox(box, viewport, dpr)
  return outlined === null ? null : { box: outlined, selected, label: labelOf(element, box, suffix, comments) }
}

/** The mode frame and its one label. */
export interface IndicatorModel {
  readonly visible: boolean
  readonly bottom: boolean
  /** The label's forms, longest first; empty – the frame without a label. */
  readonly forms: readonly string[]
}

/** Everything one render shows. */
export interface ViewModel {
  readonly outline: OutlineModel | null
  readonly pins: readonly PinPlacement[]
  /** The label text a pin's accessible name uses. */
  readonly pinLabel: (pin: PinPlacement) => string
  /** The element whose pin is drawn selected (the one a pick just opened). */
  readonly selected: Element | null
  /** The pin or mark key that pick named, if any: its words alone take the active look. */
  readonly selectedKey?: string | null
  readonly shields: readonly Box[]
  readonly indicator: IndicatorModel
  readonly flash: Box | null
  /** Comment marks over commented words (C-12); none when absent. */
  readonly marks?: readonly MarkPlacement[]
  /** Marks take clicks (comment mode, C-17). */
  readonly marksClickable?: boolean
  /** What the pointer lights across pins and marks (C-17). */
  readonly hover?: LinkedHover
  /** The selected element's own outline while hover outlines another (owner decisions 2026-12-16). */
  readonly choiceOutline?: Box | null
  /** Select mode's "…" bubble; `tipBelow` puts its tooltip under it (a bubble near the top). */
  readonly bubble?: { readonly box: Box; readonly tipBelow: boolean } | null
}

/**
 * The text of the mode tab with nothing outlined (§10.10; #507 D20): Select
 * mode's page label, the sentence `shared/selectMode/selectModeCopy`
 * `selectModeLabel('page')` words for all three tabs. A literal, because the
 * sealed overlay imports only its own folder and the overlay core (ADR 0006);
 * `overlayView.test.ts` pins it to that function.
 */
export const MODE_TAB_TEXT = 'Select mode · Esc to leave'

/** The separator between the mode tab's clauses (`selectModeCopy`'s `SELECT_LABEL_SEPARATOR`). */
const MODE_TAB_SEPARATOR = ' · '

/**
 * The mode tab's forms for the page's own place, longest first: the
 * `selectLabelShortenings({ place: 'page', target })` list in the sealed
 * overlay's own words (`overlayView.test.ts` pins the two together, #530 QG
 * F14). Only this page knows what the pointer outlines, so it words its own
 * target; every other place's forms come from the window.
 *
 * @param target - The outlined element's words, or `null` with nothing outlined.
 * @returns e.g. ["Select mode · Button “Buy now” · Esc to leave", "Select · Button “Buy now” · Esc to leave"].
 */
export function modeTabForms(target: string | null): string[] {
  const named = target?.trim() ?? ''
  const join = (name: string): string => [name, named, 'Esc to leave'].filter(part => part !== '').join(MODE_TAB_SEPARATOR)
  return [join('Select mode'), join('Select')]
}

/**
 * The mode tab's full text with `target` outlined: {@link modeTabForms}' first.
 *
 * @param target - The outlined element's label words, or `null` with nothing outlined.
 * @returns e.g. "Select mode · Button “Buy now” · Esc to leave".
 */
export function modeTabText(target: string | null): string {
  return modeTabForms(target)[0]
}

const SVG_NS = 'http://www.w3.org/2000/svg'

/**
 * The bubble: three dots (lucide `Ellipsis`, as in the Markdown preview), its tooltip generated content from
 * `data-tip` – never a text node, so Find never meets it (E-022). Visual only, as the pins are: the keys reach
 * the menu through Enter, Shift+F10 and the Menu key.
 */
function bubblePart(doc: Document): HTMLDivElement {
  const el = part(doc, 'erf-hpc-bubble erf-hpc-hidden')
  el.setAttribute('data-tip', ACTION_BUBBLE_LABEL)
  const svg = doc.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  for (const cx of ['5', '12', '19']) {
    const dot = doc.createElementNS(SVG_NS, 'circle')
    dot.setAttribute('cx', cx)
    dot.setAttribute('cy', '12')
    dot.setAttribute('r', '1')
    svg.append(dot)
  }
  el.append(svg)
  return el
}

function part(doc: Document, className: string): HTMLDivElement {
  const el = doc.createElement('div')
  el.className = className
  return el
}

function place(el: HTMLElement, box: Box): void {
  el.style.left = `${box.left}px`
  el.style.top = `${box.top}px`
  el.style.width = `${box.width}px`
  el.style.height = `${box.height}px`
}

function shown(el: HTMLElement, visible: boolean): void {
  el.classList.toggle('erf-hpc-hidden', !visible)
}

/** The overlay's content. */
export class OverlayView {
  private readonly frame: HTMLDivElement
  private readonly tab: HTMLDivElement
  private readonly shields: HTMLDivElement
  private readonly flash: HTMLDivElement
  private readonly outline: HTMLDivElement
  private readonly choiceOutline: HTMLDivElement
  private readonly bubble: HTMLDivElement
  private readonly pinLayer: HTMLDivElement
  private readonly markLayer: HTMLDivElement
  private readonly pinElements = new Map<string, HTMLElement>()

  constructor(
    private readonly doc: Document,
    root: ShadowRoot
  ) {
    const container = part(doc, 'erf-hpc-root')
    this.frame = part(doc, 'erf-hpc-frame erf-hpc-hidden')
    this.tab = part(doc, 'erf-hpc-tab erf-hpc-hidden')
    showText(this.tab, MODE_TAB_TEXT)
    this.tab.setAttribute('aria-hidden', 'true')
    this.shields = part(doc, 'erf-hpc-shields')
    this.flash = part(doc, 'erf-hpc-flash erf-hpc-hidden')
    this.outline = part(doc, 'erf-hpc-outline erf-hpc-hidden')
    this.choiceOutline = part(doc, 'erf-hpc-outline erf-hpc-outline--selected erf-hpc-hidden')
    this.bubble = bubblePart(doc)
    this.bubble.setAttribute('aria-hidden', 'true')
    this.pinLayer = part(doc, 'erf-hpc-pins')
    this.pinLayer.setAttribute('aria-hidden', 'true')
    this.markLayer = part(doc, 'erf-hpc-marks')
    this.markLayer.setAttribute('aria-hidden', 'true')
    container.append(this.frame, this.tab, this.shields, this.markLayer, this.flash, this.outline, this.choiceOutline, this.pinLayer, this.bubble)
    root.replaceChildren(container)
  }

  /** Draw `model`. */
  render(model: ViewModel): void {
    shown(this.frame, model.indicator.visible)
    this.renderTab(model.indicator)
    this.renderShields(model.shields)
    shown(this.flash, model.flash !== null)
    if (model.flash !== null) place(this.flash, model.flash)
    this.renderOutline(model.outline)
    const choice = model.choiceOutline ?? null
    shown(this.choiceOutline, choice !== null)
    if (choice !== null) place(this.choiceOutline, choice)
    const bubble = model.bubble ?? null
    shown(this.bubble, bubble !== null)
    if (bubble !== null) place(this.bubble, bubble.box)
    this.bubble.classList.toggle('erf-hpc-bubble--tip-below', bubble?.tipBelow === true)
    this.renderMarks(model)
    this.renderPins(model)
  }

  /**
   * The mode tab: the first form that fits the tab's capped width, measured
   * with the page's own fonts (#530 QG F14) – the tab is laid out with each
   * form in turn until its words no longer overflow. None fits: the shortest,
   * which the tab's ellipsis ends. No forms: no tab.
   */
  private renderTab(indicator: IndicatorModel): void {
    const { forms, visible } = indicator
    shown(this.tab, visible && forms.length > 0)
    this.tab.classList.toggle('erf-hpc-tab--bottom', indicator.bottom)
    if (!visible || forms.length === 0) return
    for (const form of forms) {
      showText(this.tab, form)
      if (this.tab.scrollWidth <= this.tab.clientWidth) return
    }
  }

  private renderMarks(model: ViewModel): void {
    const marks = model.marks ?? []
    const hover = model.hover ?? NO_HOVER
    const key = model.selectedKey ?? null
    const open = (mark: MarkPlacement): boolean => mark.element === model.selected && (key === null || key === mark.key || key === mark.markKey)
    this.markLayer.classList.toggle('erf-hpc-marks--clickable', model.marksClickable === true)
    while (this.markLayer.children.length > marks.length) this.markLayer.lastElementChild?.remove()
    while (this.markLayer.children.length < marks.length) this.markLayer.append(part(this.doc, 'erf-hpc-mark'))
    marks.forEach((mark, i) => {
      const el = this.markLayer.children[i] as HTMLElement
      place(el, mark.box)
      el.classList.toggle('erf-hpc-mark--active', hover.marks.has(mark) || open(mark))
      el.classList.toggle('erf-hpc-mark--changed', mark.changed)
      el.classList.toggle('erf-hpc-mark--light', mark.light)
    })
  }

  private renderShields(boxes: readonly Box[]): void {
    while (this.shields.children.length > boxes.length) this.shields.lastElementChild?.remove()
    while (this.shields.children.length < boxes.length) {
      this.shields.append(part(this.doc, 'erf-hpc-shield'))
    }
    boxes.forEach((box, i) => place(this.shields.children[i] as HTMLElement, box))
  }

  private renderOutline(outline: OutlineModel | null): void {
    shown(this.outline, outline !== null)
    if (outline === null) return
    place(this.outline, outline.box)
    this.outline.classList.toggle('erf-hpc-outline--selected', outline.selected)
  }

  private renderPins(model: ViewModel): void {
    const keep = new Set<string>()
    for (const pin of model.pins) {
      keep.add(pin.key)
      const existing = this.pinElements.get(pin.key)
      const el = drawPin(this.doc, existing, pin, {
        label: model.pinLabel(pin),
        selected: pin.element === model.selected,
        hovered: pin.key === model.hover?.pin || pin.members?.some(member => member.key === model.hover?.pin) === true
      })
      if (existing === undefined) {
        this.pinElements.set(pin.key, el)
        this.pinLayer.append(el)
      }
    }
    for (const [key, el] of this.pinElements) {
      if (keep.has(key)) continue
      el.remove()
      this.pinElements.delete(key)
    }
  }
}
