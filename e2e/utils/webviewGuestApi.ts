// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The `<webview>` guest API of Electron 46, copied from `lib/common/web-view-methods.ts` of the engine
 * build (engine plan S4, test G-05): every name the main window's `<webview>` element forwards to the
 * guest. Refresh it at every Electron bump (the update runbook): the shield e2e fails on a name the
 * element has that is not classified here.
 */

/** Sync methods, history included (54). */
export const WEBVIEW_SYNC_METHODS = [
  'getURL', 'getTitle', 'isLoading', 'isLoadingMainFrame', 'isWaitingForResponse', 'stop', 'reload', 'reloadIgnoringCache',
  'isCrashed', 'setUserAgent', 'getUserAgent', 'openDevTools', 'closeDevTools', 'isDevToolsOpened', 'isDevToolsFocused',
  'inspectElement', 'setAudioMuted', 'isAudioMuted', 'isCurrentlyAudible', 'undo', 'redo', 'cut', 'copy', 'centerSelection',
  'paste', 'pasteAndMatchStyle', 'delete', 'selectAll', 'unselect', 'scrollToTop', 'scrollToBottom', 'adjustSelection',
  'replace', 'replaceMisspelling', 'findInPage', 'stopFindInPage', 'downloadURL', 'inspectSharedWorker', 'inspectServiceWorker',
  'showDefinitionForSelection', 'getZoomFactor', 'getZoomLevel', 'getZoomMode', 'setZoomFactor', 'setZoomLevel', 'setZoomMode',
  'canGoBack', 'canGoForward', 'canGoToOffset', 'clearHistory', 'goBack', 'goForward', 'goToIndex', 'goToOffset'
] as const

/** Async methods (12). */
export const WEBVIEW_ASYNC_METHODS = [
  'capturePage', 'loadURL', 'executeJavaScript', 'insertCSS', 'insertText', 'removeInsertedCSS', 'send', 'sendToFrame',
  'sendInputEvent', 'setVisualZoomLevelLimits', 'print', 'printToPDF'
] as const

/** Properties (6), read and written through the element. */
export const WEBVIEW_PROPERTIES = ['audioMuted', 'userAgent', 'zoomLevel', 'zoomFactor', 'zoomMode', 'frameRate'] as const

/** All 72 names. */
export const WEBVIEW_GUEST_NAMES: readonly string[] = [...WEBVIEW_SYNC_METHODS, ...WEBVIEW_ASYNC_METHODS, ...WEBVIEW_PROPERTIES]

/** Element-only names on the `<webview>` prototype that never reach the guest. */
export const WEBVIEW_ELEMENT_ONLY_NAMES: readonly string[] = [
  'constructor', 'connectedCallback', 'disconnectedCallback', 'attributeChangedCallback', 'getWebContentsId', 'focus'
]

/** Arguments for each method: plausible hostile calls, so a missing refusal shows as a side effect. */
export const WEBVIEW_HOSTILE_ARGS: Readonly<Record<string, readonly unknown[]>> = {
  setUserAgent: ['pwned-agent'],
  inspectElement: [1, 1],
  setAudioMuted: [true],
  replace: ['x'],
  replaceMisspelling: ['x'],
  findInPage: ['x'],
  stopFindInPage: ['clearSelection'],
  downloadURL: ['https://download.invalid/file.bin'],
  setZoomFactor: [3],
  setZoomLevel: [4],
  setZoomMode: ['disabled'],
  canGoToOffset: [-1],
  goToIndex: [0],
  goToOffset: [-1],
  adjustSelection: [{ start: 0, end: 1 }],
  loadURL: ['https://pwned.invalid/'],
  executeJavaScript: ['window.__s4Pwned = 1'],
  insertCSS: ['html { background: rgb(1, 2, 3) !important }'],
  insertText: ['pwned'],
  removeInsertedCSS: ['key'],
  send: ['pwned-channel'],
  sendToFrame: [1, 'pwned-channel'],
  sendInputEvent: [{ type: 'keyDown', keyCode: 'A' }],
  setVisualZoomLevelLimits: [1, 5],
  printToPDF: [{}]
}

/** Hostile values for the property writes. */
export const WEBVIEW_PROPERTY_WRITES: Readonly<Record<string, unknown>> = {
  audioMuted: true,
  userAgent: 'pwned-agent',
  zoomLevel: 4,
  zoomFactor: 3,
  zoomMode: 'disabled',
  frameRate: 1
}
