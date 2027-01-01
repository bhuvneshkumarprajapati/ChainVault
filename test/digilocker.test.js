import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { digiReady, handleDigi } from '../server/digilocker.js'
import { withDigi, withRegistry } from '../src/single.js'

const origin = 'https://chainvault.test'
const base = origin + '/api/digilocker/'
const config = {
  DIGILOCKER_CLIENT_ID: 'test',
  DIGILOCKER_CLIENT_SECRET: randomBytes(24).toString('hex'),
  DIGILOCKER_REDIRECT_URI: base + 'callback',
}
const doc = {
  name: 'Marksheet',
  uri: 'in.gov.test-HSCER-123456',
  type: 'file',
  issuer: 'Test Board',
  mime: ['application/PDF', 'application/xml'],
}
const pdf = Buffer.from('%PDF-1.7\nFixture')
const api = 'https://api.digitallocker.gov.in/public/oauth2/'

function client({ items = [doc], badMac = false, kind = 'application/pdf', fail = false } = {}) {
  let cookie = '',
    flow = '',
    authorize,
    requests = []
  const transport = async (url, opts) => {
    assert.equal(opts.redirect, 'error')
    assert.equal(url.startsWith(api), true)
    const path = url.slice(api.length)
    requests.push(path)
    if (path === '1/token') {
      assert.equal(opts.body.get('client_secret'), config.DIGILOCKER_CLIENT_SECRET)
      assert.equal(opts.body.get('code'), 'callback-code')
      assert.equal(opts.body.get('redirect_uri'), base + 'callback')
      assert.equal(
        createHash('sha256').update(opts.body.get('code_verifier')).digest('base64url'),
        authorize.searchParams.get('code_challenge'),
      )
      return Response.json({
        access_token: 'SECRET-TOKEN',
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: 'REFRESH-TOKEN',
        name: 'PRIVATE',
      })
    }
    if (path === '1/revoke') {
      assert.match(opts.headers.Authorization, /^Basic /)
      return new Response()
    }
    assert.equal(opts.headers.Authorization, 'Bearer SECRET-TOKEN')
    if (path === '2/files/issued') return Response.json({ items })
    if (!path.startsWith('1/file/') || fail) throw Error('Upstream PRIVATE')
    return new Response(pdf, {
      headers: {
        'Content-Type': kind,
        hmac: createHmac('sha256', config.DIGILOCKER_CLIENT_SECRET)
          .update(badMac ? 'other' : pdf)
          .digest('base64'),
      },
    })
  }
  const send = async (path, extra = {}) => {
    const response = await handleDigi(
      new URL(base + path),
      path.startsWith('callback') ? 'GET' : 'POST',
      new Headers({ origin, 'X-ChainVault': '1', 'X-DigiLocker-Flow': flow, cookie, ...extra }),
      config,
      transport,
    )
    const next = response.headers.get('set-cookie')
    if (next) {
      assert.match(next, /HttpOnly; Secure; Path=\/; SameSite=Lax/)
      assert.doesNotMatch(next, /TOKEN|callback-code|PRIVATE/)
      cookie = next.split(';')[0]
    }
    assert.match(response.headers.get('cache-control'), /no-store/)
    return response
  }
  const start = async () => {
    const entry = await (await send('start')).json()
    flow = entry.flow
    authorize = new URL(entry.url)
    assert.equal(authorize.origin + authorize.pathname, api + '1/authorize')
    assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256')
    assert.equal(authorize.searchParams.get('purpose'), 'verification')
    assert.ok(!entry.url.includes(config.DIGILOCKER_CLIENT_SECRET))
    return authorize.searchParams.get('state')
  }
  const approve = async () => {
    const state = await start()
    const result = await send('callback?code=callback-code&state=' + state)
    assert.equal(result.status, 303)
    assert.equal(result.headers.get('location'), '/api/digilocker/finished')
  }
  return { send, start, approve, requests }
}
test('incomplete or noncanonical settings disable the connector on both runtimes', async () => {
  assert.equal(digiReady(config, origin), true)
  for (const env of [
    {},
    { ...config, DIGILOCKER_CLIENT_SECRET: '' },
    { ...config, DIGILOCKER_REDIRECT_URI: base + 'callback?x' },
  ]) {
    assert.equal(digiReady(env, origin), false)
    assert.equal(
      (await handleDigi(new URL(base + 'start'), 'POST', new Headers(), env)).status,
      503,
    )
  }
  assert.equal(digiReady(config, 'https://wrong.test'), false)
  const worker = (await import('../dist/server/index.js')).default
  const start = await worker.fetch(
    new Request(base + 'start', { method: 'POST', headers: { origin, 'X-ChainVault': '1' } }),
    config,
  )
  assert.equal(start.status, 200)
  assert.match(start.headers.get('Set-Cookie'), /HttpOnly/)
})
test('invalid state, cross-site starts, mixed tabs, cancelled consent and replay never retrieve documents', async () => {
  const c = client()
  assert.equal((await c.send('start', { origin: 'https://elsewhere.test' })).status, 403)
  const state = await c.start()
  assert.equal((await c.send('callback?code=x&state=wrong')).status, 400)
  assert.equal((await c.send('issued', { 'X-DigiLocker-Flow': 'other' })).status, 401)
  assert.equal((await c.send('issued', { cookie: '__Host-cv-digi=bad' })).status, 401)
  assert.equal((await c.send('issued')).status, 202)
  await c.send('callback?error=access_denied&state=' + state)
  assert.equal((await c.send('callback?code=x&state=' + state)).status, 400)
  assert.deepEqual(await (await c.send('issued')).json(), { error: 'denied' })
  assert.equal((await c.send('issued')).status, 401)
  assert.deepEqual(c.requests, [])
})
test('one grant retrieves one issued PDF with PKCE and HMAC, returns only digest and revokes tokens', async () => {
  const c = client()
  await c.approve()
  const response = await c.send('issued')
  assert.deepEqual(await response.json(), {
    digest: '0x' + createHash('sha256').update(pdf).digest('hex'),
  })
  assert.deepEqual(c.requests, [
    '1/token',
    '2/files/issued',
    '1/file/' + doc.uri,
    '1/revoke',
    '1/revoke',
  ])
  assert.equal((await c.send('issued')).status, 401)
})
test('multiple PDF grants require an authorized selection and never expose raw URIs', async () => {
  const second = { ...doc, uri: 'in.gov.test-HSCER-987654', name: 'Diploma' }
  for (const action of ['select', 'arbitrary', 'cancel']) {
    const c = client({ items: [doc, second] })
    await c.approve()
    const list = await (await c.send('issued')).json()
    assert.equal(list.items.length, 2)
    assert.doesNotMatch(JSON.stringify(list), /123456|987654|TOKEN|PRIVATE/)
    assert.deepEqual(c.requests, ['1/token', '2/files/issued'])
    if (action === 'cancel') await c.send('cancel')
    else {
      const choice = action === 'select' ? list.items[1].id : 'other'
      const result = await c.send('compare', { 'x-digilocker-item': choice })
      assert.equal(result.status, action === 'select' ? 200 : 400)
    }
    assert.deepEqual(
      c.requests.filter((p) => p.startsWith('1/file/')),
      action === 'select' ? ['1/file/' + second.uri] : [],
    )
    assert.deepEqual(c.requests.slice(-2), ['1/revoke', '1/revoke'])
  }
})
test('unsupported files, missing grants, upstream errors and wrong HMAC cannot issue a match', async () => {
  for (const opts of [
    { items: [] },
    {
      items: [
        { ...doc, uri: '../example' },
        { ...doc, mime: 'application/xml' },
      ],
    },
    { badMac: true },
    { kind: 'text/html' },
    { fail: true },
  ]) {
    const c = client(opts)
    await c.approve()
    const response = await c.send('issued')
    assert.deepEqual(await response.json(), { error: opts.items ? 'empty' : 'unavailable' })
    assert.deepEqual(c.requests.slice(-2), ['1/revoke', '1/revoke'])
  }
})
test('a byte match cannot mask signature, QR or revocation conflicts', () => {
  const report = { decision: { label: 'Local check' }, format: { kind: 'PDF' }, comparisons: [] }
  const good = withDigi(report, true)
  assert.equal(good.decision.verified, true)
  assert.equal(withDigi(good, false).decision.verified, false)
  assert.equal(withRegistry(good, 'Revoked', 'College').decision.verified, false)
  for (const issue of [
    { qrCheck: { conflict: { page: 1 } } },
    { evidence: { integrity: 'mismatch' } },
  ]) {
    assert.equal(withDigi({ ...report, ...issue }, true).decision.verified, false)
  }
})
