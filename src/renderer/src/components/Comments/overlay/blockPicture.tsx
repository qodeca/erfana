// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The Markdown preview's context picture (#530 slice 6, QG SEC-13; design
 * frame #dialog-new-comment): no image – a scaled copy of the rendered block,
 * inside a `.markdown-preview` wrapper so it takes the preview's look,
 * filling the context box's 168 × 96 frame from its top-left corner.
 *
 * The copy can never act: the wrapper is `inert` and `aria-hidden`, and
 * {@link cloneBlock} strips every node of what could take focus, submit,
 * play, collide with the page's ids or run code –
 *
 * - the attributes `id`, `name`, `form`, `autofocus`, `autoplay`, `tabindex`,
 *   `contenteditable` and every `on*` handler;
 * - `<video>` and `<audio>` get `preload="none"` and no `autoplay`;
 * - `<iframe>`, `<object>`, `<embed>` and form controls become an empty box of
 *   the same size; `<script>`, `<style>`, `<link>` and `<template>` go.
 *
 * No string becomes HTML: the copy is `cloneNode`, appended as a node.
 */
import { useLayoutEffect, useMemo, useRef } from 'react'
import './blockPicture.css'

/** The context box's picture frame, in CSS px (design: 168 × 96). */
export const BLOCK_FRAME = Object.freeze({ width: 168, height: 96 })

/**
 * The smallest scale the copy is drawn at (UAT #530): below it a block's text
 * is unreadable, so a large block is cropped to its top-left corner instead.
 */
export const MIN_READABLE_SCALE = 0.5

/**
 * The copy's scale: it fills the frame (cropped, from the top-left corner)
 * rather than fitting inside it – a full-width heading fitted into 168 px is a
 * dark strip with unreadable text (UAT #530). Never enlarged, never below
 * {@link MIN_READABLE_SCALE}.
 *
 * @param size - The block's drawn size, in CSS px
 * @returns The scale, in (0, 1]
 */
export function blockScale(size: { readonly width: number; readonly height: number }): number {
  const cover = Math.max(BLOCK_FRAME.width / size.width, BLOCK_FRAME.height / size.height)
  return Math.min(1, Math.max(MIN_READABLE_SCALE, cover))
}

/** Attributes removed from every node of the copy. */
export const STRIPPED_ATTRIBUTES: readonly string[] = Object.freeze(['id', 'name', 'form', 'autofocus', 'autoplay', 'tabindex', 'contenteditable'])

/** Elements replaced by an empty box of their size: they could load, run or take input. */
export const BOXED_TAGS: readonly string[] = Object.freeze(['IFRAME', 'OBJECT', 'EMBED', 'INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'FORM'])

/** Elements dropped from the copy: they could run code or restyle the window. */
export const DROPPED_TAGS: readonly string[] = Object.freeze(['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE'])

/** Remove what could act from one element of the copy. */
function strip(element: Element): void {
  for (const name of STRIPPED_ATTRIBUTES) element.removeAttribute(name)
  for (const attribute of [...element.attributes]) {
    if (attribute.name.toLowerCase().startsWith('on')) element.removeAttribute(attribute.name)
  }
  if (element instanceof HTMLMediaElement) {
    element.removeAttribute('autoplay')
    element.autoplay = false
    element.setAttribute('preload', 'none')
  }
}

/** An empty box the size `original` is drawn at. */
function boxFor(original: Element, doc: Document): HTMLElement {
  const rect = original.getBoundingClientRect()
  const box = doc.createElement('span')
  box.className = 'erf-block-picture__box'
  box.style.width = `${rect.width}px`
  box.style.height = `${rect.height}px`
  return box
}

/**
 * A copy of `source` that cannot act.
 *
 * @param source - The rendered block
 * @returns The stripped copy, not yet in any document
 */
export function cloneBlock(source: HTMLElement): HTMLElement {
  const doc = source.ownerDocument
  const copy = source.cloneNode(true) as HTMLElement
  const originals = [source, ...source.querySelectorAll('*')]
  const copies = [copy, ...copy.querySelectorAll('*')]
  // Walked from the leaves up, so replacing an element never detaches one still to be visited.
  for (let i = copies.length - 1; i >= 0; i--) {
    const element = copies[i]
    // Upper-cased: an SVG or MathML element keeps its tag's case (`script` inside an `<svg>`).
    const tag = element.tagName.toUpperCase()
    if (DROPPED_TAGS.includes(tag)) {
      element.remove()
    } else if (i > 0 && BOXED_TAGS.includes(tag)) {
      element.replaceWith(boxFor(originals[i], doc))
    } else {
      strip(element)
    }
  }
  return copy
}

/** Props for {@link BlockPicture}. */
export interface BlockPictureProps {
  /** The rendered block the menu was opened on. */
  readonly source: HTMLElement
}

/**
 * The block, copied and scaled down (never up) to fill the frame, which crops it.
 *
 * @param props - {@link BlockPictureProps}
 * @returns The picture, decorative
 */
export function BlockPicture({ source }: BlockPictureProps): JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  // Measured once, as the dialog opens: the block is still on screen beside it.
  const size = useMemo(() => {
    const rect = source.getBoundingClientRect()
    return { width: Math.max(1, rect.width), height: Math.max(1, rect.height) }
  }, [source])
  const scale = blockScale(size)

  useLayoutEffect(() => {
    const host = hostRef.current
    // React 18 has no `inert` prop: set it on the node.
    wrapRef.current?.setAttribute('inert', '')
    if (host === null) return
    host.replaceChildren(cloneBlock(source))
    return () => host.replaceChildren()
  }, [source])

  return (
    <div
      ref={wrapRef}
      className="erf-block-picture markdown-preview"
      aria-hidden="true"
      style={{ width: size.width, height: size.height, transform: `scale(${scale})` }}
    >
      <div ref={hostRef} className="markdown-preview-content erf-block-picture__content" />
    </div>
  )
}
