import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { backup } from 'node:sqlite'
import { openStore, sessionLifetime } from '../server/store.js'
import { createApp } from '../server/http.js'

let nextPort = 18182
const digest = '0x' + '12'.repeat(32)
const entry = { digest, docType: 'Certificate', expiresAt: 0, cid: '' }
async function fixture(t) {
  const port = nextPort++,
    origin = 'http://127.0.0.1:' + port
  let now = 1800000000
  const store = openStore(':memory:', () => now)
  const server = await createApp({ store, origin })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    store.close()
  })
  const key = store.provision('College')
  const other = store.provision('Library')
  async function call(path, body, session = {}, extra = {}) {
    const headers = {
      'X-ChainVault': '1',
      'Content-Type': 'application/json',
      ...session,
      ...extra,
    }
    const r = await fetch(origin + '/api/' + path, {
      method: body !== undefined ? 'POST' : 'GET',
      headers,
      body: JSON.stringify(body),
    })
    return { code: r.status, headers: r.headers, data: await r.json() }
  }
  async function login(name = 'College', credential = key) {
    const r = await call('login', { name, key: credential })
    assert.equal(r.code, 200)
    const value = r.headers.get('set-cookie')
    assert.match(value, /HttpOnly; SameSite=Strict/)
    return { 'X-Issuer': name, Cookie: value.split(';')[0] }
  }
  return {
    origin,
    call,
    login,
    key,
    other,
    store,
    advance: (seconds) => {
      now += seconds
    },
  }
}

