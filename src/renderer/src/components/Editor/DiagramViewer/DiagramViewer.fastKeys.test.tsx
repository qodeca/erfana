// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Zoom keys pressed faster than React draws: every press is one step. */
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useDiagramViewerStore } from '../../../stores/useDiagramViewerStore'
import { DiagramViewer } from './DiagramViewer'

const WIDTH = 100
const STEP = 1.2
/** The most steps that stay under the largest zoom, 500%. */
const PRESSES = 8

vi.mock('./ChatBubble', () => ({ ChatBubble: () => null }))

beforeEach(() => {
  const root = document.createElement('div')
  root.id = 'portal-root'
  document.body.appendChild(root)
  // jsdom has no layout: this is the size the viewer reads from the drawing
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, WIDTH, WIDTH))
})
afterEach(() => {
  vi.restoreAllMocks()
  act(() => useDiagramViewerStore.setState({ isOpen: false }))
  document.getElementById('portal-root')?.remove()
})

it('counts every press that arrives before the first redraw', () => {
  useDiagramViewerStore.setState({ isOpen: true, svgContent: `<svg width="${WIDTH}" height="${WIDTH}"></svg>` })
  render(<DiagramViewer />)
  const svg = screen.getByRole('dialog').querySelector('.diagram-viewer-svg-container svg')
  if (!svg) throw new Error('no svg')
  act(() => {
    for (let press = 0; press < PRESSES; press++) document.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }))
  })
  expect(Number(svg.getAttribute('width'))).toBeCloseTo(WIDTH * STEP ** PRESSES, 5)
})
