// Only a backend-served page opts into API requests. Never redirect a failed
// shared lookup to IndexedDB, where the same digest can have a different status.
import { verifyProof } from './proof.js'

export function sharedRegistry() {
  let checkedAt
  const registry = {
    shared: true,
    label: 'Shared registry',
    issuer: null,
    time: () => checkedAt,
    async refresh() {
      const session = await request('session')
      registry.digilocker = session.digilocker === true
      registry.issuer = session.issuer
      registry.chain = session.chain
    },
    async login(name, key) {
      registry.issuer = (await request('login', { name, key })).issuer
    },
    async logout() {
      await request('logout', {})
      registry.issuer = null
    },
    contact: (body) => request('contact', body),
    messages: (offset) => request('messages?offset=' + offset),
    resolve: (id, resolved) => request('resolve', { id, resolved }),
    overview: () => request('overview'),
    async find(digest, track = false) {
      const { record } = await request('verify', { digest }, track)
      if (record) {
        if (record.digest !== digest) throw Error('The server returned a different fingerprint.')
        await verifyProof(record, registry.chain)
      }
      return record
    },
    async issue(record) {
      await request('records', record)
    },
    async revoke(digest, reason) {
      await request('revoke', { digest, reason })
    },
    async page(offset, limit, filter) {
      const params = new URLSearchParams({ offset, limit })
      if (filter) params.set('digest', filter)
      const page = await request('audit?' + params)
      for (const record of page.rows) {
        await verifyProof(record, registry.chain)
        if (record.issuer !== registry.issuer || (filter && record.digest !== filter))
          throw Error('Audit results do not match this issuer or fingerprint.')
      }
      return page
    },
    async latestBlock() {
      const { chain } = await request('chain')
      if (registry.chain && registry.chain.contract !== chain.contract)
        throw Error('Registry changed. Reload and confirm the contract with the issuer.')
      registry.chain = chain
      return chain
    },
    async exportHistory() {
      const events = []
      let after = 0
      for (;;) {
        const batch = (await request('events?limit=100&after=' + after)).events
        events.push(...batch)
        if (batch.length < 100) break
        after = batch.at(-1).id
      }
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(events, null, 2)], { type: 'application/json' }),
      )
      const a = document.createElement('a')
      a.href = url
      a.download = 'ChainVault-' + registry.issuer + '-events.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
    },
  }
  async function request(path, body, track = false) {
    const headers = { 'X-ChainVault': '1' }
    if (track) headers['X-Lookup'] = '1'
    if (body) headers['Content-Type'] = 'application/json'
    if (registry.issuer) headers['X-Issuer'] = registry.issuer
    let response, result
    try {
      response = await fetch('/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers,
        body: body ? JSON.stringify(body) : undefined,
        credentials: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(12000),
      })
      result = await response.json()
    } catch {
      throw Error('Cannot reach the shared registry. Check your connection and try again.')
    }
    if (!response.ok) {
      const error = Error(result.error || 'Registry request failed.')
      if (response.status === 401 && path !== 'login') {
        registry.issuer = null
        error.sessionExpired = true
      }
      throw error
    }
    checkedAt = result.time
    return result
  }
  return registry
}
