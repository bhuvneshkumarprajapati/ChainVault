import test from 'node:test'
import assert from 'node:assert/strict'
import { normalize, status, fingerprint, validateIssue, checkReason } from '../src/model.js'

test('Web Crypto SHA-256, mixed case and invalid input', async () => {
  const { digest } = await fingerprint(new File(['abc'], 'example.pdf'))
  assert.equal(digest, '0xba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assert.equal(normalize(digest.slice(2).toUpperCase()), digest)
  for (const value of ['1', 'x'.repeat(64), digest + 'a']) assert.throws(() => normalize(value))
})
test('file size, extension, metadata hints and changed bytes', async () => {
  await assert.rejects(fingerprint({ size: 25000001, name: 'too.pdf' }))
  await assert.rejects(fingerprint(new File([], 'empty.pdf')))
  await assert.rejects(fingerprint(new File(['x'], 'no.exe')))
  const file = (t) =>
    new File(
      ['%PDF-1.4 /Producer (Test) /CreationDate (D:20100101000000) /ModDate (D:20190101000000)', t],
      'demo.pdf',
    )
  const a = await fingerprint(file('a'))
  assert.equal(a.hints.length, 2)
  assert.notEqual(a.digest, (await fingerprint(file('b'))).digest)
})
test('expiry is inclusive and revocation takes priority', () => {
  assert.equal(status(null), 'Unregistered')
  assert.equal(status({ expiresAt: 20 }, 19), 'Active')
  assert.equal(status({ expiresAt: 20 }, 20), 'Expired')
  assert.equal(status({ expiresAt: 20, revokedAt: 10 }, 25), 'Revoked')
})
test('issuance and revocation fields', () => {
  const ok = { digest: '0x' + 'a'.repeat(64), docType: 'ID', expiresAt: 200, cid: '' }
  validateIssue(ok, 100)
  for (const patch of [{ expiresAt: 99 }, { cid: 'https://example.com' }, { docType: '' }])
    assert.throws(() => validateIssue({ ...ok, ...patch }, 100))
  assert.throws(() => checkReason(' '))
  assert.throws(() => checkReason('👋'.repeat(41)))
})
