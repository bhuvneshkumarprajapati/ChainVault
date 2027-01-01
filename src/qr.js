// A readable DigiLocker URI is an identifier, never proof of issuance.
// Match explicitly labelled identifiers on the same page. Values stay in
// this function. No QR controls a network request, link or trust anchor.
const hosts = new Set([
  'digilocker.gov.in',
  'www.digilocker.gov.in',
  'verify.digilocker.gov.in',
  'nad.digilocker.gov.in',
  'digitallocker.gov.in',
  'www.digitallocker.gov.in',
])
const fieldNames = {
  certificate: 'certificate number',
  roll: 'roll number',
  uri: 'document URI',
}
const validURI = /^[a-z0-9.]{2,90}-[a-z]{2,12}-[a-z0-9]{4,64}$/i
const validID = /^(?=[a-z0-9./_-]*\d)[a-z0-9][a-z0-9./_-]{2,62}[a-z0-9]$/i
function collect(fields, kind, value) {
  if (typeof value !== 'string') return
  const v = value.trim().toUpperCase()
  if (!(kind === 'uri' ? validURI : validID).test(v)) return
  if (!fields[kind]) fields[kind] = new Set()
  fields[kind].add(v)
}
function labelled(s) {
  const fields = {}
  s = s.replace(/\s+/g, ' ')
  const re =
    /\b(certificate|cert|roll|document\s*uri|doc\s*uri|uri)\b\s*(?:no\.?|num(?:ber)?|id|#)?\s*[:=#-]?\s*([a-z0-9][a-z0-9._/-]{2,114}[a-z0-9])(?![a-z0-9_/-])/gi
  for (const m of s.matchAll(re)) {
    const tag = m[1].toLowerCase()
    collect(fields, tag.startsWith('cert') ? 'certificate' : tag === 'roll' ? 'roll' : 'uri', m[2])
  }
  return fields
}
function field(fields, key, value) {
  const tag = key.toLowerCase().replace(/[ _-]/g, '')
  if (['certificateno', 'certno', 'certificatenumber', 'certnumber', 'certificateid'].includes(tag))
    collect(fields, 'certificate', value)
  if (['rollno', 'rollnumber'].includes(tag)) collect(fields, 'roll', value)
  if (['docuri', 'documenturi', 'uri'].includes(tag)) collect(fields, 'uri', value)
}
export function compareQR(data, printed = '') {
  const payload = data.trim()
  let kind = 'opaque',
    fields = {}
  if (payload.length <= 4096 && !/[\u0000-\u0008\u000e-\u001f\ufffd]/.test(payload)) {
    if (/^https?:/i.test(payload)) {
      kind = 'other-link'
      try {
        const u = new URL(payload)
        if (
          u.protocol === 'https:' &&
          hosts.has(u.hostname) &&
          !u.port &&
          !u.username &&
          !u.password
        ) {
          kind = 'locker-link'
          for (const [key, value] of u.searchParams) field(fields, key, value)
          for (const part of u.pathname.split('/')) collect(fields, 'uri', part)
        }
      } catch {
        /* Ignore malformed links. */
      }
    } else if (validURI.test(payload)) {
      collect(fields, 'uri', payload)
      kind = 'uri'
    } else if (payload.startsWith('{')) {
      try {
        const obj = JSON.parse(payload)
        for (const [key, value] of Object.entries(obj)) field(fields, key, value)
        if (Object.keys(fields).length) kind = 'fields'
      } catch {
        /* No usable labelled values. */
      }
    } else if (/^<([?]xml\b|Certificate\b)/i.test(payload)) {
      // Read a simple certificate number only. Do not parse or execute XML.
      const tags = payload.match(/<Certificate\s[^>]{1,768}>/gi)
      if (tags?.length === 1) {
        collect(fields, 'certificate', /\snumber=["']([^"'\s]+)["']/i.exec(tags[0])?.[1])
        if (fields.certificate) kind = 'fields'
      }
    } else {
      fields = labelled(payload)
      if (Object.keys(fields).length) kind = 'fields'
    }
  }
  const page = labelled(printed),
    matches = [],
    differences = []
  for (const key of Object.keys(fieldNames)) {
    const values = fields[key],
      onPage = page[key]
    if (values?.size !== 1 || onPage?.size !== 1) continue
    const value = values.values().next().value
    ;(onPage.has(value) ? matches : differences).push(fieldNames[key])
  }
  return { kind, matches, differences }
}

export function qrSummary(pages, evidence) {
  const codes = pages.flatMap((p) => (p.codes || []).map((c) => ({ ...c, page: p.page })))
  const conflict = codes.find((c) => c.differences.length)
  const match = codes.find((c) => c.matches.length)
  const bound =
    evidence?.integrity === 'intact' &&
    evidence.current &&
    evidence.state === 'intact' &&
    !!evidence.chain
  return {
    count: codes.length,
    conflict,
    match,
    inSignedPdf: !!(codes.length && bound),
    officialCheck: false,
  }
}
