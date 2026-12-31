// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Guards the four patches that keep the Markdown preview fast on a large file
// (DT-001): micromark, mdast-util-from-markdown, vfile-location, and the parse5
// inside hast-util-raw.
//
// 1. Each patch is applied to the installed package. An install that skipped
//    patch-package freezes the window again and fails nothing else.
// 2. The patched parsers build the same tree as the original ones. The original
//    source is made here from the installed file, by taking the patch back in
//    memory, and a second copy of the whole parser chain is loaded with it.
// 3. The work grows in line with the size of the file. The test counts list
//    items moved and characters read, never time, so a slow machine cannot fail
//    it and a fast one cannot hide the problem.
//
// Drop a patch, and its cases here, when its package fixes the slow step.
const root = path.resolve(import.meta.dirname, '..');
const PATCHES = [
  'hast-util-raw++parse5+7.3.0.patch',
  'mdast-util-from-markdown+2.0.3.patch',
  'micromark+4.0.3.patch',
  'vfile-location+5.0.3.patch'
];

/** Every file one patch changes: its path, and the text of each hunk before and after. */
function readPatch(name) {
  const text = fs.readFileSync(path.join(root, 'patches', name), 'utf8').replaceAll('\r\n', '\n');
  return text
    .split(/^diff --git .*\n/m)
    .slice(1)
    .map((part) => {
      const [head, ...hunks] = part.split(/^@@ .*\n/m);
      const side = (lines, skip) => lines.filter((line) => line !== '' && line[0] !== skip && line[0] !== '\\').map((line) => line.slice(1)).join('\n');
      return {
        file: /^\+\+\+ b\/(.+)$/m.exec(head)[1],
        hunks: hunks.map((hunk) => {
          const lines = hunk.split('\n');
          return { before: side(lines, '+'), after: side(lines, '-') };
        })
      };
    });
}

const patchedFiles = PATCHES.flatMap(readPatch);
const installed = (file) => fs.readFileSync(path.join(root, file), 'utf8').replaceAll('\r\n', '\n');

/** The installed file with the patch taken back. */
function originalSource({ file, hunks }) {
  return hunks.reduce((source, { before, after }) => {
    if (source.split(after).length !== 2) throw new Error(`the patch is not applied to ${file}`);
    return source.replace(after, () => before);
  }, installed(file));
}

// ---------------------------------------------------------------------------
// Two copies of each parser chain, told apart by the query of the module URL.
// A module loaded with `?copy=<name>` gives that query to all it imports.
// ---------------------------------------------------------------------------
const COPY = /[?&]copy=([a-z-]+)$/;
const chains = {};
/** The files that were loaded with the patch taken back. */
const servedOriginals = new Set();
let hooks;

beforeAll(async () => {
  const originals = new Map(patchedFiles.map((entry) => [path.join(root, entry.file), originalSource(entry)]));
  hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const copy = COPY.exec(context.parentURL ?? '')?.[1];
      if (!copy) return nextResolve(specifier, context);
      // `development` is what `npm run dev` resolves with: micromark has another build for it
      const others = context.conditions.filter((condition) => condition !== 'development');
      const conditions = copy.startsWith('dev-') ? [...others, 'development'] : others;
      const found = nextResolve(specifier, { ...context, conditions });
      return found.url.startsWith('file:') ? { ...found, url: `${found.url}?copy=${copy}` } : found;
    },
    load(url, context, nextLoad) {
      const copy = COPY.exec(url)?.[1];
      if (!copy) return nextLoad(url, context);
      const file = fileURLToPath(url.replace(COPY, ''));
      const source = copy.endsWith('original') ? originals.get(file) : undefined;
      if (source === undefined) return nextLoad(url, context);
      servedOriginals.add(file);
      return { format: 'module', source, shortCircuit: true };
    }
  });
  for (const copy of ['build-patched', 'build-original', 'dev-patched', 'dev-original']) {
    const load = (name) => import(/* @vite-ignore */ `${pathToFileURL(path.join(root, 'node_modules', name, 'index.js')).href}?copy=${copy}`);
    const { unified } = await load('unified');
    const [parse, gfm, breaksStep, rehype, raw] = (
      await Promise.all(['remark-parse', 'remark-gfm', 'remark-breaks', 'remark-rehype', 'rehype-raw'].map(load))
    ).map((module) => module.default);
    const { location } = await load('vfile-location');
    chains[copy] = {
      // The preview's own steps (src/shared/markdown/previewPipeline.ts), before sanitize drops anything
      tree(text, breaks = false) {
        const processor = unified().use(parse).use(gfm);
        if (breaks) processor.use(breaksStep);
        processor.use(rehype, { allowDangerousHtml: true }).use(raw);
        return processor.runSync(processor.parse(text), text);
      },
      location
    };
  }
});
afterAll(() => hooks?.deregister());

