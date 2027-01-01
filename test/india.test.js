import test from 'node:test'
import assert from 'node:assert/strict'
import { Certificate, CertificateChainValidationEngine } from 'pkijs'
import { X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import trust from '../src/india-ca.json' with { type: 'json' }
import { indiaSigner } from '../src/india.js'
import { signatureCheck } from '../src/signature.js'

const bytes = (item) => Buffer.from(item.der, 'base64')
test('official India CCA anchors and every bundled intermediate validate independently', async () => {
  const roots = trust.roots.map((item) => new X509Certificate(bytes(item)))
  assert.deepEqual(
    roots.map((root) => root.fingerprint256.replaceAll(':', '')),
    [
      '9A3FD3176798E842DDCB12C262F11CFACCA70A8B84C6EA6FDA30842A95A94CD8',
      'B724689B79B2EF9421EF8F5CC733EB093851B170EE715177005A09F226D8C91A',
    ],
  )
  const trustedCerts = trust.roots.map((item) => Certificate.fromBER(bytes(item)))
  for (const root of roots) assert.ok(root.ca && root.verify(root.publicKey))
  assert.equal(trust.intermediates.length, 40)
  for (const item of trust.intermediates) {
    const cert = new X509Certificate(bytes(item))
    assert.ok(
      cert.ca && roots.some((r) => r.subject === cert.issuer && cert.verify(r.publicKey)),
      item.file,
    )
    const candidate = Certificate.fromBER(bytes(item))
    const checkDate = new Date(cert.validFromDate.getTime() + 1000)
    const result = await new CertificateChainValidationEngine({
      trustedCerts,
      certs: [candidate],
      checkDate,
    }).verify()
    assert.ok(result.result && trustedCerts.includes(result.certificatePath.at(-1)), item.file)
    assert.equal(await indiaSigner(candidate, []), null)
  }
})
test('an intact self-signed test PDF cannot inherit CCA trust', async () => {
  const pdf = new Uint8Array(readFileSync('test/fixtures/signed.pdf'))
  const evidence = await signatureCheck(pdf, true)
  assert.equal(evidence.integrity, 'intact')
  assert.equal(evidence.chain, undefined)
})
