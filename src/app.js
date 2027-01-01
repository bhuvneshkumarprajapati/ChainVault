import { digiPanel } from './digilocker.js'
import { sharedRegistry } from './shared.js'
import './icons.js'
import { browserRegistry, walletRegistry, networks } from './registry.js'
import { screen, attachScreen } from './screen.js'
import demoScan from '../.artifacts/changed.pdf'
import demoOriginal from '../test/fixtures/signed.pdf'
import { inspectSingle, pageCoverage, withRegistry, withDigi } from './single.js'
import { verdict, editability } from './verdict.js'
import { inspect } from './inspect.js'
import { status, normalize, fingerprint, issuable } from './model.js'
import { download, linkFor } from './receipt.js'

const $ = (id) => document.getElementById(id)
const show = (id, visible) => {
  $(id).hidden = !visible
}
const text = (id, value) => {
  $(id).textContent = value
}
const date = (seconds) => (seconds ? new Date(seconds * 1000).toLocaleString() : 'No expiry')
const short = (value) => value.slice(0, 10) + '…' + value.slice(-6)
function element(tag, value, cls) {
  const el = document.createElement(tag)
  if (value !== undefined) el.textContent = value
  if (cls) el.className = cls
  return el
}
function notice(message = '') {
  text('notice', message)
  show('notice', message)
}
function explain(error) {
  if (error.code === 'ACTION_REJECTED' || error.code === 4001) return 'Wallet request declined.'
  if (error.code === 'CALL_EXCEPTION')
    return 'The registry rejected this action. Refresh the record and check the issuing wallet.'
  return (error.shortMessage || error.message || 'Unable to complete the action.').slice(0, 260)
}
const server = document.documentElement.dataset.registry === 'server' ? sharedRegistry() : null
let registry = server || browserRegistry()
show('shared', server)
let locked = false,
  single = false
let route,
  fileInfo,
  current,
  displayedHash,
  requestedChain,
  requestedAddress,
  busy = false
let offset = 0,
  filter = ''
const pageSize = 8
const views = {
  verify: [
    'Verify a document',
    'Upload a file to check it against an issuer record, signature or trusted original.',
  ],
  issue: ['Issue a record', 'Register a document fingerprint and download a QR receipt.'],
  audit: [
    'Audit log',
    'Review issued documents and open a record to check its status or revoke it.',
  ],
}
function showChain() {
  const chain = registry.shared && registry.chain
  show('chainBar', chain && (route !== 'verify' || $('includeRegistry').checked))
  if (chain) text('chainLabel', 'Chain ID ' + chain.chainId + ' · ' + short(chain.contract))
}
function scope() {
  showChain()
  const local = route === 'verify' && !$('includeRegistry').checked
  show('network', !local)
  text(
    'lookupLabel',
    registry.shared
      ? 'Also check the shared registry by hash'
      : registry.address
        ? 'Also check the wallet registry by hash'
        : 'Also check this browser’s demo records',
  )
  text('networkName', registry.label)
  show('account', server && (!single || registry.issuer))

  if (server) {
    text('signedIn', server.issuer || '')
    text('authButton', server.issuer ? 'Sign out' : 'Sign in')
  }
  show('historyTools', registry.shared && registry.issuer)
  text(
    'scopeCopy',
    registry.address
      ? registry.label + ' · ' + registry.address + ' · Check the address with your issuer.'
      : 'Browser demo · Records are stored in this browser only. No blockchain transactions.',
  )
  text(
    'current',
    registry.address
      ? registry.label + ' · ' + registry.address + ' · Issuer ' + registry.issuer
      : 'Using local browser storage.',
  )
  text(
    'issueHelp',
    'Expiry starts at midnight UTC on the selected date. ' +
      (registry.address
        ? 'Only the wallet that deployed this registry can issue.'
        : 'Anyone using this browser profile can change local demo records.'),
  )
  if (registry.shared) {
    text(
      'scopeCopy',
      'Shared registry · ' + location.host + ' · Only the fingerprint is sent for verification.',
    )
    text('current', 'Shared registry · ' + location.host)
    text(
      'issueHelp',
      'The record, including your issuer name and optional CID, can be read by anyone with this fingerprint. Expiry begins at midnight UTC.',
    )
  }
  if (local)
    text('scopeCopy', 'Device only · No file, fingerprint or reference is sent to a registry.')
  if (single)
    text(
      'scopeCopy',
      'A file can be edited legitimately. Match the name, certificate number and date on the issuer’s official website.',
    )
  show('consent', !!registry.address)
  $('agree').checked = false
  $('agree').required = !!registry.address && route === 'issue'
}

let savedChecks = null,
  closeDigi
function clearReport() {
  closeDigi?.()
  closeDigi = undefined
  $('resultHead').append($('badge'))
  show('badge', true)
  show('data', true)
  show('copy', true)
  show('localReport', false)
  show('saveReport', false)
  $('localReport').replaceChildren()
  savedChecks = null
}
function resetPanel() {
  clearReport()
  current = displayedHash = null
  const issuing = route === 'issue'
  text('resultTitle', issuing ? 'Record preview' : 'Verification result')
  text('badge', 'Waiting')
  $('badge').dataset.status = ''
  text('emptyTitle', issuing ? 'Ready to issue' : 'Ready to verify')
  text(
    'emptyCopy',
    issuing
      ? 'Choose a document to preview its fingerprint before registration.'
      : $('includeRegistry').checked
        ? 'Choose a file to check for an active issuer record. A fingerprint alone only looks up a record.'
        : 'Choose a file and compare an official copy, issuer fingerprint or verified signer. Without trusted proof, the result is Not verified.',
  )
  if (single) {
    text('resultTitle', 'Document result')
    text('emptyTitle', 'Ready to check')
    text('emptyCopy', 'Choose a file to check digital signatures, QR details and signs of editing.')
  }
  show('details', false)
  show('empty', true)
}

