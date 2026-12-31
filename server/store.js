import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { now, normalize, validateIssue, checkReason, status } from '../src/model.js'

export class RequestError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}
export const sessionLifetime = 8 * 60 * 60
// Both credentials and session tokens are random 256-bit values, never chosen passwords.
const token = () => randomBytes(32).toString('base64url')
const hash = (value) => createHash('sha256').update(value).digest('hex')
const invalid = (message) => {
  throw new RequestError(400, message)
}

export function parseDigest(input) {
  if (typeof input !== 'string') invalid('Missing fingerprint.')
  try {
    return normalize(input)
  } catch (error) {
    invalid(error.message)
  }
}

export function openStore(file = process.env.CHAINVAULT_DB || 'data/registry.sqlite', clock = now) {
  if (file !== ':memory:') mkdirSync(dirname(resolve(file)), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS issuers (
      name TEXT PRIMARY KEY NOT NULL,
      keyHash TEXT UNIQUE NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      tokenHash TEXT PRIMARY KEY NOT NULL,
      issuer TEXT NOT NULL REFERENCES issuers(name),
      expiresAt INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sessionExpiry ON sessions(expiresAt);
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY,
      digest TEXT NOT NULL UNIQUE,
      issuer TEXT NOT NULL REFERENCES issuers(name),
      docType TEXT NOT NULL,
      issuedAt INTEGER NOT NULL,
      expiresAt INTEGER NOT NULL,
      cid TEXT NOT NULL,
      revokedAt INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT ''
    ) STRICT;
    CREATE INDEX IF NOT EXISTS issuerDocuments ON documents(issuer, id DESC);
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY,
      digest TEXT NOT NULL REFERENCES documents(digest),
      action TEXT NOT NULL CHECK(action IN ('issued','revoked')),
      at INTEGER NOT NULL,
      UNIQUE(digest, action)
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS recordIssue AFTER INSERT ON documents
      BEGIN INSERT INTO events(digest,action,at) VALUES (NEW.digest,'issued',NEW.issuedAt); END;
    CREATE TRIGGER IF NOT EXISTS recordRevoke AFTER UPDATE OF revokedAt ON documents
      WHEN OLD.revokedAt=0 AND NEW.revokedAt>0
      BEGIN INSERT INTO events(digest,action,at) VALUES (NEW.digest,'revoked',NEW.revokedAt); END;
  `)
  const get = (sql, ...params) => db.prepare(sql).get(...params)
  const run = (sql, ...params) => db.prepare(sql).run(...params)
  function transaction(fn) {
    if (db.isTransaction) return fn() // Ledger writes already hold an outer transaction.
    db.exec('BEGIN IMMEDIATE')
    try {
      const value = fn()
      db.exec('COMMIT')
      return value
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  const fields = 'digest,issuer,docType,issuedAt,expiresAt,revokedAt,cid,reason'
  function find(digest) {
    return get('SELECT ' + fields + ' FROM documents WHERE digest=?', digest) || null
  }
  function session(secret) {
    if (!secret) return null
    return (
      get('SELECT issuer FROM sessions WHERE tokenHash=? AND expiresAt>?', hash(secret), clock())
        ?.issuer || null
    )
  }
  return {
    db,
    find,
    session,
    clock,
    close: () => db.close(),
    provision(name, rotate = false) {
      if (typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$/.test(name))
        invalid(
          'Use 3–32 letters, digits, underscores or hyphens, starting with a letter or digit.',
        )
      return transaction(() => {
        const exists = get('SELECT name FROM issuers WHERE name=? COLLATE NOCASE', name)
        if (!rotate && exists) invalid('Issuer already exists. Use rotate to replace its key.')
        if (rotate && exists?.name !== name) invalid('Enter the exact name of an existing issuer.')
        const key = token()
        if (rotate) {
          run('UPDATE issuers SET keyHash=? WHERE name=?', hash(key), name)
          run('DELETE FROM sessions WHERE issuer=?', name)
        } else run('INSERT INTO issuers(name,keyHash) VALUES (?,?)', name, hash(key))
        return key
      })
    },
    login(name, key, previous) {
      return transaction(() => {
        const issuer = get('SELECT name FROM issuers WHERE name=? AND keyHash=?', name, hash(key))
        if (!issuer) throw new RequestError(401, 'Incorrect issuer name or key.')
        const secret = token()
        run('DELETE FROM sessions WHERE expiresAt<=? OR tokenHash=?', clock(), hash(previous || ''))
        run(
          'INSERT INTO sessions(tokenHash,issuer,expiresAt) VALUES (?,?,?)',
          hash(secret),
          name,
          clock() + sessionLifetime,
        )
        return secret
      })
    },
    logout(secret) {
      run('DELETE FROM sessions WHERE tokenHash=?', hash(secret || ''))
    },
    issue(issuer, input) {
      const digest = parseDigest(input.digest)
      const { docType, expiresAt = 0, cid = '' } = input
      if (
        !['Certificate', 'Contract', 'Transcript', 'Identity document', 'Other'].includes(
          docType,
        ) ||
        typeof cid !== 'string' ||
        !Number.isSafeInteger(expiresAt) ||
        expiresAt < 0 ||
        expiresAt > 253402300799
      )
        invalid('Invalid metadata or expiry.')
      const at = clock()
      try {
        validateIssue({ digest, docType, expiresAt, cid }, at)
      } catch (error) {
        invalid(error.message)
      }
      const result = run(
        `INSERT INTO documents(digest,issuer,docType,issuedAt,expiresAt,cid)
        VALUES (?,?,?,?,?,?) ON CONFLICT(digest) DO NOTHING`,
        digest,
        issuer,
        docType,
        at,
        expiresAt,
        cid,
      )
      if (!result.changes) throw new RequestError(409, 'Fingerprint already registered.')
      return find(digest)
    },
    revoke(issuer, digest, reason) {
      if (typeof reason !== 'string' || /[\x00-\x1f\x7f]/.test(reason))
        invalid('Enter a single-line reason.')
      try {
        checkReason(reason)
      } catch (error) {
        invalid(error.message)
      }
      return transaction(() => {
        const record = find(digest)
        if (!record) throw new RequestError(404, 'Record not found.')
        if (record.issuer !== issuer)
          throw new RequestError(403, 'Only the original issuer can revoke this record.')
        const at = clock()
        if (status(record, at) !== 'Active')
          throw new RequestError(409, 'Only active records can be revoked.')
        run(
          'UPDATE documents SET revokedAt=?,reason=? WHERE digest=? AND issuer=?',
          at,
          reason.trim(),
          digest,
          issuer,
        )
        return find(digest)
      })
    },
    page(issuer, offset, limit, digest = '') {
      const clause = ' FROM documents WHERE issuer=?' + (digest ? ' AND digest=?' : '')
      const params = digest ? [issuer, digest] : [issuer]
      const rows = db
        .prepare('SELECT ' + fields + clause + ' ORDER BY id DESC LIMIT ? OFFSET ?')
        .all(...params, limit, offset)
      return { rows, total: get('SELECT COUNT(*) AS n' + clause, ...params).n }
    },
    events(issuer, after, limit) {
      return db
        .prepare(
          `SELECT e.id,e.action,e.at,e.digest,d.issuer,d.docType,d.expiresAt,d.cid,
          CASE WHEN e.action='revoked' THEN d.reason ELSE '' END AS reason
        FROM events e JOIN documents d ON d.digest=e.digest
        WHERE d.issuer=? AND e.id>? ORDER BY e.id LIMIT ?`,
        )
        .all(issuer, after, limit)
    },
  }
}
