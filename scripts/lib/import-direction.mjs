// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Lint rule `erfana/import-direction`: inside the main process and inside the renderer, imports point one way
 * (.claude/rules/architecture.md § Where code goes). A lower layer never imports a higher one; the same layer is fine.
 * `no-restricted-imports` in eslint.config.mjs guards the borders between main, preload, renderer and shared.
 */
import path from 'node:path'

/** Highest layer first. A folder that is not listed has no layer, and nothing is said about it. */
const LAYERS = [
  { root: 'src/main', layers: [['ipc'], ['services'], ['utils']] },
  { root: 'src/renderer/src', layers: [['components'], ['hooks'], ['stores', 'services'], ['utils']] }
]
const ALIASES = { '@main/': 'src/main/', '@renderer/': 'src/renderer/src/' }
/** Files that build the app out of its parts; they may import any layer. */
export const WIRING = new Set(['src/main/ipc/preview-handlers.ts', 'src/main/ipc/preview/buildPreviewGraph.ts', 'src/main/services/browser/browserAppSetup.ts'])

/** The side, the layer's name and its height (0 is the highest) of a repository path, or null. */
export function layerOf(file) {
  for (const { root, layers } of LAYERS) {
    if (!file.startsWith(`${root}/`)) continue
    const folder = file.slice(root.length + 1).split('/')[0]
    const height = layers.findIndex((names) => names.includes(folder))
    return height === -1 ? null : { root, folder, height }
  }
  return null
}

/** The repository path an import names, or null for a package. */
export function targetOf(file, spec) {
  if (spec.startsWith('.')) return path.posix.join(path.posix.dirname(file), spec)
  const alias = Object.keys(ALIASES).find((name) => spec.startsWith(name))
  return alias === undefined ? null : ALIASES[alias] + spec.slice(alias.length)
}

/** Why `file` may not import `spec`, or null. */
export function wrongWay(file, spec) {
  const from = layerOf(file)
  const target = targetOf(file, spec)
  const to = target === null ? null : layerOf(target)
  if (from === null || to === null || from.root !== to.root || to.height >= from.height || WIRING.has(file)) return null
  return `${from.folder} must not import from ${to.folder}: imports point from ${to.folder} down to ${from.folder} (.claude/rules/architecture.md)`
}

export const importDirection = {
  meta: { type: 'problem', schema: [], messages: { wrongWay: '{{reason}}' } },
  create(context) {
    const file = path.relative(context.cwd, context.filename).split(path.sep).join('/')
    if (layerOf(file) === null) return {}
    const check = (source) => {
      // `import(`../x`)`: a template without a variable names a file too.
      const spec = source?.type === 'TemplateLiteral' && source.expressions.length === 0 ? source.quasis[0].value.cooked : source?.value
      if (typeof spec !== 'string') return
      const reason = wrongWay(file, spec)
      if (reason !== null) context.report({ node: source, messageId: 'wrongWay', data: { reason } })
    }
    const fromSource = (node) => check(node.source)
    return {
      ImportDeclaration: fromSource,
      ExportNamedDeclaration: fromSource,
      ExportAllDeclaration: fromSource,
      ImportExpression: fromSource,
      TSImportType: (node) => check(node.source ?? node.argument?.literal),
      TSExternalModuleReference: (node) => check(node.expression),
      "CallExpression[callee.name='require']": (node) => check(node.arguments[0])
    }
  }
}
