import assert from 'node:assert/strict'
import { test } from 'node:test'
import { editability, verdict } from '../src/verdict.js'
import { fingerprint } from '../src/model.js'
import { inspect } from '../src/inspect.js'

const blank = { format: {}, comparisons: [] }
const equal = { ...blank, comparisons: [{ match: true }] }
const active = { registryStatus: 'Active', signedIssuer: 'Test college' }

test('AI texture findings, absence of findings and unsupported checks cannot certify a file', () => {
  for (const ai of [{ pages: [{ status: 'flag' }] }, { pages: [{ status: 'clear' }] }, null]) {
    assert.equal(verdict({ ...blank, ai }).label, 'Not verified')
    assert.equal(verdict({ ...blank, ai }, active).label, 'Original document verified')
    assert.equal(verdict({ ...equal, ai }, { trusted: true }).basis, 'reference')
  }
})

test('independent references and signer certificates need a confirmed source', () => {
  const pinned = { ...blank, evidence: { state: 'pinned' } }
  assert.equal(verdict(equal).verified, false)
  assert.equal(verdict(pinned).verified, false)
  assert.equal(verdict(pinned, { trusted: true }).basis, 'signer')
  assert.equal(
    verdict({ ...blank, evidence: { state: 'intact' } }, { trusted: true }).verified,
    false,
  )
  assert.equal(verdict(blank, { registryStatus: 'Active' }).verified, false)
  assert.equal(verdict(blank, { trusted: true }).verified, false)
  assert.equal(verdict(blank, { example: true }).verified, false)
})

test('conflicting references, integrity failures and inactive records override positive matches', () => {
  for (const status of ['Expired', 'Revoked', 'Unavailable']) {
    assert.equal(
      verdict(equal, { ...active, trusted: true, registryStatus: status }).verified,
      false,
    )
  }
  for (const extra of [
    { comparisons: [{ match: true }, { match: false }] },
    { format: { warning: true } },
    { evidence: { state: 'warning' } },
  ]) {
    assert.equal(verdict({ ...equal, ...extra }, { ...active, trusted: true }).verified, false)
  }
})

test('a text document is editable and its reference match depends on actual content', async () => {
  const original = new File(['Score 63'], 'report.txt')
  const changed = new File(['Score 96'], 'report.txt')
  const report = await inspect(await fingerprint(original, true), { original })
  const mismatch = await inspect(await fingerprint(changed, true), { original })
  assert.match(editability(report), /Editable format/)
  assert.equal(verdict(report).verified, false)
  assert.equal(verdict(report, { trusted: true }).verified, true)
  assert.equal(verdict(mismatch, { trusted: true }).basis, 'different')
  assert.equal(
    editability({ ...blank, editableFields: true }).startsWith('Editable PDF form'),
    true,
  )
  assert.equal(editability(blank), null)
})