describe('the Markdown parser patches are applied', () => {
  it('covers every file that the patches change', () => {
    expect(patchedFiles.map(({ file }) => file)).toEqual([
      'node_modules/hast-util-raw/node_modules/parse5/dist/parser/index.js',
      'node_modules/mdast-util-from-markdown/dev/lib/index.js',
      'node_modules/mdast-util-from-markdown/lib/index.js',
      'node_modules/micromark/dev/lib/initialize/document.js',
      'node_modules/micromark/dev/lib/initialize/text.js',
      'node_modules/micromark/lib/initialize/document.js',
      'node_modules/micromark/lib/initialize/text.js',
      'node_modules/vfile-location/lib/index.js'
    ]);
  });

  it.each(patchedFiles.map((entry) => [entry.file, entry]))('%s', (file, { hunks }) => {
    const source = installed(file);
    for (const { before, after } of hunks) {
      expect(source).toContain(after);
      expect(source).not.toContain(before);
    }
  });
});

const BASE = {
  'a long paragraph with marks': 'A *few* words, `code`, a [link](x.md) and **more  \nwords** \\* here &amp; there.\n'.repeat(30),
  'spaces and tabs at line ends': 'one  \ntwo   \t\nthree \n\tfour\n\nfive\t\t\n   six  ',
  'raw HTML across blocks': '<div class="a">\n\n# Title\n\n<b>bold <i>both</b> italic</i>\n\n</div>\n\n<p>one<p>two</p>\n',
  'broken nesting of format tags': '<b><p>one</b>two</p><a href="x">a<div>b<a href="y">c</div></a>\n\n<i><b><u><div>deep</i></b></u></div>tail\n',
  'text loose in a table': '<table><tr>loose<td>cell</td></tr>more</table>\n\n| a | b |\n|---|:-:|\n| `x` | **y** |\n',
  'comments and unknown tags': 'a <!-- note --> b\n\n<!-- block\n\nwith a gap -->\n\n<x-y>custom</x-y> <<<ERFANA-X>>>\n',
  'lists, quotes and code': '- a\n  - b\n\n    c\n1. d\n> e\n> - f\n\n```js\nlet a = 1\n```\n\n    code\n- [x] done\n',
  'footnotes, strikes and addresses': 'T[^1] ~~s~~ www.example.com a@b.co\n\n[^1]: note *a*\n    more\n',
  'signs outside ASCII': 'Zażółć 🙂 – „x” \u0000 \u00a0 \u2028 end\n\n# 見出し\n',
  'nested lists': '- a\n  - b\n    1. c\n    2. d\n\n       e\n  - f\n- g\n\n* new\n+ list\n1) one\n3) three\n-\n- \n-   far\n',
  'loose and tight lists': '- a\n\n- b\n- c\n\n\n- d\n  \n  e\n\ntext\n\n- f\n  - g\n\n  - h\n- i\n',
  'quotes in quotes': '> a\n>> b\n>>> c\n> d\n\n> e\n>\n> f\n\n>\n> > # g\n>> ---\n',
  'lists in quotes and quotes in lists': '> - a\n>   - b\n>\n>   c\n> - d\n\n- > e\n  > - f\n  >   > g\n- h\n\n  > i\n',
  'lazy lines': '> a\nlazy\n> b\n\n- c\nlazy\n  - d\nlazy too\n\n> - e\nlazy\n> f\n\n> > g\n> lazy\nlazy\n===\n> ```\nnot lazy\n',
  'blocks that end a list or a quote': '- a\n# b\n- c\n***\n> d\n- e\n> ```\n> f\n\n1. g\n<div>\n- h\n</div>\n\n- | a | b |\n  |---|---|\n  | c | d |\ne | f\n',
  empty: '',
  'only line ends': '\n\n\n'
};
/** Each document with every kind of line end, and with two kinds mixed. */
const DOCUMENTS = Object.entries(BASE).flatMap(([name, text]) => {
  let line = 0;
  return [
    [`${name}, LF`, text],
    [`${name}, CRLF`, text.replaceAll('\n', '\r\n')],
    [`${name}, CR`, text.replaceAll('\n', '\r')],
    [`${name}, mixed line ends`, text.replaceAll('\n', () => ['\n', '\r\n', '\r'][line++ % 3])]
  ];
});

