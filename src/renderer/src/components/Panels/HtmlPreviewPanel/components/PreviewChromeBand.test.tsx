// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The permission band, one test per state the card renders.
 *
 * `docs/design-system/README.md` § "A card is done when" names the failure mode these guard:
 * "Most defects here were states the demo never reached — a badge that was
 * invisible because nothing seeded it, a `failed` flag only ever set to `null`."
 * A state with no test is the one that regresses.
 *
 * @see docs/design-system/system/components/permission-band/index.html - status="decided"
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { PreviewChromeBand } from './PreviewChromeBand'
import { ErrorCode } from '../../../../../../shared/errors'
import type { PreviewApproveResult } from '../../../../../../shared/ipc/preview-types'
import type { PreviewBlockedHost } from '../../../../stores/usePreviewStore'
import { isMacOS } from '../../../../utils/platform'

vi.mock('../../../../utils/platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../utils/platform')>()),
  isMacOS: vi.fn(() => true)
}))

const mockIsMacOS = vi.mocked(isMacOS)

/**
 * A blocked entry as MAIN actually sends one: a canonical origin, not a bare
 * hostname.
 *
 * The fixtures used to pass `a.example.com`, and every test still passed —
 * because `HostName` cannot parse that and falls back to rendering it verbatim.
 * Visually identical, and it exercised none of the real path: no scheme or port
 * handling, and no `<wbr>` break hints at all. A fixture in the wrong shape is a
 * suite that agrees with itself.
 */
const host = (
  name: string,
  kinds: PreviewBlockedHost['kinds'] = ['image'],
  approvable = true
): PreviewBlockedHost => ({
  host: name.includes('://') ? name : `https://${name}`,
  kinds,
  approvable
})

const ok: PreviewApproveResult = { ok: true, hosts: ['https://a.example.com'] }

function renderBand(props: Partial<Parameters<typeof PreviewChromeBand>[0]> = {}) {
  const onApprove = vi.fn(async () => ok)
  const utils = render(
    <PreviewChromeBand
      blockedHosts={[]}
      allowedHosts={[]}
      onApprove={onApprove}
      {...props}
    />
  )
  return { ...utils, onApprove }
}

