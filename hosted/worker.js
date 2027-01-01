import { digiReady, handleDigi } from '../server/digilocker.js'
import { portal } from '../server/portal.js'
// Hosted equivalent of server/http.js. Every issue or revocation is a single
// immutable D1 row. Unique heights serialize competing Worker instances.
import { createEngine } from '../server/engine.js'
import { status, now, normalize, validateIssue, checkReason } from '../src/model.js'
import assets from './assets.generated.json'

const issuer = 'College'
const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}
const encoder = new TextEncoder()
class Fault extends Error {
  constructor(code, msg) {
    super(msg)
    this.code = code
  }
}
function requireOk(ok, code, msg) {
  if (!ok) throw new Fault(code, msg)
}
const consistent = (ok) =>
  requireOk(ok, 503, 'Chain integrity check failed. Please contact the registry operator.')
async function sha(value) {
  const h = await crypto.subtle.digest('SHA-256', encoder.encode(value))
  return Array.from(new Uint8Array(h), (x) => x.toString(16).padStart(2, '0')).join('')
}
function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('')
}
function checked(fn) {
  try {
    return fn()
  } catch (e) {
    throw new Fault(400, e.message)
  }
}
function count(q, key, fallback, max = 100) {
  const n = Number(q.get(key) ?? fallback)
  requireOk(
    Number.isSafeInteger(n) && n >= (key === 'limit' ? 1 : 0) && n <= max,
    400,
    'Invalid pagination.',
  )
  return n
}
async function append(state, action, record, stored) {
  const { digest, docType, issuedAt, expiresAt, cid, revokedAt, reason } = record
  const fields = ['ChainVault/v1', action, digest, issuer, docType, issuedAt, expiresAt, cid]
  const prior = state.records.get(digest)
  consistent(record.issuer === issuer)
  if (action === 'revoke') {
    consistent(
      prior &&
        !prior.revokedAt &&
        revokedAt &&
        reason &&
        prior.docType === docType &&
        prior.issuedAt === issuedAt &&
        prior.expiresAt === expiresAt &&
        prior.cid === cid,
    )
    fields.push(revokedAt, reason)
  } else consistent(!prior && !revokedAt && !reason)
  const commitment = '0x' + (await sha(JSON.stringify(fields)))
  const block = await state.vm.append(
    action,
    digest,
    commitment,
    stored?.timestamp ?? now(),
    stored?.raw,
  )
  if (stored) consistent(Object.entries(block).every(([k, v]) => stored[k] === v))
  const entry = {
    height: block.height,
    timestamp: block.timestamp,
    transaction: block.txHash,
    signedTransaction: block.raw,
    blockHash: block.blockHash,
    parentHash: block.parentHash,
    stateRoot: block.stateRoot,
    commitment,
  }
  const { chainId, contract, operator } = state.vm.info()
  const result = {
    ...record,
    proof: {
      chainId,
      contract,
      operator,
      issue: prior?.proof.issue ?? entry,
      revoke: prior ? entry : null,
    },
  }
  const proof = await state.vm.read(digest)
  consistent(
    proof.issued === result.proof.issue.commitment &&
      proof.issueBlock === result.proof.issue.height &&
      (prior
        ? proof.revokeBlock === block.height && proof.revoked === commitment
        : !proof.revokeBlock),
  )
  state.records.set(digest, result)
  state.events.push({
    id: block.height - 1,
    digest,
    action: prior ? 'revoked' : 'issued',
    at: revokedAt || issuedAt,
    issuer,
    docType,
    expiresAt,
    cid,
    reason,
    block: entry,
  })
  return block
}