describe('the patched parsers give the same output as the original ones', () => {
  it('the original copies really run the original source of every patched file', () => {
    // If the hooks loaded one copy twice, every comparison below would hold for nothing
    expect([...servedOriginals].sort()).toEqual(patchedFiles.map(({ file }) => path.join(root, file)).sort());
    expect(new Set(Object.values(chains).map(({ location }) => location)).size).toBe(4);
  });

  it.each(DOCUMENTS)('%s', (_name, text) => {
    for (const build of ['build', 'dev']) {
      for (const breaks of [false, true]) {
        // The whole tree, with the place of every node in the file
        const patched = JSON.stringify(chains[`${build}-patched`].tree(text, breaks));
        expect(patched).toBe(JSON.stringify(chains[`${build}-original`].tree(text, breaks)));
        if (text.trim() !== '') expect(patched).toContain('"position"');
      }
    }
  });

  it('300 documents put together from pieces of lists, quotes and lazy lines', () => {
    // A fixed row of numbers (Park-Miller), so every run reads the same documents
    let state = 20261228;
    const pick = (items) => items[(state = (state * 48271) % 2147483647) % items.length];
    const STARTS = ['', '', '- ', '  ', '  - ', '    ', '1. ', '   ', '> ', '> - ', '>   ', '> > ', '- > ', '\t', '* '];
    const WORDS = ['one', 'two *x*', '', '', '# h', '---', '```', '| a | b |', '|---|---|', '[x] t', '<b>', '===', '    far'];
    for (let round = 0; round < 300; round++) {
      const text = Array.from({ length: 14 }, () => pick(STARTS) + pick(WORDS)).join('\n');
      for (const build of ['build', 'dev']) {
        expect(JSON.stringify(chains[`${build}-patched`].tree(text)), JSON.stringify(text)).toBe(
          JSON.stringify(chains[`${build}-original`].tree(text))
        );
      }
    }
  });

  it.each(DOCUMENTS)('line and column of every offset: %s', (_name, text) => {
    const patched = chains['build-patched'].location(text);
    const original = chains['build-original'].location(text);
    for (let offset = -1; offset <= text.length + 1; offset++) {
      const point = original.toPoint(offset);
      expect(patched.toPoint(offset)).toEqual(point);
      if (point) expect(patched.toOffset(point)).toBe(original.toOffset(point));
    }
  });
});