function field(label, value) {
  const div = element('div', undefined, 'field')
  div.append(element('span', label), element('span', value))
  $('data').append(div)
}

function renderResult(hash, state, description, record, tx, report = null) {
  clearReport()
  displayedHash = hash
  current = record
  show('empty', false)
  show('details', true)
  text('badge', state)
  $('badge').dataset.status = state
  const data = $('data')
  data.replaceChildren(element('p', description), element('code', hash))
  if (report) {
    text('resultTitle', single ? 'Document result' : 'Verification result')
    const registryStatus =
      report.registryStatus ||
      (['Active', 'Revoked', 'Expired', 'Unregistered'].includes(state) ? state : null)
    // Shared find() verifies the chain signature and digest before returning.
    const signedIssuer =
      registry.shared && record?.proof?.issue && record.digest === hash ? record.issuer : null
    drawReport(report, hash, { registryStatus, signedIssuer })
  }
  if (record) {
    field('Type', record.docType)
    field('Issuer', record.issuer || registry.issuer)
    field('Issued', date(record.issuedAt))
    field('Expires', date(record.expiresAt))
    if (record.cid) field('CID', record.cid)
    if (record.revokedAt) {
      field('Revoked', date(record.revokedAt))
      field('Reason', record.reason)
    }
    field(registry.address ? 'Block time' : 'Checked', date(registry.time()))
    if (registry.explorer) {
      const link = element('a', tx ? 'View transaction ↗' : 'View contract ↗')
      link.href = registry.explorer + (tx ? '/tx/' + tx : '/address/' + registry.address)
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      data.append(link)
    }
    if (tx) field('Transaction', tx)
  }
  show('viewProof', record?.proof)
  if (record?.proof) {
    const last = record.proof.revoke || record.proof.issue
    text('proofLabel', 'Signature verified · Block #' + last.height)
  }
  if (fileInfo?.hints.length && !report)
    data.append(element('p', 'Metadata hints only · ' + fileInfo.hints.join(' ')))
  show('issueLink', state === 'Unregistered' && fileInfo && issuable(fileInfo.name))
  show('revoke', state === 'Active' && (!registry.shared || registry.issuer === record?.issuer))
  show('save', state === 'Active')
  show('share', record && (registry.shared || registry.address) && location.protocol !== 'file:')
  show('copy', !single)
  show('data', !single)
  if (matchMedia('(max-width:850px)').matches && state !== 'Preview')
    $('result').scrollIntoView({ block: 'start' })
}

async function lookup(hash, comparison = '', tx, track = false, report = null) {
  const record = await registry.find(hash, track)
  const state = status(record, registry.time())
  let message = {
    Active: 'Active record in this registry. Verify the issuer independently.',
    Revoked: 'The issuer revoked this record.',
    Expired: 'The record has reached its expiry date.',
    Unregistered:
      'No entry in this registry. There is no evidence here about who created the file.',
  }[state]
  if (!fileInfo) message = 'Hash lookup only. ' + message
  if (tx) message = 'Transaction confirmed. ' + message
  renderResult(hash, state, comparison + message, record, tx, report)
}

function fileDisplay() {
  text('fileLabel', fileInfo?.name || 'Drag and drop a file here')
  text(
    'size',
    fileInfo
      ? fileInfo.size.toLocaleString() + ' bytes · SHA-256 calculated'
      : route === 'issue'
        ? 'PDF, DOCX or PNG · Up to 25 MB'
        : single
          ? 'PDF, JPG, PNG or DOCX · Up to 25 MB'
          : 'Any file · Up to 25 MB',
  )
  text('browse', fileInfo ? 'Change file' : 'Browse files')
  text(
    'hashLabel',
    fileInfo || !$('includeRegistry').checked
      ? 'Expected SHA-256 fingerprint (optional)'
      : 'Or enter a SHA-256 fingerprint',
  )
  show('exampleBox', !fileInfo || fileInfo.example)
  refreshTrust()
  show('remove', fileInfo)
  resetPanel()
  if (fileInfo && !single)
    renderResult(
      fileInfo.digest,
      'Preview',
      'Calculated locally. ' +
        (route === 'issue'
          ? 'Review your details before issuing.'
          : 'Select Verify document to check the file.'),
      null,
    )
}

function refreshTrust(reset = false) {
  const hasReference =
    $('original').files.length || $('expected').value.trim() || $('certificate').files.length
  show('trustOption', fileInfo && hasReference)
  if (!hasReference || reset) $('trustReference').checked = false
}
function resetOriginal() {
  $('trustReference').checked = false
  $('original').value = ''
  text('originalName', 'Optional · Get it from the issuer')
  show('clearOriginal', false)
}
function resetSignature() {
  $('detached').value = ''
  if ($('certificate').files.length) $('trustReference').checked = false
  $('certificate').value = ''
  $('advancedProof').open = false
}
function clearFile() {
  resetOriginal()
  resetSignature()
  fileInfo = undefined
  $('file').value = ''
  fileDisplay()
}
function setRoute(next) {
  if (route !== next) {
    resetOriginal()
    resetSignature()
  }
  route = next
  const anchor =
    location.hash.split('/')[0] || '#' + (document.documentElement.dataset.start || 'home')
  single = route === 'verify' && !['#evidence', '#compare', '#proof', '#sepolia'].includes(anchor)
  if (single) {
    resetOriginal()
    resetSignature()
    $('expected').value = ''
    $('includeRegistry').checked = false
  }
  const home =
    route === 'verify' &&
    ['#home', '#architecture', '#protocol-architecture', '#privacy', '#contact'].includes(anchor)
  show('home', home)
  show('overview', false)
  text(
    'modeLabel',
    { verify: 'Quick verify', issue: 'Issuer portal', audit: 'Issuer dashboard' }[route],
  )
  notice()
  text('title', single ? 'Check a document' : views[route][0])
  text(
    'subtitle',
    single
      ? 'Choose one file. No registration, original copy or second upload needed.'
      : views[route][1],
  )
  show('checkModes', route === 'verify')
  $('singleMode').setAttribute('aria-current', single ? 'page' : 'false')
  $('issuerMode').setAttribute('aria-current', single ? 'false' : 'page')
  $('workspace').classList.toggle('singleCheck', single)
  show('singleFields', single)
  show('submit', !single)
  show('sample', !single)
  $('file').accept = single ? '.pdf,.png,.jpg,.jpeg,.jfif,.docx' : ''
  document.title = home
    ? 'ChainVault | Blockchain document verification'
    : views[route][0] + ' | ChainVault'
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash === (home ? anchor : '#' + route)) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  }
  locked = !!(registry.shared && !registry.issuer && route !== 'verify')
  show('access', locked)
  show('workspace', !locked && route !== 'audit')
  show('audit', !locked && route === 'audit')
  if (locked) $('records').replaceChildren()
  show('issueFields', route === 'issue')
  show('verifyFields', route === 'verify' && !single)
  $('submit').innerHTML = route === 'issue' ? 'Issue record' : 'Verify document'
  scope()
  fileDisplay()
  window.scrollTo(0, 0)
}

