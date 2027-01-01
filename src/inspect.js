import { normalize, sha256 } from './model.js'
import { signatureCheck } from './signature.js'

const text = (bytes) => new TextDecoder('latin1').decode(bytes)
export function officePackage(bytes, part) {
  // Inspect the ZIP central directory without unpacking or executing anything.
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u32 = (i) => view.getUint32(i, true),
    u16 = (i) => view.getUint16(i, true)
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (u32(i) !== 0x06054b50 || i + 22 + u16(i + 20) !== bytes.length) continue
    let pos = u32(i + 16),
      types = false,
      doc = false
    if (pos + u32(i + 12) !== i || u16(i + 10) > 16384) return false
    for (let n = u16(i + 10); n > 0; n--) {
      if (pos + 46 > i || u32(pos) !== 0x02014b50) return false
      const size = u16(pos + 28)
      const name = text(bytes.subarray(pos + 46, pos + 46 + Math.min(size, 128)))
      if (name === '[Content_Types].xml') types = true
      if (name === part) {
        if (doc) return false
        doc = {
          at: u32(pos + 42),
          flags: u16(pos + 8),
          method: u16(pos + 10),
          length: u32(pos + 20),
          raw: u32(pos + 24),
        }
      }
      pos += 46 + size + u16(pos + 30) + u16(pos + 32)
    }
    return pos === i && types && doc
  }
  return false
}
function structure(file) {
  const b = file.bytes
  const ext = file.name.includes('.') ? file.name.toLowerCase().split('.').at(-1) : ''
  const head = text(b.subarray(0, 1024))
  const end = text(b.subarray(-2048))
  const pdf = /%PDF-\d\.\d/.test(head)
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => b[i] === v)
  const jpeg = b[0] === 255 && b[1] === 216 && b[2] === 255
  const part = new Map([
    ['docx', 'word/document.xml'],
    ['xlsx', 'xl/workbook.xml'],
    ['pptx', 'ppt/presentation.xml'],
  ]).get(ext)
  const pdfExt = ext === 'pdf',
    jpgExt = ['jpg', 'jpeg', 'jfif'].includes(ext)
  let kind = 'Other format',
    note = 'Only the raw bytes are compared for this format.',
    warning = false
  if (pdfExt || pdf) {
    kind = 'PDF'
    const missing =
      !pdf || !/%%EOF[\s\0]*$/.test(end) || !/startxref\s+\d+\s+%%EOF[\s\0]*$/.test(end)
    warning = missing || Boolean(ext && !pdfExt)
    note = missing
      ? 'PDF header or end marker missing. Check for an incomplete download or wrong extension.'
      : ext && !pdfExt
        ? 'PDF content has a different filename extension.'
        : 'PDF header and end markers found.'
  } else if (part) {
    kind = ext.toUpperCase()
    warning = !officePackage(b, part)
    note = warning
      ? 'Expected Office package entries were not found. The file may be encrypted, incomplete or mislabeled.'
      : 'Expected Office package entries found.'
  } else if (ext === 'png' || png) {
    kind = 'PNG'
    warning =
      Boolean(ext && ext !== 'png') ||
      !png ||
      head.slice(12, 16) !== 'IHDR' ||
      end.slice(-8, -4) !== 'IEND'
    note = warning
      ? 'PNG extension or image markers do not match.'
      : 'PNG header and end markers found.'
  } else if (jpgExt || jpeg) {
    kind = 'JPEG'
    warning = Boolean(ext && !jpgExt) || !jpeg || b.at(-2) !== 255 || b.at(-1) !== 217
    note = warning
      ? 'JPEG extension or image markers do not match.'
      : 'JPEG header and end markers found.'
  }
  let editable = Boolean(part && !warning && kind === ext.toUpperCase())
  if (kind === 'Other format' && ['txt', 'csv', 'md'].includes(ext) && !head.includes('\0')) {
    editable = true
    kind = ext.toUpperCase()
    note = 'Text document format.'
  }
  return { kind, note, warning, pdf, editable }
}
export async function inspect(file, { original, expected, signature, certificate } = {}) {
  const format = structure(file)
  const comparisons = []
  if (original) {
    if (!original.size || original.size > 25_000_000)
      throw Error('Choose a nonempty original up to 25 MB.')
    comparisons.push({
      label: 'Original file',
      match: file.digest === (await sha256(await original.arrayBuffer())),
    })
  }
  if (expected)
    comparisons.push({ label: 'Expected SHA-256', match: file.digest === normalize(expected) })
  const evidence = await signatureCheck(file.bytes, format.pdf, signature, certificate)
  const mismatch = comparisons.some((c) => !c.match)
  let state = 'Inconclusive',
    tone = 'neutral'
  let reason =
    'Ask the issuer for an original file, a SHA-256 fingerprint or an official verification link. Appearance alone cannot confirm authenticity.'
  if (mismatch) {
    state = 'Mismatch'
    tone = 'warning'
    reason =
      'The bytes differ from a supplied reference. Even a new scan or re-export can change the file. Confirm with the issuer.'
  } else if (evidence?.state === 'warning' || format.warning) {
    state = 'Review needed'
    tone = 'warning'
    reason =
      'A check needs attention. Ask the issuer to confirm the exact file before relying on it.'
  } else if (comparisons.length) {
    state = 'Exact match'
    tone = 'match'
    reason =
      'This file matches the supplied reference. Rely on this only if the reference came directly from a trusted issuer.'
  } else if (evidence?.state === 'pinned') {
    state = 'Signer matched'
    tone = 'match'
    reason =
      'The signature matches the file and the public certificate you supplied. Confirm its source with the issuer.'
  } else if (evidence?.state === 'intact') {
    state = 'Signature intact'
    reason =
      'The signed content is intact. Compare the signer certificate with a trusted copy from the issuer.'
  }
  return { state, tone, reason, format, evidence, comparisons }
}