describe('PreviewChromeBand', () => {
  it('is present with nothing blocked, and shows both zeroes', () => {
    // A control that appears only when something is wrong is not a trust signal,
    // and the counts must never go silent — "0 blocked · 0 allowed" is a state,
    // not an absence. The band no longer carries any wording about the boundary;
    // that was removed by owner decision (docs/security.md, residual risk 8), so
    // this asserts presence and counts only.
    const { container } = renderBand()
    expect(container.querySelector('.erf-band')).not.toBeNull()
    expect(screen.getByTestId('preview-band-chip')).toHaveTextContent('0 blocked · 0 allowed')
  })

  it('renders no Find button when the panel gives it nothing to call', () => {
    // Better an absent control than one that looks live and does nothing. The
    // panel always passes `onFind`; the design cards and these tests do not.
    renderBand()
    expect(screen.queryByTestId('preview-band-find')).toBeNull()
  })

  it('renders an Export to PDF button, and disables it while one is running', async () => {
    // It used to live behind a right-click on the TAB, because the panel surface
    // is painted over by the native view and the tab was the only chrome that
    // survived. This bar is that chrome now, so the affordance sits where the
    // markdown editor has always kept it.
    const user = userEvent.setup()
    const onExportPdf = vi.fn()
    const { rerender } = renderBand({ onExportPdf })

    const button = screen.getByTestId('preview-band-export-pdf')
    expect(button).toHaveAccessibleName('Export to PDF')

    await user.click(button)
    expect(onExportPdf).toHaveBeenCalledTimes(1)

    // A save dialog is modal to the OS: a second click while the first is open
    // would queue another one behind it.
    rerender(
      <PreviewChromeBand
        blockedHosts={[]}
        allowedHosts={[]}
        onApprove={vi.fn(async () => ok)}
        onExportPdf={onExportPdf}
        exportingPdf
      />
    )
    expect(screen.getByTestId('preview-band-export-pdf')).toBeDisabled()
  })

  it("renders a Find button, named and titled like the markdown toolbar's", async () => {
    const user = userEvent.setup()
    const onFind = vi.fn()
    mockIsMacOS.mockReturnValue(true)
    renderBand({ onFind })

    const find = screen.getByTestId('preview-band-find')
    expect(find).toHaveAccessibleName('Find')
    expect(find).toHaveAttribute('data-tip', 'Find (⌘F)')

    await user.click(find)
    expect(onFind).toHaveBeenCalledTimes(1)
  })

  it('titles the Find button Ctrl+F, with no ⌘ or "Cmd", on Windows (#143)', () => {
    mockIsMacOS.mockReturnValue(false)
    renderBand({ onFind: vi.fn() })

    const find = screen.getByTestId('preview-band-find')
    expect(find).toHaveAttribute('data-tip', 'Find (Ctrl+F)')
    expect(find.getAttribute('data-tip')).not.toMatch(/[⌘⌥⇧⌃]|Cmd/)
  })

  it('mounts the live region EMPTY', () => {
    // A live region created at the same moment as its content is not announced.
    // Its existing early is the mechanism, not decoration.
    const { container } = renderBand()
    const region = container.querySelector('.erf-band__announce')
    expect(region).not.toBeNull()
    expect(region).toHaveAttribute('role', 'status')
    expect(region?.textContent).toBe('')
  })

  it('counts four blocked hosts and pops nothing up', () => {
    // The case that broke the old design: four hosts produced three stacked
    // toasts and a fourth host that could not be approved at all.
    const { container } = renderBand({
      blockedHosts: [host('a.example.com'), host('b.example.com'), host('c.example.com'), host('d.example.com')]
    })
    expect(screen.getByTestId('preview-band-chip')).toHaveTextContent('4 blocked · 0 allowed')
    // Nothing is shown until the reader asks.
    expect(container.querySelector('.erf-band__list')).toHaveAttribute('hidden')
  })

  it('does not claim "no remote hosts" when there are some', async () => {
    // The empty state lives inside the list, which is `hidden` when collapsed —
    // so asserting it is absent from the DOM proves nothing. What matters is that
    // it never appears alongside actual rows.
    const user = userEvent.setup()
    renderBand({ blockedHosts: [host('a.example.com')] })
    await user.click(screen.getByTestId('preview-band-chip'))
    expect(screen.queryByText('No remote hosts requested')).not.toBeInTheDocument()
  })

  it('lists blocked and allowed hosts under their own headings', async () => {
    const user = userEvent.setup()
    renderBand({
      blockedHosts: [host('blocked.example.com', ['script'])],
      allowedHosts: ['https://allowed.example.com']
    })
    await user.click(screen.getByTestId('preview-band-chip'))

    expect(screen.getByText('Blocked on load')).toBeInTheDocument()
    expect(screen.getByText('Allowed in this project')).toBeInTheDocument()
    expect(screen.getByText('Allowed ✓')).toBeInTheDocument()
  })

  it('never names a resource kind on a row', async () => {
    // A row shows the host and the button, and nothing that looks like a scope.
    // "script" beside an Allow button reads as a limit on what is being granted,
    // and there is no limit: `previewCsp.ts` appends the same host list to
    // script-src, style-src, img-src, font-src, media-src and connect-src. The
    // word belongs in the confirm box, where the next clause takes it back.
    const user = userEvent.setup()
    renderBand({
      blockedHosts: [host('blocked.example.com', ['script', 'image'])],
      allowedHosts: ['https://allowed.example.com']
    })
    await user.click(screen.getByTestId('preview-band-chip'))

    for (const kind of ['script', 'image', 'style', 'font', 'connect']) {
      expect(screen.queryByText(kind)).not.toBeInTheDocument()
    }
  })

  it('offers no Allow on a host that can never be approved, and says the RIGHT why', async () => {
    /*
     * The fixture used to be `203.0.113.7` — an IPv4 literal — asserted to render
     * the IPv6 copy. It passed for the wrong reason twice over: the row emitted
     * that sentence for ANY buttonless host, and since #108 an IPv4 literal is
     * approvable, so `approvable: false` there was a state main can no longer
     * emit. A fixture that cannot occur, asserting a message about a different
     * cause.
     */
    const user = userEvent.setup()
    renderBand({
      blockedHosts: [
        host('[2001:db8::1]', ['image'], false),
        host('foo_bar.example.com', ['image'], false)
      ]
    })
    await user.click(screen.getByTestId('preview-band-chip'))

    // The one refusal that is physics: CSP cannot write an IPv6 host-source.
    expect(screen.getByText('IPv6 cannot be allowed')).toBeInTheDocument()
    // And one that is not IPv6 must not claim to be.
    expect(screen.getByText('Not a valid host name')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Allow/ })).not.toBeInTheDocument()
  })

  /**
   * The reason must be REACHABLE, not merely present.
   *
   * It used to live in an `aria-label` on a bare `<span>`. A span maps to role
   * `generic`, where ARIA 1.2 prohibits a name — axe flags `aria-prohibited-attr`
   * and browse mode announces the child text instead. So the sentence explaining
   * why a row has no button could simply not be announced, leaving exactly the
   * blank refusal the copy exists to prevent. Asserting on real text is also what
   * makes this test able to fail: the old assertion read the attribute, which was
   * always there whether or not anything would ever speak it.
   */
  it('announces the whole refusal reason as text, not as a prohibited attribute', async () => {
    const user = userEvent.setup()
    renderBand({ blockedHosts: [host('[2001:db8::1]', ['image'], false)] })
    await user.click(screen.getByTestId('preview-band-chip'))

    expect(
      screen.getByText(/IPv6 addresses cannot be allowed: the browser security policy/)
    ).toBeInTheDocument()
    // And the short form the eye reads is kept out of the tree, so the reason is
    // announced once rather than twice in two different wordings.
    expect(screen.getByText('IPv6 cannot be allowed')).toHaveAttribute('aria-hidden', 'true')
  })

  /**
   * THE RESERVATION MUST BE SURVIVABLE, and nothing rendered the band unproven.
   *
   * Opening the confirm box grows the band; the growth trips a bounds re-proof;
   * an unproven band hides its controls with `visibility: hidden`. Hiding the
   * element that holds focus makes Chromium reset focus to `<body>` — so the
   * irreversible question went invisible for up to 300 ms and came back with the
   * Tab trap inert, because the trap only fires on keys the box receives.
   *
   * Dropping the confirm from the reservation was the other candidate fix and is
   * the wrong one: opening the box IS the growth that opens a new epoch, so it
   * is the element most likely to be sitting over ground the page held one frame
   * ago — which is exactly where an irreversible Allow must not be clickable.
   */
  it('returns focus to the confirm box when the band proves itself again', async () => {
    const user = userEvent.setup()
    const props = {
      blockedHosts: [host('a.example.com')],
      allowedHosts: [],
      onApprove: vi.fn(async () => ok)
    }
    const { rerender } = render(<PreviewChromeBand {...props} controlsAllowed />)

    await user.click(screen.getByTestId('preview-band-chip'))
    await user.click(screen.getByRole('button', { name: 'Allow https://a.example.com' }))
    const box = screen.getByRole('alertdialog')
    expect(box).toHaveFocus()

    // The band grows, the page has not proved it moved, the controls go hidden.
    rerender(<PreviewChromeBand {...props} controlsAllowed={false} />)
    box.blur()
    expect(box).not.toHaveFocus()

    // The page acks, the controls come back — and so does focus.
    rerender(<PreviewChromeBand {...props} controlsAllowed />)
    expect(screen.getByRole('alertdialog')).toHaveFocus()
  })

  it('names each Allow button after its host', async () => {
    // Four buttons all reading "Allow" is a screen-reader dead end.
    const user = userEvent.setup()
    renderBand({ blockedHosts: [host('a.example.com'), host('b.example.com')] })
    await user.click(screen.getByTestId('preview-band-chip'))

    expect(screen.getByRole('button', { name: 'Allow https://a.example.com' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Allow https://b.example.com' })).toBeInTheDocument()
  })

  it('keeps the chip in sync with the list', async () => {
    const user = userEvent.setup()
    renderBand({ blockedHosts: [host('a.example.com')] })
    const chip = screen.getByTestId('preview-band-chip')

    expect(chip).toHaveAttribute('aria-expanded', 'false')
    await user.click(chip)
    expect(chip).toHaveAttribute('aria-expanded', 'true')
    expect(chip).toHaveAttribute('aria-controls')
  })

  it('opening with the KEYBOARD focuses the first Allow; with the mouse it does not', async () => {
    // Keyboard activation of a <button> reports `detail === 0`; a pointer press
    // reports 1 or more. That is the only way to tell them apart in one handler.
    //
    // TRAP: `fireEvent.click` also reports 0, so it would look like a keyboard
    // open. These must use `userEvent`.
    const user = userEvent.setup()
    const { unmount } = renderBand({ blockedHosts: [host('a.example.com')] })

    await user.click(screen.getByTestId('preview-band-chip'))
    expect(document.activeElement).toBe(screen.getByTestId('preview-band-chip'))
    unmount()

    renderBand({ blockedHosts: [host('a.example.com')] })
    screen.getByTestId('preview-band-chip').focus()
    await user.keyboard('{Enter}')
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Allow https://a.example.com' })
      )
    )
  })

  it('Allow opens the question and does not answer it', async () => {
    const user = userEvent.setup()
    const { onApprove } = renderBand({ blockedHosts: [host('a.example.com', ['font'])] })
    await user.click(screen.getByTestId('preview-band-chip'))
    await user.click(screen.getByRole('button', { name: 'Allow https://a.example.com' }))

    const box = screen.getByRole('alertdialog')
    expect(box).toBeInTheDocument()
    // The honest sentence: the kind says what it was refused FOR, and the body
    // says the grant is not limited to that.
    expect(box).toHaveTextContent(/blocked for a font/)
    expect(box).toHaveTextContent(/run code and send data/)
    expect(box).toHaveTextContent(/Erfana cannot undo it/)
    // Nothing has been written.
    expect(onApprove).not.toHaveBeenCalled()
  })

  it('focuses the confirm CONTAINER, never the Confirm button', async () => {
    // Confirm is irreversible, so a stray Return or a key repeat from the press
    // that opened this must not land on it. Focusing the container also makes a
    // screen reader read the whole consequence rather than "Confirm, button".
    const user = userEvent.setup()
    renderBand({ blockedHosts: [host('a.example.com')] })
    await user.click(screen.getByTestId('preview-band-chip'))
    await user.click(screen.getByRole('button', { name: 'Allow https://a.example.com' }))

    const box = screen.getByRole('alertdialog')
    await waitFor(() => expect(document.activeElement).toBe(box))
    expect(document.activeElement).not.toBe(within(box).getByRole('button', { name: 'Confirm' }))
  })

  it('does NOT claim aria-modal', async () => {
    // Nothing outside the box is made inert, so the claim would be false — and
    // the band's live region is a SIBLING of the box, so an aria-modal subtree
    // would hide the "Approving…" announcement at the moment it matters.
    const user = userEvent.setup()
    renderBand({ blockedHosts: [host('a.example.com')] })
    await user.click(screen.getByTestId('preview-band-chip'))
    await user.click(screen.getByRole('button', { name: 'Allow https://a.example.com' }))

    expect(screen.getByRole('alertdialog')).not.toHaveAttribute('aria-modal')
  })

  it('puts Cancel first, so the first Tab from the container is the safe one', async () => {
    const user = userEvent.setup()
    renderBand({ blockedHosts: [host('a.example.com')] })
    await user.click(screen.getByTestId('preview-band-chip'))
    await user.click(screen.getByRole('button', { name: 'Allow https://a.example.com' }))

    const buttons = within(screen.getByRole('alertdialog')).getAllByRole('button')
    expect(buttons[0]).toHaveTextContent('Cancel')
    expect(buttons[1]).toHaveTextContent('Confirm')
  })

  it('steps the other rows aside while a question is open', async () => {
    // Found by clicking the card: with every row present the confirm block was
    // clipped by the scroll clamp and its buttons sat off-screen — an
    // irreversible question with no visible way to answer it.
    const user = userEvent.setup()
    renderBand({
      blockedHosts: [host('a.example.com'), host('b.example.com')],
      allowedHosts: ['https://old.example.com']
    })
    await user.click(screen.getByTestId('preview-band-chip'))
    await user.click(screen.getByRole('button', { name: 'Allow https://a.example.com' }))

    expect(screen.getByText('Approving')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Allow https://b.example.com' })).not.toBeInTheDocument()
    expect(screen.queryByText('Allowed in this project')).not.toBeInTheDocument()
  })

  it('announces the approval and asks main to write it', async () => {
    const user = userEvent.setup()
    const { container, onApprove } = renderBand({ blockedHosts: [host('a.example.com')] })
    await user.click(screen.getByTestId('preview-band-chip'))
    await user.click(screen.getByRole('button', { name: 'Allow https://a.example.com' }))
    await user.click(screen.getByRole('button', { name: 'Confirm' }))

    expect(onApprove).toHaveBeenCalledWith('https://a.example.com')
    await waitFor(() =>
      expect(container.querySelector('.erf-band__announce')?.textContent).toMatch(
        /is now allowed in this project/
      )
    )
  })

  /**
   * The same rule when the call never comes back at all.
   *
   * On Windows the `approveHost` invoke did not settle (2026-09-03): the write
   * had landed, the grant was live, and the band still sat on "Saving…" for
   * good. Main is time-boxed now, but the renderer keeps its own deadline so no
   * main-side path can strand it again. The late answer, when it arrives, must
   * not overwrite what the reader was already told.
   */
  it('clears its deadline timer when the panel unmounts mid-approval', async () => {
    // Without this the 10 s timer outlived the component, holding the closure
    // and dispatching into an unmounted reducer.
    const user = userEvent.setup()
    const onApprove = vi.fn(() => new Promise<PreviewApproveResult>(() => undefined))
    const { unmount } = render(
      <PreviewChromeBand
        blockedHosts={[host('a.example.com')]}
        allowedHosts={[]}
        onApprove={onApprove}
        approveDeadlineMs={60000}
      />
    )
    await user.click(screen.getByTestId('preview-band-chip'))
    await user.click(screen.getByRole('button', { name: 'Allow https://a.example.com' }))
    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(onApprove).toHaveBeenCalledTimes(1)

    const clearSpy = vi.spyOn(globalThis, 'clearTimeout')
    const before = clearSpy.mock.calls.length
    unmount()
    expect(clearSpy.mock.calls.length).toBeGreaterThan(before)
    clearSpy.mockRestore()
  })

  it('gives up waiting after its deadline: says the grant is saved, and the row is back', async () => {
    const user = userEvent.setup()
    let resolveLate: (result: PreviewApproveResult) => void = () => undefined
    const onApprove = vi.fn(
      () =>
        new Promise<PreviewApproveResult>((resolve) => {
          resolveLate = resolve
        })
    )
    const { container } = render(
      <PreviewChromeBand
        blockedHosts={[host('a.example.com')]}
        allowedHosts={[]}
        onApprove={onApprove}
        approveDeadlineMs={40}
      />
    )
    await user.click(screen.getByTestId('preview-band-chip'))
    await user.click(screen.getByRole('button', { name: 'Allow https://a.example.com' }))
    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(onApprove).toHaveBeenCalledTimes(1)

    await waitFor(() =>
      expect(container.querySelector('.erf-band__announce')?.textContent).toMatch(/did not confirm/)
    )
    expect(screen.getByText('Saved — reload to apply')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Allow https://a.example.com' })).toBeInTheDocument()

    // The late answer must not overwrite what the reader was already told.
    await act(async () => {
      resolveLate(ok)
      await Promise.resolve()
    })
    expect(container.querySelector('.erf-band__announce')?.textContent).toMatch(/did not confirm/)
  })

  /**
   * The same rule when the call REJECTS rather than returning a failure.
   *
   * `bandReducer` ignores every action while `mode.kind === 'approving'` except
   * `approveSucceeded` and `approveFailed`. A rejected promise dispatched
   * neither, so the band sat on "Saving…" forever: Cancel dead, Escape dead, the
   * chip unable to collapse the list, and nothing but closing the tab to escape
   * it. `approveHost` is an `invoke` whose handler catches everything, so the
   * paths are narrow — main tearing down mid-invoke, a handler unregistered —
   * but a permanent dead end is too high a price for a narrow path.
   */
  it('recovers when the approve call rejects instead of returning a failure', async () => {
    const user = userEvent.setup()
    const onApprove = vi.fn(async (): Promise<PreviewApproveResult> => {
      throw new Error('the handler went away mid-invoke')
    })
    render(
      <PreviewChromeBand
        blockedHosts={[host('a.example.com')]}
        allowedHosts={[]}
        onApprove={onApprove}
      />
    )

    await user.click(screen.getByTestId('preview-band-chip'))
    await user.click(screen.getByRole('button', { name: 'Allow https://a.example.com' }))
    await user.click(screen.getByRole('button', { name: 'Confirm' }))

    // It reports the failure rather than hanging on "Saving…".
    await waitFor(() => expect(screen.getByText('Not saved')).toBeInTheDocument())
    expect(screen.queryByText('Saving…')).toBeNull()
    // And the band is USABLE again — the row offers its button back.
    expect(
      screen.getByRole('button', { name: 'Allow https://a.example.com' })
    ).toBeInTheDocument()
  })

  it('brings the row BACK when the write fails, and keeps the failure on the chip', async () => {
    // A host shown as allowed but not persisted is a lie that survives a
    // restart. This state was unreachable in the card until a control was added
    // to force it — `failed` was only ever assigned null.
    const user = userEvent.setup()
    const onApprove = vi.fn(
      async (): Promise<PreviewApproveResult> => ({
        ok: false,
        errorCode: ErrorCode.PREVIEW_ALLOWLIST_FULL
      })
    )
    const { container } = render(
      <PreviewChromeBand
        blockedHosts={[host('a.example.com')]}
        allowedHosts={[]}
        onApprove={onApprove}
      />
    )

    await user.click(screen.getByTestId('preview-band-chip'))
    await user.click(screen.getByRole('button', { name: 'Allow https://a.example.com' }))
    await user.click(screen.getByRole('button', { name: 'Confirm' }))

    await waitFor(() => expect(screen.getByText('Not saved — list full')).toBeInTheDocument())
    // The row is offerable again.
    expect(screen.getByRole('button', { name: 'Allow https://a.example.com' })).toBeInTheDocument()
    // And the chip carries the failure, so collapsing cannot hide it.
    const chip = screen.getByTestId('preview-band-chip')
    expect(chip.className).toContain('erf-band__chip--failed')
    await user.click(chip)
    expect(container.querySelector('.erf-band__list')).toHaveAttribute('hidden')
    expect(chip.className).toContain('erf-band__chip--failed')
  })

  it('renders the paused strip only when the page is being held back', () => {
    const { container, rerender } = renderBand()
    expect(container.querySelector('.erf-band__paused')).toHaveAttribute('hidden')

    rerender(
      <PreviewChromeBand blockedHosts={[]} allowedHosts={[]} paused onApprove={vi.fn(async () => ok)} />
    )
    expect(container.querySelector('.erf-band__paused')).not.toHaveAttribute('hidden')
    expect(container.textContent).toContain('Paused the page so this list cannot be covered')
  })

  it('says so when main stopped listing hosts', async () => {
    const user = userEvent.setup()
    renderBand({ blockedHosts: [host('a.example.com')], blockedHostsTruncated: true })
    await user.click(screen.getByTestId('preview-band-chip'))
    expect(screen.getByText(/Only the first hosts are listed/)).toBeInTheDocument()
  })

  it('shows the empty state when a page asked for nothing but the list is opened', async () => {
    const user = userEvent.setup()
    renderBand()
    await user.click(screen.getByTestId('preview-band-chip'))
    expect(screen.getByText('No remote hosts requested')).toBeInTheDocument()
  })
})

describe('PreviewChromeBand — what an unencrypted origin has to say', () => {
  it('warns that an http grant is readable and rewritable in transit', async () => {
    // NOT a prediction that it will fail to load. Measured in Electron 39 an
    // http subresource inside a preview is not refused as mixed content, because
    // the document sits at an opaque origin — see
    // docs/designs/html-preview/108-http-and-ipv6-in-the-preview.md. So the honest warning is
    // what plaintext costs, not a guess about whether the grant works.
    const user = userEvent.setup()
    renderBand({ blockedHosts: [host('http://dev.example.com:3000')] })
    await user.click(screen.getByTestId('preview-band-chip'))
    await user.click(screen.getByRole('button', { name: 'Allow http://dev.example.com:3000' }))

    expect(screen.getByText(/not encrypted/i)).toBeInTheDocument()
  })

  it('says nothing about encryption for an https origin', async () => {
    // A warning that appears everywhere is a warning nobody reads.
    const user = userEvent.setup()
    renderBand({ blockedHosts: [host('https://cdn.example.com')] })
    await user.click(screen.getByTestId('preview-band-chip'))
    await user.click(screen.getByRole('button', { name: 'Allow https://cdn.example.com' }))

    expect(screen.queryByText(/not encrypted/i)).not.toBeInTheDocument()
  })

  it('explains the one row that still has no button', async () => {
    // Every policy refusal is gone; this one is the mechanism's limit, so it
    // states a reason rather than showing a blank "cannot".
    const user = userEvent.setup()
    renderBand({ blockedHosts: [host('http://[::1]:9000', ['script'], false)] })
    await user.click(screen.getByTestId('preview-band-chip'))

    expect(screen.getByText('IPv6 cannot be allowed')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Allow http/ })).not.toBeInTheDocument()
  })
})

