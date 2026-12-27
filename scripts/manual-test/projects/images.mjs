// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// The data of docs/testing/manual/images-import-export.md: pictures and export pages in `manual-test`,
// and `sources`, the files to import. Pictures and PDF files are written here in plain JavaScript;
// ffmpeg, LibreOffice and macOS `say` make the rest.

import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { dirname, join } from 'node:path'
import { URL, pathToFileURL } from 'node:url'
import { copyOf, empty, fill, made, only } from '../lib/build.mjs'

const MB = 1024 * 1024
/** A page with one comment block that Erfana accepts; the unit tests keep it valid. */
const COMMENTED = readFileSync(new URL('../../../src/shared/markdownComments/__fixtures__/goldens/g-m01-paragraph.md', import.meta.url), 'utf8')

// ---- Pictures ----------------------------------------------------------------------------------

/** Four corners of different colours, so that a cut, moved or turned picture is easy to see. */
function corners(w, h) {
  const [red, green, blue, yellow, line] = [[220, 40, 40], [40, 160, 60], [40, 80, 220], [240, 200, 40], [255, 255, 255]]
  return (x, y) => {
    if (x % 100 === 0 || y % 100 === 0) return line
    if (y < h / 2) return x < w / 2 ? red : green
    return x < w / 2 ? blue : yellow
  }
}
const plain = (colour) => () => colour

function png(w, h, colourAt) {
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0, i = 0; y < h; y++) {
    i++
    for (let x = 0; x < w; x++) for (const part of colourAt(x, y)) raw[i++] = part
  }
  const chunk = (type, data) => {
    const out = Buffer.alloc(data.length + 12)
    out.writeUInt32BE(data.length, 0)
    out.write(type, 4, 'latin1')
    data.copy(out, 8)
    out.writeUInt32BE(crc32(out.subarray(4, data.length + 8)), data.length + 8)
    return out
  }
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0, 0])
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  const start = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  return Buffer.concat([start, chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

function bmp(w, h, colourAt) {
  const row = Math.ceil((w * 3) / 4) * 4
  const out = Buffer.alloc(54 + row * h)
  out.write('BM', 0, 'latin1')
  out.writeUInt32LE(out.length, 2)
  out.writeUInt32LE(54, 10)
  out.writeUInt32LE(40, 14)
  out.writeInt32LE(w, 18)
  out.writeInt32LE(h, 22)
  out.writeUInt16LE(1, 26)
  out.writeUInt16LE(24, 28)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = colourAt(x, h - 1 - y)
      out.set([b, g, r], 54 + y * row + x * 3)
    }
  }
  return out
}

/** An icon file that holds square PNG pictures of these sizes. */
function ico(sizes) {
  const pictures = sizes.map((s) => png(s, s, corners(s, s)))
  const head = Buffer.alloc(6 + 16 * sizes.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(sizes.length, 4)
  let at = head.length
  sizes.forEach((s, i) => {
    head.set([s, s, 0, 0, 1, 0, 24, 0], 6 + 16 * i)
    head.writeUInt32LE(pictures[i].length, 14 + 16 * i)
    head.writeUInt32LE(at, 18 + 16 * i)
    at += pictures[i].length
  })
  return Buffer.concat([head, ...pictures])
}

const PHOTO = [1200, 800, corners(1200, 800)]
const tile = png(40, 30, corners(40, 30))
const many = Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`images/many/p${String(i + 1).padStart(3, '0')}.png`, tile]))

// ---- Documents ---------------------------------------------------------------------------------

/** A PDF with real text. `pages` is a list of pages, each a list of lines in plain ASCII. */
function pdf(pages) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ]
  pages.forEach((lines, i) => {
    const text = `BT /F1 18 Tf 72 760 Td 26 TL ${lines.map((l) => `(${l}) Tj T*`).join(' ')} ET`
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
      `<< /Length ${text.length} >>\nstream\n${text}\nendstream`
    )
  })
  let out = '%PDF-1.4\n'
  const at = objects.map((o, i) => {
    const start = out.length
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
    return String(start).padStart(10, '0')
  })
  const xref = out.length
  out += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((a) => `${a} 00000 n \n`).join('')}`
  return `${out}trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
}

