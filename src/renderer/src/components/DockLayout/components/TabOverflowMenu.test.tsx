// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The button for hidden tabs opens the shared menu, not dockview's own list (DT-031), by mouse and by keyboard. */
import { act, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { DockviewReact, type DockviewApi } from 'dockview'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useProjectManagementContextSafe } from '../../../context/ProjectManagementContext'
import { useProjectStore } from '../../../stores/useProjectStore'
import { useActiveTabInView } from '../hooks/useActiveTabInView'
import { TabOverflowMenu } from './TabOverflowMenu'

vi.mock('../../../context/ProjectManagementContext', () => ({ useProjectManagementContextSafe: vi.fn() }))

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
      <div className="dv-right-actions-container">
        <div className="dv-tabs-overflow-dropdown-root" ref={(node) => node?.addEventListener('click', dockviewList)}>
          <span>1</span>
        </div>
      </div>
      <TabOverflowMenu areaRef={areaRef} />
    </div>
  )
}

const setActive = vi.fn()
const panel = (id: string, title: string, filePath?: string, contentComponent = 'markdownPreview'): unknown => ({
  id,
  title,
  params: { filePath },
  view: { contentComponent },
  api: { isActive: false, setActive }
})
const button = (): HTMLElement => screen.getByRole('button', { name: 'Hidden tabs' })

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
    expect(screen.getByRole('menu', { name: 'Hidden tabs' })).toBeInTheDocument()
    fireEvent.click(screen.getByText('1'))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  describe('two hidden tabs that look the same', () => {
    /** The names in the menu when all of `panels` are hidden. */
    function namesOf(projectPath: string | null, ...panels: unknown[]): (string | null)[] {
      vi.mocked(useProjectManagementContextSafe).mockReturnValue({ projectPath } as never)
      // The strip's third tab and those after it are the hidden ones
      useProjectStore.setState({ dockviewApi: { panels: [panel('a', 'a.md'), panel('b', 'b.md'), ...panels] } as never })
      const { container } = render(<Area />)
      const strip = container.querySelector('.dv-tabs-container')!
      for (let index = 1; index < panels.length; index++) strip.append(strip.lastElementChild!.cloneNode())
      fireEvent.click(button())
      return screen.getAllByRole('menuitem').map((item) => item.textContent)
    }

    it('name their folder in the project, and the others keep their name', () => {
      expect(
        namesOf('/proj', panel('1', 'index.md', '/proj/docs/api/index.md'), panel('2', 'index.md', '/proj/index.md'), panel('3', 'c.md', '/proj/docs/c.md'))
      ).toEqual(['index.md – docs/api', 'index.md', 'c.md'])
    })

    it('name the whole folder of a file outside the project', () => {
      expect(namesOf('/proj', panel('1', 'n.md', '/proj/a/n.md'), panel('2', 'n.md', '/other/n.md'))).toEqual(['n.md – a', 'n.md – /other'])
    })

    it('work with Windows paths', () => {
      expect(namesOf('C:\\proj', panel('1', 'n.md', 'C:\\proj\\a\\n.md'), panel('2', 'n.md', 'C:\\proj\\b\\n.md'))).toEqual(['n.md – a', 'n.md – b'])
    })

    it('stay as they are when the icon tells them apart', () => {
      expect(namesOf('/proj', panel('1', 'n.md', '/proj/a/n.md'), panel('2', 'n.md', '/proj/a/n.md', 'editor'))).toEqual(['n.md', 'n.md'])
    })
  })

  describe('by keyboard', () => {
    it('is a menu button in the tab order', () => {
      render(<Area />)
      expect(button()).toHaveAttribute('tabindex', '0')
      expect(button()).toHaveAttribute('aria-haspopup', 'menu')
      expect(button()).toHaveAttribute('aria-expanded', 'false')
    })

    it.each(['Enter', ' '])('opens on "%s", and Escape closes it and gives the focus back', (key) => {
      render(<Area />)
      button().focus()
      fireEvent.keyDown(button(), { key })
      expect(screen.getByRole('menuitem')).toHaveFocus()
      expect(button()).toHaveAttribute('aria-expanded', 'true')

      fireEvent.keyDown(screen.getByRole('menuitem'), { key: 'Escape' })
      expect(screen.queryByRole('menu')).toBeNull()
      expect(button()).toHaveFocus()
      expect(button()).toHaveAttribute('aria-expanded', 'false')
      expect(button()).toHaveAttribute('tabindex', '0')
    })

    it('a held key does not open it, nor scroll', () => {
      render(<Area />)
      const held = createEvent.keyDown(button(), { key: ' ', repeat: true })
      fireEvent(button(), held)
      expect(screen.queryByRole('menu')).toBeNull()
      expect(held.defaultPrevented).toBe(true)
    })
  })

  it("dresses each button the real dockview makes, and its number follows a tab's width", async () => {
    let api: DockviewApi | undefined
    const resized: (() => void)[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(heard: () => void) {
          resized.push(heard)
        }
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      }
    )
    function RealArea(): JSX.Element {
      const areaRef = useRef<HTMLDivElement>(null)
      useActiveTabInView(areaRef)
      return (
        <div ref={areaRef}>
          <DockviewReact
            components={{ page: () => null }}
            onReady={(event) => {
              api = event.api
              for (const id of ['a', 'b', 'c']) event.api.addPanel({ id, component: 'page', inactive: id !== 'a' })
            }}
          />
          <TabOverflowMenu areaRef={areaRef} />
        </div>
      )
    }
    const { container } = render(<RealArea />)
    expect(api?.panels).toHaveLength(3)
    const strip = container.querySelector<HTMLElement>('.dv-tabs-container')!
    /** Three tabs of `width` in a strip of 200 px, and a tab is told its size changed. */
    const lay = async (width: number): Promise<void> => {
      strip.dataset.width = '200'
      Object.defineProperties(strip, {
        scrollWidth: { configurable: true, value: Math.max(200, width * 3) },
        clientWidth: { configurable: true, value: 200 }
      })
      ;[...strip.children].forEach((tab, index) => Object.assign((tab as HTMLElement).dataset, { left: String(index * width), width: String(width) }))
      await act(async () => resized.forEach((heard) => heard()))
    }
    try {
      for (const [width, count] of [[100, '1'], [150, '2']] as const) {
        await lay(width)
        expect(button()).toHaveTextContent(count)
        expect(button()).toHaveAttribute('tabindex', '0')
      }
      await lay(50)
      expect(screen.queryByRole('button', { name: 'Hidden tabs' })).toBeNull()
      await lay(100)
      expect(button()).toHaveAttribute('aria-haspopup', 'menu')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
