// Only independently sourced evidence can identify the uploaded bytes.
// Layout, editability and AI texture findings are never evidence of origin.
export function verdict(
  report,
  { registryStatus, signedIssuer, trusted = false, example = false } = {},
) {
  const { comparisons, evidence, format } = report
  const result = (verified, basis, explanation) => ({
    label: verified ? 'Original document verified' : 'Not verified',
    verified,
    basis,
    explanation,
  })
  if (comparisons.some((c) => !c.match)) {
    return result(
      false,
      'different',
      example
        ? 'Example only. The score changed from 63 to 96. This copy differs from the original.'
        : 'This file differs from the supplied original or fingerprint. Editing, rescanning or exporting a file can change its bytes.',
    )
  }
  if (registryStatus === 'Revoked' || registryStatus === 'Expired')
    return result(
      false,
      'inactive',
      registryStatus === 'Revoked'
        ? 'The issuer revoked this record. Ask for a replacement.'
        : 'The registry record has expired. Ask for a current copy.',
    )
  if (registryStatus === 'Unavailable')
    return result(
      false,
      'unavailable',
      'The requested registry check could not be completed. Retry before relying on this result.',
    )
  if (evidence?.state === 'warning' || format.warning)
    return result(false, 'warning', evidence?.state === 'warning' ? evidence.message : format.note)
  if (example && comparisons.length)
    return result(
      true,
      'example',
      'Example only. The file matches the built-in original byte for byte.',
    )
  if (registryStatus === 'Active' && signedIssuer)
    return result(
      true,
      'registry',
      'This exact file matches the active, signed ChainVault record for ' +
        signedIssuer +
        '. Confirm that you trust this issuer.',
    )
  if (trusted && evidence?.state === 'pinned')
    return result(
      true,
      'signer',
      'The signature covers this file and matches the issuer certificate you trusted. Certificate chain and revocation were not checked.',
    )
  if (trusted && comparisons.length)
    return result(
      true,
      'reference',
      'This file matches the original or SHA-256 fingerprint you confirmed came from the issuer. This verifies the file against that reference.',
    )
  if (comparisons.length || evidence?.state === 'pinned')
    return result(
      false,
      'source',
      'The comparison matches. Confirm the reference came directly from the issuer, then verify again. Comparing a copy with itself cannot establish its origin.',
    )
  if (evidence?.state === 'intact')
    return result(
      false,
      'signer-unknown',
      'The signature is intact. Supply a trusted public certificate from the issuer to confirm the signer.',
    )
  if (registryStatus === 'Active')
    return result(
      false,
      'untrusted-record',
      'An active demo or wallet record alone cannot identify a trusted issuer. Compare a reference from the issuer.',
    )
  return result(
    false,
    'missing',
    'No trusted match was found. This does not mean the document is fake. Check the issuer’s official portal or compare an official copy.',
  )
}

export function editability(report) {
  const { format } = report
  if (format.warning) return null
  if (format.editable)
    return (
      'Editable format · ' +
      format.kind +
      '. The format supports editing. This does not show whether anyone changed the file.'
    )
  if (report.editableFields)
    return 'Editable PDF form · Fillable fields detected. This does not show whether anyone changed the file.'
  return null
}