/** Pages with enough text that nothing looks like a scan. */
const numbered = (count) => Array.from({ length: count }, (_, i) => [
  `This is page ${i + 1} of ${count}.`,
  'The blue boat carries boxes along the river every morning.',
  'The green lamp stands on the table near the open window.',
  'Nobody reads this text, but a test looks for the number above.'
])

/** A flat presentation file, one line of large text on each slide. LibreOffice reads it. */
const slides = (lines) => `<?xml version="1.0" encoding="UTF-8"?>
<office:document ${[['office', 'office'], ['drawing', 'draw'], ['text', 'text'], ['style', 'style'], ['svg-compatible', 'svg'], ['xsl-fo-compatible', 'fo']]
    .map(([name, short]) => `xmlns:${short}="urn:oasis:names:tc:opendocument:xmlns:${name}:1.0"`).join(' ')} office:version="1.2" office:mimetype="application/vnd.oasis.opendocument.presentation">
<office:automatic-styles><style:style style:name="T" style:family="text"><style:text-properties fo:font-size="36pt" fo:color="#000000"/></style:style>
<style:style style:name="B" style:family="graphic"><style:graphic-properties draw:fill="none" draw:stroke="none"/></style:style></office:automatic-styles>
<office:body><office:presentation>${lines.map((line, i) => `<draw:page draw:name="p${i + 1}"><draw:frame draw:style-name="B" svg:x="1cm" svg:y="2cm" svg:width="26cm" svg:height="3cm"><draw:text-box><text:p><text:span text:style-name="T">${line}</text:span></text:p></draw:text-box></draw:frame></draw:page>`).join('')}</office:presentation></office:body>
</office:document>
`

/** LibreOffice, with a profile of its own, so that an open LibreOffice does not disturb it. */
const office = (from, to) => made(['soffice'], (out, dir) => [
  'soffice', `-env:UserInstallation=${pathToFileURL(join(dirname(out), 'office-profile'))}`,
  '--headless', '--convert-to', to, '--outdir', dirname(out), join(dir, from)
])
const LOCKED = 'pdf:writer_pdf_Export:{"EncryptFile":{"type":"boolean","value":"true"},"DocumentOpenPassword":{"type":"string","value":"made-up-word"}}'

// ---- Sound and video ---------------------------------------------------------------------------

const ffmpeg = (...args) => made(['ffmpeg'], (out, dir) => ['ffmpeg', '-y', '-loglevel', 'error', ...args.map((a) => (a.startsWith('@') ? join(dir, a.slice(1)) : a)), out])
const TONE = ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=3']
const PICTURE = ['-f', 'lavfi', '-i', 'testsrc=s=320x240:r=10:d=8']

/** Spoken English. The voice has a name, because the voice of the system can speak another language. */
const spoken = (text, ...args) => only('darwin', made(['say', 'ffmpeg'], (out) => [
  ['say', '-v', 'Samantha', '-o', `${out}.aiff`, text],
  ['ffmpeg', '-y', '-loglevel', 'error', '-i', `${out}.aiff`, ...args, out]
]))
const withSpeech = (...args) => only('darwin', ffmpeg(...PICTURE, '-i', '@speech.mp3', '-shortest', '-pix_fmt', 'yuv420p', ...args))

const COUNTED = Array.from({ length: 330 }, (_, i) => `This is line ${i + 1}.`).join(' ')

