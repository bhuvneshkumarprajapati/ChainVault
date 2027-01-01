// DigiLocker Requester API v1.12. This module runs in Node and in the hosted Worker.
// No uploaded PDF, local fingerprint, document URI or redirect target is accepted.
const api = 'https://api.digitallocker.gov.in/public/oauth2/'
const prefix = '/api/digilocker/'
const utf8 = new TextEncoder()
const bytes = (s) => utf8.encode(s)
const raw = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)))
const url64 = (b) => b64(b).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
const random = () => url64(crypto.getRandomValues(new Uint8Array(32)))
const sha = (data) => crypto.subtle.digest('SHA-256', data)
const ttl = 300
const now = () => Math.floor(Date.now() / 1000)
const security = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
}

export function digiReady(env, origin) {
  return (
    origin.startsWith('https://') &&
    !!env.DIGILOCKER_CLIENT_ID?.trim() &&
    !!env.DIGILOCKER_CLIENT_SECRET?.trim() &&
    env.DIGILOCKER_REDIRECT_URI === origin + prefix + 'callback'
  )
}

// Encrypt and authenticate the five-minute session, binding it to this app and origin.
// Browsers only receive an HttpOnly cookie. Never place access tokens in JS or storage.
async function sessionCodec(secret, client, redirect) {
  const key = await crypto.subtle.importKey(
    'raw',
    await sha(bytes('ChainVault DigiLocker session v1\0' + secret)),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  )
  const algorithm = (iv) => ({
    name: 'AES-GCM',
    iv,
    additionalData: bytes(client + '\0' + redirect),
  })
  return {
    async seal(value) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const encrypted = await crypto.subtle.encrypt(
        algorithm(iv),
        key,
        bytes(JSON.stringify(value)),
      )
      const data = b64(iv) + '.' + b64(encrypted)
      if (data.length > 3800) throw Error('Session too large')
      return data
    },
    async open(value) {
      try {
        const [iv, data] = value.split('.')
        const session = JSON.parse(
          new TextDecoder().decode(await crypto.subtle.decrypt(algorithm(raw(iv)), key, raw(data))),
        )
        if (session.until > now()) return session
      } catch {}
      return null
    },
  }
}

async function read(response, limit) {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit)
    throw Error('Unavailable')
  const reader = response.body.getReader()
  const parts = []
  let length = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.length
    if (length > limit) {
      await reader.cancel()
      throw Error('Too large')
    }
    parts.push(value)
  }
  const result = new Uint8Array(length)
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}
async function json(response, limit = 65536) {
  return JSON.parse(new TextDecoder().decode(await read(response, limit)))
}
function pdf(item) {
  const types = Array.isArray(item.mime) ? item.mime : [item.mime]
  return (
    item.type === 'file' &&
    types.some((type) => typeof type === 'string' && type.toLowerCase() === 'application/pdf') &&
    typeof item.uri === 'string' &&
    /^[a-z0-9_.-]+-[a-z0-9]{5}-[a-z0-9_.:@+-]+$/i.test(item.uri.trim()) &&
    item.uri.length <= 512
  )
}
const clean = (s) => (typeof s === 'string' ? s.trim().slice(0, 128) : '')

// A static completion page contains no URL parameters, account information or tokens.
// Only a wake-up signal is broadcast. The original tab still needs its own flow ID.
function finished() {
  const nonce = random()
  return new Response(
    `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Return to ChainVault</title>
 <h2>Return to ChainVault</h2><p>You can close this tab. Continue in the tab where you chose your PDF.</p>
 <script nonce="${nonce}">if(window.BroadcastChannel){const c=new BroadcastChannel('cv-digilocker');c.postMessage('return');c.close();window.close()}</script></html>`,
    {
      headers: {
        ...security,
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy':
          security['Content-Security-Policy'] + "; script-src 'nonce-" + nonce + "'",
      },
    },
  )
}

