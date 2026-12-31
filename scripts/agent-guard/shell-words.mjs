// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Reads a shell line well enough for the guard: which programs start, and with which words. Text in quotes and in a
 * here-document is data, so a pull request text that mentions a command is not that command. What runs inside
 * `$(…)`, backticks, `bash -c "…"`, `eval "…"` and a here-document for a shell counts as a command of its own.
 * Redirections (`> file`, `2>&1`) are left out of the words.
 */

const SEPARATORS = new Set([';', '&', '|', '\n', '(', ')', '{', '}'])
const SHELLS = /^(?:ba|z|da|k)?sh$|^(?:pwsh|powershell)$/i
/** Programs that start the program named after their own options, with their options that take a value. */
const WRAPPERS = {
  sudo: /^-[ugpCh]$/, doas: /^-[uC]$/, env: /^-[uCS]$/, command: null, nohup: null, setsid: null, time: null, exec: /^-a$/, stdbuf: /^-[ioe]$/,
  xargs: /^-[IdnPLsEa]$/, nice: /^-n$/, ionice: /^-[cnp]$/, timeout: /^-[ks]$/,
  then: null, do: null, else: null, if: null, while: null, until: null, '!': null
}
const DEEPEST = 5

const HEREDOC = /(?<!<)<<(?!<)-?[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|\\?([^\s;&|()<>'"]+))/y

/** The index of the line break after the here-document that ends with `mark`; its text starts after the line break at `from`. */
function endOfBody(line, from, mark) {
  let at = from
  while (at !== -1 && at < line.length) {
    const next = line.indexOf('\n', at + 1)
    if (line.slice(at + 1, next === -1 ? line.length : next).trim() === mark) return next === -1 ? line.length : next
    at = next
  }
  return line.length
}

/** The index after the `)` that closes a `$(` whose content starts at `from`. A quote or bracket in a here-document is only text. */
function endOfSubstitution(line, from, level = 0) {
  let depth = 1
  let quote = null
  let marks = []
  for (let i = from; i < line.length; i++) {
    const c = line[i]
    if (c === '\\' && quote !== "'") i++
    else if (c === '$' && line[i + 1] === '(' && quote === '"' && level < DEEPEST) i = endOfSubstitution(line, i + 2, level + 1) - 1
    else if (quote) quote = c === quote ? null : quote
    else if (c === '<') {
      HEREDOC.lastIndex = i
      const found = HEREDOC.exec(line)
      if (found === null) continue
      marks.push(found[1] ?? found[2] ?? found[3])
      i += found[0].length - 1
    } else if (c === '\n' && marks.length > 0) {
      for (const mark of marks) i = endOfBody(line, i, mark)
      marks = []
      i--
    }
    else if (c === "'" || c === '"') quote = c
    else if (c === '(') depth++
    else if (c === ')' && --depth === 0) return i + 1
  }
  return line.length + 1
}

/** Splits one text into simple commands, the texts of its substitutions and the bodies of its here-documents. */
class Reader {
  constructor(text) {
    this.text = text
    this.at = 0
    this.commands = []
    this.inner = []
    this.bodies = []
    this.waiting = []
    this.words = []
    this.word = null
    this.quoted = false
    this.redirect = null
  }

  add(part) {
    this.word = (this.word ?? '') + part
  }

  endWord() {
    if (this.word !== null) {
      if (this.redirect === null) this.words.push(this.word)
      else if (this.redirect === '<<') this.waiting.push(this.word)
      this.redirect = null
    }
    this.word = null
  }

  endCommand() {
    this.endWord()
    this.redirect = null
    if (this.words.length > 0) this.commands.push(this.words)
    this.words = []
  }

  /** From here to the character `mark`, or to the end; `at` then stands on the mark. */
  upTo(mark, from) {
    const found = this.text.indexOf(mark, from)
    const end = found === -1 ? this.text.length : found
    this.at = end
    return this.text.slice(from, end)
  }

  /** After a line with `<<EOF`: take the lines up to EOF. */
  takeBodies() {
    for (const mark of this.waiting) {
      const body = []
      while (this.at + 1 < this.text.length) {
        const row = this.upTo('\n', this.at + 1)
        if (row.trim() === mark) break
        body.push(row)
      }
      this.bodies.push(body.join('\n'))
    }
    this.waiting = []
  }

  /** `>`, `2>&1`, `&>`, `<<EOF`: the operator and the word after it are no words of the command. */
  takeRedirection() {
    const [operator] = /^&?(?:<<<|<<-?|<>|<&|<|>>|>\||>&|>)/.exec(this.text.slice(this.at, this.at + 4))
    if (/^\d+$/.test(this.word ?? '')) this.word = null
    this.endWord()
    this.at += operator.length - 1
    // `<(…)` and `>(…)` run a command; the bracket then starts it.
    if (this.text[this.at + 1] !== '(') this.redirect = /^<<-?$/.test(operator) ? '<<' : '>'
  }

  substitution() {
    if (this.text[this.at] === '`') {
      const found = this.upTo('`', this.at + 1)
      this.inner.push(found)
      return this.add(`\`${found}\``)
    }
    const end = endOfSubstitution(this.text, this.at + 2)
    this.inner.push(this.text.slice(this.at + 2, end - 1))
    this.add(this.text.slice(this.at, end))
    this.at = end - 1
  }

  /** Characters that mean the same inside double quotes. Returns whether it took one. */
  takeAnywhere(c, next) {
    if ((c === '$' && next === '(') || c === '`') this.substitution()
    else if (c === '"') {
      this.quoted = !this.quoted
      this.word ??= ''
    } else if (c === '\\' && next !== undefined && (!this.quoted || /["\\$`]/.test(next))) {
      this.at++
      this.add(next)
    } else if (this.quoted) this.add(c)
    else return false
    return true
  }

  read() {
    const { text } = this
    for (; this.at < text.length; this.at++) {
      const c = text[this.at]
      const next = text[this.at + 1]
      if (this.takeAnywhere(c, next)) continue
      if (c === "'") this.add(this.upTo("'", this.at + 1))
      else if (c === '#' && this.word === null) {
        this.upTo('\n', this.at)
        this.at--
      } else if (c === '<' || c === '>' || (c === '&' && next === '>')) this.takeRedirection()
      else if (SEPARATORS.has(c) && !(this.word !== null && /[{}]/.test(c))) {
        this.endCommand()
        if (c === '\n') this.takeBodies()
      } else if (/\s/.test(c)) this.endWord()
      else this.add(c)
    }
    this.endCommand()
    return this
  }
}

const programOf = (word) => word.replace(/^.*[\\/]/, '').replace(/\.(?:exe|cmd)$/i, '')
/** A shell that reads its commands from its input. */
const readsInput = ([program, ...args]) => SHELLS.test(program) && args.every((arg) => arg.startsWith('-'))

/** The simple commands of a line, each as its list of words. */
export function commandsOf(line, depth = 0) {
  if (depth > DEEPEST) return []
  const { commands, inner, bodies } = new Reader(line.replace(/\\\r?\n/g, ' ')).read()
  const found = commands.flatMap((words) => unwrap(words, depth))
  const scripts = found.some(readsInput) ? [...inner, ...bodies] : inner
  return [...found, ...scripts.flatMap((text) => commandsOf(text, depth + 1))]
}

/** A PowerShell line in the spelling of the other shells: there a backtick is the escape, and `\` is only a letter. */
export const fromPowerShell = (line) => line.replaceAll('\\', '/').replace(/`\r?\n/g, ' ').replace(/`(.)/g, '$1')

/** Drop `FOO=1`, `sudo`, `env` and the like in front; open `bash -c "…"`, `eval "…"` and `find -exec …`. */
function unwrap(words, depth) {
  let from = 0
  for (; from < words.length; from++) {
    if (/^[A-Za-z_]\w*=/.test(words[from])) continue
    const name = programOf(words[from])
    // `command -v x` only asks where x is.
    if (name === 'command' && /^-[vV]$/.test(words[from + 1] ?? '')) return []
    if (!Object.hasOwn(WRAPPERS, name)) break
    // Its options, and the number of `timeout 5` or `nice -n 5`.
    while (/^(?:-.*|\d+(?:\.\d+)?[smhd]?)$/.test(words[from + 1] ?? '')) from += WRAPPERS[name]?.test(words[from + 1]) ? 2 : 1
  }
  const rest = words.slice(from)
  if (rest.length === 0) return []
  const program = programOf(rest[0])
  if (program === 'eval') return commandsOf(rest.slice(1).join(' '), depth + 1)
  if (program === 'find') {
    const at = rest.findIndex((word) => /^-(?:exec|execdir|ok|okdir)$/.test(word))
    return at === -1 ? [rest] : [rest.slice(0, at), ...unwrap(rest.slice(at + 1), depth)]
  }
  if (SHELLS.test(program) || /^cmd$/i.test(program)) {
    const at = rest.findIndex((word) => /^(?:-(?:[a-z]*c|command)|\/c)$/i.test(word))
    if (at !== -1 && rest[at + 1] !== undefined) return commandsOf(rest.slice(at + 1).join(' '), depth + 1)
  }
  return [[program, ...rest.slice(1)]]
}
