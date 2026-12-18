// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useBrowserPickStore, type PickSummary } from '../../../stores/useBrowserPickStore'
import { PickAnnouncer } from './PickAnnouncer'
import { BROWSER_TEST_IDS } from './browserTestIds'
import { ANNOUNCE_OFF, ANNOUNCE_ON } from '../../../../../shared/selectMode/selectModeCopy'

const TAB = 'browser-tab-1'
const CAPTURE = 'a'.repeat(32)
const SECOND = 'b'.repeat(32)
const SUMMARY: PickSummary = {
  name: 'button.cta',
  size: '176 × 32',
  ancestors: ['html', 'body', 'button.cta'],
  box: { x: 0, y: 0, width: 176, height: 32 },
  atTop: false,
  atStart: true,
  gone: false,
  changedAfterPick: false
}

const region = () => screen.getByTestId(BROWSER_TEST_IDS.PICK_ANNOUNCER)
const apply = (event: Parameters<ReturnType<typeof useBrowserPickStore.getState>['apply']>[0], now?: number): void =>
  act(() => useBrowserPickStore.getState().apply(event, now))
const captured = (captureId = CAPTURE): void =>
  apply({ tabId: TAB, kind: 'captured', captureId, still: new Uint8Array(4), stillWidth: 1, stillHeight: 1, summary: SUMMARY })
/** One whole capture: Capturing…, the still image, the freeze, then the menu closing. */
function captureAndFreeze(captureId: string): void {
  apply({ tabId: TAB, kind: 'capturing' })
  captured(captureId)
  apply({ tabId: TAB, kind: 'frozen', captureId })
  act(() => useBrowserPickStore.getState().dropCapture(TAB, captureId))
}