async function list() {
  $('records').replaceChildren()
  if (locked) return
  if (registry.shared) await dashboard()
  const item = filter && !registry.shared ? await registry.find(filter) : null
  const { rows, total } = registry.shared
    ? await registry.page(offset, pageSize, filter)
    : filter
      ? { rows: item ? [item] : [], total: item ? 1 : 0 }
      : await registry.page(offset, pageSize)
  if (!rows.length)
    $('records').append(
      element(
        'p',
        filter
          ? 'No matching fingerprint.'
          : 'No records yet. Issue a document to start your audit log.',
      ),
    )
  for (const record of rows) {
    const btn = element('button', undefined, 'record')
    const state = status(record, registry.time())
    const pill = element('span', state, 'pill')
    pill.dataset.status = state
    btn.append(
      element('span', record.docType),
      element('code', short(record.digest)),
      element('time', date(record.issuedAt)),
      pill,
    )
    btn.onclick = () =>
      run(async () => {
        history.pushState(null, '', '#evidence')
        clearFile()
        setRoute('verify')
        $('expected').value = record.digest
        await lookup(record.digest)
      })
    $('records').append(btn)
  }
  text('count', total ? offset + 1 + '–' + (offset + rows.length) + ' of ' + total : '0 records')
  $('prev').disabled = offset === 0
  $('next').disabled = offset + rows.length >= total
}

// Serialize changes while awaiting file reads, wallet prompts or a block.
async function run(task) {
  if (busy) return
  busy = true
  const hash = location.hash
  const modal = document.querySelector('dialog[open]')
  const parts = [document.querySelector('main'), document.querySelector('header'), modal].filter(
    Boolean,
  )
  for (const part of parts) part.inert = true
  notice()
  if (modal) modal.querySelector('.error').textContent = 'Working…'
  const button = $('submit')
  const timer = setTimeout(() => {
    if (button.textContent !== 'Screening on device…') button.textContent = 'Working…'
  }, 180)
  try {
    await task()
  } catch (error) {
    if (error.sessionExpired) {
      modal?.close()
      setRoute(route)
    }
    if (modal?.open) modal.querySelector('.error').textContent = explain(error)
    else {
      notice(explain(error))
      $('notice').scrollIntoView({ block: 'nearest' })
    }
  } finally {
    clearTimeout(timer)
    if (button.textContent === 'Working…')
      button.innerHTML = route === 'issue' ? 'Issue record' : 'Verify document'
    for (const part of parts) part.inert = false
    busy = false
    // Opening a record from Audit has already rendered the issuer view.
    const activeHash = route === 'verify' && !single ? '#evidence' : '#' + route
    if (hash !== location.hash && location.hash !== activeHash) navigate()
  }
}

