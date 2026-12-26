// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The way to the source from {@link ImageViewerPanel}: an SVG has it in its
 * tab, and not in full screen, where the source tab would open unseen behind
 * the picture.
 */
import { fireEvent, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { TEST_IDS } from '../../../constants/testids'
import { installImageViewerHarness } from './__test__/testUtils'

const h = installImageViewerHarness()

it('an SVG has Open as source in its tab, and not in full screen', async () => {
  await h.renderAndSettle('/proj/logo.svg')
  expect(screen.getByRole('button', { name: 'Open as source' })).toBeInTheDocument()

  fireEvent.click(screen.getByTestId(TEST_IDS.IMAGE_VIEWER_BTN_FULLSCREEN))
  const overlay = within(await screen.findByTestId(TEST_IDS.IMAGE_VIEWER_FULLSCREEN))
  expect(overlay.getByRole('button', { name: 'Exit full screen' })).toBeInTheDocument()
  expect(overlay.queryByRole('button', { name: 'Open as source' })).toBeNull()
})

it('a picture that is not text has none', async () => {
  await h.renderAndSettle('/proj/photo.png')
  expect(screen.queryByRole('button', { name: 'Open as source' })).toBeNull()
})