describe('PreviewChromeBand – the app tooltip on its tools (#530, audit A12)', () => {
  function withPortal(run: (portalRoot: HTMLElement) => void): void {
    const portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
    try {
      run(portalRoot)
    } finally {
      portalRoot.remove()
    }
  }

  it('no tool in the bar carries a native title', () => {
    renderBand({ onFind: vi.fn(), onExportPdf: vi.fn(), onOpenInBrowser: vi.fn(), onOpenInBrowserTab: vi.fn(), previewFileName: 'a.html' })
    for (const tool of within(screen.getByRole('toolbar', { name: 'Preview' })).getAllByRole('button')) {
      expect(tool).not.toHaveAttribute('title')
    }
  })

  it('shows a tool’s tooltip on keyboard focus, drawn in #portal-root', () => {
    mockIsMacOS.mockReturnValue(true)
    withPortal((portalRoot) => {
      renderBand({ onFind: vi.fn() })
      act(() => screen.getByTestId('preview-band-find').focus())
      const tip = screen.getByRole('tooltip')
      expect(tip).toHaveTextContent('Find ⌘F')
      expect(portalRoot).toContainElement(tip)
    })
  })

  it('covers tools passed through the leading slot', () => {
    withPortal(() => {
      renderBand({ leadingTools: <button type="button" aria-label="Slot tool" data-tip="From the slot" /> })
      act(() => screen.getByRole('button', { name: 'Slot tool' }).focus())
      expect(screen.getByRole('tooltip')).toHaveTextContent('From the slot')
    })
  })

  it('in Select mode one Esc hides a focus tooltip and still reaches the panel', () => {
    withPortal(() => {
      const routed = vi.fn()
      render(
        <div onKeyDown={(event) => event.key === 'Escape' && !event.defaultPrevented && routed()}>
          <PreviewChromeBand blockedHosts={[]} allowedHosts={[]} onApprove={vi.fn(async () => ok)} onFind={vi.fn()} tooltipEscRoutes />
        </div>
      )
      const find = screen.getByTestId('preview-band-find')
      act(() => find.focus())
      expect(screen.getByRole('tooltip')).toBeInTheDocument()
      fireEvent.keyDown(find, { key: 'Escape' })
      expect(screen.queryByRole('tooltip')).toBeNull()
      expect(routed).toHaveBeenCalledOnce()
    })
  })

  it('outside Select mode the first Esc is the tooltip’s alone', () => {
    withPortal(() => {
      const routed = vi.fn()
      render(
        <div onKeyDown={(event) => event.key === 'Escape' && !event.defaultPrevented && routed()}>
          <PreviewChromeBand blockedHosts={[]} allowedHosts={[]} onApprove={vi.fn(async () => ok)} onFind={vi.fn()} />
        </div>
      )
      const find = screen.getByTestId('preview-band-find')
      act(() => find.focus())
      fireEvent.keyDown(find, { key: 'Escape' })
      expect(screen.queryByRole('tooltip')).toBeNull()
      expect(routed).not.toHaveBeenCalled()
    })
  })
})
