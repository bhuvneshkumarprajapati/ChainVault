import { qrSummary } from './qr.js'
import { inspect } from './inspect.js'
import { screen } from './screen.js'
import { verdict } from './verdict.js'
import { wordRevisions } from './word.js'

export function pageCoverage(ai) {
  const inspected = ai.pages.filter((p) => ['clear', 'flag', 'limited'].includes(p.status)).length
  return {
    inspected,
    complete:
      !ai.interrupted && !!ai.total && inspected === ai.total && ai.pages.length === ai.total,
  }
}

// One file in, no registry, comparison, demo key or certificate input.
// File integrity and the certificate path do not establish institutional authority.
export function assess({ format, evidence, ai, tracked }) {
  const outcome = (label, tone, explanation) => ({ label, tone, explanation, verified: false })
  const noChanges = (msg) => outcome('No clear signs of editing', 'neutral', msg)
  const incomplete = (msg) => outcome('Check incomplete', 'neutral', msg)
  const changed = (label, msg) => outcome(label, 'warning', msg)
  const pages = ai?.pages || []
  const qr = qrSummary(pages, evidence)
  const changedPage = pages.find((p) => p.changed)
  if (evidence?.integrity === 'mismatch')
    return changed(
      'Signed content mismatch',
      'The bytes do not match the digest in the PDF signature. Editing, damage or a malformed signature can cause this.',
    )
  if (format.warning) return incomplete(format.note)
  if (format.kind === 'DOCX') {
    if (tracked)
      return changed(
        'Tracked edits found',
        'The Word document contains recorded insertions, deletions or moves. These may be legitimate revisions.',
      )
    return tracked === false
      ? outcome(
          'No tracked edits found',
          'neutral',
          'Word has no retained edits in the document body. Previously accepted or untracked edits may be invisible.',
        )
      : incomplete('The Word revision history could not be read.')
  }
  if (qr.conflict && (!evidence || evidence.integrity === 'intact')) {
    return changed(
      'QR details differ',
      'On page ' +
        qr.conflict.page +
        ', the ' +
        qr.conflict.differences.join(' and ') +
        (qr.conflict.differences.length === 1 ? ' differs' : ' differ') +
        ' between the QR code and the PDF. Check the issuer’s record before relying on this document.',
    )
  }
  if (evidence?.integrity === 'intact') {
    const earlier =
      changedPage || ai?.revision?.changedCount
        ? ' An earlier save differs from the signed revision.'
        : ''
    if (evidence.chain && evidence.current && evidence.state === 'intact') {
      return outcome(
        'Digital signature verified',
        'signature',
        (qr.inSignedPdf
          ? 'The signed PDF, including its QR code, is unchanged. '
          : 'This PDF is unchanged since signing. ') +
          'The signer’s certificate chains to ' +
          evidence.chain.root +
          '. Check that the signer below is your issuer. Revocation was not checked.' +
          earlier,
      )
    }
    return outcome(
      'Unchanged since signing',
      'neutral',
      'The embedded signature matches this PDF. ' +
        (evidence.current === false
          ? 'The signer certificate is outside its validity period today.'
          : 'The signer could not be linked to a supported authority.') +
        earlier,
    )
  }
  if (changedPage || ai?.revision?.changedCount) {
    const reason = ai.revision?.changedCount
      ? 'The page count changed'
      : 'Page ' + changedPage.page + ' looks different'
    return changed(
      'Changes detected',
      reason +
        ' since an earlier save inside this PDF. A signature, annotation or form entry can also change a page.',
    )
  }
  if (evidence?.integrity === 'appended')
    return changed(
      'Later data detected',
      'The PDF contains more bytes after a signature range. A later save can be legitimate. The signature does not cover the entire file.',
    )
  if (evidence) return incomplete(evidence.message)
  if (!ai) return incomplete('Try a PDF, JPG, PNG or DOCX to check for signs of changes.')
  if (ai.status === 'Unavailable') return incomplete(ai.message)
  if (!pageCoverage(ai).complete || ai.revision?.incomplete)
    return incomplete(
      'Some pages or an earlier save could not be checked. The full document remains unverified.',
    )

  // Keep the integrity check separate from provenance. Never infer an edit
  // from an OCR overlap, a texture score, metadata or editability alone.
  const overlay = pages.find((p) => p.overlay)
  if (overlay)
    return changed(
      'Text replacement detected',
      'Page ' +
        overlay.page +
        ' draws a light box over existing text, then prints different text in the same place. This can be a legitimate correction. Confirm the field with the issuer.',
    )
  const patch = pages.find(
    (p) => p.patch && p.band && p.status === 'flag' && !(p.patchIsQR ?? p.qr),
  )
  if (patch)
    return changed(
      'Possible text replacement',
      'On page ' +
        patch.page +
        ', a bright rectangle surrounds printed text on all four sides. A pasted edit or a printed label can look like this. Check the marked field with the issuer.',
    )
  const claim = pages.find((p) => p.signingText)
  if (claim)
    return outcome(
      'Printed signature only',
      'neutral',
      'Page ' +
        claim.page +
        ' mentions a digital signature, but the PDF has no supported signature to verify. Printing or exporting can remove it. Try the file downloaded directly from DigiLocker or your board.',
    )
  if (qr.match)
    return outcome(
      'QR details match',
      'neutral',
      'The ' +
        qr.match.matches.join(' and ') +
        (qr.match.matches.length === 1 ? ' matches' : ' match') +
        ' the text on page ' +
        qr.match.page +
        '. Matching values can be copied. DigiLocker has not confirmed the record.',
    )
  if (qr.count && format.kind === 'PDF')
    return outcome(
      'QR needs issuer verification',
      'neutral',
      'A QR code was read, but the PDF does not provide enough evidence to confirm its origin. Use the DigiLocker mobile scanner for a secure DigiLocker code.',
    )
  if (pages.every((p) => p.status === 'limited' && !p.textLayout))
    return outcome(
      'Not enough detail',
      'neutral',
      'There is too little usable text or paper detail to assess edits. Try the issued PDF or a clearer scan.',
    )
  return noChanges(
    'The checks found no clear evidence of a change. A fresh export, rescan or fabricated document can look the same. Confirm the certificate details with the issuer.',
  )
}

