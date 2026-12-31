import { createHash, randomBytes } from 'node:crypto'
import engine from './evm.cjs'
import { RequestError } from './store.js'

function assertIntegrity(condition) {
  if (!condition)
    throw new RequestError(
      503,
      'Registry integrity check failed. The record could not be verified.',
    )
}

// Fixed arrays, rather than object key ordering, define the commitment format.
// A later revocation must leave the original issuance commitment unchanged.
export function commitment(record, action) {
  const fields = [
    'ChainVault/v1',
    action,
    record.digest,
    record.issuer,
    record.docType,
    record.issuedAt,
    record.expiresAt,
    record.cid,
  ]
  if (action === 'revoke') fields.push(record.revokedAt, record.reason)
  return '0x' + createHash('sha256').update(JSON.stringify(fields)).digest('hex')
}

export async function openLedger(store) {
  const { db } = store
  let evm
  const all = (sql) => db.prepare(sql).all()
  const get = (sql, ...args) => db.prepare(sql).get(...args)
  const fields = ['height', 'timestamp', 'txHash', 'blockHash', 'parentHash', 'stateRoot', 'raw']
  const blocks = new Map()
  const view = (block) => ({
    height: block.height,
    timestamp: block.timestamp,
    transaction: block.txHash,
    signedTransaction: block.raw,
    blockHash: block.blockHash,
    parentHash: block.parentHash,
    stateRoot: block.stateRoot,
  })

  async function append(action, record, eventId, stored) {
    const value = record && commitment(record, action)
    const block = await evm.append(
      action,
      record?.digest,
      value,
      stored?.timestamp ?? store.clock(),
      stored?.raw,
    )
    if (stored) {
      assertIntegrity(
        eventId === stored.eventId && fields.every((field) => stored[field] === block[field]),
      )
    } else {
      db.prepare(
        'INSERT INTO chainBlocks(eventId,' + fields.join(',') + ') VALUES (?,?,?,?,?,?,?,?)',
      ).run(eventId, ...fields.map((field) => block[field]))
    }
    blocks.set(block.height, view(block))
  }

  async function verify(digest) {
    const record = store.find(digest)
    const proof = await evm.read(digest)
    if (!record) {
      assertIntegrity(!proof.issueBlock)
      return null
    }
    assertIntegrity(
      proof.issueBlock > 0 &&
        proof.issued === commitment(record, 'issue') &&
        Boolean(record.revokedAt) === Boolean(proof.revokeBlock) &&
        (record.revokedAt || record.reason === '') &&
        (!proof.revokeBlock || proof.revoked === commitment(record, 'revoke')),
    )
    const info = evm.info()
    return {
      ...record,
      proof: {
        chainId: info.chainId,
        contract: info.contract,
        operator: info.operator,
        issue: { ...blocks.get(proof.issueBlock), commitment: proof.issued },
        revoke: proof.revokeBlock
          ? { ...blocks.get(proof.revokeBlock), commitment: proof.revoked }
          : null,
      },
    }
  }

  async function recover() {
    const config = get('SELECT seed FROM chainConfig WHERE id=1')
    const events = all('SELECT id,digest,action,at FROM events ORDER BY id')
    const saved = all('SELECT * FROM chainBlocks ORDER BY height')
    const fresh = !config
    if (fresh) {
      assertIntegrity(!saved.length)
      db.prepare('INSERT INTO chainConfig(id,seed) VALUES (1,?)').run(randomBytes(32))
    } else assertIntegrity(saved.length === events.length + 1)
    evm = await engine.createEngine(get('SELECT seed FROM chainConfig WHERE id=1').seed)
    blocks.clear()
    await append('deploy', null, null, saved[0])
    for (const [i, event] of events.entries()) {
      const record = store.find(event.digest)
      const issued = event.action === 'issued'
      assertIntegrity(record && event.at === (issued ? record.issuedAt : record.revokedAt))
      await append(issued ? 'issue' : 'revoke', record, event.id, saved[i + 1])
    }
    for (const { digest } of all('SELECT digest FROM documents')) await verify(digest)
  }

  // Bootstrap old databases once. The first snapshot attests to imported
  // metadata at migration time, not to a historical on-chain issuance time.
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS chainConfig(
      id INTEGER PRIMARY KEY CHECK(id=1), seed BLOB NOT NULL CHECK(length(seed)=32)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS chainBlocks(
      height INTEGER PRIMARY KEY, eventId INTEGER UNIQUE REFERENCES events(id),
      timestamp INTEGER NOT NULL, txHash TEXT UNIQUE NOT NULL, blockHash TEXT UNIQUE NOT NULL,
      parentHash TEXT NOT NULL, stateRoot TEXT NOT NULL, raw TEXT NOT NULL
    ) STRICT;`)
    await recover()
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  // Serialize API access across asynchronous EVM work. No other request can see
  // uncommitted rows. If SQLite cannot commit, reconstruct the VM from disk.
  let queue = Promise.resolve()
  let broken = false
  function run(fn) {
    const result = queue.then(() => {
      assertIntegrity(
        !broken &&
          get('SELECT blockHash FROM chainBlocks ORDER BY height DESC LIMIT 1')?.blockHash ===
            evm.info().head,
      )
      return fn()
    })
    queue = result.catch(() => {})
    return result
  }
  async function write(action, mutate) {
    db.exec('BEGIN IMMEDIATE')
    let advanced = false
    try {
      const record = mutate()
      const event = get(
        'SELECT id FROM events WHERE digest=? AND action=?',
        record.digest,
        action === 'issue' ? 'issued' : 'revoked',
      )
      assertIntegrity(event)
      advanced = true
      await append(action, record, event.id)
      const confirmed = await verify(record.digest)
      db.exec('COMMIT')
      return confirmed
    } catch (error) {
      db.exec('ROLLBACK')
      if (advanced) {
        broken = true
        await recover()
        broken = false
      }
      throw error
    }
  }
  return {
    run,
    verify,
    write,
    info: () => evm.info(),
    eventProof(id) {
      const saved = get('SELECT height FROM chainBlocks WHERE eventId=?', id)
      assertIntegrity(saved && blocks.has(saved.height))
      return blocks.get(saved.height)
    },
  }
}
