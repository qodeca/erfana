// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The rule before Open as source in {@link ImageViewerToolbar}, as every preview's toolbar has it. */
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import styles from '../ImageViewerPanel.module.css'
import { ImageViewerToolbar } from './ImageViewerToolbar'

it('Open as source stands after a rule', () => {
  render(
    <ImageViewerToolbar
      imageSize={{ width: 800, height: 600 }}
      fileSize={2048}
      format="SVG"
      updatedAt={0}
      status="idle"
      scale={1}
      canZoomIn
      canZoomOut
      isFullScreen={false}
      isExportingPng={false}
      isExportingPdf={false}
      isCopying={false}
      onExportPng={vi.fn()}
      onExportPdf={vi.fn()}
      onCopyImage={vi.fn()}
      onZoomIn={vi.fn()}
      onZoomOut={vi.fn()}
      onReset={vi.fn()}
      onFit={vi.fn()}
      onEnterFullScreen={vi.fn()}
      onExitFullScreen={vi.fn()}
      onOpenAsSource={vi.fn()}
    />
  )
  expect(styles.toolbarSeparator).toEqual(expect.any(String))
  expect(screen.getByRole('button', { name: 'Open as source' }).previousElementSibling).toHaveClass(styles.toolbarSeparator)
})
