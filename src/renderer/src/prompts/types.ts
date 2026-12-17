// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Dropdown option for prompt configuration
 */
export interface DropdownOption {
  /** Internal value used in template variables */
  value: string
  /** Display label shown to user */
  label: string
}

/**
 * Variables available for use in prompt templates
 * These are passed to Handlebars for interpolation
 */
export interface PromptVariables {
  /** The selected text from the markdown preview */
  selectedText: string

  /** Absolute path to the source file */
  filePath: string

  /** Full content of the markdown document */
  fullDocument: string

  /** Starting line number (1-indexed) */
  startLine?: number

  /** Ending line number (1-indexed) */
  endLine?: number

  /** Formatted line range string (e.g., "line 10" or "lines 10-15") */
  lineRange?: string

  /** File reference string for Claude (e.g., "@file:10" or "@file:10-15") */
  fileRef?: string

  /** Path to the project directory */
  projectPath?: string

  /** Mermaid diagram error message (for error reporting) */
  mermaidError?: string

  /** Mermaid diagram code that failed to render (for error reporting) */
  mermaidCode?: string

  /** User-provided input for prompts that require custom instructions */
  userInput?: string

  /** Path to an imported file (for organize-import prompt) */
  importedFilePath?: string

  /** Target direction for Mermaid diagram layout change (e.g., "LR", "TB") */
  targetDirection?: string

  /** Human-readable label for the target direction (e.g., "Left to Right") */
  directionLabel?: string

  /** User's free-form instruction for AI (e.g., for diagram chat) */
  userInstruction?: string

  /** Selected diagram type from dropdown (e.g., "flowchart", "sequenceDiagram") */
  diagramType?: string

  /** Browser capture: `@`-reference to the context file, relative to the project root */
  contextRef?: string

  /** Browser capture: `@`-reference to the viewport screenshot, relative to the project root */
  screenshotRef?: string

  /** Browser capture: `@`-reference to the element crop, relative to the project root */
  cropRef?: string

  /**
   * Browser capture: the fenced "where to look" block (page URL, element, position),
   * built by `browserCaptureWhere.ts` from main's answer. Page-derived, so it is
   * only ever the fenced untrusted block.
   */
  browserWhere?: string

  /**
   * HTML preview pick: the element's DOM path (`tag:nth-of-type(n)` steps with
   * escaped id and classes). Page-derived: rendered only inside the untrusted block.
   */
  domPath?: string

  /**
   * HTML preview pick: the element's outer HTML, cut to 4,000 UTF-16 units.
   * Page-derived and optional (a cross-origin frame or an empty element gives none):
   * rendered only inside the untrusted block.
   */
  outerHtmlExcerpt?: string

  /**
   * HTML preview pick: the fenced untrusted block (file path, DOM path, excerpt),
   * built by `executePromptTemplate` just before rendering. A value a caller
   * passes here is replaced, never rendered.
   */
  htmlPreviewCapture?: string

  /**
   * Preview pick (HTML or Markdown): the picked element's tag, `button` or `p`.
   * Rendered only inside the untrusted block.
   */
  elementTag?: string

  /**
   * Preview pick: the element's kind and name – `Button “Dark mode”` (HTML, the
   * page's words) or `Paragraph` (Markdown). Rendered only inside the untrusted block.
   */
  elementName?: string

  /**
   * Preview pick: the words the user selected in the element, when they did.
   * Document- or page-derived: rendered only inside the untrusted block.
   */
  selectionText?: string

  /** HTML preview pick: the tag of the in-file element on `startLine`. Rendered only inside the untrusted block. */
  sourceTag?: string

  /**
   * HTML preview pick: the picked element's own tag when a script built it, so
   * `startLine` is the nearest element written in the file. Rendered only inside the untrusted block.
   */
  runtimeTag?: string

  /**
   * Markdown preview pick: the headings above the block, outermost first
   * (`# Guide › ## Install`). Document-derived: rendered only inside the untrusted block.
   */
  headingTrail?: string

  /** Markdown preview pick: the id of the nearest heading above the block (`install`). Rendered only inside the untrusted block. */
  headingAnchor?: string

  /**
   * Markdown preview pick: the fenced untrusted block (file, lines, section,
   * element, selected text, source lines), built by `executePromptTemplate`
   * just before rendering. A value a caller passes here is replaced, never rendered.
   */
  markdownPreviewCapture?: string

  /**
   * Editor selection: the fenced untrusted block (file, lines, selected text),
   * built by `executePromptTemplate` just before rendering (`editorCapture.ts`).
   * A value a caller passes here is replaced, never rendered.
   */
  editorCapture?: string
}

/**
 * Configuration for a single prompt template
 */
export interface PromptConfig {
  /** Unique identifier for this prompt */
  id: string

  /** Display label shown in the context menu */
  label: string

  /** Icon identifier (maps to Lucide icon component) */
  icon: string

  /** Which panel to send the rendered prompt to (Copilot removed; use terminal) */
  targetPanel?: 'terminal'

  /** Whether to send immediately without user review */
  sendDirectly?: boolean

  /** Whether to automatically execute (send Enter) after pasting to terminal */
  autoExecute?: boolean

  /** The Handlebars template string */
  template: string

  /** The area where this prompt appears (from frontmatter) */
  area?: string

  /** Optional sub-area for more specific placement (from frontmatter) */
  subArea?: string

  /** Order for sorting in menus (lower numbers appear first) */
  order?: number

  /** Whether this prompt is enabled (can be toggled off) */
  enabled?: boolean

  /** Whether this prompt requires user input before rendering */
  requiresInput?: boolean

  /** Label for the input field when requiresInput is true */
  inputLabel?: string

  /** Placeholder text for the input field */
  inputPlaceholder?: string

  /** Dropdown options for selection-based prompts */
  dropdownOptions?: DropdownOption[]

  /** Label for dropdown field */
  dropdownLabel?: string

  /** Default selected dropdown value */
  defaultDropdownValue?: string

  /** Whether textarea is optional (allows submission with empty text when dropdown is present) */
  textareaOptional?: boolean

  /** Whether this prompt mutates the source document (composes the apply-to-document footer) */
  mutatesDocument?: boolean

  /** Whether this prompt sends a built-in browser capture (composes the browser-capture footer) */
  browserCapture?: boolean

  /** Whether this prompt sends an HTML preview pick (its page text goes in one fenced untrusted block) */
  htmlPreviewCapture?: boolean

  /** Whether this prompt sends a Markdown preview pick (its document text goes in one fenced untrusted block) */
  markdownPreviewCapture?: boolean

  /** Whether this prompt sends an editor selection (its text goes in one fenced untrusted block) */
  editorCapture?: boolean
}