test('anonymous verification, protected writes, account isolation and public revocation', async (t) => {
  const { call, login, other } = await fixture(t)
  assert.equal((await call('health')).data.ok, true)
  assert.equal((await call('session')).data.digilocker, false)
  assert.equal((await call('digilocker/start', {})).code, 503)
  assert.equal((await call('verify', { digest })).data.status, 'Unregistered')
  assert.equal((await call('records', entry)).code, 401)
  assert.equal((await call('audit')).code, 401)
  assert.equal((await call('events')).code, 401)
  const owner = await login(),
    guest = await login('Library', other)
  const writes = await Promise.all([call('records', entry, owner), call('records', entry, owner)])
  assert.deepEqual(writes.map((r) => r.code).sort(), [201, 409])
  assert.equal((await call('verify', { digest })).data.record.issuer, 'College')
  assert.equal((await call('audit?digest=' + digest, undefined, guest)).data.total, 0)
  assert.equal((await call('audit', undefined, owner)).data.total, 1)
  const change = { digest, reason: 'Corrected' }
  assert.equal((await call('revoke', change, guest)).code, 403)
  assert.equal((await call('revoke', change, owner)).code, 200)
  assert.equal((await call('revoke', change, owner)).code, 409)
  assert.equal((await call('records', entry, owner)).code, 409)
  const result = await call('verify', { digest })
  assert.equal(result.data.status, 'Revoked')
  assert.equal(result.data.record.reason, 'Corrected')
  const events = (await call('events', undefined, owner)).data.events
  assert.deepEqual(
    events.map((e) => e.action),
    ['issued', 'revoked'],
  )
  assert.equal((await call('events?after=' + events[0].id, undefined, owner)).data.events.length, 1)
  assert.deepEqual((await call('events', undefined, guest)).data.events, [])
})
test('wrong key, stale account, logout, expiry and key rotation invalidate access', async (t) => {
  const { call, login, advance, key, store } = await fixture(t)
  assert.equal((await call('login', { name: 'College', key: 'wrong' })).code, 401)
  const account = await login()
  assert.equal((await call('session', undefined, account)).data.issuer, 'College')
  assert.equal((await call('records', entry, account, { 'X-Issuer': 'Library' })).code, 401)
  await call('logout', {}, account)
  assert.equal((await call('records', entry, account)).code, 401)
  const stale = await login()
  advance(sessionLifetime)
  assert.equal((await call('records', entry, stale)).code, 401)
  const old = await login()
  const replacement = store.provision('College', true)
  assert.equal((await call('records', entry, old)).code, 401)
  assert.equal((await call('login', { name: 'College', key })).code, 401)
  await login('College', replacement)
})
test('server checks record fields, expiry and request origin', async (t) => {
  const { origin, login, call, advance, store } = await fixture(t)
  const owner = await login()
  for (const patch of [
    { docType: 2 },
    { expiresAt: '3' },
    { expiresAt: -9 },
    { expiresAt: 1 },
    { cid: 'bad' },
    { issuer: 'Other' },
    { digest: 'z' },
    { file: 'no' },
    { digest: '0'.repeat(64) },
  ]) {
    assert.equal((await call('records', { ...entry, ...patch }, owner)).code, 400)
  }
  assert.equal((await call('verify', { digest, filename: 'file.pdf' })).code, 400)
  assert.equal((await call('records', entry, owner, { Origin: 'https://other.example' })).code, 403)
  assert.equal((await call('records', entry, owner, { 'X-ChainVault': '0' })).code, 403)
  assert.equal((await call('records', entry, owner, { 'Content-Type': 'text/plain' })).code, 415)
  assert.equal((await call('records', { ...entry, file: 'a'.repeat(5000) }, owner)).code, 413)
  assert.equal((await call('audit?limit=900', undefined, owner)).code, 400)
  assert.equal((await call('records', { ...entry, expiresAt: store.clock() + 1 }, owner)).code, 201)
  assert.equal((await call('revoke', { digest, reason: '   ' }, owner)).code, 400)
  advance(1)
  assert.equal((await call('verify', { digest })).data.status, 'Expired')
  assert.equal((await call('revoke', { digest, reason: 'Expired' }, owner)).code, 409)
  for (const name of [
    'data/registry.sqlite',
    'server/index.js',
    'package.json',
    '.env',
    'backups/copy.sqlite',
  ]) {
    assert.equal((await fetch(origin + '/' + name)).status, 404)
  }
})
test('failed logins are rate limited', async (t) => {
  const { call, advance, login } = await fixture(t)
  for (let i = 0; i < 12; i++)
    assert.equal((await call('login', { name: 'College', key: 'bad' })).code, 401)
  assert.equal((await call('login', { name: 'College', key: 'bad' })).code, 429)
  advance(61)
  await login()
})
test('SQLite records survive restart and an online backup', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-db-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'test.sqlite'),
    copy = join(dir, 'copy.sqlite')
  let store = openStore(file)
  const key = store.provision('College')
  store.issue('College', entry)
  store.close()
  store = openStore(file)
  assert.equal(store.find(digest).issuer, 'College')
  assert.ok(store.login('College', key))
  store.revoke('College', digest, 'Withdrawn')
  await backup(store.db, copy)
  store.close()
  store = openStore(copy)
  assert.equal(store.find(digest).reason, 'Withdrawn')
  assert.equal(store.events('College', 0, 100).length, 2)
  store.close()
})

test('inbox access, issuer-only totals and anonymous lookup counts remain isolated', async (t) => {
  const { call, login, other, advance } = await fixture(t)
  const contact = {
    name: 'Example',
    email: 'contact@example.org',
    message: 'Help with a certificate',
  }
  await call('contact', contact).then((r) => assert.equal(r.code, 201))
  assert.equal((await call('contact', { ...contact, email: 'broken' })).code, 400)
  assert.equal((await call('messages')).code, 401)
  const owner = await login(),
    guest = await login('Library', other)
  assert.equal((await call('messages', undefined, guest)).data.rows.length, 0)
  const row = (await call('messages', undefined, owner)).data.rows[0]
  assert.equal(row.message, contact.message)
  const item = { id: row.id, resolved: true }
  assert.equal((await call('resolve', item, guest)).code, 404)
  assert.equal((await call('resolve', item, owner)).data.resolved, true)
  await call('records', entry, owner)
  await call('verify', { digest }, {}, { 'X-Lookup': '1' })
  await call('verify', { digest })
  const summary = (await call('overview', undefined, owner)).data
  assert.equal(summary.pending, 0)
  assert.equal(summary.issued, 1)
  assert.equal(summary.checks, 1)
  assert.equal((await call('overview', undefined, guest)).data.checks, 0)
  advance(86400 * 7)
  assert.equal((await call('overview', undefined, await login())).data.checks, 0)
})