// Reuse only idle VMs. A failed or concurrent request cannot mutate another request's state.
let idle
async function open(env) {
  const db = env.DB
  consistent(/^[0-9a-f]{64}$/.test(env.CV_CHAIN_SEED) && Number(env.CV_GENESIS_TIME) > 0)
  let state = idle
  idle = null
  if (!state || state.seed !== env.CV_CHAIN_SEED || state.start !== env.CV_GENESIS_TIME) {
    const seed = Uint8Array.from(env.CV_CHAIN_SEED.match(/../g), (s) => parseInt(s, 16))
    const vm = await createEngine(seed)
    await vm.append('deploy', null, null, Number(env.CV_GENESIS_TIME))
    state = {
      vm,
      seed: env.CV_CHAIN_SEED,
      start: env.CV_GENESIS_TIME,
      events: [],
      records: new Map(),
    }
  }
  const height = state.vm.info().height
  const { results } = await db
    .prepare('SELECT height,digest,action,payload FROM blocks WHERE height >= ? ORDER BY height')
    .bind(height)
    .all()
  if (height > 1) {
    const tip = results.shift()
    consistent(
      tip?.height === height && JSON.parse(tip.payload).block.blockHash === state.vm.info().head,
    )
  }
  for (const row of results) {
    const { record, block } = JSON.parse(row.payload)
    consistent(row.height === block.height && row.digest === record.digest)
    await append(state, row.action, record, block)
  }
  return state
}