describe('PickAnnouncer (design § Announcements; plan D15, D24, D30, M9)', () => {
  afterEach(() => {
    useBrowserPickStore.getState().forget(TAB)
  })

  it('is one always-mounted, visually hidden polite region, empty at rest – even with no tab yet', () => {
    render(<PickAnnouncer tabId={null} sent={null} />)
    expect(region()).toHaveAttribute('aria-live', 'polite')
    expect(region()).toHaveClass('erf-brw-hidden')
    expect(region()).toHaveTextContent('')
  })

  it('says the mode on and off, and never a pointer hover label', () => {
    render(<PickAnnouncer tabId={TAB} sent={null} />)
    apply({ tabId: TAB, kind: 'mode', on: true })
    expect(region()).toHaveTextContent(ANNOUNCE_ON)
    apply({ tabId: TAB, kind: 'highlight', label: 'a.link · 40 × 12' })
    expect(region()).toHaveTextContent(ANNOUNCE_ON)
    expect(region()).not.toHaveTextContent('a.link')
    apply({ tabId: TAB, kind: 'mode', on: false })
    expect(region()).toHaveTextContent(ANNOUNCE_OFF)
  })

  it('plan D30: a byKey highlight is spoken with its size read out; a pointer hover is not; the same label twice is said twice', () => {
    render(<PickAnnouncer tabId={TAB} sent={null} />)
    apply({ tabId: TAB, kind: 'mode', on: true })
    apply({ tabId: TAB, kind: 'highlight', label: 'div.card 320 × 200', byKey: true })
    expect(region()).toHaveTextContent('div.card 320 by 200.')
    const first = region().firstElementChild
    apply({ tabId: TAB, kind: 'highlight', label: 'span.hover 4 × 4' })
    expect(region()).toHaveTextContent('div.card 320 by 200.')
    expect(region().firstElementChild).toBe(first)
    apply({ tabId: TAB, kind: 'highlight', label: 'div.card 320 × 200', byKey: true })
    expect(region().firstElementChild).not.toBe(first)
    expect(region()).toHaveTextContent('div.card 320 by 200.')
  })

  it('plan D30: says the top and back notes of a key walk, in the shared words', () => {
    render(<PickAnnouncer tabId={TAB} sent={null} />)
    apply({ tabId: TAB, kind: 'mode', on: true })
    apply({ tabId: TAB, kind: 'note', note: 'topOfPage' })
    expect(region()).toHaveTextContent('Top of the page.')
    apply({ tabId: TAB, kind: 'note', note: 'backAtStart' })
    expect(region()).toHaveTextContent('Back at the element you started from.')
    // A note the region does not speak leaves the last sentence.
    apply({ tabId: TAB, kind: 'note', note: 'pageMoved' })
    expect(region()).toHaveTextContent('Back at the element you started from.')
  })

  it('M9: "Capturing…" each capture, "Page paused" once per Select session', () => {
    render(<PickAnnouncer tabId={TAB} sent={null} />)
    apply({ tabId: TAB, kind: 'mode', on: true })
    apply({ tabId: TAB, kind: 'capturing' })
    expect(region()).toHaveTextContent('Capturing…')
    captured(CAPTURE)
    apply({ tabId: TAB, kind: 'frozen', captureId: CAPTURE })
    expect(region()).toHaveTextContent('Page paused.')
    act(() => useBrowserPickStore.getState().dropCapture(TAB, CAPTURE))

    // The second capture in the same session: Capturing… again, the freeze silent.
    apply({ tabId: TAB, kind: 'capturing' })
    expect(region()).toHaveTextContent('Capturing…')
    const capturingNode = region().firstElementChild
    captured(SECOND)
    apply({ tabId: TAB, kind: 'frozen', captureId: SECOND })
    expect(region()).not.toHaveTextContent('Page paused.')
    expect(region().firstElementChild).toBe(capturingNode)
    act(() => useBrowserPickStore.getState().dropCapture(TAB, SECOND))

    // A new session (off, then on) says it once more.
    apply({ tabId: TAB, kind: 'mode', on: false })
    apply({ tabId: TAB, kind: 'mode', on: true })
    captureAndFreeze('c'.repeat(32))
    expect(region()).toHaveTextContent('Page paused.')
  })

  it('plan D24: says "Sent {action} to {terminal}." and a repeated send as a new node', () => {
    const { rerender } = render(<PickAnnouncer tabId={TAB} sent={null} />)
    rerender(<PickAnnouncer tabId={TAB} sent={{ text: 'Sent Explain to Terminal', seq: 1 }} />)
    expect(region()).toHaveTextContent('Sent Explain to Terminal.')
    expect(region()).not.toHaveTextContent('target menu')
    const first = region().firstElementChild
    rerender(<PickAnnouncer tabId={TAB} sent={{ text: 'Sent Explain to Terminal', seq: 2 }} />)
    expect(region().firstElementChild).not.toBe(first)
    expect(region()).toHaveTextContent('Sent Explain to Terminal.')
  })

  it('Select mode stays on after a send: nothing says it stopped', () => {
    const { rerender } = render(<PickAnnouncer tabId={TAB} sent={null} />)
    apply({ tabId: TAB, kind: 'mode', on: true })
    captured(CAPTURE)
    act(() => useBrowserPickStore.getState().dropCapture(TAB, CAPTURE))
    rerender(<PickAnnouncer tabId={TAB} sent={{ text: 'Sent Ask to Terminal', seq: 1 }} />)
    expect(region()).toHaveTextContent('Sent Ask to Terminal.')
    expect(region()).not.toHaveTextContent(ANNOUNCE_OFF)
  })

  it('says the page change, element gone and load-a-page notes in Select mode words, one full stop each', () => {
    render(<PickAnnouncer tabId={TAB} sent={null} />)
    apply({ tabId: TAB, kind: 'mode', on: true })
    captured(CAPTURE)
    act(() => {
      const store = useBrowserPickStore.getState()
      store.dropCapture(TAB, CAPTURE)
      store.showNote(TAB, 'pageChanged')
    })
    expect(region()).toHaveTextContent('The page changed – select the element again.')
    expect(region()).not.toHaveTextContent('again..')
    act(() => useBrowserPickStore.getState().showNote(TAB, 'elementGone'))
    expect(region()).toHaveTextContent('That element is gone – select again.')
    act(() => useBrowserPickStore.getState().showNote(TAB, 'loadAPage'))
    expect(region()).toHaveTextContent('Load a page to use Select mode.')
  })

  it('#530 T10: says a site request held behind the menu or dialog once it arrives, never its release', () => {
    const { rerender } = render(<PickAnnouncer tabId={TAB} sent={null} heldRequests={0} />)
    expect(region()).toHaveTextContent('')
    rerender(<PickAnnouncer tabId={TAB} sent={null} heldRequests={1} />)
    expect(region()).toHaveTextContent('1 site request waiting.')
    rerender(<PickAnnouncer tabId={TAB} sent={null} heldRequests={2} />)
    expect(region()).toHaveTextContent('2 site requests waiting.')
    // Released into the strip: the rows speak for themselves; nothing new is said.
    rerender(<PickAnnouncer tabId={TAB} sent={null} heldRequests={0} />)
    expect(region()).toHaveTextContent('2 site requests waiting.')
  })
})
