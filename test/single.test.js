import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { assess, withRegistry, pageCoverage } from '../src/single.js'
import { inspect } from '../src/inspect.js'
import { fingerprint } from '../src/model.js'
import { previousRevision, visuallyChanged } from '../src/revision.js'

const analyze = (...pages) =>
  assess({ format: { kind: 'PDF' }, ai: { pages, total: pages.length } })
test('visual clues alone cannot label a certificate edited or genuine, even on every page', () => {
  for (const page of [
    { status: 'clear' },
    { status: 'limited' },
    { status: 'flag', band: true, qr: true },
    { status: 'flag', band: true, layer: { x: 10, y: 60 } },
  ]) {
    const result = analyze(page, page)
    assert.equal(
      result.label,
      page.status === 'limited' ? 'Not enough detail' : 'No clear signs of editing',
    )
    assert.doesNotMatch(result.explanation, /fake|forged/i)
    assert.equal(result.verified, false)
    assert.equal(result.tone, 'neutral')
  }
})
test('the optional record check never reuses an earlier verification on a failed or missing lookup', () => {
  const report = {
    format: { kind: 'PDF' },
    comparisons: [],
    decision: analyze({ status: 'flag', band: true }),
  }
  const active = withRegistry(report, 'Active', 'College')
  assert.equal(active.decision.verified, true)
  for (const state of ['Expired', 'Revoked', 'Unregistered', 'Unavailable']) {
    assert.equal(withRegistry(active, state, null).decision.verified, false)
  }
  assert.equal(withRegistry(report, 'Active', null).decision.verified, false)
  assert.equal(
    withRegistry(
      { ...report, evidence: { state: 'warning', integrity: 'mismatch' } },
      'Active',
      'College',
    ).decision.verified,
    false,
  )
})
test('missing, unreadable and incomplete pages cannot give a clean all-pages assessment', () => {
  assert.deepEqual(
    pageCoverage({ total: 3, pages: [{ status: 'clear' }, { status: 'unavailable' }] }),
    { inspected: 1, complete: false },
  )
  assert.equal(analyze({ status: 'clear' }, { status: 'unavailable' }).label, 'Check incomplete')
  assert.equal(
    assess({ format: {}, ai: { total: 8, pages: [{ status: 'clear' }] } }).label,
    'Check incomplete',
  )
  assert.equal(assess({ format: { kind: 'DOCX' }, tracked: false }).label, 'No tracked edits found')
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

test('stronger localized evidence is distinct from an unsupported authenticity decision', () => {
  const patch = { status: 'flag', page: 4, band: true, patch: { x: 42, y: 52 } }
  assert.equal(analyze({ status: 'clear' }, patch).label, 'Possible text replacement')
  assert.equal(analyze(patch).verified, false)
  assert.equal(analyze({ ...patch, qr: true }).label, 'No clear signs of editing')
  assert.equal(
    analyze({ status: 'limited', page: 3, overlay: { x: 10, y: 70 } }).label,
    'Text replacement detected',
  )
  assert.equal(
    analyze({ status: 'limited', page: 2, signingText: true }).label,
    'Printed signature only',
  )
})
test('a trusted signature authenticates the covered file without granting issuer authority', () => {
  const evidence = {
    integrity: 'intact',
    current: true,
    state: 'intact',
    chain: { root: 'CCA India 2022' },
  }
  const check = (evidence) =>
    assess({
      format: { kind: 'PDF' },
      evidence,
      ai: { pages: [{ changed: true, status: 'flag', patch: {} }], total: 1 },
    })
  assert.equal(check(evidence).label, 'Digital signature verified')
  assert.equal(check(evidence).verified, false)
  assert.equal(check({ ...evidence, current: false }).label, 'Unchanged since signing')
  assert.equal(check({ ...evidence, integrity: 'mismatch' }).label, 'Signed content mismatch')
})
