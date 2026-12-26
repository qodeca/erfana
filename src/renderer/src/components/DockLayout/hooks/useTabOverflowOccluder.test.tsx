// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** The list of tabs that do not fit hides a live page while it is open. */
import { act, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { useOverlayOccluderStore } from '../../../stores/useOverlayOccluderStore'
import { useTabOverflowOccluder } from './useTabOverflowOccluder'

/** The editor area, with dockview's popover anchor in it (or not). */
function Area({ anchor = true }: { anchor?: boolean }): JSX.Element {
  const areaRef = useRef<HTMLDivElement>(null)
  useTabOverflowOccluder(areaRef)
  return (
    <div ref={areaRef}>
      <div data-testid="tabs" />
      {anchor && <div className="dv-popover-anchor" />}
    </div>
  )
}

const occluded = (): boolean => useOverlayOccluderStore.getState().isOccluded()

/** Change the DOM as dockview does, and let the observer hear it. */
async function change(body: () => void): Promise<void> {
  await act(async () => {
    body()
    await Promise.resolve()
  })
}

describe('useTabOverflowOccluder', () => {
  beforeEach(() => useOverlayOccluderStore.getState().reset())
  afterEach(() => useOverlayOccluderStore.getState().reset())

  it('covers the page from the moment the list opens until it closes', async () => {
    const { container } = render(<Area />)
    const anchor = container.querySelector('.dv-popover-anchor')!
    expect(occluded()).toBe(false)

    const list = document.createElement('div')
    await change(() => anchor.append(list))
    expect(occluded()).toBe(true)

    await change(() => list.remove())
    expect(occluded()).toBe(false)
  })

  it('ignores every other change in the editor area', async () => {
    const { getByTestId } = render(<Area />)
    await change(() => getByTestId('tabs').append(document.createElement('div')))
    expect(occluded()).toBe(false)
  })

  it('lets the page go when the editor area goes with the list open', async () => {
    const { container, unmount } = render(<Area />)
    await change(() => container.querySelector('.dv-popover-anchor')!.append(document.createElement('div')))
    unmount()
    expect(occluded()).toBe(false)
  })

  it('does nothing without an anchor', () => {
    render(<Area anchor={false} />)
    expect(occluded()).toBe(false)
  })
})