function drawScreen(area, ai) {
  const block = element('section', undefined, 'scanReport')
  block.id = 'scanReport'
  block.dataset.flag = ai.pages.some((p) => p.status === 'flag' || p.layer || p.overlay)
    ? 'yes'
    : 'no'
  block.append(
    element('div', 'AI edit screening', 'scanLabel'),
    element('h4', ai.status),
    element('p', ai.message),
  )
  if (ai.total) {
    block.append(
      element(
        'p',
        'Texture assessed on ' +
          ai.analyzed +
          ' of ' +
          ai.total +
          (ai.total === 1 ? ' page.' : ' pages.'),
        'scanCount',
      ),
    )
  }
  function locationName(spot) {
    const vertical = spot.y < 34 ? 'top' : spot.y > 66 ? 'bottom' : 'middle'
    const horizontal = spot.x < 34 ? 'left' : spot.x > 66 ? 'right' : 'center'
    return vertical + ' ' + horizontal
  }
  const notes = ai.pages
    .filter((p) => p.status !== 'clear' || p.layer || p.overlay)
    .sort((a, b) => Number(!!(b.overlay || b.patch)) - Number(!!(a.overlay || a.patch)))
  if (notes.length > 10)
    block.append(
      element('p', 'Showing the first 10 page notes. Save file checks for the full list.'),
    )
  for (const page of notes.slice(0, 10)) {
    const label = 'Page ' + page.page + ' · '
    if (page.overlay || page.patch)
      block.append(
        element(
          'p',
          label +
            (page.overlay
              ? 'Different text drawn over a covered field'
              : 'Light rectangle around print') +
            ' (' +
            locationName(page.overlay || page.patch) +
            ').',
          'scanFinding',
        ),
      )
    if (page.status === 'flag') {
      const reason = {
        smoother: 'Smoother paper texture near the print',
        rougher: 'Rougher paper texture near the print',
        different: 'Uneven paper texture near the print',
      }[page.reason]
      block.append(element('p', label + reason + ' (' + locationName(page) + ').', 'scanFinding'))
    } else if (page.status === 'unavailable')
      block.append(element('p', label + 'Could not render this page.'))
    else if (page.status === 'limited' && ai.pages.length > 1)
      block.append(element('p', label + 'Too little texture to assess.'))
    if (page.layer)
      block.append(
        element(
          'p',
          label + 'PDF layout check found overlapping text (' + locationName(page.layer) + ').',
          'scanFinding',
        ),
      )
    if (page.preview) {
      const preview = element('img')
      preview.alt = 'Page ' + page.page + ' with the suggested review area outlined in orange'
      const reader = new FileReader()
      reader.onload = () => {
        preview.src = reader.result
      }
      reader.readAsDataURL(page.preview)
      block.append(preview)
    }
  }
  const note = element('details')
  note.append(
    element('summary', 'How to read this check'),
    element(
      'p',
      'The experimental model compares paper texture around print with neighboring areas. It learned from synthetic scans. A separate PDF layout check looks for overlapping text. Entirely fabricated content or consistent edits can pass both checks. Confirm the document number on the issuer’s official portal.',
    ),
  )
  block.append(note)
  const details = element('details', undefined, 'visualDetails')
  details.append(element('summary', 'Visual details · AI screening'), block)
  area.append(details)
}
// Show only the original crop, on demand. Never open an embedded URL.
function drawQR(area, report, line) {
  const ai = report.ai
  if (!ai?.total || (report.format.kind !== 'PDF' && !report.qrCheck?.count)) return
  const summary = report.qrCheck
  const scanned = ai.pages.filter((p) => p.qr)
  const incomplete = ai.pages.some((p) => p.qrError) || !pageCoverage(ai).complete
  if (!scanned.length) {
    line(
      'QR code',
      incomplete
        ? 'Scan incomplete. No readable code found on checked pages.'
        : 'No readable QR code found.',
    )
    return
  }
  const panel = element('section', undefined, 'qrReport')
  panel.id = 'qrReport'
  const pages =
    scanned
      .slice(0, 8)
      .map((p) => p.page)
      .join(', ') + (scanned.length > 8 ? '…' : '')
  const title =
    summary.count +
    ' QR code' +
    (summary.count === 1 ? '' : 's') +
    ' read · ' +
    (scanned.length === 1 ? 'Page ' : 'Pages ') +
    pages
  panel.append(element('h4', title))
  if (summary.inSignedPdf)
    panel.append(
      element(
        'p',
        'The PDF signature covers the QR code. This confirms its integrity within this PDF.',
      ),
    )
  if (summary.conflict) {
    panel.dataset.conflict = 'yes'
    panel.append(
      element(
        'p',
        'Page ' +
          summary.conflict.page +
          ' · Different ' +
          summary.conflict.differences.join(' and ') +
          '. Check this field before using the document.',
      ),
    )
  } else if (summary.match) {
    panel.append(
      element(
        'p',
        'Page ' +
          summary.match.page +
          ' · Matching ' +
          summary.match.matches.join(' and ') +
          '. Other details may differ.',
      ),
    )
  } else {
    panel.append(
      element(
        'p',
        'No unambiguous certificate number, roll number or document URI could be compared on the same page.',
      ),
    )
  }
  if (incomplete) panel.append(element('p', 'QR scanning was incomplete on part of the document.'))
  panel.append(
    element(
      'strong',
      report.digilocker ? 'Secure QR not verified separately' : 'DigiLocker record not checked',
    ),
    element(
      'p',
      'For a DigiLocker code, use the QR scanner in the official mobile app. Match the returned name, certificate number and marks with the PDF.',
    ),
  )
  for (const page of scanned) {
    for (const [index, blob] of (page.qrPreviews || []).entries()) {
      const disclosure = element('details')
      disclosure.append(
        element(
          'summary',
          'Show QR for mobile scan · Page ' +
            page.page +
            (page.qrPreviews.length > 1 ? ' · ' + (index + 1) : ''),
        ),
      )
      disclosure.ontoggle = () => {
        if (!disclosure.open) {
          disclosure.querySelector('img')?.remove()
          return
        }
        const reader = new FileReader()
        reader.onload = () => {
          if (!disclosure.open || !disclosure.isConnected || disclosure.querySelector('img')) return
          const img = element('img')
          img.alt = 'QR code cropped from page ' + page.page
          img.src = reader.result
          disclosure.append(img)
        }
        reader.readAsDataURL(blob)
      }
      panel.append(disclosure)
    }
  }
  const help = element('a', 'DigiLocker help ↗', 'digiLink')
  help.href = 'https://www.digilocker.gov.in/web/about/faq'
  help.target = '_blank'
  help.rel = 'noopener noreferrer'
  panel.append(help)
  area.append(panel)
}

function issuerLookup(area, report, digest) {
  if (!server || fileInfo.example) return
  const lookup = element('div', undefined, 'issuerLookup')
  const button = element(
    'button',
    report.registryStatus ? 'Recheck issuer record' : 'Check issuer record',
    'outline',
  )
  button.type = 'button'
  button.id = 'issuerLookup'
  const help = element(
    'p',
    'Optional. Sends only the file’s SHA-256 fingerprint to this ChainVault registry.',
  )
  button.onclick = () =>
    run(async () => {
      button.textContent = 'Checking issuer record…'
      let record, state
      try {
        record = await server.find(digest, true)
        if (
          record &&
          (!record.proof?.issue ||
            record.digest !== digest ||
            !record.issuer ||
            !Number.isFinite(server.time()))
        )
          throw Error('Invalid record')
        state = status(record, server.time())
      } catch {
        state = 'Unavailable'
        record = null
      }
      const next = withRegistry(report, state, record?.issuer || null)
      renderResult(digest, next.state, '', null, null, next)
    })
  lookup.append(button, help)
  area.append(lookup)
}

