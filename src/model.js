export const now = () => Math.floor(Date.now() / 1000)
export const status = (record, at = now()) =>
  !record
    ? 'Unregistered'
    : record.revokedAt
      ? 'Revoked'
      : record.expiresAt && at >= record.expiresAt
        ? 'Expired'
        : 'Active'

export function normalize(value) {
  const hash = value.trim().toLowerCase().replace(/^0x/, '')
  if (!/^[a-f0-9]{64}$/.test(hash))
    throw Error('Enter a SHA-256 fingerprint of 64 hexadecimal digits.')
  return '0x' + hash
}

export function validateIssue({ digest, docType, expiresAt, cid }, at = now()) {
  if (normalize(digest) !== digest || /^0x0+$/.test(digest)) throw Error('Invalid fingerprint.')
  if (!docType.trim() || new TextEncoder().encode(docType).length > 64)
    throw Error('Invalid document type.')
  if (expiresAt && expiresAt <= at) throw Error('Choose an expiry date in the future.')
  if (cid && !/^(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{20,95})$/.test(cid))
    throw Error('Enter a CID beginning with Qm or b, or leave it blank.')
}

export function checkReason(reason) {
  if (!reason.trim() || new TextEncoder().encode(reason).length > 160)
    throw Error('Enter a revocation reason of 1–160 bytes.')
}

export async function sha256(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return '0x' + Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}
export const issuable = (name) => /\.(pdf|png|docx)$/i.test(name)
export async function fingerprint(file, anyDocument = false) {
  if (!file.size || file.size > 25_000_000) throw Error('Select a nonempty file up to 25 MB.')
  if (!anyDocument && !issuable(file.name)) throw Error('Choose a PDF, DOCX or PNG file.')
  if (!globalThis.crypto?.subtle)
    throw Error('Open ChainVault over HTTPS or localhost to use Web Crypto.')
  const data = await file.arrayBuffer()
  const digest = await sha256(data)
  // Advisory hints only. Encrypted or compressed metadata can be invisible.
  const hints = []
  if (/\.pdf$/i.test(file.name)) {
    const text = new TextDecoder('latin1').decode(data)
    if (!text.slice(0, 1024).includes('%PDF-')) hints.push('PDF header not detected.')
    const producer = /\/Producer\s*\(([^)]{1,90})\)/.exec(text)?.[1]
    if (producer) hints.push('PDF producer: ' + producer)
    const created = /\/CreationDate\s*\(D:(\d{14})/.exec(text)?.[1]
    const modified = /\/ModDate\s*\(D:(\d{14})/.exec(text)?.[1]
    if (created && modified && created !== modified)
      hints.push('Creation and modification timestamps differ.')
  }
  const info = { digest, hints, name: file.name, size: file.size }
  // Avoid copying file bytes into serialized records, reports or network requests.
  Object.defineProperty(info, 'bytes', { value: new Uint8Array(data) })
  return info
}
