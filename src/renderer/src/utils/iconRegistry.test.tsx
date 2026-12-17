// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for iconRegistry.tsx
 */

import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import {
  getIcon,
  isValidIcon,
  renderIcon,
  getAllIconNames,
  DEFAULT_ICON_PROPS,
  LARGE_ICON_PROPS
} from './iconRegistry'

describe('iconRegistry', () => {
  describe('getIcon()', () => {
    it('should return and render lightbulb icon', () => {
      const Icon = getIcon('lightbulb')
      expect(Icon).toBeDefined()
      const { container } = render(<Icon size={14} />)
      expect(container.querySelector('svg')).toBeInTheDocument()
    })

    it('should return and render pencil icon', () => {
      const Icon = getIcon('pencil')
      expect(Icon).toBeDefined()
      const { container } = render(<Icon size={14} />)
      expect(container.querySelector('svg')).toBeInTheDocument()
    })

    it('should return and render help-circle icon', () => {
      const Icon = getIcon('help-circle')
      expect(Icon).toBeDefined()
      const { container } = render(<Icon size={14} />)
      expect(container.querySelector('svg')).toBeInTheDocument()
    })

    it('should return and render square-terminal icon', () => {
      const Icon = getIcon('square-terminal')
      expect(Icon).toBeDefined()
      const { container } = render(<Icon size={14} />)
      expect(container.querySelector('svg')).toBeInTheDocument()
    })

    it('should return fallback component for unknown icon', () => {
      const Icon = getIcon('unknown-icon')
      expect(Icon).toBeDefined()
      // Fallback should still render
      const { container } = render(<Icon size={14} />)
      expect(container.querySelector('svg')).toBeInTheDocument()
    })

    it('should return fallback for empty string', () => {
      const Icon = getIcon('')
      expect(Icon).toBeDefined()
      const { container } = render(<Icon size={14} />)
      expect(container.querySelector('svg')).toBeInTheDocument()
    })
  })

  describe('isValidIcon()', () => {
    it('should return true for valid icon names', () => {
      expect(isValidIcon('lightbulb')).toBe(true)
      expect(isValidIcon('pencil')).toBe(true)
      expect(isValidIcon('help-circle')).toBe(true)
      expect(isValidIcon('square-terminal')).toBe(true)
      expect(isValidIcon('message-circle')).toBe(true)
    })

    // #530: the menu icons they stood for were replaced (A1); nothing else drew them.
    it('no longer registers the retired prompt icons', () => {
      expect(isValidIcon('maximize2')).toBe(false)
      expect(isValidIcon('edit-3')).toBe(false)
      expect(isValidIcon('sparkles')).toBe(false)
    })

    it('should return false for invalid icon names', () => {
      expect(isValidIcon('unknown')).toBe(false)
      expect(isValidIcon('')).toBe(false)
      expect(isValidIcon('not-an-icon')).toBe(false)
    })
  })

  describe('renderIcon()', () => {
    it('should render a valid icon', () => {
      const { container } = render(<>{renderIcon('lightbulb')}</>)
      const svg = container.querySelector('svg')
      expect(svg).toBeInTheDocument()
    })

    it('should apply default props', () => {
      const { container } = render(<>{renderIcon('pencil')}</>)
      const svg = container.querySelector('svg')
      expect(svg).toHaveAttribute('width', String(DEFAULT_ICON_PROPS.size))
      expect(svg).toHaveAttribute('height', String(DEFAULT_ICON_PROPS.size))
    })

    it('should allow custom props to override defaults', () => {
      const { container } = render(<>{renderIcon('square-terminal', { size: 24 })}</>)
      const svg = container.querySelector('svg')
      expect(svg).toHaveAttribute('width', '24')
      expect(svg).toHaveAttribute('height', '24')
    })

    it('should render fallback for unknown icon', () => {
      const { container } = render(<>{renderIcon('unknown-icon')}</>)
      const svg = container.querySelector('svg')
      expect(svg).toBeInTheDocument()
    })
  })

  describe('getAllIconNames()', () => {
    it('should return array of icon names', () => {
      const names = getAllIconNames()
      expect(Array.isArray(names)).toBe(true)
      expect(names.length).toBeGreaterThan(0)
    })

    it('should include common icons', () => {
      const names = getAllIconNames()
      expect(names).toContain('lightbulb')
      expect(names).toContain('pencil')
      expect(names).toContain('help-circle')
      expect(names).toContain('square-terminal')
    })

    it('should include all registered icons', () => {
      const names = getAllIconNames()
      expect(names).toContain('minimize2')
      expect(names).toContain('refresh')
      expect(names).toContain('copy')
      expect(names).toContain('message-circle')
      expect(names).toContain('file-text')
      expect(names).toContain('alert-circle')
    })
  })

  describe('Select mode UAT icon set (#530, owner-approved)', () => {
    const UAT_ICONS = [
      'lightbulb',
      'message-circle-question-mark',
      'pencil',
      'square-terminal',
      'message-square-plus',
      'message-square-text',
      'globe',
      'plus',
      'minus',
      'eraser',
      'trash-2',
      'history',
      'search',
      'code-xml',
      'external-link',
      'circle-x',
      'chart-network',
      'text-select'
    ] as const

    it.each(UAT_ICONS)('registers %s with its own glyph, not the fallback', (name) => {
      expect(isValidIcon(name)).toBe(true)
      expect(getIcon(name)).not.toBe(getIcon('unknown-icon'))
      const { container } = render(<>{renderIcon(name)}</>)
      expect(container.querySelector('svg')).toBeInTheDocument()
    })
  })

  describe('icon props constants', () => {
    it('should have default props with size 14', () => {
      expect(DEFAULT_ICON_PROPS.size).toBe(14)
      expect(DEFAULT_ICON_PROPS.strokeWidth).toBe(2)
    })

    it('should have large props with size 18', () => {
      expect(LARGE_ICON_PROPS.size).toBe(18)
      expect(LARGE_ICON_PROPS.strokeWidth).toBe(2)
    })
  })
})