function drawReport(report, digest, { registryStatus, signedIssuer }) {
  signedIssuer = report.signedIssuer || signedIssuer
  const area = $('localReport')
  const { state, format, evidence, comparisons } = report
  const decision =
    report.decision ||
    verdict(report, {
      registryStatus,
      signedIssuer,
      trusted: report.trusted,
    })
  area.dataset.tone = decision.tone || (decision.verified ? 'match' : 'warning')
  const headline = element('div', undefined, 'decision')
  const heading = element('h3', decision.label)
  heading.id = 'verdictTitle'
  const explanation = element('p', decision.explanation)
  explanation.id = 'verdictReason'
  headline.append(heading, explanation)
  area.append(headline)
  show('localReport', true)
  show('saveReport', true)
  const line = (label, copy) => {
    const row = element('div', undefined, 'checkLine')
    row.append(element('strong', label), element('span', copy))
    area.append(row)
  }
  if (evidence?.chain) {
    const { name, organization } = evidence.chain
    if (name) line('Signed by', name)
    if (organization && organization !== name) line('Organization', organization)
    line('Trust path', evidence.chain.root + ' · Checked on this device')
  }
  const editable = editability(report)
  if (editable) {
    const detail = element('p', editable, 'editableInfo')
    detail.id = 'editability'
    area.append(detail)
  }
  if (single) {
    show('badge', false)
    const ai = report.ai
    if (registryStatus) {
      const copy =
        {
          Unregistered: 'No match here. The certificate may still be genuine.',
          Unavailable: 'Lookup failed. Try again or check with the issuer.',
        }[registryStatus] || registryStatus + ' · ' + signedIssuer
      line('ChainVault', copy)
    }
    if (report.digilocker)
      line(
        'DigiLocker',
        report.digilocker.match
          ? 'Exact match with the selected issued PDF.'
          : 'Different file from the selected issued PDF.',
      )
    if (report.localDecision && report.localDecision !== decision)
      line('File check', report.localDecision.label + '. ' + report.localDecision.explanation)
    if (!decision.verified && !registryStatus && !report.digilocker && !evidence?.chain)
      line('Issuer', 'Unverified. This does not mean the document is fake.')
    if (server && format.kind === 'PDF' && !format.warning && !fileInfo.example) {
      closeDigi = digiPanel(area, server.digilocker, element, report, digest, (match) => {
        if (!single || digest !== fileInfo?.digest) return
        const next = withDigi(report, match)
        renderResult(digest, next.state, '', null, null, next)
        $('verdictTitle').scrollIntoView({ block: 'center' })
      })
    }
    drawQR(area, report, line)
    issuerLookup(area, report, digest)
    if (ai?.total)
      line(
        'Coverage',
        pageCoverage(ai).inspected +
          ' of ' +
          ai.total +
          (ai.total === 1 ? ' page' : ' pages') +
          ' inspected',
      )
    if (ai && !ai.total) line('Coverage', ai.message)
    const marked = ai?.pages.filter((p) => p.overlay || (p.patch && !(p.patchIsQR ?? p.qr))) || []
    if (marked.length) {
      const pages = marked
        .slice(0, 8)
        .map((p) => p.page)
        .join(', ')
      line(
        'Review',
        (marked.length === 1 ? 'Page ' : 'Pages ') +
          pages +
          (marked.length > 8 ? '…' : '') +
          ' · See visual details below.',
      )
    }
    if (ai?.revision)
      line(
        'PDF history',
        ai.revision.incomplete
          ? 'Earlier save detected, comparison incomplete.'
          : 'The file contains a linked earlier save.',
      )
    if (format.kind === 'DOCX')
      line(
        'Word history',
        report.tracked === null
          ? 'Unavailable'
          : report.tracked
            ? 'Tracked changes present'
            : 'No tracked changes retained',
      )
  } else {
    const statusRow = element('div', undefined, 'checkLine statusRow')
    const fromRegistry = registryStatus && registryStatus !== 'Unavailable'
    statusRow.append(element('strong', fromRegistry ? 'Registry' : 'File check'), $('badge'))
    area.append(statusRow)
    if (fromRegistry && state !== 'Inconclusive') line('File check', state)
  }
  for (const item of comparisons) line(item.label, item.match ? 'Matches' : 'Different')
  if (evidence || format.pdf || (!single && $('certificate').files.length)) {
    line(
      evidence?.source || 'Digital signature',
      evidence?.message || 'No supported embedded signature detected.',
    )
    if (evidence?.fingerprint) {
      const more = element('details')
      more.append(
        element('summary', 'Signer certificate'),
        element('p', 'SHA-256 fingerprint'),
        element('code', evidence.fingerprint),
        element(
          'p',
          evidence.chain
            ? 'The chain was checked at the current device time. Signing time and revocation were not verified.'
            : 'Certificate trust, signing time and revocation were not established.',
        ),
      )
      area.append(more)
    }
  }
  line(format.kind, format.note)
  if (report.ai) drawScreen(area, report.ai)
  if (fileInfo.hints.length) {
    const more = element('details')
    more.append(
      element('summary', 'Metadata hints'),
      element('p', fileInfo.hints.join(' ') + ' Metadata can be changed.'),
    )
    area.append(more)
  }
  savedChecks = {
    checkedAt: new Date().toISOString(),
    sha256: digest,
    ...report,
    // The signer name may identify a person. Keep it out of the saved file.
    evidence: evidence?.chain
      ? { ...evidence, chain: { root: evidence.chain.root, revocationChecked: false } }
      : evidence,
    verdict: decision,
    editability: editable,
    registryStatus,
    signedIssuer,
    ai: report.ai && {
      ...report.ai,
      pages: report.ai.pages.map(({ preview, qrPreviews, ...page }) => page),
    },
    scope:
      'Unsigned summary of the checks performed. This report cannot certify issuer identity, current status or the accuracy of document contents.',
  }
}
$('saveReport').onclick = () => {
  if (!savedChecks) return
  const link = element('a')
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(savedChecks, null, 2)], { type: 'application/json' }),
  )
  link.download = 'ChainVault-file-check-' + savedChecks.sha256.slice(2, 14) + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