/** Runs `work` and counts what the slow steps did: items a `splice` shifts or a `slice` copies, and characters an `indexOf` reads. */
function countWork(work) {
  const { splice, slice } = Array.prototype;
  const { indexOf } = String.prototype;
  const count = { moved: 0, copied: 0, read: 0 };
  Array.prototype.slice = function (...args) {
    const copy = Reflect.apply(slice, this, args);
    count.copied += copy.length;
    return copy;
  };
  Array.prototype.splice = function (...args) {
    const length = this.length;
    const removed = Reflect.apply(splice, this, args);
    const start = args[0] < 0 ? Math.max(length + args[0], 0) : Math.min(args[0] ?? 0, length);
    // The tail moves only when the list gets longer or shorter
    if (this.length !== length) count.moved += length - start - removed.length;
    return removed;
  };
  String.prototype.indexOf = function (...args) {
    const found = Reflect.apply(indexOf, this, args);
    count.read += Math.max((found === -1 ? this.length : found) - (args[1] ?? 0), 0);
    return found;
  };
  try {
    work();
  } finally {
    Array.prototype.splice = splice;
    Array.prototype.slice = slice;
    String.prototype.indexOf = indexOf;
  }
  return count;
}

describe('the work grows with the size of the file, not with its square', () => {
  const SMALL = 500;
  /**
   * micromark hands on a list of more than 10,000 events in parts, which copies each event once more. Both
   * sizes are past that, so this one extra copy is not taken for growth.
   */
  const SMALL_IN_PARTS = 2000;
  const TIMES = 4;
  /** Work in line with the size grows 4 times; work with the square of the size grows 16 times. */
  const LINEAR = TIMES * 1.5;
  const SQUARE = TIMES * TIMES * 0.75;

  /** Documents of `lines` lines that make one patched step do all it can. */
  const CASES = [
    ['micromark: a paragraph with many lines', 'moved', (lines) => 'some _words here\n'.repeat(lines)],
    // `EditMap` copies the whole list with `slice`; the step after it moves the tail with `splice`
    ['micromark: many short lists', 'copied', (lines) => 'x\n\n- one\n- two\n\n'.repeat(lines / 5)],
    ['micromark: nested lists', 'copied', (lines) => '- a\n  - b\n    - c\n\n'.repeat(lines / 4)],
    ['micromark: quotes', 'copied', (lines) => '> a\n\nx\n\n'.repeat(lines / 4)],
    ['micromark: lists in quotes', 'copied', (lines) => '> - a\n>   - b\n\nx\n\n'.repeat(lines / 5)],
    ['micromark: lazy lines', 'copied', (lines) => '> a\nlazy\n\n'.repeat(lines / 3)],
    ['mdast-util-from-markdown: many short lists', 'moved', (lines) => 'x\n\n- one\n- two\n\n'.repeat(lines / 5)],
    ['mdast-util-from-markdown: one long list', 'moved', (lines) => '- one\n'.repeat(lines)],
    ['mdast-util-from-markdown: lists in quotes', 'moved', (lines) => '> - a\n>   - b\n\nx\n\n'.repeat(lines / 5)],
    ['parse5: many blocks on one page', 'moved', (lines) => 'words\n\n'.repeat(lines)],
    ['vfile-location: many lines and no \\r', 'read', (lines) => 'words\n\n'.repeat(lines)]
  ];

  // One test for each copy of the parser: both in one came close to the time limit on a Windows PC
  const RUNS = ['build', 'dev'].flatMap((copy) => CASES.map((testCase) => [copy, ...testCase]));

  it.each(RUNS)('%s: %s', (parser, _name, kind, make) => {
    const inParts = kind === 'copied' ? SMALL_IN_PARTS : SMALL;
    const growth = (copy, from) => {
      const small = countWork(() => chains[copy].tree(make(from)))[kind];
      const large = countWork(() => chains[copy].tree(make(from * TIMES)))[kind];
      return large / Math.max(small, 1);
    };
    // The count sees the slow step in the original, so a small number below means something
    // (the small size will do for it: the original is slow, and its growth shows at any size)
    expect(growth(`${parser}-original`, SMALL)).toBeGreaterThan(SQUARE);
    expect(growth(`${parser}-patched`, inParts)).toBeLessThan(LINEAR);
  });
});
