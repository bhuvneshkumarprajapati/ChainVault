import test from 'node:test'
import assert from 'node:assert/strict'
import { compareQR, qrSummary } from '../src/qr.js'
import { assess, withRegistry } from '../src/single.js'
const text = 'Certificate No. AX-995213 Roll No. 774431 Document URI: in.gov.cbse-HSCER-2384741'
test('compares only unique explicitly labelled fields and keeps values out of output', () => {
  for (const qr of [
    'Certificate No. AX-995213',
    '{"certificateNumber":"AX-995213"}',
    '<Certificate number="AX-995213"/>',
    'https://verify.digilocker.gov.in/?certno=AX-995213',
  ]) {
    const result = compareQR(qr, text)
    assert.deepEqual(result.matches, ['certificate number'])
    assert.ok(!JSON.stringify(result).includes('995213'))
  }
  assert.deepEqual(compareQR('in.gov.cbse-HSCER-2384741', text).matches, ['document URI'])
  assert.deepEqual(compareQR('Roll No 338825', text).differences, ['roll number'])
  assert.deepEqual(compareQR('Roll No 338825', text + ' Roll No 222222').differences, [])
  assert.deepEqual(compareQR('AX-995213', text).matches, [])
})
test('links, binary payloads and misleading hostnames never grant official verification', () => {
  for (const data of [
    'https://digilocker.gov.in.evil.example/?certno=AX-995213',
    'https://digilocker.gov.in@other.invalid/?rollno=774431',
    'https://digilocker.gov.in:8888/?certno=AX-995213',
    'http://digilocker.gov.in/?rollno=774431',
    'javascript:alert(0)',
    '\u0000rollno=774431',
  ]) {
    const code = compareQR(data, text)
    assert.notEqual(code.kind, 'locker-link')
    assert.equal(code.matches.length, 0)
    assert.equal(qrSummary([{ page: 1, codes: [code] }]).officialCheck, false)
  }
})
test('QR conflict overrides a match on another page and cannot hide a signature mismatch', () => {
  const pages = ['AX-995213', 'AA-994444'].map((id, i) => ({
    page: i + 1,
    status: 'clear',
    codes: [compareQR('Certificate No. ' + id, text)],
  }))
  const evidence = {
    integrity: 'intact',
    state: 'intact',
    current: true,
    chain: { root: 'CCA India 2022' },
  }
  const qrCheck = qrSummary(pages, evidence)
  const report = {
    format: { kind: 'PDF' },
    comparisons: [],
    ai: { pages, total: 2 },
    evidence,
    qrCheck,
  }
  assert.equal(qrCheck.inSignedPdf, true)
  assert.equal(qrCheck.officialCheck, false)
  assert.equal(qrCheck.conflict.page, 2)
  const decision = assess(report)
  assert.equal(decision.label, 'QR details differ')
  assert.equal(withRegistry({ ...report, decision }, 'Active', 'Example').decision.verified, false)
  assert.equal(
    assess({ ...report, evidence: { integrity: 'mismatch' } }).label,
    'Signed content mismatch',
  )
})
