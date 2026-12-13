// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The per-preview words (spec 024 024-FR-007, C-03; 024-AC-008): every
 * Markdown sentence reads in Markdown words, and the HTML table still says
 * exactly what the HTML Preview said before spec 024.
 */
import { describe, expect, it } from 'vitest'
import { ErrorCode } from '../../../../shared/errors'
import { ANNOUNCE_OFF, ANNOUNCE_ON } from '../../../../shared/selectMode/selectModeCopy'
import { bannedMarkdownWords } from './__test-utils__/commentWordBans'
import { COPY, DRAWER_COPY, saveFailureCopy } from './commentCopy'
import {
  CHANGE_MARK_COPY,
  COMMENT_LIST_COPY,
  HTML_WORDS,
  MARKDOWN_COPY,
  MARKDOWN_FILE_LIMIT_TEXT,
  MARKDOWN_WORDS,
  MD_SPOKEN_COPY,
  MD_SURFACE_COPY,
  REASON_COPY,
  SELECTION_COPY,
  capitalise,
  markdownKindNoun,
  markdownSaveFailureCopy
} from './commentCopyWords'
import { windowRefusal } from './commentWindowCopy'

/** Every tag main indexes in a Markdown file (`mdIndex.ts`), plus a raw-HTML section. */
const TAGS = ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'tr', 'th', 'td', 'blockquote', 'pre', 'hr', 'img', 'div', 'section']
const COMMENT_CODES = Object.values(ErrorCode).filter(code => code.startsWith('COMMENT_'))
const REASONS = ['read-only', 'encoding', 'conflict-markers', 'too-large', 'too-many-blocks', 'unterminated-block', 'link', 'missing', 'generated-region', 'frontmatter', 'changed-during-save', 'comments-off']
const FILE = 'notes.md'

/**
 * #507: Select mode's on-sentence is one sentence in all three tabs (plan S1,
 * D20), so it keeps its "element" in the Markdown Preview too – the one
 * Markdown string outside the ban, by its exact text.
 */
const bannedWords = (text: string): string[] => (text === ANNOUNCE_ON ? [] : bannedMarkdownWords(text))

/** Every Markdown sentence the preview can show, with a name to fail by. */
function markdownStrings(): Array<[string, string]> {
  const out: Array<[string, string]> = []
  const add = (name: string, value: unknown): void => {
    if (typeof value === 'string') out.push([name, value])
  }
  for (const [key, value] of Object.entries(MARKDOWN_COPY)) {
    if (typeof value === 'function') {
      add(`MARKDOWN_COPY.${key}`, (value as (...args: unknown[]) => string)(FILE, 14))
      add(`MARKDOWN_COPY.${key}(noun)`, (value as (...args: unknown[]) => string)('list item', 14))
    } else add(`MARKDOWN_COPY.${key}`, value)
  }
  add('modeTooltip(on)', MARKDOWN_WORDS.modeTooltip(true))
  add('modeTooltip(off)', MARKDOWN_WORDS.modeTooltip(false))
  for (const tag of TAGS) {
    const target = { tag, classes: [], line: 14 }
    add(`label ${tag}`, MARKDOWN_WORDS.label(target))
    add(`newCommentTitle ${tag}`, MARKDOWN_WORDS.newCommentTitle(tag))
    add(`threadsTitle ${tag}`, MARKDOWN_WORDS.threadsTitle(target, 2))
    add(`context ${tag}`, MARKDOWN_WORDS.context(target, FILE))
    add(`menuLabel ${tag}`, MARKDOWN_WORDS.menuLabel(tag))
    add(`commentOn ${tag}`, MD_SURFACE_COPY.commentOn(markdownKindNoun(tag)))
    add(`modeTab ${tag}`, MD_SURFACE_COPY.modeTab({ noun: markdownKindNoun(tag), line: 14 }))
    add(`showing ${tag}`, MD_SURFACE_COPY.showing(markdownKindNoun(tag), 14))
    add(`iconName ${tag}`, MD_SURFACE_COPY.iconName(3, markdownKindNoun(tag), 14))
    add(`changedIconName ${tag}`, CHANGE_MARK_COPY.iconName(3, markdownKindNoun(tag), 14, 1))
    add(`notVisibleText ${tag}`, MARKDOWN_WORDS.notVisibleText(tag))
    add(`wordsNotInFile ${tag}`, SELECTION_COPY.wordsNotInFile(markdownKindNoun(tag)))
    for (const code of [...COMMENT_CODES, 'SOMETHING_NEW']) {
      for (const reason of REASONS) {
        add(`saveFailure ${code} ${tag} ${reason ?? '-'}`, MARKDOWN_WORDS.saveFailure(code, FILE, tag, reason).text)
      }
    }
  }
  for (const reason of REASONS) add(`readOnly ${reason}`, MARKDOWN_WORDS.reasonText(reason, FILE))
  add('deleteBlockText', MARKDOWN_WORDS.deleteBlockText(FILE))
  add('notFoundText', MARKDOWN_WORDS.notFoundText(FILE, 14))
  for (const key of ['commentOnFrontmatter', 'addComment', 'goToEditor'] as const) add(key, MD_SURFACE_COPY[key])
  add('paused', MD_SURFACE_COPY.paused(FILE))
  add('pausedConflict', MD_SURFACE_COPY.pausedConflict(FILE))
  add('pausedConflictReason', MD_SURFACE_COPY.pausedConflictReason(FILE))
  add('saveFile', MD_SURFACE_COPY.saveFile(FILE))
  add('modeUnavailable', MD_SURFACE_COPY.modeUnavailable(MD_SURFACE_COPY.paused(FILE)))
  add('modeTab(null)', MD_SURFACE_COPY.modeTab(null))
  add('previewName', MD_SURFACE_COPY.previewName(FILE))
  add('limit', MARKDOWN_FILE_LIMIT_TEXT)
  return out
}

