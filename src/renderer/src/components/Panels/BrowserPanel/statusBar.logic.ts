// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser status bar's items and how they give way when the bar runs out
 * of room (#508; design docs/designs/select-mode/README.md § Browser status
 * bar). Pure: it orders the items and drops or shortens them – it words
 * nothing itself. The Select label arrives worded by `browserSelectLabel`
 * (plan D20, QG-4b M1), the notes by `NOTE_TEXT`.
 *
 * The order on the bar, start to end: the Select label, a note or error, the
 * hover label, "Capturing…" or "Page paused", held site requests, the width
 * preset, the scale, "Width only", zoom (a button) and pop-up blocked (a
 * button).
 *
 * **The steps, taken one at a time while the items still overflow, undone in
 * reverse when room comes back** (the bar measures itself – there is no
 * fixed breakpoint):
 *
 * 1. the hover label sheds tokens from its end – classes, then its id –
 *    keeping its tag and size (one step per token);
 * 2. "Width only" drops; 3. the scale drops; 4. zoom drops; 5. the width
 *    preset drops; 6. held site requests drop;
 * 7. pop-up blocked shrinks to its icon;
 * 8. the never-drop items take their short forms: "Page paused", then the
 *    note, then the Select label (last: it names the key that gets out);
 * 9. the hover label drops – last of all, because it answers "what am I
 *    pointing at?".
 *
 * A step is listed only when its item is on the bar, so each level changes
 * what is drawn. The Select label, a note, "Capturing…"/"Page paused" and
 * pop-up blocked never drop.
 */

/** One item of the bar, in bar order. */
export type StatusItemId = 'select' | 'note' | 'hover' | 'capture' | 'held' | 'preset' | 'scale' | 'widthOnly' | 'zoom' | 'popup'

/** What the bar can show, already worded; `null` (or 0, false) where an item does not apply. */
export interface StatusInput {
  /** The Select label for where focus is, and its short form; `null` while Select mode is off. */
  readonly select: { readonly text: string; readonly short: string } | null
  /** A note or error, and its short form (the same text when it has none). */
  readonly note: { readonly text: string; readonly short: string } | null
  /** The hovered element's label, `tag#id.classes W × H`. */
  readonly hover: string | null
  /** "Capturing…" while a capture is taken, "Page paused" while the page is frozen. */
  readonly capture: 'capturing' | 'paused' | null
  /** The held site requests' words ("2 site requests waiting"). */
  readonly held: string | null
  /** The width preset ("Phone landscape, 844px"); `null` at Full width. */
  readonly preset: string | null
  /** The shrink-to-fit scale in percent; `null` while not scaled. */
  readonly scale: number | null
  /** Device mode could not start (#499). */
  readonly widthOnly: boolean
  /** The site's zoom in percent; `null` at 100% or on an Erfana page. */
  readonly zoom: number | null
  /** The tab's pop-up row is in the strip. */
  readonly popupBlocked: boolean
}

/** The words of the items that are not the caller's to choose. */
export const STATUS_WORDS = Object.freeze({
  capturing: 'Capturing…',
  paused: 'Page paused',
  pausedShort: 'Paused',
  widthOnly: 'Width only',
  popupBlocked: 'Pop-up blocked'
} as const)

/** An item on the bar. */
export interface StatusItem {
  readonly id: StatusItemId
  /** A button (zoom, pop-up blocked) or plain text. */
  readonly kind: 'text' | 'button'
  /** Its full words. */
  readonly text: string
  /** Its short form (step 8), or `null` for none. */
  readonly short: string | null
  /** The step that drops it (2–6, 9), or `null`: it never drops. */
  readonly dropRank: number | null
}

/** The step at which each droppable item drops (design § Browser status bar). */
const DROP_RANK: Readonly<Partial<Record<StatusItemId, number>>> = Object.freeze({
  widthOnly: 2,
  scale: 3,
  zoom: 4,
  preset: 5,
  held: 6,
  hover: 9
})

function item(id: StatusItemId, text: string, short: string | null = null, kind: 'text' | 'button' = 'text'): StatusItem {
  return { id, kind, text, short: short === text ? null : short, dropRank: DROP_RANK[id] ?? null }
}

/**
 * The items that apply now, in bar order.
 *
 * @param input - {@link StatusInput}
 * @returns The items; empty when the bar has nothing to show (it stays, empty, at full height)
 */
export function statusItems(input: StatusInput): StatusItem[] {
  const items: StatusItem[] = []
  if (input.select !== null) items.push(item('select', input.select.text, input.select.short))
  if (input.note !== null) items.push(item('note', input.note.text, input.note.short))
  if (input.hover !== null && input.hover !== '') items.push(item('hover', input.hover))
  if (input.capture === 'capturing') items.push(item('capture', STATUS_WORDS.capturing))
  if (input.capture === 'paused') items.push(item('capture', STATUS_WORDS.paused, STATUS_WORDS.pausedShort))
  if (input.held !== null) items.push(item('held', input.held))
  if (input.preset !== null) items.push(item('preset', input.preset))
  if (input.scale !== null) items.push(item('scale', `${input.scale}%`))
  if (input.widthOnly) items.push(item('widthOnly', STATUS_WORDS.widthOnly))
  if (input.zoom !== null) items.push(item('zoom', `${input.zoom}%`, null, 'button'))
  if (input.popupBlocked) items.push(item('popup', STATUS_WORDS.popupBlocked, null, 'button'))
  return items
}

/** The size at the end of a label: `… 120 × 40`. */
const LABEL_SIZE = /^(.*\S) (\d+ × \d+)$/

