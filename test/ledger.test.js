import test from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { backup } from 'node:sqlite'
import { openStore } from '../server/store.js'
import { openLedger } from '../server/ledger.js'
import { verifyProof } from '../src/proof.js'

const digest = '0x' + '13'.repeat(32)
const entry = { digest, docType: 'Transcript' }
const second = { ...entry, digest: '0x' + 'ac'.repeat(32) }
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'cv-chain-'))
  const path = join(dir, 'ledger.sqlite')
  const store = openStore(path)
  store.provision('College')
  t.after(() => {
    if (store.db.isOpen) store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return { store, path }
}

test('migration anchors existing history once and preserves signed blocks across a restart and backup', async (t) => {
  const { store, path } = fixture(t)
  store.issue('College', entry)
  store.issue('College', second)
  store.revoke('College', digest, 'Updated')
  const ledger = await openLedger(store)
  const record = await ledger.verify(digest)
  const info = ledger.info()
  assert.equal(info.height, 4)
  assert.equal(record.proof.issue.height, 2)
  assert.equal(record.proof.revoke.height, 4)
  assert.equal(record.proof.revoke.blockHash, info.head)
  assert.equal(
    record.proof.revoke.parentHash,
    (await ledger.verify(second.digest)).proof.issue.blockHash,
  )
  await verifyProof(record, info)
  assert.equal(await ledger.verify('0x' + '56'.repeat(32)), null)
  await backup(store.db, path + '.backup')
  store.close()
  for (const file of [path, path + '.backup']) {
    const reopened = openStore(file)
    try {
      const recovered = await openLedger(reopened)
      assert.deepEqual(recovered.info(), info)
      assert.deepEqual((await recovered.verify(digest)).proof, record.proof)
      await verifyProof(await recovered.verify(second.digest), info)
    } finally {
      reopened.close()
    }
  }
})

test('a failed database write rolls back both layers and repeated issuance never adds a block', async (t) => {
  const { store } = fixture(t)
  const ledger = await openLedger(store)
  const issue = () => ledger.run(() => ledger.write('issue', () => store.issue('College', entry)))
  const base = ledger.info()
  store.db.exec(
    "CREATE TEMP TRIGGER simulateFailure BEFORE INSERT ON chainBlocks BEGIN SELECT RAISE(ABORT,'disk failure'); END;",
  )
  await assert.rejects(issue(), /disk failure/)
  assert.equal(store.find(digest), null)
  assert.deepEqual(ledger.info(), base)
  assert.equal(await ledger.verify(digest), null)
  store.db.exec('DROP TRIGGER simulateFailure')
  const attempts = await Promise.allSettled([issue(), issue()])
  assert.deepEqual(
    attempts.map((r) => r.status),
    ['fulfilled', 'rejected'],
  )
  assert.equal(ledger.info().height, 2)
  assert.equal(store.events('College', 0, 10).length, 1)
  assert.equal((await ledger.verify(digest)).proof.issue.parentHash, base.head)
})

test('modified metadata, signatures and journal entries fail verification', async (t) => {
  const { store } = fixture(t)
  const ledger = await openLedger(store)
  const record = await ledger.write('issue', () => store.issue('College', entry))
  await verifyProof(record, ledger.info())
  await assert.rejects(verifyProof({ ...record, issuer: 'SomeoneElse' }, ledger.info()), /mismatch/)
  const wrong = structuredClone(record)
  wrong.proof.issue.transaction = '0x' + '00'.repeat(32)
  await assert.rejects(verifyProof(wrong, ledger.info()), /mismatch/)
  store.db.exec("UPDATE documents SET docType='Contract'")
  await assert.rejects(ledger.verify(digest), /integrity/)
  await assert.rejects(openLedger(store), /Unexpected signed transaction/)
  store.db.exec(
    "UPDATE documents SET docType='Transcript'; UPDATE chainBlocks SET stateRoot='changed' WHERE height=2",
  )
  await assert.rejects(openLedger(store), /integrity/)
})

test('offline verifier binds the exported receipt to a file and a separately trusted contract', async (t) => {
  const { store, path } = fixture(t)
  const { writeFileSync, readFileSync } = await import('node:fs')
  const { createHash } = await import('node:crypto')
  const { spawnSync } = await import('node:child_process')
  const file = 'assets/sample.pdf'
  const ledger = await openLedger(store)
  const hash = '0x' + createHash('sha256').update(readFileSync(file)).digest('hex')
  const record = await ledger.write('issue', () =>
    store.issue('College', { ...entry, digest: hash }),
  )
  const json = path + '.json'
  const verify = (pdf = file, contract = record.proof.contract) =>
    spawnSync(process.execPath, ['scripts/verify.js', json, pdf, contract], { encoding: 'utf8' })
  writeFileSync(json, JSON.stringify(record))
  assert.equal(verify().status, 0)
  assert.equal(verify('README.md').status, 1)
  assert.equal(verify(file, '0x' + 'a1'.repeat(20)).status, 1)
  const revoked = await ledger.write('revoke', () => store.revoke('College', hash, 'Replaced'))
  writeFileSync(json, JSON.stringify(revoked))
  assert.match(verify().stdout, /signed revocation/)
  revoked.reason = 'Changed'
  writeFileSync(json, JSON.stringify(revoked))
  assert.equal(verify().status, 1)
})
