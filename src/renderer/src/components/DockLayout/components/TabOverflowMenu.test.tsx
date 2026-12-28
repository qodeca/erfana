// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The button for hidden tabs opens the shared menu, not dockview's own list (DT-031). */
import { fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useProjectStore } from '../../../stores/useProjectStore'
import { TabOverflowMenu } from './TabOverflowMenu'

const dockviewList = vi.fn()

/** The parts of dockview's strip the menu reads: three tabs of 100 px in a strip of 200 px. */
function Area(): JSX.Element {
  const areaRef = useRef<HTMLDivElement>(null)
  return (
    <div ref={areaRef}>
      <div className="dv-tabs-container" data-width={200}>
        {[0, 100, 200].map((left) => (
          <div key={left} data-left={left} data-width={100} />
        ))}
      </div>
      <div className="dv-tabs-overflow-dropdown-root" ref={(node) => node?.addEventListener('click', dockviewList)}>
        <span>1</span>
      </div>
      <TabOverflowMenu areaRef={areaRef} />
    </div>
  )
}

const setActive = vi.fn()
const panel = (id: string, title: string): unknown => ({
  id,
  title,
  view: { contentComponent: 'markdownPreview' },
  api: { isActive: false, setActive }
})

describe('TabOverflowMenu', () => {
  beforeEach(() => {
    document.body.append(Object.assign(document.createElement('div'), { id: 'portal-root' }))
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const { left = '0', width = '0' } = (this as HTMLElement).dataset
      return new DOMRect(Number(left), 0, Number(width), 40)
    })
    useProjectStore.setState({ dockviewApi: { panels: [panel('a', 'a.md'), panel('b', 'b.md'), panel('c', 'c.md')] } as never })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    useProjectStore.setState({ dockviewApi: null })
    document.getElementById('portal-root')?.remove()
    dockviewList.mockClear()
    setActive.mockClear()
  })

  it('lists only the tabs that do not fit, and picks one', () => {
    render(<Area />)
    fireEvent.click(screen.getByText('1'))
    expect(dockviewList).not.toHaveBeenCalled()
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['c.md'])
    fireEvent.click(screen.getByRole('menuitem'))
    expect(setActive).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('closes on a second click on the button', () => {
    render(<Area />)
    fireEvent.click(screen.getByText('1'))
    fireEvent.click(screen.getByText('1'))
    expect(screen.queryByRole('menu')).toBeNull()
  })
})