const attempts = new Map()
async function api(request, env, url) {
  const path = url.pathname.slice(5)
  const post = ['login', 'logout', 'verify', 'records', 'revoke', 'contact', 'resolve'].includes(
    path,
  )
  requireOk(
    post ||
      ['chain', 'health', 'session', 'audit', 'events', 'messages', 'overview'].includes(path),
    404,
    'Unknown endpoint.',
  )
  requireOk(request.method === (post ? 'POST' : 'GET'), 405, 'Method not allowed.')
  const h = request.headers
  requireOk(
    h.get('sec-fetch-site') !== 'cross-site' &&
      (!h.has('origin') || h.get('origin') === url.origin),
    403,
    'Unexpected origin.',
  )
  const db = env.DB
  const send = (data, code = 200, cookie) =>
    Response.json(
      { ...data, time: now() },
      { status: code, headers: { ...headers, ...(cookie ? { 'Set-Cookie': cookie } : {}) } },
    )
  let body = {}
  if (post) {
    requireOk(
      h.get('X-ChainVault') === '1' &&
        /^application\/json(?:;|$)/i.test(h.get('content-type') || ''),
      403,
      'Only same-site JSON is accepted.',
    )
    const reader = request.body?.getReader()
    let bytes = 0,
      raw = ''
    const decoder = new TextDecoder()
    while (reader) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.length
      requireOk(bytes <= 4096, 413, 'Only send a fingerprint and metadata.')
      raw += decoder.decode(value, { stream: true })
    }
    body = checked(() => JSON.parse(raw + decoder.decode()))
    const allow = {
      login: ['name', 'key'],
      logout: [],
      contact: ['name', 'email', 'message'],
      resolve: ['id', 'resolved'],
      verify: ['digest'],
      records: ['digest', 'docType', 'expiresAt', 'cid'],
      revoke: ['digest', 'reason'],
    }
    requireOk(
      body &&
        typeof body === 'object' &&
        !Array.isArray(body) &&
        Object.keys(body).every((k) => allow[path].includes(k)),
      400,
      'Invalid fields.',
    )
  }
  const previous = h.get('Cookie')?.match(/(?:^|;\s*)__Host-chainvault=([0-9a-f]{64})(?:;|$)/)?.[1]
  const sessionHash = await sha(previous || '')
  const cookie = (token) =>
    '__Host-chainvault=' +
    token +
    '; Path=/; Max-Age=' +
    (token ? 28800 : 0) +
    '; HttpOnly; Secure; SameSite=Strict'
  const hub = portal(
    {
      run: async (query, ...args) =>
        (
          await db
            .prepare(query)
            .bind(...args)
            .run()
        ).meta.changes,
      all: async (query, ...args) =>
        (
          await db
            .prepare(query)
            .bind(...args)
            .all()
        ).results,
    },
    now,
    (code, message) => {
      throw new Fault(code, message)
    },
  )
  if (path === 'contact') {
    const key = 'message:' + (h.get('CF-Connecting-IP') || 'local')
    const slot = attempts.get(key)
    const count = slot && slot.until > now() ? slot : { attempts: 0, until: now() + 60 }
    for (const [k, v] of attempts) if (v.until <= now()) attempts.delete(k)
    requireOk(
      ++count.attempts <= 12 && attempts.size < 10000,
      429,
      'Too many messages. Wait one minute.',
    )
    attempts.set(key, count)
    return send(await hub.contact(body, issuer), 201)
  }
  if (path === 'login') {
    const ip = h.get('CF-Connecting-IP') || 'local'
    for (const [key, v] of attempts) if (v.until <= now()) attempts.delete(key)
    const slot = attempts.get(ip) ?? { attempts: 0, until: now() + 60 }
    requireOk(
      ++slot.attempts <= 12 && attempts.size < 10000,
      429,
      'Too many attempts. Wait one minute.',
    )
    attempts.set(ip, slot)
    requireOk(
      body.name === issuer &&
        typeof body.key === 'string' &&
        body.key.length === 43 &&
        (await sha(body.key)) === env.CV_KEY_DIGEST,
      401,
      'Incorrect issuer name or key.',
    )
    const key = randomToken()
    await db.batch([
      db
        .prepare('DELETE FROM issuer_sessions WHERE tokenHash=? OR expiresAt<=?')
        .bind(sessionHash, now()),
      db
        .prepare('INSERT INTO issuer_sessions(tokenHash,keyHash,expiresAt) VALUES(?,?,?)')
        .bind(await sha(key), env.CV_KEY_DIGEST, now() + 28800),
    ])
    attempts.delete(ip)
    return send({ issuer }, 200, cookie(key))
  }
  if (path === 'logout') {
    await db.prepare('DELETE FROM issuer_sessions WHERE tokenHash=?').bind(sessionHash).run()
    return send({ issuer: null }, 200, cookie(''))
  }
  const restricted = [
    'records',
    'revoke',
    'audit',
    'events',
    'messages',
    'resolve',
    'overview',
  ].includes(path)
  const authenticated =
    previous &&
    (restricted || path === 'session') &&
    (await db
      .prepare('SELECT 1 FROM issuer_sessions WHERE tokenHash=? AND keyHash=? AND expiresAt>?')
      .bind(sessionHash, env.CV_KEY_DIGEST, now())
      .first())
  if (restricted)
    requireOk(
      authenticated && h.get('X-Issuer') === issuer,
      401,
      'Sign in as the issuer to continue.',
    )
  if (path === 'messages')
    return send(await hub.messages(issuer, count(url.searchParams, 'offset', 0, 100000000)))
  if (path === 'resolve') return send(await hub.resolve(issuer, body))
  const state = await open(env)
  const chain = state.vm.info()
  const finish = (data, code) => {
    idle = state
    return send(data, code)
  }
  if (path === 'session')
    return finish({
      issuer: authenticated ? issuer : null,
      chain,
      digilocker: digiReady(env, url.origin),
    })
  if (path === 'chain') return finish({ chain })
  if (path === 'health') return finish({ ok: true, height: chain.height })
  const params = url.searchParams
  if (path === 'overview') {
    const totals = { issued: state.records.size, revoked: 0, expired: 0 }
    for (const record of state.records.values()) {
      const value = status(record)
      if (value === 'Expired') totals.expired++
      if (value === 'Revoked') totals.revoked++
    }
    return finish(await hub.overview(issuer, totals))
  }
  if (path === 'events') {
    const after = count(params, 'after', 0, Number.MAX_SAFE_INTEGER)
    return finish({ events: state.events.slice(after, after + count(params, 'limit', 25)) })
  }
  if (path === 'audit') {
    const filter = params.has('digest') ? checked(() => normalize(params.get('digest'))) : null
    const offset = count(params, 'offset', 0, 1000000000)
    const rows = [...state.records.values()].reverse().filter((r) => !filter || r.digest === filter)
    return finish({
      rows: rows.slice(offset, offset + count(params, 'limit', 25)),
      total: rows.length,
    })
  }
  requireOk(typeof body.digest === 'string', 400, 'Missing fingerprint.')
  const digest = checked(() => normalize(body.digest))
  const prior = state.records.get(digest) || null
  if (path === 'verify') {
    if (h.get('X-Lookup') === '1') await hub.track(prior?.issuer)
    return finish({ record: prior, status: status(prior) })
  }
  const at = now()
  let record
  if (path === 'records') {
    requireOk(!prior, 409, 'Fingerprint already registered.')
    const { docType, expiresAt = 0, cid = '' } = body
    requireOk(
      ['Certificate', 'Contract', 'Transcript', 'Identity document', 'Other'].includes(docType) &&
        typeof cid === 'string' &&
        Number.isSafeInteger(expiresAt) &&
        expiresAt >= 0 &&
        expiresAt <= 253402300799,
      400,
      'Invalid metadata or expiry.',
    )
    record = { digest, issuer, docType, issuedAt: at, expiresAt, cid, revokedAt: 0, reason: '' }
    checked(() => validateIssue(record, at))
  } else {
    requireOk(prior, 404, 'Record not found.')
    requireOk(status(prior, at) === 'Active', 409, 'Only active records can be revoked.')
    requireOk(
      typeof body.reason === 'string' && !/[\x00-\x1f\x7f]/.test(body.reason),
      400,
      'Invalid reason.',
    )
    checked(() => checkReason(body.reason))
    const { proof, ...data } = prior
    record = { ...data, revokedAt: at, reason: body.reason.trim() }
  }
  const action = prior ? 'revoke' : 'issue'
  const block = await append(state, action, record)
  const commit = await db
    .prepare(
      'INSERT INTO blocks(height,digest,action,payload) VALUES(?,?,?,?) ON CONFLICT DO NOTHING',
    )
    .bind(block.height, digest, action, JSON.stringify({ record, block }))
    .run()
  requireOk(commit.meta.changes === 1, 409, 'Registry changed. Refresh and try again.')
  return finish({ record: state.records.get(digest) }, prior ? 200 : 201)
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url)
      if (url.pathname.startsWith('/api/digilocker/'))
        return await handleDigi(url, request.method, request.headers, env)
      if (url.pathname.startsWith('/api/')) return await api(request, env, url)
      if (['/contactus.html', '/privacy.html'].includes(url.pathname))
        return Response.redirect(
          url.origin + (url.pathname === '/privacy.html' ? '/#privacy' : '/#contact'),
          302,
        )
      const name = url.pathname === '/' ? '/index.html' : url.pathname
      if (!Object.hasOwn(assets, name)) return new Response('Not found', { status: 404, headers })
      const [type, content] = assets[name]
      const data = ['application/pdf', 'font/woff2'].includes(type)
        ? Uint8Array.from(atob(content), (c) => c.charCodeAt(0))
        : content
      return new Response(request.method === 'HEAD' ? null : data, {
        headers: {
          ...headers,
          'Content-Type': type,
          'Content-Security-Policy':
            "default-src 'self'; worker-src blob:; base-uri 'none'; object-src 'none'; form-action 'self'; img-src 'self' data:",
        },
      })
    } catch (e) {
      if (!(e instanceof Fault)) console.error('Registry operation failed', e.name)
      return Response.json(
        {
          error: e instanceof Fault ? e.message : 'Registry unavailable. Retry in a moment.',
          time: now(),
        },
        { status: e instanceof Fault ? e.code : 500, headers },
      )
    }
  },
}
