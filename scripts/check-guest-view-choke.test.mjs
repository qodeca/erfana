// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { checkGuestViewManager, checkElectronSource, main, GUEST_VIEW_MANAGER } from './check-guest-view-choke.mjs'

// The shape of Electron 46's lib/browser/guest-view-manager.ts, trimmed to what the check reads.
const GOOD = `
handleMessage(
  IPC_MESSAGES.GUEST_VIEW_MANAGER_CREATE_AND_ATTACH_GUEST,
  function (event, elementInstanceId, params) { return createGuest(event.sender, params); }
);
handleMessageSync(IPC_MESSAGES.GUEST_VIEW_MANAGER_DETACH_GUEST, function (event, id) {
  if (!guestInstances.has(id)) return;
  getGuestForFrame(id, event);
  return detachGuest(event.sender, id);
});
handleMessage(
  IPC_MESSAGES.GUEST_VIEW_MANAGER_CALL,
  function (event, id, method, args) { const guest = getGuestForFrame(id, event); return guest[method](...args); }
);
handleMessageSync(
  IPC_MESSAGES.GUEST_VIEW_MANAGER_PROPERTY_SET,
  function (event, id, property, val) { const guest = getGuestForFrame(id, event); guest[property] = val; }
);
const getGuestForFrame = function (id, event) {
  const guestInstance = guestInstances.get(id);
  if (guestInstance.guest.hostWebContents !== event.sender) {
    throw new Error('Access denied');
  }
  return guestInstance.guest;
};
`

describe('the guest shield choke-point check', () => {
  let root
  afterEach(() => { if (root) rmSync(root, { recursive: true, force: true }) })
  const tree = (manager, extra = {}) => {
    root = mkdtempSync(join(tmpdir(), 'choke-'))
    mkdirSync(join(root, 'lib/browser'), { recursive: true })
    writeFileSync(join(root, GUEST_VIEW_MANAGER), manager)
    for (const [name, text] of Object.entries(extra)) writeFileSync(join(root, name), text)
    return root
  }

  it('passes Electron 46\'s shape', () => {
    expect(checkGuestViewManager(GOOD)).toEqual([])
  })

  it('names a handler that skips getGuestForFrame', () => {
    const bad = GOOD.replace('const guest = getGuestForFrame(id, event); guest[property] = val;', 'guestInstances.get(id).guest[property] = val;')
    expect(checkGuestViewManager(bad)).toEqual(['GUEST_VIEW_MANAGER_PROPERTY_SET does not call getGuestForFrame'])
  })

  it('names a choke point that stops comparing hostWebContents', () => {
    const bad = GOOD.replace('guestInstance.guest.hostWebContents !== event.sender', 'guestInstance.embedder !== event.sender')
    expect(checkGuestViewManager(bad)).toEqual(['getGuestForFrame no longer compares hostWebContents with event.sender'])
  })

  it('names a second hostWebContents reader in the manager, a missing choke point and no handlers', () => {
    expect(checkGuestViewManager(`${GOOD}\nconst host = guest.hostWebContents;`)).toEqual([`${GUEST_VIEW_MANAGER} reads hostWebContents outside getGuestForFrame`])
    expect(checkGuestViewManager('handleMessage(IPC_MESSAGES.GUEST_VIEW_MANAGER_CALL, function () {})')).toContain('getGuestForFrame not found')
    expect(checkGuestViewManager('')).toContain('no GUEST_VIEW_MANAGER_* handler found')
  })

  it('names a hostWebContents reader elsewhere in lib/', () => {
    tree(GOOD, { 'lib/browser/other.ts': 'export const h = (wc) => wc.hostWebContents;' })
    expect(checkElectronSource(root)).toEqual(['lib/browser/other.ts reads hostWebContents'])
  })

  it('exits 0 on a sound tree, 1 on a broken one, 2 without a root', () => {
    const lines = []
    const out = { log: (l) => lines.push(l), error: (l) => lines.push(l) }
    expect(main([tree(GOOD)], out)).toBe(0)
    rmSync(root, { recursive: true, force: true })
    expect(main([tree(GOOD.replace('getGuestForFrame(id, event);\n  return detachGuest', 'return detachGuest'))], out)).toBe(1)
    expect(lines.at(-1)).toBe('guest shield choke point broken: GUEST_VIEW_MANAGER_DETACH_GUEST does not call getGuestForFrame')
    expect(main([], out)).toBe(2)
  })
})