$('pickOriginal').onclick = () => $('original').click()
$('original').onchange = () => {
  $('trustReference').checked = false
  const file = $('original').files[0]
  if (file) {
    text('originalName', file.name)
    show('clearOriginal', true)
  } else resetOriginal()
  fileDisplay()
}
$('clearOriginal').onclick = () => {
  resetOriginal()
  fileDisplay()
}
$('clearSignature').onclick = () => {
  resetSignature()
  fileDisplay()
}
for (const id of ['detached', 'certificate'])
  $(id).onchange = () => {
    refreshTrust(true)
    fileDisplay()
  }
$('trustReference').onchange = () => fileDisplay()
$('includeRegistry').onchange = () => {
  scope()
  fileDisplay()
  notice()
}
$('aiEnabled').onchange = () => fileDisplay()
$('demoScan').onclick = () => tryDemo(false)
$('demoOriginal').onclick = () => tryDemo(true)
async function tryDemo(original) {
  resetOriginal()
  resetSignature()
  $('expected').value = ''
  $('includeRegistry').checked = false
  $('aiEnabled').checked = true
  scope()
  const name = original ? 'ChainVault-signed.pdf' : 'ChainVault-changed.pdf'
  await choose(
    new File([original ? demoOriginal : demoScan], name, { type: 'application/pdf' }),
    true,
  )
}
async function checkSingle() {
  if (!single || !fileInfo) return
  text('checking', 'Checking the document on this device…')
  show('checking', true)
  text('badge', 'Checking…')
  text('emptyTitle', 'Checking this file')
  text('emptyCopy', 'Looking for changes in the available document data.')
  try {
    const report = await inspectSingle(fileInfo, (page, total) => {
      const progress = 'Checking page ' + page + ' of ' + total + '…'
      text('checking', progress)
      text('emptyCopy', progress)
    })
    renderResult(fileInfo.digest, report.state, '', null, null, report)
  } catch (error) {
    resetPanel()
    throw error
  } finally {
    show('checking', false)
  }
}
function choose(file, example = false) {
  if (!file) return
  return run(async () => {
    if (fileInfo) {
      // Keep an independently selected original across candidate changes.
      // Signatures for the previous candidate must never carry over.
      resetSignature()
      fileInfo = undefined
      fileDisplay()
    }
    fileInfo = await fingerprint(file, route === 'verify')
    fileInfo.example = example
    fileDisplay()
    if (single) await checkSingle()
  })
}
$('browse').onclick = () => $('file').click()
$('file').onchange = () => {
  const candidate = $('file').files[0]
  // Let the browser report a second selection even after an in-place edit.
  $('file').value = ''
  choose(candidate)
}
$('remove').onclick = () => {
  clearFile()
  notice()
}
const zone = $('zone')
zone.ondragover = (event) => {
  event.preventDefault()
  zone.classList.add('over')
}
zone.ondragleave = () => zone.classList.remove('over')
zone.ondrop = (event) => {
  event.preventDefault()
  zone.classList.remove('over')
  if (event.dataTransfer.files.length > 1) return notice('Choose just one file at a time.')
  choose(event.dataTransfer.files[0])
}
$('expected').oninput = () => {
  refreshTrust(true)
  resetPanel()
  notice()
}
$('issueFields').oninput = () => fileDisplay()
$('work').onsubmit = (event) => {
  event.preventDefault()
  run(async () => {
    resetPanel()
    if (single) return checkSingle()
    if (route === 'issue') {
      if (!fileInfo) throw Error('Select a document to issue.')
      if (!issuable(fileInfo.name))
        throw Error('Issuance supports PDF, DOCX or PNG. Quick Verify accepts any file.')
      const digest = fileInfo.digest
      const expiresAt = $('expiry').valueAsNumber / 1000 || 0
      if (await registry.find(digest)) {
        await lookup(digest)
        notice('Already registered. Each fingerprint can be issued only once.')
        return
      }
      const tx = await registry.issue({
        digest,
        docType: $('type').value,
        expiresAt,
        cid: $('cid').value.trim(),
      })
      text('resultTitle', 'Issued record')
      $('agree').checked = false
      await lookup(digest, '', tx)
    } else {
      const expected = $('expected').value.trim()
      const original = $('original').files[0]
      const signature = $('detached').files[0]
      const certificate = $('certificate').files[0]
      const search = $('includeRegistry').checked
      if (!fileInfo) {
        if (!search || original || signature || certificate)
          throw Error('Select the document to check first.')
        await lookup(normalize(expected), '', undefined, true)
        return
      }
      const { digest } = fileInfo
      let report = await inspect(fileInfo, { original, expected, signature, certificate })
      report.trusted = !!($('trustReference').checked && !$('trustOption').hidden)
      const analyze = $('aiEnabled').checked
      if (analyze || report.format.pdf) {
        text('submit', 'Screening on device…')
        try {
          const { editableFields, ...ai } = await screen(fileInfo, report.format, analyze)
          report.editableFields = !!editableFields
          if (analyze) report = attachScreen(report, ai)
        } finally {
          text('submit', 'Verify document')
        }
      }
      const localResult = (msg) =>
        renderResult(digest, report.state, msg + ' · SHA-256', null, null, report)
      if (!search || report.state === 'Mismatch') {
        localResult(search ? 'Registry lookup skipped' : 'Checked on this device')
        return
      }
      try {
        await lookup(digest, expected ? 'Hashes match. ' : '', undefined, true, report)
      } catch (error) {
        report.registryStatus = 'Unavailable'
        localResult('Registry result unavailable')
        notice(explain(error))
      }
    }
  })
}

$('search').onsubmit = (event) => {
  event.preventDefault()
  run(async () => {
    const value = $('query').value.trim()
    filter = value ? normalize(value) : ''
    offset = 0
    await list()
  })
}
$('reset').onclick = () => {
  $('query').value = ''
  $('search').requestSubmit()
}
$('prev').onclick = () =>
  run(() => {
    offset -= pageSize
    return list()
  })
