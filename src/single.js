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
// All conclusions describe internal evidence, never the identity of an issuer.
export function assess({ format, evidence, ai, tracked }) {
  const outcome = (label, tone, explanation) => ({ label, tone, explanation, verified: false })
  const uncertain = (msg) => outcome('Authenticity unconfirmed', 'neutral', msg)
  const incomplete = (msg) => outcome('Check incomplete', 'neutral', msg)
  const changed = (label, msg) => outcome(label, 'warning', msg)
  const pages = ai?.pages || []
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
    return (tracked === false ? uncertain : incomplete)(
      tracked === false
        ? 'No tracked edits remain in the Word body. Changes can be accepted or made without tracking.'
        : 'The Word revision history could not be read.',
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
  if (evidence?.integrity === 'intact')
    return outcome(
      'Unchanged since signing',
      'neutral',
      'The embedded signature matches the covered bytes. Earlier edits, the signer’s identity and the truth of the contents cannot be established here.',
    )
  if (evidence) return incomplete(evidence.message)
  if (!ai) return incomplete('Try a PDF, JPG, PNG or DOCX to check for signs of changes.')
  if (ai.status === 'Unavailable') return incomplete(ai.message)
  if (!pageCoverage(ai).complete || ai.revision?.incomplete)
    return incomplete(
      'Some pages or an earlier save could not be checked. The full document remains unverified.',
    )

  // A seal, shading, OCR or compression may generate many correlated visual
  // signals. Even repeated observations are not proof of a change or origin.
  return uncertain(
    'No confirmed edits found. A scan or unsigned file can still be genuine or fabricated. Match the certificate number, name and date on the issuer’s official website.',
  )
}

// Only called after the shared registry has checked the signature and digest.
// Preserve the local check when an optional lookup has nothing to add.
export function withRegistry(report, registryStatus, signedIssuer) {
  const localDecision = report.localDecision || report.decision
  const proof = verdict(report, { registryStatus, signedIssuer })
  const decision =
    registryStatus === 'Unregistered' || registryStatus === 'Unavailable'
      ? localDecision
      : { ...proof, tone: proof.verified ? 'match' : 'warning' }
  return {
    ...report,
    registryStatus,
    signedIssuer,
    localDecision,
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