export default [
  {
    project: 'manual-test',
    neededBy: 'IMG, EX, TERM-S5',
    files: {
      'images/photo.png': png(...PHOTO),
      'images/photo.bmp': bmp(...PHOTO),
      'images/photo.jpg': ffmpeg('-i', '@images/photo.png', '-q:v', '2'),
      'images/photo.webp': office('images/photo.png', 'webp'),
      'images/other.png': png(600, 400, plain([40, 80, 220])),
      'images/live.png': copyOf('images/photo.png'),
      'images/delete-me.png': copyOf('images/photo.png'),
      'images/small.bmp': bmp(120, 80, corners(120, 80)),
      'images/anim.gif': ffmpeg('-f', 'lavfi', '-i', 'testsrc=s=320x240:r=5:d=2'),
      'images/multi.ico': ico([16, 64]),
      'images/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="green"/><circle cx="50" cy="50" r="30" fill="white"/></svg>\n',
      'images/broken.png': 'not a picture\n',
      'images/broken.svg': '<svg xmlns="http://www.w3.org/2000/svg"><rect></svg\n',
      ...many,
      'docs/export.md': '# Export page\n\nThe first words of the export page.\n\n- Alpha item\n- Beta item\n\n| Name | Boxes |\n|---|---|\n| Blue boat | 17 |\n| Green lamp | 42 |\n\n![photo](../images/photo.png)\n\n```mermaid\nflowchart LR\n  A[Harbour] --> B[Market]\n```\n\nThe last words of the export page.\n',
      'docs/export-broken.md': '# Two diagrams\n\nText before.\n\n```mermaid\nflowchart LR\n  A[Good one] --> B[Works]\n```\n\nText between.\n\n```mermaid\nflowchart LR\n  A[Broken one --> ]]\n```\n\nText after.\n',
      'docs/export-comment.md': COMMENTED,
      'docs/remote.md': '# Remote picture\n\nText before the picture.\n\n![remote](http://127.0.0.1:8129/remote.png)\n\nText after the picture.\n'
    }
  },
  {
    project: 'sources',
    neededBy: 'IMP, TR, PT-S4, SYS-S8',
    files: {
      'note.txt': 'The first note: seven red apples.\n',
      'note2.txt': 'The second note: nine green pears.\n',
      'empty.txt': empty(),
      'huge.txt': fill(51 * MB, `${'x'.repeat(99)}\n`),
      'toobig.txt': fill(251 * MB, `${'x'.repeat(99)}\n`),
      'big.bmp': ffmpeg('-f', 'lavfi', '-i', 'color=c=red:s=5000x4000', '-frames:v', '1', '-pix_fmt', 'bgr24'),
      'report.pdf': pdf(numbered(3)),
      'pages.pdf': pdf(numbered(101)),
      'pages-1001.pdf': pdf(numbered(1001)),
      'made-from/letter.txt': 'Erfana test letter\n\nThe blue boat carries 17 boxes.\n',
      'made-from/locked.txt': 'A locked page.\n',
      'made-from/table.csv': 'Item,Boxes\nBlue boat,17\nGreen lamp,42\n',
      'made-from/slides.fodp': slides(['First slide: the blue boat', 'Second slide: the green lamp']),
      'made-from/scan.fodp': slides(['The green lamp costs 42 coins.']),
      'made-from/polish.fodp': slides(['Zażółć gęślą jaźń. Żółta łódź.']),
      'letter.docx': office('made-from/letter.txt', 'docx'),
      'table.xlsx': office('made-from/table.csv', 'xlsx'),
      'slides.pptx': office('made-from/slides.fodp', 'pptx'),
      'locked.pdf': office('made-from/locked.txt', LOCKED),
      'scan.png': office('made-from/scan.fodp', 'png'),
      'scan.tiff': ffmpeg('-i', '@scan.png'),
      'polish.png': office('made-from/polish.fodp', 'png'),
      'tone.mp3': ffmpeg(...TONE),
      'tone.wav': ffmpeg(...TONE),
      'tone.m4a': ffmpeg(...TONE, '-c:a', 'aac'),
      'tone.ogg': ffmpeg(...TONE, '-c:a', 'libopus'),
      'tone.flac': ffmpeg(...TONE),
      'notaudio.mp3': 'not audio\n',
      'silent.mp4': ffmpeg('-f', 'lavfi', '-i', 'testsrc=s=320x240:r=10:d=3', '-c:v', 'mpeg4'),
      'speech.mp3': spoken('This is a short test recording. The blue boat carries seventeen boxes.'),
      'long.mp3': spoken(COUNTED, '-t', '540'),
      'clip.mp4': withSpeech('-c:v', 'mpeg4', '-c:a', 'aac'),
      'clip.mov': withSpeech('-c:v', 'mpeg4', '-c:a', 'aac'),
      'clip.webm': withSpeech('-c:v', 'libvpx', '-c:a', 'libopus')
    }
  }
]
