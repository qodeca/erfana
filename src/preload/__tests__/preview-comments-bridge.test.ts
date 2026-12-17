// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The preload HTML Preview comments bridge (`previewComments`) against its
 * wire (docs/designs/comments/html-preview-comments.md §8): every method sends the
 * channel and payload main validates – a panel and main-minted keys, never a
 * path to write or an author – and every event subscription unsubscribes the
 * listener it added.
 */
import { vi } from 'vitest'
import { describeBridge } from './bridgeHarness'
import { previewCommentsBridge } from '../previewCommentsBridge'

vi.mock('electron', async () => ({ ipcRenderer: (await import('./bridgeHarness')).ipc }))

const setMode = { panelId: 'preview-a', on: true, showIcons: false }
const bulk = { panelId: 'preview-a', change: 'resolve', files: [{ fileKey: 'k'.repeat(32), threads: [{ threadKey: 'k'.repeat(32), rawHash: 'a'.repeat(64) }] }] } as const
const save = { panelId: 'preview-a', op: 'add', draftToken: 'd'.repeat(22), text: 'Hi' }

describeBridge('previewComments bridge', previewCommentsBridge, {
  invokes: [
    { method: 'setMode', args: [setMode], channel: 'preview:commentSetMode', wire: [setMode] },
    { method: 'list', args: ['preview-a'], channel: 'preview:commentList', wire: [{ panelId: 'preview-a' }] },
    {
      method: 'reveal',
      args: ['preview-a', 'tkey'],
      channel: 'preview:commentCommand',
      wire: [{ panelId: 'preview-a', command: 'reveal', threadKey: 'tkey' }]
    },
    {
      // C-14 (HTML): the draft keep-alive rides the same sender-gated command channel.
      method: 'keepDraft',
      args: ['preview-a', 'a'.repeat(32)],
      channel: 'preview:commentCommand',
      wire: [{ panelId: 'preview-a', command: 'keep-draft', draftToken: 'a'.repeat(32) }]
    },
    {
      // #507 M24: the second Cmd/Ctrl+E in Select mode names the panel and the command only.
      method: 'selectMenu',
      args: ['preview-a'],
      channel: 'preview:commentCommand',
      wire: [{ panelId: 'preview-a', command: 'select-menu' }]
    },
    {
      // #530 QG F14: the label forms for a place the window knows, a copy of the list; null gives the label back.
      method: 'setLabel',
      args: ['preview-a', ['Select mode · click the preview to continue']],
      channel: 'preview:commentCommand',
      wire: [{ panelId: 'preview-a', command: 'label', labelShortenings: ['Select mode · click the preview to continue'] }]
    },
    {
      method: 'setLabel',
      args: ['preview-a', null],
      channel: 'preview:commentCommand',
      wire: [{ panelId: 'preview-a', command: 'label', labelShortenings: null }]
    },
    { method: 'save', args: [save], channel: 'preview:commentSave', wire: [save] },
    { method: 'bulk', args: [bulk], channel: 'preview:commentBulk', wire: [bulk] },
    {
      method: 'setUnsavedSources',
      args: [['/p/a.html']],
      channel: 'preview:commentSetUnsavedSources',
      wire: [{ paths: ['/p/a.html'] }]
    }
  ],
  events: [
    { method: 'onDraftOpened', channel: 'preview:commentDraftOpened' },
    { method: 'onCommentsChanged', channel: 'preview:commentsChanged' },
    { method: 'onAnchorStatus', channel: 'preview:commentAnchorStatus' },
    { method: 'onModeChanged', channel: 'preview:commentModeChanged' },
    { method: 'onSaveSettled', channel: 'preview:commentSaveSettled' },
    { method: 'onBulkSettled', channel: 'preview:commentBulkSettled' }
  ]
})