/**
 * The hover label's forms, from the full label to its tag and size: each
 * form sheds the last `.class` or `#id` token of the one before (step 1).
 *
 * @param label - `tag#id.classes W × H` (025-FR-026)
 * @returns The forms, longest first; just `[label]` when it has nothing to shed
 *
 * @example
 * ```ts
 * hoverForms('button.cta.trial 120 × 40') // ['button.cta.trial 120 × 40', 'button.cta 120 × 40', 'button 120 × 40']
 * ```
 */
export function hoverForms(label: string): string[] {
  const match = LABEL_SIZE.exec(label)
  if (match === null) return [label]
  const [, name, size] = match
  const cut = name.search(/[#.]/)
  if (cut <= 0) return [label]
  const tag = name.slice(0, cut)
  const tokens = name.slice(cut).match(/[#.][^#.]*/g) ?? []
  const forms: string[] = []
  for (let keep = tokens.length; keep >= 0; keep--) forms.push(`${tag}${tokens.slice(0, keep).join('')} ${size}`)
  return forms
}

/** One step of the fit: shed a hover token, drop an item, shrink pop-up blocked, or shorten an item. */
export type FitStep =
  | { readonly kind: 'shed' }
  | { readonly kind: 'drop'; readonly id: StatusItemId }
  | { readonly kind: 'icon'; readonly id: 'popup' }
  | { readonly kind: 'short'; readonly id: StatusItemId }

/** The items whose short form step 8 takes, in that order. */
const SHORT_ORDER: readonly StatusItemId[] = ['capture', 'note', 'select']

/**
 * The steps that apply to `items`, in the order they are taken.
 *
 * @param items - {@link statusItems}
 * @returns The steps; the bar's levels run from 0 (none taken) to their count
 */
export function fitSteps(items: readonly StatusItem[]): FitStep[] {
  const has = (id: StatusItemId): StatusItem | undefined => items.find(entry => entry.id === id)
  const steps: FitStep[] = []
  const hover = has('hover')
  if (hover !== undefined) for (let i = 1; i < hoverForms(hover.text).length; i++) steps.push({ kind: 'shed' })
  const drops = items.filter(entry => entry.dropRank !== null && entry.id !== 'hover').sort((a, b) => (a.dropRank ?? 0) - (b.dropRank ?? 0))
  for (const entry of drops) steps.push({ kind: 'drop', id: entry.id })
  if (has('popup') !== undefined) steps.push({ kind: 'icon', id: 'popup' })
  for (const id of SHORT_ORDER) if (has(id)?.short != null) steps.push({ kind: 'short', id })
  if (hover !== undefined) steps.push({ kind: 'drop', id: 'hover' })
  return steps
}

/** An item as drawn at a level. */
export interface ShownItem {
  readonly id: StatusItemId
  readonly kind: 'text' | 'button'
  /** The words drawn (for an icon-only button, its full words stay its name). */
  readonly text: string
  /** Drawn as its icon only (pop-up blocked from step 7). */
  readonly iconOnly: boolean
  /** Shortened or shed from its full words. */
  readonly reduced: boolean
}

/**
 * The items drawn once the first `level` steps are taken.
 *
 * @param items - {@link statusItems}
 * @param level - How many of {@link fitSteps} are taken (clamped to 0 – their count)
 * @returns The items still on the bar, in bar order
 */
export function layoutAt(items: readonly StatusItem[], level: number): ShownItem[] {
  const steps = fitSteps(items).slice(0, Math.max(0, level))
  const dropped = new Set(steps.flatMap(step => (step.kind === 'drop' ? [step.id] : [])))
  const shortened = new Set(steps.flatMap(step => (step.kind === 'short' ? [step.id] : [])))
  const iconOnly = steps.some(step => step.kind === 'icon')
  const shed = steps.filter(step => step.kind === 'shed').length
  return items
    .filter(entry => !dropped.has(entry.id))
    .map(entry => {
      if (entry.id === 'hover' && shed > 0) return { id: entry.id, kind: entry.kind, text: hoverForms(entry.text)[shed], iconOnly: false, reduced: true }
      if (shortened.has(entry.id) && entry.short !== null) return { id: entry.id, kind: entry.kind, text: entry.short, iconOnly: false, reduced: true }
      return { id: entry.id, kind: entry.kind, text: entry.text, iconOnly: entry.id === 'popup' && iconOnly, reduced: entry.id === 'popup' && iconOnly }
    })
}

/** What {@link nextFitLevel} decides from, as the bar measures itself. */
export interface FitMeasure {
  /** The level drawn now. */
  readonly level: number
  /** The deepest level there is (the number of steps). */
  readonly max: number
  /** The items' total width at this level, in px (the bar's scroll width). */
  readonly content: number
  /** The room the bar has, in px (its client width). */
  readonly room: number
  /** The content width measured at the level below, when it was drawn; `undefined` when not known. */
  readonly below: number | undefined
  /** Room an undo must leave to spare, so the bar does not flicker at the edge (`--space-4`). */
  readonly spare: number
}

/**
 * The level to draw next: one deeper while the items overflow, one back when
 * the level below fits with `spare` px left, else the same.
 *
 * @param m - {@link FitMeasure}
 * @returns The next level
 */
export function nextFitLevel(m: FitMeasure): number {
  if (m.content > m.room) return m.level < m.max ? m.level + 1 : m.level
  if (m.level > 0 && m.below !== undefined && m.below + m.spare <= m.room) return m.level - 1
  return m.level
}
