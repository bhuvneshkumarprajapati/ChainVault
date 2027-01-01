import { digiReady, handleDigi } from './digilocker.js'
import { portal } from './portal.js'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { RequestError, parseDigest, sessionLifetime } from './store.js'
import { openLedger } from './ledger.js'
import { status } from '../src/model.js'

const fail = (code, message) => {
  throw new RequestError(code, message)
}
const types = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript',
  css: 'text/css',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  woff2: 'font/woff2',
  webp: 'image/webp',
}
const staticFiles = new Set(['index.html', 'app.min.js', 'app.css'])
const apiPaths = new Map([
  ['/api/health', 'GET'],
  ['/api/chain', 'GET'],
  ['/api/session', 'GET'],
  ['/api/login', 'POST'],
  ['/api/logout', 'POST'],
  ['/api/verify', 'POST'],
  ['/api/records', 'POST'],
  ['/api/revoke', 'POST'],
  ['/api/audit', 'GET'],
  ['/api/events', 'GET'],
  ['/api/contact', 'POST'],
  ['/api/messages', 'GET'],
  ['/api/resolve', 'POST'],
  ['/api/overview', 'GET'],
])

async function readJson(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))
    fail(415, 'Send application/json.')
  const bytes = []
  let length = 0
  for await (const part of req) {
    length += part.length
    if (length > 4096) fail(413, 'Request too large. Only send metadata.')
    bytes.push(part)
  }
  let body
  try {
    body = JSON.parse(Buffer.concat(bytes).toString('utf8'))
  } catch {
    fail(400, 'Invalid JSON.')
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Expected a JSON object.')
  return body
}
function validateFields(body, allowed) {
  if (Object.keys(body).some((key) => !allowed.includes(key)))
    fail(400, 'Unexpected request field.')
}
function number(params, key, fallback, max) {
  const value = params.get(key)
  if (value == null) return fallback
  if (!/^\d+$/.test(value) || Number(value) > max || (key === 'limit' && Number(value) < 1))
    fail(400, 'Invalid ' + key + '.')
  return Number(value)
}
async function serveFile(url, res, enabled) {
  const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
  if (!staticFiles.has(name) && !/^assets\/[\w.-]+\.(?:svg|woff2|webp|pdf)$/.test(name))
    fail(404, 'Not found.')
  let content
  try {
    content = await readFile(new URL('../' + name, import.meta.url))
  } catch {
    fail(404, 'Not found.')
  }
  if (name === 'index.html') {
    if (enabled)
      content = content
        .toString()
        .replace('<html lang="en">', '<html lang="en" data-registry="server">')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; worker-src blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; img-src 'self' data:",
    )
  }
  res.setHeader('Content-Type', types[name.split('.').pop()])
  res.end(content)
}