$('next').onclick = () =>
  run(() => {
    offset += pageSize
    return list()
  })
$('issueLink').onclick = () => {
  location.hash = 'issue'
}
$('copy').onclick = () =>
  run(async () => {
    await navigator.clipboard.writeText(displayedHash)
    text('copy', 'Copied')
    setTimeout(() => text('copy', 'Copy hash'), 1500)
  })
$('share').onclick = () =>
  run(async () => {
    await navigator.clipboard.writeText(linkFor(current, registry))
    text('share', 'Copied')
    setTimeout(() => text('share', 'Copy lookup link'), 1500)
  })
$('save').onclick = () =>
  run(async () => {
    const latest = await registry.find(current.digest)
    if (status(latest, registry.time()) !== 'Active') {
      await lookup(current.digest)
      return
    }
    await download(latest, registry)
  })
function dialog(id) {
  $(id).querySelector('.error').textContent = ''
  $(id).showModal()
}
for (const el of document.querySelectorAll('dialog')) {
  el.querySelector('.close').onclick = () => el.close()
  el.oncancel = (event) => {
    if (busy) event.preventDefault()
  }
}
$('revoke').onclick = () => {
  text('target', current.digest)
  $('reason').value = ''
  dialog('confirm')
}
$('revokeForm').onsubmit = (event) => {
  event.preventDefault()
  run(async () => {
    const hash = current.digest
    const tx = await registry.revoke(hash, $('reason').value.trim())
    $('confirm').close()
    resetPanel()
    await lookup(hash, '', tx)
  })
}

function displayProof(chain, record) {
  const output = $('proofData')
  output.replaceChildren()
  const add = (label, value) =>
    output.append(element('dt', label), element('dd', String(value), 'mono'))
  text('proofTitle', record ? 'Blockchain proof' : 'Local Ethereum chain')
  text(
    'proofExplanation',
    record
      ? 'The server checked the Solidity contract. This browser verified the signed transaction data against the document record.'
      : 'The backend seals one signed transaction per block. Block 1 deployed the contract.',
  )
  add('Network', 'Local EVM · Chain ID ' + chain.chainId)
  add('Contract address', chain.contract)
  add('Operator address', chain.operator)
  if (record) {
    for (const [label, entry] of [
      ['Issued', record.proof.issue],
      ['Revoked', record.proof.revoke],
    ]) {
      if (!entry) continue
      output.append(element('h3', label + ' · Block #' + entry.height))
      add('Block time', date(entry.timestamp))
      add('Transaction hash', entry.transaction)
      add('Block hash', entry.blockHash)
      add('Parent hash', entry.parentHash)
      add('Metadata commitment', entry.commitment)
    }
  } else {
    add('Latest block', '#' + chain.height)
    add('Latest block hash', chain.head)
    add('Genesis hash', chain.genesis)
  }
  show('downloadProof', record)
  $('downloadProof').onclick = () => {
    const link = element('a')
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' }),
    )
    link.download = 'ChainVault-proof-' + record.digest.slice(2, 14) + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  dialog('proofDialog')
}
$('chainBar').onclick = () =>
  run(async () => {
    const chain = await registry.latestBlock()
    showChain()
    displayProof(chain)
  })
$('viewProof').onclick = () => displayProof(registry.chain, current)

function settings() {
  const sepolia = location.hash === '#sepolia'
  $('newRegistry').open = sepolia
  show('sepoliaHelp', sepolia)
  text('deploy', sepolia ? 'Deploy on Sepolia' : 'Deploy with wallet')
  $('address').value = requestedAddress || registry.address || ''
  show('receiptNetwork', requestedChain)
  text('receiptNetwork', requestedChain ? 'Receipt network: ' + networks[requestedChain].label : '')
  dialog('settings')
}
$('network').onclick = settings
$('shared').onclick = () =>
  run(async () => {
    await server.refresh()
    await switchTo(server)
  })
$('signin').onclose = () => {
  $('issuerKey').value = ''
}
$('accessLogin').onclick = () => dialog('signin')
$('authButton').onclick = () => {
  if (!server.issuer) return dialog('signin')
  run(async () => {
    await server.logout()
    clearFile()
    $('work').reset()
    $('records').replaceChildren()
    $('messages').replaceChildren()
    $('data').replaceChildren()
    $('reason').value = ''
    $('query').value = filter = ''
    offset = 0
    setRoute(route)
    if (route === 'audit') await list()
    notice('Signed out of the shared registry.')
  })
}
$('signinForm').onsubmit = (event) => {
  event.preventDefault()
  run(async () => {
    const key = $('issuerKey').value.trim()
    $('issuerKey').value = ''
    await server.login($('issuerName').value.trim(), key)
    $('signin').close()
    const digest = registry.shared && current?.digest
    if (digest) {
      scope()
      await lookup(digest)
    } else await switchTo(server)
  })
}
$('exportHistory').onclick = () => run(() => server.exportHistory())
async function switchTo(next) {
  registry = next
  $('settings').close()
  const receipt =
    requestedChain &&
    next.chainId === requestedChain &&
    next.address.toLowerCase() === requestedAddress.toLowerCase()
  requestedChain = requestedAddress = null
  if (!receipt && location.hash.startsWith('#proof/')) {
    history.replaceState(null, '', '#evidence')
    $('expected').value = ''
  }
  setRoute(route)
  if (receipt) await lookup(normalize($('expected').value))
  if (route === 'audit') {
    filter = $('query').value = ''
    offset = 0
    await list()
  }
}
$('local').onclick = () => run(() => switchTo(browserRegistry()))
$('connect').onclick = () =>
  run(async () => {
    const address = $('address').value.trim()
    if (!/^0x[\da-f]{40}$/i.test(address)) throw Error('Enter a valid EVM registry address.')
    await switchTo(await walletRegistry(address, false, requestedChain))
  })
