import { officePackage } from './inspect.js'

// Read only the document body of an unencrypted Word file. Bound output even
// when a ZIP header misstates its size. Never insert document XML into the UI.
const limit = 2 * 1024 * 1024
async function body(bytes) {
  const part = 'word/document.xml'
  const entry = officePackage(bytes, part)
  if (
    !entry ||
    entry.flags & 1 ||
    entry.raw > limit ||
    entry.length > limit ||
    entry.at + 30 > bytes.length
  )
    return
  const view = new DataView(bytes.buffer, bytes.byteOffset + entry.at)
  if (view.getUint32(0, true) !== 0x04034b50 || view.getUint16(8, true) !== entry.method) return
  const nameEnd = entry.at + 30 + view.getUint16(26, true)
  const start = nameEnd + view.getUint16(28, true)
  if (
    start + entry.length > bytes.length ||
    new TextDecoder().decode(bytes.subarray(entry.at + 30, nameEnd)) !== part
  )
    return
  const data = bytes.subarray(start, start + entry.length)
  if (entry.method === 0 && data.length === entry.raw) return data
  if (entry.method !== 8) return
  const reader = new Blob([data])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .getReader()
  const out = new Uint8Array(entry.raw)
  let n = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      if (n + value.length > entry.raw) return
      out.set(value, n)
      n += value.length
    }
    if (n === entry.raw) return out
  } finally {
    await reader.cancel()
  }
}

export async function wordRevisions(bytes) {
  try {
    const raw = await body(bytes)
    if (!raw) return null
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(raw)
    if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml)) return null
    const doc = new DOMParser().parseFromString(xml, 'application/xml')
    const ns = doc.documentElement.namespaceURI
    if (
      doc.documentElement.localName !== 'document' ||
      ![
        'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
        'http://purl.oclc.org/ooxml/wordprocessingml/main',
      ].includes(ns)
    )
      return null
    return ['ins', 'del', 'moveFrom', 'moveTo'].some(
      (tag) => doc.getElementsByTagNameNS(ns, tag).length > 0,
    )
  } catch {
    return null
  }
}