// The API and the workspace share an origin. No CORS, forwarded-host trust,
// or public directory serves the SQLite file, backups, sources or secrets.
export async function createApp({ store, origin, env = process.env }) {
  const allowed = new URL(origin)
  const secure = allowed.protocol === 'https:'
  if (
    !secure &&
    !(allowed.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(allowed.hostname))
  )
    throw Error('Use an HTTPS public origin or an HTTP loopback origin.')
  const cookieName = secure ? '__Host-cvsession' : 'cvsession'
  const ledger = store ? await openLedger(store) : null
  let hub
  if (store) {
    const db = store.db
    db.exec(
      (await readFile(new URL('../drizzle/0001_inbox.sql', import.meta.url), 'utf8'))
        .replaceAll('CREATE TABLE ', 'CREATE TABLE IF NOT EXISTS ')
        .replaceAll('CREATE INDEX ', 'CREATE INDEX IF NOT EXISTS '),
    )
    hub = portal(
      {
        run: (query, ...args) => db.prepare(query).run(...args).changes,
        all: (query, ...args) => db.prepare(query).all(...args),
      },
      store.clock,
      fail,
    )
  }
  const attempts = new Map()
  function throttle(req, group = '') {
    const at = store.clock()
    for (const [key, bucket] of attempts) if (bucket.until <= at) attempts.delete(key)
    const key = group + req.socket.remoteAddress
    const bucket = attempts.get(key) || { n: 0, until: at + 60 }
    if (bucket.n >= 12 || attempts.size >= 10000)
      fail(429, 'Too many sign-in attempts. Wait one minute.')
    bucket.n++
    attempts.set(key, bucket)
  }
  return createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    function send(body, code = 200) {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ...body, time: store?.clock() }))
    }
    function cookie(value) {
      res.setHeader(
        'Set-Cookie',
        cookieName +
          '=' +
          value +
          '; Max-Age=' +
          (value ? sessionLifetime : 0) +
          '; Path=/; HttpOnly; SameSite=Strict' +
          (secure ? '; Secure' : ''),
      )
    }
    try {
      if (req.headers.host !== allowed.host || !req.url.startsWith('/') || req.url.startsWith('//'))
        fail(403, 'Unexpected host.')
      const url = new URL(req.url, allowed)
      const path = url.pathname
      if (!path.startsWith('/api/')) {
        if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'Method not allowed.')
        if (['/contactus.html', '/privacy.html'].includes(path)) {
          res.writeHead(302, { Location: path === '/privacy.html' ? '/#privacy' : '/#contact' })
          return res.end()
        }
        return await serveFile(url, res, !!store)
      }
      if (store && path.startsWith('/api/digilocker/')) {
        if (path === '/api/digilocker/start') throttle(req, 'digi:')
        const result = await handleDigi(url, req.method, new Headers(req.headers), env)
        res.writeHead(result.status, Object.fromEntries(result.headers))
        return res.end(Buffer.from(await result.arrayBuffer()))
      }
      if (!store || !apiPaths.has(path)) fail(404, 'Unknown endpoint.')
      if (req.method !== apiPaths.get(path)) fail(405, 'Method not allowed.')
      if (
        (req.headers.origin && req.headers.origin !== allowed.origin) ||
        req.headers['sec-fetch-site'] === 'cross-site'
      )
        fail(403, 'Unexpected origin.')
      if (req.method === 'POST' && req.headers['x-chainvault'] !== '1')
        fail(403, 'Missing request header.')
      const secret = req.headers.cookie
        ?.split(/;\s*/)
        .find((v) => v.startsWith(cookieName + '='))
        ?.slice(cookieName.length + 1)
      const body = req.method === 'POST' ? await readJson(req) : {}
      return await ledger.run(async () => {
        if (path === '/api/health') return send({ ok: true, height: ledger.info().height })
        if (path === '/api/chain') return send({ chain: ledger.info() })
        if (path === '/api/login') {
          throttle(req)
          validateFields(body, ['name', 'key'])
          if (typeof body.name !== 'string' || typeof body.key !== 'string')
            fail(400, 'Enter issuer name and key.')
          cookie(store.login(body.name, body.key, secret))
          attempts.delete(req.socket.remoteAddress)
          return send({ issuer: body.name })
        }
        if (path === '/api/logout') {
          store.logout(secret)
          cookie('')
          return send({ issuer: null })
        }
        const issuer = store.session(secret)
        if (path === '/api/session')
          return send({ issuer, chain: ledger.info(), digilocker: digiReady(env, allowed.origin) })
        if (path === '/api/contact') {
          throttle(req, 'message:')
          validateFields(body, ['name', 'email', 'message'])
          const owner = store.db
            .prepare('SELECT name FROM issuers ORDER BY rowid LIMIT 1')
            .get()?.name
          return send(await hub.contact(body, owner), 201)
        }
        if (path === '/api/verify') {
          validateFields(body, ['digest'])
          const record = await ledger.verify(parseDigest(body.digest))
          if (req.headers['x-lookup'] === '1') await hub.track(record?.issuer)
          return send({ record, status: status(record, store.clock()) })
        }
        if (!issuer) fail(401, 'Sign in as an issuer to continue.')
        if (req.headers['x-issuer'] !== issuer) fail(401, 'Issuer session changed. Sign in again.')
        if (path === '/api/overview') {
          const totals = store.db
            .prepare(
              'SELECT COUNT(*) AS issued, COUNT(CASE WHEN revokedAt>0 THEN 1 END) AS revoked, COUNT(CASE WHEN revokedAt=0 AND expiresAt>0 AND expiresAt<=? THEN 1 END) AS expired FROM documents WHERE issuer=?',
            )
            .get(store.clock(), issuer)
          return send(await hub.overview(issuer, totals))
        }
        if (path === '/api/messages')
          return send(await hub.messages(issuer, number(url.searchParams, 'offset', 0, 100000000)))
        if (path === '/api/resolve') {
          validateFields(body, ['id', 'resolved'])
          return send(await hub.resolve(issuer, body))
        }
        if (path === '/api/records') {
          validateFields(body, ['digest', 'docType', 'expiresAt', 'cid'])
          return send({ record: await ledger.write('issue', () => store.issue(issuer, body)) }, 201)
        }
        if (path === '/api/revoke') {
          validateFields(body, ['digest', 'reason'])
          return send({
            record: await ledger.write('revoke', () =>
              store.revoke(issuer, parseDigest(body.digest), body.reason),
            ),
          })
        }
        const params = url.searchParams
        const limit = number(params, 'limit', 25, 100)
        if (path === '/api/audit') {
          const digest = params.has('digest') ? parseDigest(params.get('digest')) : ''
          const page = store.page(issuer, number(params, 'offset', 0, 1000000000), limit, digest)
          for (const [index, row] of page.rows.entries())
            page.rows[index] = await ledger.verify(row.digest)
          return send(page)
        }
        return send({
          events: store
            .events(issuer, number(params, 'after', 0, Number.MAX_SAFE_INTEGER), limit)
            .map((event) => ({ ...event, block: ledger.eventProof(event.id) })),
        })
      })
    } catch (error) {
      if (error instanceof RequestError) return send({ error: error.message }, error.code)
      console.error('Request failed:', error.code || error.name)
      send({ error: 'Registry unavailable. Please try again.' }, 500)
    }
  })
}