describe('commentCopyWords', () => {
  it('024-AC-008: no Markdown string says element, page or block, names a bare tag, or uses pin or pick as a noun', () => {
    const strings = markdownStrings()
    expect(strings.length).toBeGreaterThan(500)
    const offenders = strings.flatMap(([name, text]) => bannedWords(text).map(word => `${name}: ${word} – "${text}"`))
    expect(offenders).toEqual([])
  })

  it('024-AC-008: the ban catches what it is for', () => {
    expect(bannedWords('Click an element on the page')).toEqual(['element', 'page'])
    expect(bannedWords('This block changed')).toEqual(['block'])
    expect(bannedWords('A code block and a block quote')).toEqual([])
    expect(bannedWords('New comment on li')).toEqual(['tag li'])
    expect(bannedWords('Show the pin')).toEqual(['pin/pick noun'])
    expect(bannedWords('Pick it again')).toEqual([])
    expect(bannedWords('H2 heading · line 3')).toEqual([])
  })

  it('024-AC-008: names each kind with its C-03 noun, and anything raw as an HTML section', () => {
    expect(TAGS.map(markdownKindNoun)).toEqual([
      'paragraph',
      'H1 heading',
      'H2 heading',
      'H3 heading',
      'H4 heading',
      'H5 heading',
      'H6 heading',
      'list',
      'list',
      'list item',
      'table',
      'table row',
      'table cell',
      'table cell',
      'block quote',
      'code block',
      'divider',
      'image',
      'HTML section',
      'HTML section'
    ])
    expect(markdownKindNoun('LI')).toBe('list item')
    expect(capitalise('list item')).toBe('List item')
    expect(capitalise('')).toBe('')
  })

  it('024-AC-008: labels, titles and the mode tab read in Markdown words', () => {
    const target = { tag: 'li', classes: [], line: 14 }
    expect(MARKDOWN_WORDS.label(target)).toBe('List item · line 14')
    expect(MARKDOWN_WORDS.newCommentTitle('h2')).toBe('New comment on H2 heading')
    expect(MARKDOWN_WORDS.context(target, FILE)).toBe('notes.md, line 14')
    expect(MARKDOWN_WORDS.menuLabel('blockquote')).toBe('Block quote')
    // #507 D20: the Select-mode tab names the target on the content and follows focus elsewhere.
    expect(MD_SURFACE_COPY.modeTab({ noun: 'list item', line: 14 })).toBe('Select mode · List item, line 14 · Esc to leave')
    expect(MD_SURFACE_COPY.modeTab(null)).toBe('Select mode · Esc to leave')
    expect(MD_SURFACE_COPY.modeTab({ noun: 'list item', line: 14 }, 'menu')).toBe('Esc closes the menu')
    expect(MD_SURFACE_COPY.modeTab({ noun: 'list item', line: 14 }, 'dialog')).toBe('Esc or Cancel closes the dialog')
    expect(MD_SURFACE_COPY.modeTab(null, 'toolbar')).toBe('Esc returns to the page')
    // #507 S8c: the HTML Preview switched too, so no surface says "Comment mode" any more.
    expect(MD_SURFACE_COPY.modeUnavailable('notes.md has unsaved changes.')).toBe(
      'Select mode is unavailable: notes.md has unsaved changes.'
    )
    expect(HTML_WORDS.modeUnavailable('page.html has unsaved changes.')).toBe(
      'Select mode is unavailable: page.html has unsaved changes.'
    )
    expect(MARKDOWN_WORDS.modeUnavailable('notes.md has unsaved changes.')).toBe(
      'Select mode is unavailable: notes.md has unsaved changes.'
    )
    expect(MD_SURFACE_COPY.iconName(1, 'paragraph', 3)).toBe('1 comment on paragraph, line 3. Open.')
  })

  it('024-AC-008: a refused save names the kind and keeps the window action main implies', () => {
    expect(markdownSaveFailureCopy(ErrorCode.COMMENT_TARGET_MOVED, FILE, 'li')).toEqual({
      text: 'This list item changed after you selected it. Select it again. Your text is safe.',
      action: 'pick-again'
    })
    expect(markdownSaveFailureCopy(ErrorCode.COMMENT_DRAFT_EXPIRED, FILE, 'pre').text).toContain('Select the code block again')
    expect(markdownSaveFailureCopy(ErrorCode.COMMENT_TARGET_MOVED, FILE, 'p', 'generated-region')).toEqual({
      text: MARKDOWN_COPY.generated,
      action: 'close'
    })
    expect(markdownSaveFailureCopy(ErrorCode.COMMENT_TARGET_MOVED, FILE, 'p', 'frontmatter').action).toBe('close')
    expect(markdownSaveFailureCopy(ErrorCode.COMMENT_FILE_TOO_LARGE, FILE).text).toBe(MARKDOWN_FILE_LIMIT_TEXT)
    expect(markdownSaveFailureCopy(ErrorCode.COMMENT_BLOCK_CHANGED, FILE).action).toBe('close')
    // Codes whose sentence holds no HTML word read as in the HTML Preview.
    expect(markdownSaveFailureCopy(ErrorCode.COMMENT_UNSAVED_SOURCE, FILE)).toEqual(
      saveFailureCopy(ErrorCode.COMMENT_UNSAVED_SOURCE, FILE)
    )
    expect(markdownSaveFailureCopy(ErrorCode.COMMENT_WRITE_FAILED, FILE, 'p', 'changed-during-save')).toEqual({
      text: MARKDOWN_COPY.changedDuringSave(FILE),
      action: 'close'
    })
    expect(MARKDOWN_FILE_LIMIT_TEXT).toBe(
      'This file is too big or too complex for comments. The size limit is 2 MB.'
    )
    expect(MARKDOWN_WORDS.reasonText('too-large', FILE)).toBe(`${FILE} is too big or too complex for comments. The size limit is 2 MB.`)
    expect(MARKDOWN_WORDS.reasonText('too-many-blocks', FILE)).toBe(MARKDOWN_COPY.tooMany(FILE))
    expect(MARKDOWN_WORDS.reasonText('encoding', FILE)).toBe("Erfana can't add comments to this file because of its text format. Save the file as UTF-8, then try again.")
  })

  it('C-19 M-05 M-06 M-08 M-10 each menu reason line is menu matrix § 3\'s sentence, word for word', () => {
    const file = 'index.html'
    const MATRIX: ReadonlyArray<[string, string]> = [
      ['conflict-markers', 'index.html has two versions mixed together. Fix this first, or ask a developer to help.'],
      ['unterminated-block', "One comment in index.html is broken, so Erfana can't add new ones. Fix or delete the broken comment first."],
      ['too-many-blocks', 'index.html has 500 comments, which is the limit. Delete resolved comments to add more.'],
      ['too-large', 'index.html is too big for comments. The limit is 25 MB.'],
      ['encoding', "Erfana can't add comments to this file because of its text format. Save the file as UTF-8, then try again."],
      ['link', "index.html is only a link to another file. Open the real file to comment."],
      ['read-only', 'index.html is read-only.'],
      ['not-owner', 'index.html is read-only.'],
      ['outside-project', "index.html is not in this project, so you can't comment on it here."],
      // Changed expectation under 024-FR-006 § 4 (was "This part of the page can't hold a comment.").
      ['not-commentable', "You can't add a comment here. Try a nearby section."]
    ]
    for (const [reason, sentence] of MATRIX) expect(HTML_WORDS.reasonText(reason, file), reason).toBe(sentence)
  })

  it('C-19 a reason the matrix has no row for still names a cause and a next step, never a bare refusal', () => {
    expect(HTML_WORDS.reasonText('target-moved', 'index.html')).toBe('index.html changed after the page opened. Reload the preview, then comment.')
    expect(MARKDOWN_WORDS.reasonText('target-moved', 'index.html')).toBe('index.html changed after the preview opened. Reload the preview, then comment.')
    expect(HTML_WORDS.reasonText('busy', 'index.html')).toBe(REASON_COPY.busy)
    expect(HTML_WORDS.reasonText('missing', 'index.html')).toBe('index.html no longer exists.')
    for (const later of ['excluded', 'a-reason-from-a-later-main']) expect(HTML_WORDS.reasonText(later, 'index.html')).toBe(REASON_COPY.refused)
    for (const sentence of Object.values(REASON_COPY)) {
      expect(sentence).toMatch(/\.$/)
      expect(sentence).not.toMatch(/comment block/)
    }
  })

  // Changed expectation under 024-FR-006 (was "keeps the HTML words exactly as the HTML Preview showed them",
  // with "New comment", "Show on page" and the old empty drawer): the aligned rows read the shared template.
  it('keeps the HTML words the HTML Preview showed, apart from the rows the differences table aligns', () => {
    const target = { tag: 'div', classes: ['note'], line: 7 }
    expect(HTML_WORDS.noun('p')).toBe('section')
    expect(HTML_WORDS.menuLabel('p')).toBe(COPY.menuLabel)
    expect(HTML_WORDS.notFoundTag).toBe(DRAWER_COPY.notFound)
    expect(HTML_WORDS.context(target, 'index.html')).toBe('index.html, line 7')
    for (const code of COMMENT_CODES) expect(HTML_WORDS.saveFailure(code, 'index.html')).toEqual(saveFailureCopy(code, 'index.html'))
  })

  it('024-AC-007 A-02 titles the window "{…} on element" in the HTML Preview, the kind noun in Markdown', () => {
    const target = { tag: 'button', classes: ['cta'], line: 7 }
    expect(HTML_WORDS.newCommentTitle('button')).toBe('New comment on section')
    expect(HTML_WORDS.threadsTitle(target, 1)).toBe('Comment on section')
    expect(HTML_WORDS.threadsTitle(target, 3)).toBe('Comments on section')
    expect(MARKDOWN_WORDS.newCommentTitle('li')).toBe('New comment on list item')
    expect(MARKDOWN_WORDS.threadsTitle({ tag: 'li', classes: [] }, 1)).toBe('Comment on list item')
    // The owner's plain wording, 2026-10-31: no selector in the title or the context line.
    expect(HTML_WORDS.newCommentTitle('button')).not.toContain('button')
    expect(HTML_WORDS.context(target, 'index.html')).toBe('index.html, line 7')
  })

  it('024-AC-007 D-04 every aligned sentence is one template; only the {kind} word differs', () => {
    const swap = (text: string): string => text.replace(/\ba section\b/g, 'a paragraph').replace(/\bsections\b/g, 'paragraphs')
    // #507: both previews are Select mode (Markdown since S8b, HTML since S8c): only the {kind} word differs.
    expect(swap(HTML_WORDS.drawerNone)).toBe(MARKDOWN_WORDS.drawerNone)
    for (const words of [HTML_WORDS, MARKDOWN_WORDS]) {
      expect(words.modeOn).toBe(ANNOUNCE_ON)
      expect(words.modeOff).toBe(ANNOUNCE_OFF)
      expect(words.modeTooltip(true)).toBe('Select mode (Ctrl+E or Ctrl+Alt+M)')
      expect(words.modeTooltip(false)).toBe(words.modeTooltip(true))
      expect(words.turnOnMode).toBe('Turn on Select mode')
      expect(words.modeUnavailable('x.html is read-only.')).toBe('Select mode is unavailable: x.html is read-only.')
    }
    expect(HTML_WORDS.showInPreview).toBe(MARKDOWN_WORDS.showInPreview)
    expect(HTML_WORDS.notFoundTag).toBe(MARKDOWN_WORDS.notFoundTag)
  })

  it('024-AC-007 § 4: not found, delete damaged, not on screen, icons off and no target read the same in both previews', () => {
    expect(HTML_WORDS.notFoundText('a.html', 4)).toBe(
      "Erfana can't find the text this comment was about. The comment is still in a.html, line 4."
    )
    expect(MARKDOWN_WORDS.notFoundText('a.html', 4)).toBe(HTML_WORDS.notFoundText('a.html', 4))
    for (const words of [HTML_WORDS, MARKDOWN_WORDS]) {
      expect(words.deleteBlock).toBe('Delete damaged comment')
      expect(words.deleteBlockAction).toBe('Delete damaged comment…')
      expect(words.deleteBlockText('a.html')).toBe(
        'Delete this damaged comment? Erfana removes the text above from a.html.'
      )
      expect(words.notOnScreen).toBe("This comment's target isn't on screen right now")
      expect(words.pinsOff).toBe('Comment icons are hidden')
    }
  })

  it('024-AC-007 A-05 A-06 A-08 A-10 C-16: the HTML Preview reads the table strings', () => {
    expect(HTML_WORDS.showInPreview).toBe('Show in preview')
    expect(HTML_WORDS.notFoundTag).toBe('Not found')
    expect(HTML_WORDS.drawerNone).toBe(
      'No comments yet. Select some text and right-click, or turn on Select mode and click a section.'
    )
    expect(MARKDOWN_WORDS.drawerNone).toBe(
      'No comments yet. Select some text and right-click, or turn on Select mode and click a paragraph.'
    )
    // #507 S8c: the mode's sentences are Select mode's, the same in all three tabs.
    expect(HTML_WORDS.modeOn).toBe('Select mode on. Click or right-click an element, or press Enter, for actions. Esc to leave.')
    expect(HTML_WORDS.modeOff).toBe('Select mode off.')
    expect(HTML_WORDS.modeTooltip(true)).toBe('Select mode (Ctrl+E or Ctrl+Alt+M)')
    expect(MD_SPOKEN_COPY.hint).toBe(' Enter or Shift+F10 for actions.')
    // QG-8 UX-03: one sentence – the shared "on" words, then where focus landed.
    expect(MD_SPOKEN_COPY.modeOnAt('Paragraph, line 3.')).toBe(`${HTML_WORDS.modeOn} Paragraph, line 3.`)
    expect(MD_SPOKEN_COPY.modeOnAt('Paragraph, line 3.')).toBe(
      'Select mode on. Click or right-click an element, or press Enter, for actions. Esc to leave. Paragraph, line 3.'
    )
    expect(MARKDOWN_COPY.pickerTop).toBe('Top level – no parent to select.')
    expect(MARKDOWN_COPY.pickerNoChild).toBe('Nothing inside to select.')
  })

  it('024-AC-007 S-02 D-13 the hidden-target banner is one {kind} template; only the cause differs by preview', () => {
    expect(HTML_WORDS.notVisibleText('p')).toBe(
      'This section is hidden right now – it may be on another slide or tab. Its icon comes back when it shows.'
    )
    expect(MARKDOWN_WORDS.notVisibleText('li')).toBe(
      'This list item is hidden right now – it may be inside a collapsed section. Its icon comes back when it shows.'
    )
    expect(MARKDOWN_WORDS.notVisibleText('h2')).toContain('This H2 heading is hidden right now')
  })

  it('024-AC-019 C-06 R-17 a changed icon says "changed" without a count', () => {
    expect(CHANGE_MARK_COPY.iconName(2, 'list item', 18, 1)).toBe('2 comments on list item, line 18, changed. Open.')
    expect(CHANGE_MARK_COPY.iconName(1, 'paragraph', 3, 1)).toBe('1 comment on paragraph, line 3, changed. Open.')
  })

  it('024-AC-007 D-16 the words-not-in-file sentence is one {kind} template', () => {
    expect(SELECTION_COPY.wordsNotInFile('section')).toBe(
      "Erfana can't attach this comment to the words you selected. The comment goes on the whole section."
    )
    expect(SELECTION_COPY.wordsNotInFile('list item')).toBe(
      "Erfana can't attach this comment to the words you selected. The comment goes on the whole list item."
    )
  })

  it('024-AC-031 a save refused inside a generated region says the generated sentence in the HTML Preview too, and closes', () => {
    const generated = 'A tool creates this part, so a comment here could be lost. Comment on the text before or after it.'
    expect(HTML_WORDS.saveFailure(ErrorCode.COMMENT_TARGET_MOVED, 'index.html', 'li', 'generated-region')).toEqual({ text: generated, action: 'close' })
    expect(windowRefusal(HTML_WORDS, ErrorCode.COMMENT_TARGET_MOVED, 'index.html', 'li', 'generated-region')).toEqual({ text: generated, action: 'close' })
    expect(MARKDOWN_COPY.generated).toBe(generated)
  })

  it('024-AC-008 C-19.4: neither preview calls the stored item a "block" or tells the reader to "reopen" in an error', () => {
    const errors = [
      ...COMMENT_CODES.flatMap(code => [HTML_WORDS.saveFailure(code, FILE).text, MARKDOWN_WORDS.saveFailure(code, FILE).text]),
      ...['encoding', 'conflict-markers', 'too-large', 'too-many-blocks', 'unterminated-block', 'link', 'missing', 'read-only'].flatMap(reason => [
        HTML_WORDS.reasonText(reason, FILE),
        MARKDOWN_WORDS.reasonText(reason, FILE)
      ])
    ]
    for (const text of errors) {
      expect(text, text).not.toMatch(/\breopen/i)
      expect(text.replace(/code block|block quote/gi, ''), text).not.toMatch(/\bblocks?\b/i)
    }
    expect(HTML_WORDS.saveFailure(ErrorCode.COMMENT_BLOCK_CHANGED, FILE).text).toBe('Someone changed this comment outside Erfana. Erfana loaded the new version. Try again.')
    expect(MARKDOWN_WORDS.saveFailure(ErrorCode.COMMENT_BLOCK_CHANGED, FILE).text).toBe('Someone changed this comment outside Erfana. Erfana loaded the new version. Try again.')
  })

  it('024-AC-035 F-04 C-19: the read-only banner and the menu reason are one sentence per reason, in both previews', () => {
    for (const reason of ['conflict-markers', 'too-many-blocks', 'unterminated-block', 'encoding', 'link']) {
      expect(MARKDOWN_WORDS.reasonText(reason, FILE), reason).toBe(HTML_WORDS.reasonText(reason, FILE))
    }
    expect(HTML_WORDS.reasonText('too-many-blocks', FILE)).toBe(
      `${FILE} has 500 comments, which is the limit. Delete resolved comments to add more.`
    )
  })

  it('024-AC-007 D-32 P-F10 the drawer help note says what Changed sees: text, restyled or moved, and not a style sheet', () => {
    expect(COMMENT_LIST_COPY.changeLimit).toBe("Erfana notices when a section's text changes, or when it is restyled or moved. It doesn't notice a change made only in a style sheet.")
  })
})