// Only called after the shared registry has checked the signature and digest.
// Preserve the local check when an optional lookup has nothing to add.
export function withRegistry(report, registryStatus, signedIssuer) {
  const localDecision = report.localDecision || report.decision
  const proof = verdict(report, { registryStatus, signedIssuer })
  const decision =
    report.qrCheck?.conflict ||
    registryStatus === 'Unregistered' ||
    registryStatus === 'Unavailable'
      ? localDecision
      : { ...proof, tone: proof.verified ? 'match' : 'warning' }
  const updated = {
    ...report,
    registryStatus,
    signedIssuer,
    localDecision,
    decision,
    state: decision.label,
    tone: decision.tone,
    reason: decision.explanation,
  }
  return report.digilocker ? withDigi(updated, report.digilocker.match) : updated
}

// Compare bytes independently of QR decoding, issuer status and signature checks.
export function withDigi(report, match) {
  const localDecision = report.localDecision || report.decision
  const conflict =
    report.qrCheck?.conflict ||
    report.evidence?.integrity === 'mismatch' ||
    ['Revoked', 'Expired'].includes(report.registryStatus)
  const decision = !match
    ? {
        verified: false,
        tone: 'warning',
        label: 'PDF differs from DigiLocker copy',
        explanation:
          'This PDF differs from the issued file you selected. Check the certificate and version. A fresh export, scan or edit can change the file.',
      }
    : conflict
      ? {
          verified: false,
          tone: 'warning',
          label: 'DigiLocker match needs review',
          explanation:
            'The files match, but another check raised a concern. Confirm the current certificate with the issuer.',
        }
      : {
          verified: true,
          tone: 'match',
          label: 'Matches DigiLocker issued PDF',
          explanation:
            'The entire PDF matches the issued copy retrieved from DigiLocker. Confirm current validity and revocation with the issuer.',
        }
  return {
    ...report,
    localDecision,
    digilocker: { match },
    decision,
    state: decision.label,
    tone: decision.tone,
    reason: decision.explanation,
  }
}

export async function inspectSingle(file, onProgress) {
  const report = await inspect(file)
  const { format } = report
  if (!format.warning && format.kind === 'DOCX') report.tracked = await wordRevisions(file.bytes)
  if (!format.warning && ['PDF', 'PNG', 'JPEG'].includes(format.kind)) {
    const { editableFields, ...ai } = await screen(file, format, true, onProgress)
    report.editableFields = !!editableFields
    report.ai = ai
    report.qrCheck = qrSummary(ai.pages, report.evidence)
  }
  const decision = assess(report)
  return {
    ...report,
    mode: 'single',
    state: decision.label,
    reason: decision.explanation,
    tone: decision.tone,
    decision,
  }
}
