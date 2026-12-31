import { BrowserProvider, Contract, ContractFactory, getAddress } from 'ethers'
import artifact from '../.artifacts/registry.json'
import { status, now, validateIssue, checkReason } from './model.js'

export const networks = {
  31337: { label: 'Local EVM' },
  11155111: { label: 'Sepolia', explorer: 'https://sepolia.etherscan.io' },
  80002: { label: 'Polygon Amoy', explorer: 'https://amoy.polygonscan.com' },
}

// One transaction covers read, validation and mutation so concurrent tabs
// cannot replace an existing record or overwrite a revocation.
export function browserRegistry() {
  let connection
  function open() {
    if (!connection)
      connection = new Promise((resolve, reject) => {
        const req = indexedDB.open('chainvault-demo', 1)
        req.onupgradeneeded = () => {
          const store = req.result.createObjectStore('documents', { keyPath: 'digest' })
          store.createIndex('order', 'order')
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () =>
          reject(Error('Browser storage unavailable. Allow site storage to use the demo.'))
      })
    return connection
  }
  async function transact(mode, action) {
    const db = await open()
    return new Promise((resolve, reject) => {
      const tx = db.transaction('documents', mode)
      let result
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(tx.error || Error('Unable to save the record.'))
      action(
        tx.objectStore('documents'),
        (value) => {
          result = value
        },
        (message) => {
          reject(Error(message))
          tx.abort()
        },
      )
    })
  }
  return {
    label: 'Browser demo',
    issuer: 'Local demo',
    time: now,
    find(digest) {
      return transact('readonly', (store, done) => {
        const req = store.get(digest)
        req.onsuccess = () => done(req.result)
      })
    },
    page(offset, limit) {
      return transact('readonly', (store, done) => {
        const count = store.count()
        const rows = []
        const req = store.index('order').openCursor(null, 'prev')
        req.onsuccess = () => {
          const cursor = req.result
          if (!cursor || rows.length === limit) return done({ rows, total: count.result })
          if (offset) {
            cursor.advance(offset)
            offset = 0
            return
          }
          rows.push(cursor.value)
          cursor.continue()
        }
      })
    },
    async issue(record) {
      validateIssue(record)
      return transact('readwrite', (store, done, fail) => {
        const check = store.get(record.digest)
        const count = store.count()
        count.onsuccess = () => {
          if (check.result)
            return fail('This fingerprint is already registered. Open Verify to check it.')
          store.add({ ...record, order: count.result, issuedAt: now(), revokedAt: 0, reason: '' })
        }
      })
    },
    async revoke(digest, reason) {
      checkReason(reason)
      return transact('readwrite', (store, done, fail) => {
        const req = store.get(digest)
        req.onsuccess = () => {
          if (status(req.result) !== 'Active') return fail('Only an active record can be revoked.')
          store.put({ ...req.result, reason, revokedAt: now() })
        }
      })
    },
  }
}

const decode = (record) =>
  record.issuedAt === 0n
    ? undefined
    : {
        digest: record.digest,
        docType: record.docType,
        cid: record.cid,
        reason: record.reason,
        issuedAt: Number(record.issuedAt),
        expiresAt: Number(record.expiresAt),
        revokedAt: Number(record.revokedAt),
      }

export async function walletRegistry(input, deploy = false, expectedNetwork) {
  if (!window.ethereum)
    throw Error('Install an EVM wallet in this browser or use the browser demo.')
  const provider = new BrowserProvider(window.ethereum, undefined, { cacheTimeout: -1 })
  const chainId = Number((await provider.getNetwork()).chainId)
  const network = networks[chainId]
  if (!network) throw Error('Switch your wallet to Sepolia, Polygon Amoy or local chain 31337.')
  if (expectedNetwork && chainId !== expectedNetwork)
    throw Error('Switch your wallet to the network named in the receipt.')
  let address
  if (deploy) {
    const signer = await provider.getSigner()
    const factory = new ContractFactory(artifact.abi, artifact.bytecode, signer)
    const created = await factory.deploy({ chainId })
    await created.waitForDeployment()
    address = await created.getAddress()
  } else address = getAddress(input)
  if ((await provider.getCode(address)).toLowerCase() !== artifact.runtime)
    throw Error(
      'The address does not contain this version of DocumentRegistry on the selected chain.',
    )
  const contract = new Contract(address, artifact.abi, provider)
  const issuer = await contract.owner()
  let timestamp
  async function snapshot() {
    if (Number((await provider.getNetwork()).chainId) !== chainId)
      throw Error('Network changed. Reconnect the registry.')
    const block = await provider.getBlock('latest')
    timestamp = block.timestamp
    return { blockTag: block.number }
  }
  async function write(method, ...args) {
    const signer = await provider.getSigner()
    if ((await signer.getAddress()) !== issuer)
      throw Error('Select the wallet that deployed this registry.')
    await snapshot()
    const tx = await contract.connect(signer)[method](...args, { chainId })
    await tx.wait()
    return tx.hash
  }
  await snapshot()
  return {
    address,
    issuer,
    chainId,
    label: network.label,
    explorer: network.explorer,
    time: () => timestamp,
    async find(digest) {
      return decode(await contract.verifyDocument(digest, await snapshot()))
    },
    async page(offset, limit) {
      const at = await snapshot()
      const [rows, total] = await Promise.all([
        contract.page(offset, limit, at),
        contract.count(at),
      ])
      return { rows: rows.map(decode), total: Number(total) }
    },
    async issue(record) {
      validateIssue(record, timestamp)
      return write('issueDocument', record.digest, record.docType, record.expiresAt, record.cid)
    },
    async revoke(digest, reason) {
      checkReason(reason)
      return write('revokeDocument', digest, reason)
    },
  }
}
