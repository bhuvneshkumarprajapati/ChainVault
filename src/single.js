import { inspect } from './inspect.js'
import { screen } from './screen.js'
import { wordRevisions } from './word.js'

// One file in, no registry, comparison, demo key or certificate input.
// All conclusions describe internal evidence, never the identity of an issuer.
export function assess({ format, evidence, ai, tracked }) {
  const outcome = (label, tone, explanation) => ({ label, tone, explanation, verified: false })
  const uncertain = (msg) => outcome('Inconclusive', 'neutral', msg)
  const changed = (label, msg) => outcome(label, 'warning', msg)
  const pages = ai?.pages || []
  const changedPage = pages.find((p) => p.changed)
  if (evidence?.integrity === 'mismatch')
    return changed(
      'Signed content mismatch',
      'The bytes do not match the digest in the PDF signature. Editing, damage or a malformed signature can cause this.',
    )
  if (format.warning) return uncertain(format.note)
  if (format.kind === 'DOCX') {
    if (tracked)
      return changed(
        'Tracked edits found',
        'The Word document contains recorded insertions, deletions or moves. These may be legitimate revisions.',
      )
    return uncertain(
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
      'match',
      'The embedded signature matches the covered bytes. Earlier edits, the signer’s identity and the truth of the contents cannot be established here.',
    )
  if (evidence) return uncertain(evidence.message)
  if (!ai)
    return uncertain(
      'This file type does not supply a supported edit history. Try PDF, JPG, PNG or DOCX.',
    )
  const patch = pages.find((p) => p.status === 'flag' && p.band)
  if (patch)
    return changed(
      'Likely edited',
      'On page ' +
        patch.page +
        ', the paper around printed text has a different texture and two abrupt boundaries. A printed label or scanning artifact can also cause this.',
    )
  const clue = pages.find((p) => p.status === 'flag' || p.layer)
  if (clue)
    return uncertain(
      'Page ' +
        clue.page +
        (clue.layer
          ? ' contains overlapping text. OCR can cause this on an unchanged scan.'
          : ' has uneven texture. This alone is too weak to call it an edit.'),
    )
  if (ai.status === 'Unavailable') return uncertain(ai.message)
  if (ai.revision?.incomplete || pages.some((p) => p.status === 'unavailable'))
    return uncertain('Some pages or earlier revisions could not be inspected.')
  if (!pages.length || pages.some((p) => p.status !== 'clear' && !p.textLayout))
    return uncertain(
      'Too little print, texture or readable text to assess the file. A clearer scan may help.',
    )
  if (pages.length < ai.total)
    return uncertain(
      'No edits detected in the first ' +
        pages.length +
        ' pages. The remaining ' +
        (ai.total - pages.length) +
        ' pages were not screened.',
    )
  const detail = pages.every((p) => p.status === 'clear')
    ? 'The checked print areas look consistent.'
    : 'No suspicious overlap or retained visual changes were detected in the checked PDF pages.'
  return outcome(
    'No edits detected',
    'match',
    detail + ' A clean export, rescan or newly fabricated document can also look consistent.',
  )
}

export async function inspectSingle(file) {
  const report = await inspect(file)
  const { format } = report
  if (!format.warning && format.kind === 'DOCX') report.tracked = await wordRevisions(file.bytes)
  if (!format.warning && ['PDF', 'PNG', 'JPEG'].includes(format.kind)) {
    const { editableFields, ...ai } = await screen(file, format)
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
