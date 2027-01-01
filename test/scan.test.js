import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { textPatch } from '../src/patch.js'
import { scanPixels, overlap } from '../src/scan.js'
import { summarize, attachScreen, screen } from '../src/screen.js'
function analyze(path) {
  const { width, height, data } = PNG.sync.read(readFileSync(path))
  const gray = data.filter((_, i) => i % 4 === 0)
  return scanPixels(gray, width, height)
}

test('the learned model localizes an edited field and leaves the paired clean image unflagged', () => {
  const edit = analyze('assets/scan-demo.png')
  assert.equal(edit.status, 'flag')
  assert.ok(edit.patch && edit.patch.width > edit.patch.height)
  assert.ok(edit.x > 53 && edit.x < 86 && edit.y > 51 && edit.y < 66)
  assert.equal(edit.reason, 'smoother')
  assert.equal(analyze('assets/scan-original.png').status, 'clear')
  assert.equal(scanPixels(new Uint8Array(400 * 400).fill(255), 400, 400).status, 'limited')
  assert.equal(scanPixels(new Uint8Array(65 * 300), 65, 300).status, 'limited')
})

test('visual clues cannot change the file evidence', () => {
  const flagged = summarize({ total: 1, pages: [{ page: 1, status: 'flag' }] })
  const skipped = summarize({ total: 1, pages: [{ page: 1, status: 'limited' }] })
  const clear = summarize({ total: 1, pages: [{ page: 1, status: 'clear' }] })
  assert.equal(clear.status, 'No edit pattern detected')
  assert.equal(skipped.status, 'Insufficient detail')
  const noProof = { state: 'Inconclusive' }
  assert.equal(attachScreen(noProof, flagged).state, 'Inconclusive')
  assert.equal(attachScreen(noProof, clear).state, 'Inconclusive')
  assert.equal(attachScreen(noProof, skipped).state, 'Inconclusive')
  for (const state of [
    'Mismatch',
    'Exact match',
    'Signature intact',
    'Signer matched',
    'Review needed',
  ]) {
    assert.equal(attachScreen({ state }, flagged).state, state)
    assert.equal(attachScreen({ state }, clear).state, state)
  }
})

test('PDF layout check ignores repeated and adjacent text and never exports page contents', () => {
  const run = (x, str) => ({ str, width: 80, height: 12, transform: [12, 0, 0, 12, x, 80] })
  const viewport = { width: 250, height: 250, convertToViewportPoint: (x, y) => [x, 250 - y] }
  const a = run(50, 'private one')
  assert.equal(overlap([a, a, run(137, 'private two')], viewport), null)
  const mark = overlap([a, run(52, 'private two')], viewport)
  assert.deepEqual(mark, { x: 36, y: 66 })
  assert.equal(
    summarize({ pages: [{ layer: mark, status: 'limited' }], total: 1 }).status,
    'Overlapping text',
  )
})

test('non-visual and oversized files report the AI check as unavailable', async () => {
  assert.equal((await screen({}, { kind: 'Other format' })).status, 'Unavailable')
  const bytes = new Uint8Array([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 40, 0, 0, 0, 40, 0,
  ])
  assert.match((await screen({ bytes }, { kind: 'PNG' })).message, /24 megapixels/)
})

test('two boundaries, blank labels and dark ruled borders cannot trigger the patch indicator', () => {
  const w = 480,
    h = 310
  const gray = new Uint8Array(w * h).fill(222)
  function box(x1, y1, x2, y2, color) {
    for (let j = y1; j <= y2; j++) gray.fill(color, j * w + x1, j * w + x2 + 1)
  }
  const check = () => textPatch(gray, w, h, 220, 150)
  box(100, 130, 330, 167, 253)
  assert.equal(check(), null)
  for (let x = 160; x <= 235; x += 15) box(x, 140, x + 6, 159, 30)
  assert.ok(check())
  box(98, 130, 99, 167, 0)
  assert.equal(check(), null)
  box(0, 130, 128, 167, 253)
  assert.equal(check(), null)
})
