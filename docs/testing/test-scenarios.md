# Test scenarios

Ten short checks of the Erfana window, for an AI agent with the `ui-driver` MCP server. A person can do them too. They take a few minutes: a first look after a change.

How to click, type and check: [Test the screen with ui-driver](./ui-driver.md). All cases of the whole app: [manual test scenarios](./manual/README.md).

## Prerequisites

1. Build: `npm run build`
2. Verify: `ls -la out/main/index.js`
3. Test data: `npm run manual -- setup`, then `npm run manual -- reset smoke`
4. Start your own Erfana ([Set up the machine § B3](./manual/machine-setup.md#b3-erfana)) and write down its process number
5. Open the project `.local/erfana-manual/smoke`

Run the scenarios from 1 to 10: each one uses the state of the one before. At the end stop your Erfana by its process number and reset the project again.

> **Seven of these ten are now covered end-to-end.** Each heading below names
> its owning spec where one exists. Run the manual version when you want a human
> look at the surface; the spec is what actually gates a regression. Scenarios 1,
> 2 and 10 have no owning spec and remain genuinely manual.

## UI scenarios

### 1. Application launch

**Goal**: Verify Erfana launches with all core UI panels

**Steps**:
1. `list_windows` with your process number, then `set_window_frame` to 1400 × 900
2. `get_window_state` with a picture

**Verify**:
- One window, with `smoke` in its title
- Project panel (left), with `delete.md`, `edit.md`, `guide.md`, `old.md`, `page.html` and `picture.svg`
- Terminal panel (right)
- **Home** in the middle, and no error message

### 2. File tree navigation

**Goal**: Test file tree interaction and markdown opening

**Steps**:
1. Click the `TreeItem` `smoke`, then click it again
2. Click the `TreeItem` `edit.md`

**Verify**:
- After the first click `edit.md` is gone from the tree, after the second it is back
- The preview of `edit.md` shows the heading **Edit** and `First line.`
- The tab shows `edit.md`

### 3. Markdown formatting toolbar

*Automated: `e2e/markdown-toolbar.e2e.ts`*

**Goal**: Verify toolbar buttons insert correct markdown

**Steps**:
1. Click **Open as source**. Click the end of `First line.` and type ` one two`
2. Double-click `First`, click **Bold**. Double-click `one`, click **Italic**. Double-click `two`, click **Inline code**. Take a new picture before each double-click
3. Go to the end of the file, press Enter, type `Title`, highlight it and click **Heading 1**
4. Wait for the save. Shell: `cat .local/erfana-manual/smoke/edit.md`

**Verify**:
- The buttons are in the source code tab, not in the preview
- Bold button: `**text**`
- Italic: `*text*`
- Code: `` `text` ``
- Heading: `# text`
- The file has ``**First** line. *one* `two` `` and `# Title`

### 4. Source code tab and Markdown preview

*Automated: `e2e/markdown-toolbar.e2e.ts` and `e2e/source-code-tab.e2e.ts`*

**Goal**: Go from the preview of a Markdown file to its source and back

**Steps**:
1. In the source code tab click **Open preview**
2. Click **Open as source**

**Verify**:
- The preview shows **First** in bold, *one* in italic, `two` as code and the heading **Title**
- Each click goes to the tab that is already open. There are still two tabs for `edit.md`, not three

### 5. Auto-Save

*Automated: `e2e/editor-save.e2e.ts` (asserts the write against real disk)*

**Goal**: Verify auto-save with dirty indicator

**Steps**:
1. In the source code tab type a word at the end of the file, and take a picture at once
2. Do nothing for 4 seconds, and take a new picture
3. Shell: `cat .local/erfana-manual/smoke/edit.md`

**Verify**:
- At once: a dot shows in the tab, and the list of controls has `Unsaved changes`
- Auto-save after 2000 ms (the `useAutoSave` debounce; see `docs/editor/README.md`)
- Later: the dot is gone, and the file on the disk has the word

## Interaction scenarios

### 6. Keyboard shortcuts

*Automated: `e2e/workspace-layout.e2e.ts` (panel toggles) and `e2e/tab-lifecycle.e2e.ts` (close)*

**Goal**: Test global shortcuts (Cmd/Ctrl+B, Cmd/Ctrl+J)

**Steps**:
1. Click `edit.md` in the tree. The focus must not be in the editor: there Cmd/Ctrl+B means **Bold**
2. Press Cmd/Ctrl+B, wait 1 second, take a picture. Press it again, wait, take a picture
3. Do the same with Cmd/Ctrl+J

**Verify** (in the pictures: a hidden panel stays in the list of controls):
- Cmd+B toggles left sidebar
- Cmd+J toggles right panel
- The other panels fill the free space, with no empty area
- State persists: the open tabs, the tree and the text in the terminal are the same after the panel is back

### 7. Context menu operations

*Automated: `e2e/file-operations.e2e.ts`*

**Goal**: Test file/folder operations via context menu

**Steps**:
1. Right-click `old.md`, click **Rename**. Press Cmd/Ctrl+A, type `new.md`, press Enter
2. Right-click the folder `smoke`, click **New File**, type `made.md`, press Enter
3. Right-click `delete.md`, click **Delete**, then **Move to Trash** / **Move to Recycle Bin**
4. Shell: `ls .local/erfana-manual/smoke`

**Verify**:
- Each right-click shows a menu
- `new.md` and `made.md` are in the tree and on the disk
- `old.md` and `delete.md` are gone from both

### 8. Multi-file tabs

*Automated: `e2e/tab-lifecycle.e2e.ts`*

**Goal**: Test tab management

**Steps**:
1. Click `guide.md` in the tree, then `picture.svg`
2. Click the tab `guide.md`
3. Click the button `Close picture.svg` in its tab

**Verify**:
- Each file has its own tab
- The click on the tab shows the heading **Smoke guide** and the diagram
- Only the tab `picture.svg` closes. **Home** is still there

### 9. Document statistics

*Automated: `e2e/markdown-toolbar.e2e.ts`*

**Goal**: Verify the document statistics bar under the editor (word/char count)

**Steps**:
1. Click `new.md` in the tree, then **Open as source**. Read **Words** and **Characters** in the picture
2. Go to the end of the file, type ` one two`, wait 1 second and read them again

**Verify**:
- Stats appear in the `DocumentStatsBar` footer of the source code tab and the preview
- **Words** is 2 higher and **Characters** is 8 higher

### 10. Panel protection

**Goal**: Verify protected panels can't close

**Steps**:
1. `get_window_state` with the query `Close |Home`
2. Drag the tab **Home** over the other tabs
3. Click **Project** in the left activity bar two times, with a picture after each

**Verify**:
- Each file tab has a button **Close …**; **Home** has none
- Protected tabs non-draggable: **Home** is still the first tab. No tab of Erfana can be dragged
- The activity bar hides the project panel and brings it back

## Related

- [Test the screen with ui-driver](./ui-driver.md) – How to look, click, type and check
- [Testing README](./README.md) – Setup and commands