export async function handleDigi(url, method, headers, env, transport = fetch) {
  const action = url.pathname.slice(prefix.length)
  const reply = (data, status = 200, cookie) =>
    Response.json(data, {
      status,
      headers: { ...security, ...(cookie ? { 'Set-Cookie': cookie } : {}) },
    })
  if (!digiReady(env, url.origin)) return reply({ error: 'setup' }, 503)
  if (action === 'finished' && method === 'GET') return finished()
  if (!['start', 'callback', 'issued', 'compare', 'cancel'].includes(action))
    return reply({ error: 'route' }, 404)
  const callback = action === 'callback'
  if (callback ? method !== 'GET' : method !== 'POST') return reply({ error: 'method' }, 405)
  if (
    !callback &&
    (headers.get('origin') !== url.origin ||
      headers.get('x-chainvault') !== '1' ||
      (headers.has('sec-fetch-site') && headers.get('sec-fetch-site') !== 'same-origin') ||
      Number(headers.get('content-length')) ||
      headers.has('transfer-encoding'))
  )
    return reply({ error: 'origin' }, 403)
  const {
    DIGILOCKER_CLIENT_ID: client,
    DIGILOCKER_CLIENT_SECRET: secret,
    DIGILOCKER_REDIRECT_URI: redirect,
  } = env
  const codec = await sessionCodec(secret, client, redirect)
  const name = '__Host-cv-digi='
  const cookie = (data, seconds) =>
    name + data + '; HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=' + seconds
  const clear = cookie('', 0)
  const save = async (session) =>
    cookie(await codec.seal(session), Math.max(0, session.until - now()))
  const value = headers
    .get('cookie')
    ?.split(/;\s*/)
    .find((v) => v.startsWith(name))
    ?.slice(name.length)
  const session = await codec.open(value)
  const request = (path, init, ms = 12000) =>
    transport(api + path, { ...init, redirect: 'error', signal: AbortSignal.timeout(ms) })
  const revoke = async (grant) => {
    await Promise.all(
      ['access_token', 'refresh_token'].map(async (hint) => {
        if (!grant?.[hint]) return
        try {
          await request(
            '1/revoke',
            {
              method: 'POST',
              headers: { Authorization: 'Basic ' + b64(bytes(client + ':' + secret)) },
              body: new URLSearchParams({ token: grant[hint], token_type_hint: hint }),
            },
            3000,
          )
        } catch {} // Best effort. Local grant is discarded regardless of provider availability.
      }),
    )
  }
  if (action === 'start') {
    const state = random(),
      verifier = random(),
      flow = random()
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: client,
      redirect_uri: redirect,
      state,
      code_challenge: url64(await sha(bytes(verifier))),
      code_challenge_method: 'S256',
      purpose: 'verification',
    })
    if (session?.access_token) await revoke(session)
    return reply(
      { url: api + '1/authorize?' + params, flow },
      200,
      await save({ flow, state, verifier, until: now() + ttl }),
    )
  }
  if (callback) {
    const query = url.searchParams
    if (
      !session?.state ||
      query.getAll('state').length !== 1 ||
      query.get('state') !== session.state
    )
      return new Response(
        'This request is invalid or expired. Return to ChainVault and restart the check.',
        { status: 400, headers: security },
      )
    const code = query.get('code')
    const result = { flow: session.flow, until: session.until }
    if (!query.has('error') && query.getAll('code').length === 1 && code && code.length <= 2048)
      Object.assign(result, { code, verifier: session.verifier })
    else result.denied = true
    return new Response(null, {
      status: 303,
      headers: { ...security, Location: prefix + 'finished', 'Set-Cookie': await save(result) },
    })
  }
  if (!session || headers.get('x-digilocker-flow') !== session.flow)
    return reply({ error: 'expired' }, 401)
  if (action === 'cancel') {
    await revoke(session)
    return reply({ cancelled: true }, 200, clear)
  }
  if (session.denied) return reply({ error: 'denied' }, 403, clear)
  if (session.state) return reply({ waiting: true }, 202)
  if (action === 'compare' && !session.access_token) return reply({ error: 'selection' }, 400)
  let grant = session
  let keep = false
  try {
    if (session.code) {
      const data = await json(
        await request('1/token', {
          method: 'POST',
          body: new URLSearchParams({
            client_id: client,
            client_secret: secret,
            code: session.code,
            redirect_uri: redirect,
            grant_type: 'authorization_code',
            code_verifier: session.verifier,
          }),
        }),
      )
      grant = {
        flow: session.flow,
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        until: Math.min(
          session.until,
          now() + Number(data.expires_in),
          Number(data.consent_valid_till || session.until),
        ),
      }
      if (
        !(grant.until > now()) ||
        data.token_type?.toLowerCase() !== 'bearer' ||
        !grant.access_token
      )
        throw Error('Grant invalid')
    }
    const auth = { Authorization: 'Bearer ' + grant.access_token }
    const result = await json(await request('2/files/issued', { headers: auth }), 1024 * 1024)
    if (!Array.isArray(result.items)) throw Error('List unavailable')
    const files = await Promise.all(
      result.items.filter(pdf).map(async (item) => {
        const uri = item.uri.trim()
        // Recompute against the authorized list for every selection. Never accept a URI from the browser.
        const id = url64(await sha(bytes(grant.flow + '\0' + uri)))
        return {
          uri,
          info: {
            id,
            name: clean(item.name) || 'Issued PDF',
            issuer: clean(item.issuer),
            date: clean(item.date),
          },
        }
      }),
    )
    if (!files.length) return reply({ error: 'empty' }, 404, clear)
    if (action === 'issued' && files.length > 1) {
      const sealed = await save(grant)
      keep = true
      return reply({ items: files.map((file) => file.info) }, 200, sealed)
    }
    const selected =
      action === 'issued'
        ? files[0]
        : files.find((file) => file.info.id === headers.get('x-digilocker-item'))
    if (!selected || grant.until <= now()) return reply({ error: 'selection' }, 400, clear)
    const response = await request('1/file/' + encodeURIComponent(selected.uri), {
      headers: { ...auth, Accept: 'application/pdf' },
    })
    const content = await read(response, 25 * 1024 * 1024)
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    if (type !== 'application/pdf' || new TextDecoder().decode(content.slice(0, 5)) !== '%PDF-')
      throw Error('Expected PDF')
    const key = await crypto.subtle.importKey(
      'raw',
      bytes(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    )
    const mac = response.headers.get('hmac')
    if (!mac || !(await crypto.subtle.verify('HMAC', key, raw(mac), content)))
      throw Error('Integrity check failed')
    const digest =
      '0x' +
      Array.from(new Uint8Array(await sha(content)), (b) => b.toString(16).padStart(2, '0')).join(
        '',
      )
    return reply({ digest }, 200, clear)
  } catch {
    return reply({ error: 'unavailable' }, 502, clear)
  } finally {
    if (!keep) await revoke(grant)
  }
}
