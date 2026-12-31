import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { JsonRpcProvider, ContractFactory, ZeroHash } from 'ethers'
import artifact from '../.artifacts/registry.json' with { type: 'json' }
import proofs from '../.artifacts/proofs.json' with { type: 'json' }
import { status } from '../src/model.js'

test('DocumentRegistry on an ephemeral Anvil chain', async (t) => {
  const child = spawn(process.execPath, [
    'node_modules/@foundry-rs/anvil/bin.mjs',
    '--port',
    '18548',
    '--silent',
    '--host',
    '127.0.0.1',
  ])
  t.after(() => child.kill())
  const url = 'http://127.0.0.1:18548'
  for (let i = 0; i < 60; i++) {
    if (child.exitCode != null) throw Error('Unable to start Anvil.')
    if (await fetch(url).catch(() => null)) break
    await delay(100)
  }
  const provider = new JsonRpcProvider(url, 31337, { cacheTimeout: -1, pollingInterval: 50 })
  t.after(() => provider.destroy())
  const issuer = await provider.getSigner(0)
  const guest = await provider.getSigner(1)
  const registry = await new ContractFactory(artifact.abi, artifact.bytecode, issuer).deploy()
  await registry.waitForDeployment()
  const other = registry.connect(guest)
  const digest = '0x' + 'ab'.repeat(32)
  const second = '0x' + 'cd'.repeat(32)
  const issue = (r, hash, expiry = 0) => r.issueDocument(hash, 'Certificate', expiry, '')
  await t.test('runtime, issuer and absent record', async () => {
    assert.equal(await provider.getCode(await registry.getAddress()), artifact.runtime)
    assert.equal(await registry.owner(), issuer.address)
    assert.equal((await registry.verifyDocument(digest)).issuedAt, 0n)
  })
  await t.test(
    'reject non-owner, zero hash, expired registration and absent revocation',
    async () => {
      await assert.rejects(
        issue(other, digest),
        (err) => registry.interface.parseError(err.data)?.name === 'NotIssuer',
      )
      await assert.rejects(
        issue(registry, ZeroHash),
        (err) => registry.interface.parseError(err.data)?.name === 'InvalidInput',
      )
      await assert.rejects(
        issue(registry, digest, 1),
        (err) => registry.interface.parseError(err.data)?.name === 'InvalidInput',
      )
      await assert.rejects(
        registry.revokeDocument(digest, 'Gone'),
        (err) => registry.interface.parseError(err.data)?.name === 'NotActive',
      )
    },
  )
  await t.test('issue once and verify as guest', async () => {
    const receipt = await (await issue(registry, digest)).wait()
    assert.equal(receipt.logs[0].fragment.name, 'DocumentIssued')
    assert.equal((await other.verifyDocument(digest)).docType, 'Certificate')
    await assert.rejects(
      issue(registry, digest),
      (err) => registry.interface.parseError(err.data)?.name === 'AlreadyIssued',
    )
  })
  await t.test('only issuer can revoke, once, with reason', async () => {
    await assert.rejects(
      other.revokeDocument(digest, 'Void'),
      (err) => registry.interface.parseError(err.data)?.name === 'NotIssuer',
    )
    await assert.rejects(
      registry.revokeDocument(digest, ''),
      (err) => registry.interface.parseError(err.data)?.name === 'InvalidInput',
    )
    const receipt = await (await registry.revokeDocument(digest, 'Replaced')).wait()
    assert.equal(receipt.logs[0].fragment.name, 'DocumentRevoked')
    const entry = await other.verifyDocument(digest)
    assert.equal(entry.reason, 'Replaced')
    assert.ok(entry.revokedAt)
    await assert.rejects(
      registry.revokeDocument(digest, 'Again'),
      (err) => registry.interface.parseError(err.data)?.name === 'NotActive',
    )
    await assert.rejects(
      issue(registry, digest),
      (err) => registry.interface.parseError(err.data)?.name === 'AlreadyIssued',
    )
  })
  await t.test('expiry and bounded newest-first audit', async () => {
    const start = (await provider.getBlock('latest')).timestamp
    await (await issue(registry, second, start + 100)).wait()
    await provider.send('evm_increaseTime', [110])
    await provider.send('evm_mine', [])
    const entry = await other.verifyDocument(second)
    assert.equal(status(entry, (await provider.getBlock('latest')).timestamp), 'Expired')
    await assert.rejects(
      registry.revokeDocument(second, 'Late'),
      (err) => registry.interface.parseError(err.data)?.name === 'NotActive',
    )
    assert.equal(await other.count(), 2n)
    assert.equal((await other.page(0, 1))[0].digest, second)
    assert.equal((await other.page(1, 1))[0].digest, digest)
    assert.equal((await other.page(2, 1)).length, 0)
    await assert.rejects(
      other.page(0, 51),
      (err) => registry.interface.parseError(err.data)?.name === 'InvalidInput',
    )
  })

  await t.test(
    'proof contract enforces operator permissions and single issuance and revocation on Anvil',
    async () => {
      const anchor = await new ContractFactory(proofs.abi, proofs.bytecode, issuer).deploy()
      await anchor.waitForDeployment()
      const visitor = anchor.connect(guest)
      await assert.rejects(
        visitor.issue(digest, second),
        (err) => anchor.interface.parseError(err.data)?.name === 'NotOperator',
      )
      await assert.rejects(
        anchor.issue(digest, ZeroHash),
        (err) => anchor.interface.parseError(err.data)?.name === 'InvalidCommitment',
      )
      await assert.rejects(
        anchor.revoke(digest, second),
        (err) => anchor.interface.parseError(err.data)?.name === 'NotActive',
      )
      const issue = await (await anchor.issue(digest, second)).wait()
      await assert.rejects(
        anchor.issue(digest, second),
        (err) => anchor.interface.parseError(err.data)?.name === 'AlreadyIssued',
      )
      await assert.rejects(
        visitor.revoke(digest, second),
        (err) => anchor.interface.parseError(err.data)?.name === 'NotOperator',
      )
      const revoke = await (await anchor.revoke(digest, second)).wait()
      const record = await visitor.proofs(digest)
      assert.equal(record.issueBlock, BigInt(issue.blockNumber))
      assert.equal(record.revokeBlock, BigInt(revoke.blockNumber))
      await assert.rejects(
        anchor.revoke(digest, second),
        (err) => anchor.interface.parseError(err.data)?.name === 'NotActive',
      )
    },
  )
})