$('deploy').onclick = () =>
  run(async () => {
    const sepolia = location.hash === '#sepolia'
    if (sepolia) {
      if (!window.ethereum)
        throw Error(
          'Open this link in the MetaMask browser or install a browser wallet with Sepolia enabled.',
        )
      const id = await window.ethereum.request({ method: 'eth_chainId' })
      if (Number(id) !== 11155111)
        await window.ethereum.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: '0xaa36a7' }],
        })
    }
    await switchTo(await walletRegistry('', true, sepolia ? 11155111 : undefined))
    if (sepolia) history.replaceState(null, '', '#evidence')
    notice('Registry deployed. Save this address for future sessions: ' + registry.address)
  })
window.ethereum?.on?.('chainChanged', () => {
  if (registry.address) {
    // Never leave an active result from the previous network visible.
    resetPanel()
    show('audit', false)
    show('workspace', false)
    notice('Network changed. Reopen the registry with the network selector.')
  }
})

function navigate() {
  run(async () => {
    requestedChain = requestedAddress = null
    refreshTrust(true)
    const [view, hash, network, address] = (
      location.hash.slice(1) ||
      document.documentElement.dataset.start ||
      'home'
    ).split('/')
    if (['evidence', 'compare', 'proof', 'sepolia'].includes(view))
      $('includeRegistry').checked = view !== 'compare'
    if (view === 'proof' || view === 'compare') resetOriginal()
    $('expected').value = ''
    setRoute(Object.hasOwn(views, view) ? view : 'verify')
    if (single && fileInfo && ['verify', 'check', 'scan'].includes(view)) await checkSingle()
    if (route === 'audit') await list()
    if (view === 'sepolia') return settings()
    if (view === 'contact') {
      history.replaceState(null, '', '#home')
      contact()
      return
    }
    if (view === 'architecture' || view === 'protocol-architecture' || view === 'privacy') {
      if (view === 'privacy') $('privacy').open = true
      $(view === 'privacy' ? 'privacy' : 'architecture').scrollIntoView()
      return
    }
    if (view !== 'proof') return
    clearFile()
    const digest = normalize(hash || '')
    $('expected').value = digest
    if (network === 'server') {
      if (!server) throw Error('Open the original shared registry URL to verify this receipt.')
      registry = server
      scope()
      if (address && address !== server.chain?.contract) {
        $('expected').value = ''
        throw Error(
          'This receipt belongs to a different contract. Confirm the registry with the issuer.',
        )
      }
      await lookup(digest, '', undefined, true)
    } else if (network === 'demo') {
      registry = browserRegistry()
      scope()
      await lookup(digest)
    } else {
      if (!Object.hasOwn(networks, network) || !/^0x[\da-f]{40}$/i.test(address))
        throw Error('Invalid receipt link.')
      requestedChain = Number(network)
      requestedAddress = address
      show('workspace', false)
      notice('Select the receipt registry to continue. Check the address with your issuer first.')
      settings()
    }
  })
}

async function dashboard() {
  const stats = await server.overview()
  text('issuedCount', stats.issued)
  text('activeCount', stats.issued - stats.expired - stats.revoked)
  text('revokedCount', stats.revoked)
  text('expiredCount', stats.expired)
  text('lookupCount', stats.checks)
  text('pendingCount', stats.pending + ' open')
  show('overview', true)
}
function contact() {
  show('sent', false)
  show('contactForm', server)
  if (!server)
    text(
      'contactIntro',
      'The offline demo has no connection to an issuer. Open your shared registry to send a private message, or report software issues on GitHub.',
    )
  dialog('contactDialog')
}
for (const a of document.querySelectorAll('a[href="#contact"]'))
  a.onclick = (e) => {
    e.preventDefault()
    contact()
  }
$('contactForm').onsubmit = (e) => {
  e.preventDefault()
  run(async () => {
    const form = $('contactForm')
    const input = Object.fromEntries(new FormData(form))
    await server.contact(input)
    form.reset()
    show('contactForm', false)
    show('sent', true)
    $('contactDialog').querySelector('.error').textContent = ''
    if (route === 'audit' && registry.shared && server.issuer) await dashboard()
  })
}
let mailOffset = 0
async function inbox() {
  const data = await server.messages(mailOffset)
  const area = $('messages')
  area.replaceChildren()
  if (!data.rows.length) area.append(element('p', 'Your inbox is empty.'))
  for (const row of data.rows) {
    const item = element('article')
    const action = element('button', row.resolvedAt ? 'Reopen' : 'Mark resolved', 'outline')
    const reply = element('a', 'Reply by email')
    reply.href = 'mailto:' + encodeURIComponent(row.email).replace('%40', '@')
    action.onclick = () =>
      run(async () => {
        await server.resolve(row.id, !row.resolvedAt)
        await inbox()
        await dashboard()
      })
    item.append(
      element('h3', row.sender),
      element('p', row.email + ' · ' + date(row.createdAt), 'small'),
      element('p', row.message),
      action,
      reply,
    )
    area.append(item)
  }
  $('older').disabled = !data.more
  $('newer').disabled = mailOffset === 0
  $('mailDialog').querySelector('.error').textContent = ''
}
$('openInbox').onclick = () =>
  run(async () => {
    mailOffset = 0
    await inbox()
    dialog('mailDialog')
  })
$('mailDialog').onclose = () => $('messages').replaceChildren()
$('older').onclick = () =>
  run(async () => {
    mailOffset += 10
    await inbox()
  })
$('newer').onclick = () =>
  run(async () => {
    mailOffset = Math.max(0, mailOffset - 10)
    await inbox()
  })
async function start() {
  let warning
  if (server) {
    document.body.inert = true
    try {
      await server.refresh()
    } catch (error) {
      warning = explain(error)
    } finally {
      document.body.inert = false
    }
  }
  window.addEventListener('hashchange', navigate)
  navigate()
  if (warning) notice(warning)
}
start()
