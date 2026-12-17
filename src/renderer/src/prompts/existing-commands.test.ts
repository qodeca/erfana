// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, it, expect } from 'vitest'
import { getPrompt, getPromptsForArea } from './registry'
import { promptRenderer } from './renderer'
import { mockPromptVariables } from './__test-utils__/fixtures'
import { renderAsSent } from './__test-utils__/renderAsSent'

/**
 * Regression tests to ensure existing commands still work after adding "Prompt"
 * This validates that no existing functionality was broken
 */
describe('Existing Commands - Regression Tests', () => {
  describe('Explain Command', () => {
    it('should still exist and work correctly', () => {
      const explain = getPrompt('explain')

      expect(explain).not.toBeNull()
      expect(explain?.id).toBe('explain')
      expect(explain?.label).toBe('Explain')
    })

    it('should still have autoExecute enabled', () => {
      const explain = getPrompt('explain')

      expect(explain?.autoExecute).toBe(true)
    })

    it('should not require user input', () => {
      const explain = getPrompt('explain')

      expect(explain?.requiresInput).toBe(false)
    })

    it('should render template correctly', () => {
      const explain = getPrompt('explain')
      expect(explain).not.toBeNull()

      const variables = mockPromptVariables({
        selectedText: 'Test content to explain'
      })

      const result = renderAsSent('explain', variables)

      expect(result).toContain('Test content to explain')
      // Template uses XML structure with "Explain" task
      expect(result).toContain('Explain')
    })

    // #530 A1: the lightbulb – "help me understand" – replaced the expand arrows.
    it('should use the lightbulb icon', () => {
      const explain = getPrompt('explain')

      expect(explain?.icon).toBe('lightbulb')
    })

    it('should be positioned first in context menu (order: 1)', () => {
      const explain = getPrompt('explain')

      expect(explain?.order).toBe(1)
    })
  })

  describe('Modify Command', () => {
    it('should still exist and work correctly', () => {
      const modify = getPrompt('modify')

      expect(modify).not.toBeNull()
      // #530 A3 / T9: one action, one name – the id stays `modify` for stored references.
      expect(modify?.id).toBe('modify')
      expect(modify?.label).toBe('Change')
    })

    it('should still require user input', () => {
      const modify = getPrompt('modify')

      expect(modify?.requiresInput).toBe(true)
    })

    it('should have autoExecute enabled', () => {
      // autoExecute enabled for all prompts (v0.5.3+)
      const modify = getPrompt('modify')

      expect(modify?.autoExecute).toBe(true)
    })

    it('should have correct inputLabel about modification', () => {
      const modify = getPrompt('modify')

      expect(modify?.inputLabel).toBeDefined()
      expect(modify?.inputLabel?.toLowerCase()).toContain('modif')
    })

    it('should render template with userInput correctly', () => {
      const modify = getPrompt('modify')
      expect(modify).not.toBeNull()

      const variables = mockPromptVariables({
        selectedText: 'Original text',
        userInput: 'Make it more concise'
      })

      const result = renderAsSent('modify', variables)

      expect(result).toContain('Original text')
      expect(result).toContain('Make it more concise')
    })

    it('should use the pencil icon', () => {
      const modify = getPrompt('modify')

      expect(modify?.icon).toBe('pencil')
    })

    it('should be third: order 3', () => {
      const modify = getPrompt('modify')

      expect(modify?.order).toBe(3)
    })
  })

  describe('Ask Command', () => {
    it('should still exist and work correctly', () => {
      const ask = getPrompt('ask')

      expect(ask).not.toBeNull()
      expect(ask?.id).toBe('ask')
      expect(ask?.label).toBe('Ask')
    })

    it('should still require user input', () => {
      const ask = getPrompt('ask')

      expect(ask?.requiresInput).toBe(true)
    })

    it('should have autoExecute enabled', () => {
      // autoExecute enabled for all prompts (v0.5.3+)
      const ask = getPrompt('ask')

      expect(ask?.autoExecute).toBe(true)
    })

    it('should have correct inputLabel about asking questions', () => {
      const ask = getPrompt('ask')

      expect(ask?.inputLabel).toBeDefined()
      expect(ask?.inputLabel?.toLowerCase()).toMatch(/know|ask/)
    })

    it('should render template with userInput correctly', () => {
      const ask = getPrompt('ask')
      expect(ask).not.toBeNull()

      const variables = mockPromptVariables({
        selectedText: 'Complex explanation',
        userInput: 'What does this mean?'
      })

      const result = renderAsSent('ask', variables)

      expect(result).toContain('Complex explanation')
      expect(result).toContain('What does this mean?')
    })

    it('should use the message-circle-question-mark icon', () => {
      const ask = getPrompt('ask')

      expect(ask?.icon).toBe('message-circle-question-mark')
    })

    it('should maintain order: 2', () => {
      const ask = getPrompt('ask')

      expect(ask?.order).toBe(2)
    })
  })

  describe('Mermaid Bug Report Command', () => {
    it('should still be accessible in registry', () => {
      const mermaid = getPrompt('mermaid-bug-report')

      expect(mermaid).not.toBeNull()
      expect(mermaid?.id).toBe('mermaid-bug-report')
    })

    it('should render template correctly with mermaid variables', () => {
      const mermaid = getPrompt('mermaid-bug-report')
      expect(mermaid).not.toBeNull()

      const variables = mockPromptVariables({
        selectedText: 'graph TD\n  A-->B',
        mermaidCode: 'graph TD\n  A-->B',
        mermaidError: 'Syntax error at line 2'
      })

      const result = promptRenderer.render(mermaid!.template, variables)

      expect(result).toContain('graph TD')
      expect(result).toContain('Syntax error at line 2')
      // The template now mutates the document: it must edit in place, not print.
      expect(mermaid!.mutatesDocument).toBe(true)
      // The old print-style "**Issue**:" output block must be gone.
      expect(result).not.toContain('**Issue**')
    })

    it('should be in correct area and subArea', () => {
      const mermaid = getPrompt('mermaid-bug-report')

      expect(mermaid?.area).toBe('markdown-preview')
      expect(mermaid?.subArea).toBe('mermaid-error')
    })

    it('should not appear in context-menu subArea', () => {
      const contextMenuPrompts = getPromptsForArea('markdown-preview', 'context-menu')
      const ids = contextMenuPrompts.map((p) => p.id)

      expect(ids).not.toContain('mermaid-bug-report')
    })
  })

  describe('Context Menu Ordering - No Regression', () => {
    // #530 A4: the shared four in one order, the tab's own Visualize after them.
    it('should keep the shared order: Explain, Ask, Change, Prompt, then Visualize', () => {
      const prompts = getPromptsForArea('markdown-preview', 'context-menu')
      const ids = prompts.map((p) => p.id)

      expect(ids).toEqual(['explain', 'ask', 'modify', 'prompt', 'visualize'])
    })

    it('should still have 5 context menu commands', () => {
      const prompts = getPromptsForArea('markdown-preview', 'context-menu')

      expect(prompts.length).toBe(5)
    })

    it('should keep order values 1 to 5', () => {
      const prompts = getPromptsForArea('markdown-preview', 'context-menu')

      expect(prompts.map((p) => p.order)).toEqual([1, 2, 3, 4, 5])
    })
  })

  describe('Total Template Count - No Regression', () => {
    it('should have exactly 7 templates total', () => {
      const prompts = getPromptsForArea('markdown-preview')

      // 5 context-menu + 1 mermaid-error + 1 mermaid-direction
      expect(prompts.length).toBe(7)
    })

    it('should include all original templates plus Visualize, Prompt, and direction change', () => {
      const prompts = getPromptsForArea('markdown-preview')
      const ids = prompts.map((p) => p.id)

      expect(ids).toContain('explain')
      expect(ids).toContain('modify')
      expect(ids).toContain('ask')
      expect(ids).toContain('visualize')
      expect(ids).toContain('prompt')
      expect(ids).toContain('mermaid-bug-report')
      expect(ids).toContain('change-mermaid-direction')
    })
  })

  describe('AutoExecute Behavior', () => {
    it('should have autoExecute=true for all prompts (v0.5.3+)', () => {
      const prompts = getPromptsForArea('markdown-preview', 'context-menu')

      // v0.5.3+: autoExecute enabled for all prompts
      prompts.forEach((prompt) => {
        expect(prompt.autoExecute).toBe(true)
      })
    })

    it('should have targetPanel=terminal for all commands', () => {
      const prompts = getPromptsForArea('markdown-preview')

      prompts.forEach((prompt) => {
        expect(prompt.targetPanel).toBe('terminal')
      })
    })
  })

  describe('RequiresInput Pattern - No Regression', () => {
    it('should maintain requiresInput pattern correctly', () => {
      const explain = getPrompt('explain')
      const modify = getPrompt('modify')
      const ask = getPrompt('ask')
      const visualize = getPrompt('visualize')
      const prompt = getPrompt('prompt')

      expect(explain?.requiresInput).toBe(false) // Direct execution
      expect(modify?.requiresInput).toBe(true)     // Needs modification instruction
      expect(ask?.requiresInput).toBe(true)        // Needs question
      expect(visualize?.requiresInput).toBe(true)  // Needs diagram type selection
      expect(prompt?.requiresInput).toBe(true)     // Needs custom prompt
    })

    it('should have 4 commands requiring input (was 2, now 4 with visualize)', () => {
      const prompts = getPromptsForArea('markdown-preview', 'context-menu')
      const requireInputCount = prompts.filter((p) => p.requiresInput).length

      expect(requireInputCount).toBe(4)
    })
  })

  describe('Template Variable Support - No Regression', () => {
    it('should still support all common variables across commands', () => {
      const commands = ['explain', 'modify', 'ask', 'visualize', 'prompt']

      commands.forEach((cmdId) => {
        // D6: the selected source travels in the fenced block, never raw
        const result = renderAsSent(cmdId, mockPromptVariables({ selectedText: 'Common content', userInput: 'x', diagramType: 'flowchart' }))
        expect(result).toContain('Common content')
        expect(getPrompt(cmdId)?.template).not.toContain('{{selectedText}}')
      })
    })

    it('should still support file context variables', () => {
      const explain = getPrompt('explain')
      const modify = getPrompt('modify')

      expect(explain?.template).toContain('{{#if fileRef}}')
      // The file path travels in the fenced block (D6)
      expect(renderAsSent('modify', mockPromptVariables({ filePath: '/p/doc.md', userInput: 'x' }))).toContain('File: /p/doc.md')
      expect(modify?.template).toContain('{{#if fileRef}}')
    })
  })
})
