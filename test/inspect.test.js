import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fingerprint } from '../src/model.js'
import { inspect } from '../src/inspect.js'

const read = (name) => readFileSync('test/fixtures/' + name)
const pdf = read('signed.pdf')
const signature = new File([read('sample.p7s')], 'detached.p7s')
const certificate = new File([read('test-only.crt')], 'test-only.crt')
const info = (bytes, name = 'sample.pdf') => fingerprint(new File([bytes], name), true)

test('any unregistered file can be checked against an original, a hash or both', async () => {
  const original = new File(['100 marks'], 'original.data')
  const file = await info('100 marks', 'unusual.extension')
  assert.equal((await inspect(file)).state, 'Inconclusive')
  assert.equal((await inspect(file, { original })).state, 'Exact match')
  assert.equal((await inspect(file, { expected: file.digest })).state, 'Exact match')
  assert.equal((await inspect(file, { original, expected: 'a'.repeat(64) })).state, 'Mismatch')
  assert.equal(
    (await inspect(await info('101 marks', 'sample.txt'), { original })).state,
    'Mismatch',
  )
  assert(!JSON.stringify(file).includes('100 marks'))
})
test('embedded PDF signature, optional exact certificate match and changed bytes', async () => {
  const file = await info(pdf)
  const result = await inspect(file)
  assert.equal(result.state, 'Signature intact')
  assert.equal(result.evidence.state, 'intact')
  assert.equal((await inspect(file, { certificate })).state, 'Signer matched')
  assert.equal(
    (await inspect(file, { certificate: new File(['unknown'], 'bad.crt') })).state,
    'Review needed',
  )
  const altered = Buffer.from(pdf)
  altered[altered.indexOf('Sample 123') + 7] = 57
  const forged = await inspect(await info(altered))
  assert.equal(forged.state, 'Review needed')
  assert.match(forged.evidence.message, /digest differs/)
})
test('a partial signature cannot certify a later PDF revision', async () => {
  const amended = await info(Buffer.concat([pdf, Buffer.from('\nstartxref\n10\n%%EOF\n')]))
  const result = await inspect(amended, { certificate })
  assert.equal(result.state, 'Review needed')
  assert.match(result.evidence.message, /later changes/i)
})
test('detached CMS checks bind to any file bytes, even without a supported extension', async () => {
  const sample = await info(readFileSync('assets/sample.pdf'), 'transcript')
  assert.equal((await inspect(sample, { signature, certificate })).state, 'Signer matched')
  assert.equal(
    (await inspect(await info('changed', 'data.txt'), { signature })).state,
    'Review needed',
  )
  assert.equal(
    (await inspect(sample, { signature: new File(['bad'], 'invalid.p7s') })).state,
    'Inconclusive',
  )
})
test('unsigned or mislabelled documents never count as proof of authenticity', async () => {
  assert.equal((await inspect(await info(readFileSync('assets/sample.pdf')))).state, 'Inconclusive')
  for (const name of ['bad.docx', 'bad.jpg', 'bad.pdf', 'bad.png', 'bad.pptx', 'bad.xlsx']) {
    const result = await inspect(await info('not a document', name))
    assert.equal(result.state, 'Review needed')
    assert(result.format.warning)
  }
})
