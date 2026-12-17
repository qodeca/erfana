// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The Markdown dialog's picture (#530 slice 6, QG SEC-13): a stripped copy of
 * the rendered block – nothing in it can run, load a frame, take input or
 * focus, and it is never read out.
 */
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { BOXED_TAGS, BlockPicture, cloneBlock } from './blockPicture'

/** A block built with DOM calls only – no HTML parsing sink in the Comments folder. */
function block(): HTMLElement {
  const root = document.createElement('div')
  root.id = 'block-1'
  root.setAttribute('onclick', 'alert(1)')
  root.tabIndex = 0
  const text = document.createElement('p')
  text.textContent = 'Hello'
  text.setAttribute('contenteditable', 'true')
  text.setAttribute('onmouseover', 'x()')
  const script = document.createElement('script')
  script.textContent = 'window.ran = true'
  const style = document.createElement('style')
  style.textContent = 'body { display: none }'
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  const template = document.createElement('template')
  const input = document.createElement('input')
  input.name = 'q'
  input.autofocus = true
  const button = document.createElement('button')
  button.textContent = 'Go'
  const form = document.createElement('form')
  const video = document.createElement('video')
  video.autoplay = true
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.append(document.createElementNS('http://www.w3.org/2000/svg', 'script'))
  root.append(text, script, style, link, template, input, button, form, video, svg)
  return root
}

describe('cloneBlock (QG SEC-13)', () => {
  it('drops what could run or restyle the window – an SVG script too', () => {
    const copy = cloneBlock(block())
    for (const tag of ['script', 'style', 'link', 'template']) expect(copy.getElementsByTagName(tag), tag).toHaveLength(0)
    expect(copy.querySelector('svg')?.childElementCount).toBe(0)
  })

  it('boxes what could load or take input, at its size', () => {
    // Frames and embedded documents are boxed too; the fixture builds none (the source lint bans creating them).
    expect(BOXED_TAGS).toEqual(expect.arrayContaining(['IFRAME', 'OBJECT', 'EMBED']))
    const copy = cloneBlock(block())
    for (const tag of ['input', 'button', 'form']) expect(copy.getElementsByTagName(tag), tag).toHaveLength(0)
    expect(copy.querySelectorAll('.erf-block-picture__box')).toHaveLength(3)
    expect((copy.querySelector('.erf-block-picture__box') as HTMLElement).style.width).toBe('0px')
  })

  it('strips ids, handlers, focus and editing, and stops media from playing or loading', () => {
    const copy = cloneBlock(block())
    for (const element of [copy, ...copy.querySelectorAll('*')]) {
      for (const name of ['id', 'name', 'autofocus', 'tabindex', 'contenteditable', 'autoplay']) expect(element.hasAttribute(name), name).toBe(false)
      expect([...element.attributes].some(attribute => attribute.name.startsWith('on'))).toBe(false)
    }
    const video = copy.querySelector('video') as HTMLVideoElement
    expect(video.autoplay).toBe(false)
    expect(video.getAttribute('preload')).toBe('none')
    expect(copy.querySelector('p')).toHaveTextContent('Hello')
  })

  it('never boxes the block itself, and leaves the source untouched', () => {
    const source = document.createElement('button')
    source.id = 'keep'
    source.textContent = 'Block'
    const copy = cloneBlock(source)
    expect(copy.tagName).toBe('BUTTON')
    expect(copy.hasAttribute('id')).toBe(false)
    expect(source.id).toBe('keep')
    const full = block()
    cloneBlock(full)
    expect(full.getElementsByTagName('script')).toHaveLength(2)
  })
})

describe('BlockPicture', () => {
  it('shows the copy hidden from a reader and inert, inside the preview\'s own classes, and empties it on unmount', () => {
    const { container, unmount } = render(<BlockPicture source={block()} />)
    const wrap = container.querySelector('.erf-block-picture') as HTMLElement
    expect(wrap).toHaveAttribute('aria-hidden', 'true')
    expect(wrap).toHaveAttribute('inert')
    expect(wrap).toHaveClass('markdown-preview')
    const content = wrap.querySelector('.markdown-preview-content') as HTMLElement
    expect(content).toHaveTextContent('Hello')
    expect(content.querySelector('script')).toBeNull()
    unmount()
    expect(content.childElementCount).toBe(0)
  })

  it('scales a large block down to fill the 168 × 96 frame, never below the readable floor, and never enlarges a small one', () => {
    const large = document.createElement('div')
    large.getBoundingClientRect = () => ({ width: 672, height: 384, x: 0, y: 0, top: 0, left: 0, right: 672, bottom: 384, toJSON: () => ({}) })
    const { container, rerender } = render(<BlockPicture source={large} />)
    const wrap = (): HTMLElement => container.querySelector('.erf-block-picture') as HTMLElement
    expect(wrap().style.transform).toBe('scale(0.5)')
    expect(wrap().style.width).toBe('672px')
    // A full-width heading: drawn at its own size and cropped, not shrunk to a strip (UAT #530).
    const heading = document.createElement('div')
    heading.getBoundingClientRect = () => ({ width: 1000, height: 30, x: 0, y: 0, top: 0, left: 0, right: 1000, bottom: 30, toJSON: () => ({}) })
    rerender(<BlockPicture source={heading} />)
    expect(wrap().style.transform).toBe('scale(1)')
    const small = document.createElement('div')
    small.getBoundingClientRect = () => ({ width: 40, height: 20, x: 0, y: 0, top: 0, left: 0, right: 40, bottom: 20, toJSON: () => ({}) })
    rerender(<BlockPicture source={small} />)
    expect(wrap().style.transform).toBe('scale(1)')
  })
})
