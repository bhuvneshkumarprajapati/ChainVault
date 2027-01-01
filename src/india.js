import { Certificate, CertificateChainValidationEngine } from 'pkijs'
import trust from './india-ca.json' with { type: 'json' }

// The only trust anchors come from the bundled RCAI snapshot. A document
// cannot nominate a new root or trigger network requests through AIA URLs.
let anchors, authorities
function decode({ der }) {
  return Certificate.fromBER(Uint8Array.from(atob(der), (c) => c.charCodeAt(0)))
}
const extension = (cert, oid) => cert.extensions?.find((e) => e.extnID === oid)?.parsedValue
const ca = (cert) => extension(cert, '2.5.29.19')?.cA === true
function displayName(cert, oid) {
  const item = cert.subject.typesAndValues.find((v) => v.type === oid)
  const raw = item?.value?.valueBlock?.value
  return typeof raw === 'string'
    ? raw
        .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
        .trim()
        .slice(0, 145)
    : ''
}

// Called only for a cryptographically verified signature. Do not use claimed
// signing dates, untrusted root names, or a PDF logo to decide trust.
export async function indiaSigner(leaf, embedded) {
  try {
    if (ca(leaf) || leaf.issuer.isEqual(leaf.subject) || embedded.length > 16) return null
    const usage = extension(leaf, '2.5.29.15')?.valueBlock.valueHexView[0]
    if (!((usage || 0) & 0xc0) || usage & 0x04) return null
    const eku = extension(leaf, '2.5.29.37')?.keyPurposes
    if (
      eku &&
      !eku.some((oid) =>
        [
          '1.3.6.1.5.5.7.3.36',
          '1.2.840.113583.1.1.5',
          '1.3.6.1.4.1.311.10.3.12',
          '2.5.29.37.0',
        ].includes(oid),
      )
    )
      return null
    anchors ||= trust.roots.map(decode)
    authorities ||= trust.intermediates.map(decode)
    const extra = embedded.filter(
      (cert) => cert instanceof Certificate && ca(cert) && !cert.issuer.isEqual(cert.subject),
    )
    const engine = new CertificateChainValidationEngine({
      trustedCerts: anchors,
      certs: [...authorities, ...extra, leaf],
    })
    const result = await engine.verify()
    const path = result.certificatePath
    if (
      !result.result ||
      !path ||
      path.length < 3 ||
      path[0] !== leaf ||
      !anchors.includes(path.at(-1))
    )
      return null
    for (let i = 0; i < path.length - 1; i++) {
      if (!path[i].issuer.isEqual(path[i + 1].subject)) return null
    }
    const name = displayName(leaf, '2.5.4.3')
    const organization = displayName(leaf, '2.5.4.10')
    if (!name && !organization) return null
    return {
      root: displayName(path.at(-1), '2.5.4.3'),
      name,
      organization,
      revocationChecked: false,
    }
  } catch {
    return null
  }
}
