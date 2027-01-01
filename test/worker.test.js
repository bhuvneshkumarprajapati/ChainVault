import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { verifyProof } from '../src/proof.js'

function database(t) {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec(readFileSync('drizzle/0000_registry.sql', 'utf8'))
  sqlite.exec(readFileSync('drizzle/0001_inbox.sql', 'utf8'))
  t.after(() => sqlite.close())
  return {
    sqlite,
    prepare(sql) {
      const stmt = sqlite.prepare(sql)
      return {
        bind: (...args) => ({
          all: async () => ({ results: stmt.all(...args) }),
          run: async () => ({ meta: stmt.run(...args) }),
          first: async () => stmt.get(...args),
        }),
      }
    },
    batch: async (commands) => Promise.all(commands.map((c) => c.run())),
  }
}
test('deployed Worker serves the client, checks issuer sessions, replays D1 blocks and rejects altered history', async (t) => {
  const key = randomBytes(32).toString('base64url')
  const DB = database(t)
  const env = {
    DB,
    CV_CHAIN_SEED: randomBytes(32).toString('hex'),
    CV_GENESIS_TIME: '1700000000',
    CV_KEY_DIGEST: createHash('sha256').update(key).digest('hex'),
  }
  let worker = (await import('../dist/server/index.js')).default
  const origin = 'https://test.invalid'
  const asset = async (path) => await worker.fetch(new Request(origin + path), env)
  assert.match(await (await asset('/')).text(), /data-registry="server"/)
  assert.equal((await asset('/server/engine.js')).status, 404)
  assert.equal((await asset('/assets/sample.pdf')).headers.get('content-type'), 'application/pdf')
  let cookie = ''
  async function call(path, body, expected = 200, source = origin) {
    const res = await worker.fetch(
      new Request(origin + '/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          cookie,
          origin: source,
          'X-ChainVault': '1',
          'X-Issuer': 'College',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      }),
      env,
    )
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
    const data = await res.json()
    assert.equal(res.status, expected, JSON.stringify(data.error))
    return data
  }
  const digest = '0x' + '9f'.repeat(32)
  const entry = { digest, docType: 'Certificate' }
  await call('contact', { name: 'Guest', email: 'guest@example.org', message: 'Test' }, 201)
  await call('messages', undefined, 401)
  await call('records', entry, 401)
  await call('login', { name: 'College', key }, 403, 'https://another.invalid')
  await call('login', { name: 'College', key: 'wrong' }, 401)
  await call('login', { name: 'College', key })
  assert.equal((await call('session')).issuer, 'College')
  const { chain } = await call('chain')
  assert.equal(chain.height, 1)
  const record = (await call('records', entry, 201)).record
  await verifyProof(record, chain)
  await call('records', entry, 409)
  worker = (await import('../dist/server/index.js?restart')).default
  assert.deepEqual((await call('verify', { digest })).record, record)
  const revoked = await call('revoke', { digest, reason: 'Replaced' })
  await verifyProof(revoked.record, chain)
  assert.equal((await call('events')).events.length, 2)
  assert.equal((await call('audit')).total, 1)
  const message = (await call('messages')).rows[0]
  assert.equal((await call('overview')).pending, 1)
  await call('resolve', { id: message.id, resolved: true })
  const summary = await call('overview')
  assert.equal(summary.pending, 0)
  assert.equal(summary.revoked, 1)
  await call('logout', {})
  await call('audit', undefined, 401)
  worker = (await import('../dist/server/index.js?third')).default
  assert.equal((await call('verify', { digest })).status, 'Revoked')
  assert.equal((await call('chain')).chain.height, 3)
  DB.sqlite.exec("UPDATE blocks SET payload=replace(payload,'Replaced','Changed') WHERE height=3")
  worker = (await import('../dist/server/index.js?tampered')).default
  await call('verify', { digest }, 500)
})
