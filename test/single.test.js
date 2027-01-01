import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { assess } from '../src/single.js'
import { inspect } from '../src/inspect.js'
import { fingerprint } from '../src/model.js'
import { previousRevision, visuallyChanged } from '../src/revision.js'

const analyze = (...pages) =>
  assess({ format: { kind: 'PDF' }, ai: { pages, total: pages.length } })
test('one visual clue is insufficient, multiple signals can suggest an edit, neither certifies origin', () => {
  assert.equal(analyze({ status: 'flag' }).label, 'Inconclusive')
  assert.equal(analyze({ status: 'clear', layer: { x: 10, y: 60 } }).label, 'Inconclusive')
  assert.equal(analyze({ status: 'flag', band: true }).label, 'Likely edited')
  assert.equal(analyze({ status: 'limited' }).label, 'Inconclusive')
  assert.equal(analyze({ status: 'clear' }).label, 'No edits detected')
  assert.equal(analyze({ status: 'clear' }).verified, false)
})
test('missing, unreadable and incomplete pages cannot give a clean all-pages assessment', () => {
  assert.equal(analyze({ status: 'clear' }, { status: 'unavailable' }).label, 'Inconclusive')
  assert.equal(
    assess({ format: {}, ai: { total: 8, pages: [{ status: 'clear' }] } }).label,
    'Inconclusive',
  )
  assert.equal(assess({ format: { kind: 'DOCX' }, tracked: false }).label, 'Inconclusive')
  assert.equal(assess({ format: { kind: 'DOCX' }, tracked: true }).label, 'Tracked edits found')
})
test('a single signed PDF distinguishes intact bytes, modified bytes and later data without a reference', async () => {
  const file = readFileSync('test/fixtures/signed.pdf')
  const inspectOne = async (data) =>
    assess(await inspect(await fingerprint(new File([data], 'doc.pdf'), true)))
  const result = await inspectOne(file)
  assert.equal(result.label, 'Unchanged since signing')
  assert.equal(result.verified, false)
  const changed = Buffer.from(file)
  changed[changed.indexOf('Sample 123') + 7] = 57
  assert.equal((await inspectOne(changed)).label, 'Signed content mismatch')
  assert.equal(
    (await inspectOne(Buffer.concat([file, Buffer.from('\nstartxref\n0\n%%EOF\n')]))).label,
    'Later data detected',
  )
})
test('PDF revision check requires a linked saved revision and a material rendering difference', () => {
  const earlier = '%PDF-1.4\nxref\ntrailer <<>>\nstartxref\n9\n%%EOF'
  const build = (prev) =>
    Buffer.from(
      earlier +
        '\nxref\ntrailer << /Prev ' +
        prev +
        ' >>\nstartxref\n' +
        (earlier.length + 1) +
        '\n%%EOF',
    )
  assert.equal(previousRevision(build(9)).toString(), earlier)
  assert.equal(previousRevision(build(45)), null)
  assert.equal(previousRevision(Buffer.from(earlier)), null)
  const current = Buffer.alloc(200)
  assert.equal(visuallyChanged(current, current), false)
  assert.equal(visuallyChanged(current, Buffer.alloc(200, 255)), true)
  assert.equal(analyze({ changed: true, status: 'limited' }).label, 'Changes detected')
})
