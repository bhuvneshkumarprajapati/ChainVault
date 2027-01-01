import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { deflateSync, deflateRawSync, crc32 } from 'node:zlib'
import QRCode from 'qrcode'
import { PNG } from 'pngjs'

const sample = 'assets/scan-demo.png'
const clean = 'assets/scan-original.png'

// A small fixture with known image dimensions, no linked resources.
function pdfFixture(pages, layer = false, formFlags = null, image = readFileSync(sample)) {
  const { width: w, height: h, data } = PNG.sync.read(image)
  const pixels = deflateSync(data.filter((_, i) => i % 4 === 0)).toString('latin1')
  const ops =
    typeof layer === 'string'
      ? layer
      : layer
        ? 'BT /F1 16 Tf 44 110 Td (OLD TEXT) Tj ET 1 g 40 108 110 32 re f 0 g BT /F1 16 Tf 44 110 Td (NEW TEXT) Tj ET'
        : 'q ' + w / 2 + ' 0 0 ' + h / 2 + ' 0 0 cm /I Do Q'
  const ids = Array.from({ length: pages }, (_, i) => i + 6 + ' 0 R')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' + pages + ' /Kids [' + ids.join(' ') + '] >>',
    '<< /Type /XObject /Subtype /Image /Width ' +
      w +
      ' /Height ' +
      h +
      ' /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ' +
      pixels.length +
      ' >>\nstream\n' +
      pixels +
      '\nendstream',
    '<< /Length ' + ops.length + ' >>\nstream\n' + ops + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...ids.map(
      () =>
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
        w / 2 +
        ' ' +
        h / 2 +
        '] /Resources << /XObject << /I 3 0 R >> /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    ),
  ]
  if (formFlags !== null) {
    const field = objects.length + 1 + ' 0 R'
    objects[0] = '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [' + field + '] >> >>'
    objects[5] = objects[5].slice(0, -2) + '/Annots [' + field + '] >>'
    objects.push(
      '<< /Type /Annot /Subtype /Widget /FT /Tx /T (Form) /V (secret value) /Ff ' +
        formFlags +
        ' /P 6 0 R /Rect [15 15 180 45] >>',
    )
  }
  let pdf = '%PDF-1.4\n'
  let xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n'
  objects.forEach((o, i) => {
    xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n'
    pdf += i + 1 + ' 0 obj\n' + o + '\nendobj\n'
  })
  pdf +=
    xref +
    'trailer\n<< /Size ' +
    (objects.length + 1) +
    ' /Root 1 0 R >>\nstartxref\n' +
    pdf.length +
    '\n%%EOF\n'
  return { name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf, 'latin1') }
}

test('local AI on an edited scan, clean scan, disabled and unsupported formats', async ({
  page,
}) => {
  await page.goto('/#verify')
  await page.setViewportSize({ width: 360, height: 870 })
  const requests = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().endsWith('mark.svg')) requests.push(r.url())
  })
  await page.context().setOffline(true)
  await expect(page.locator('#originalRow')).toBeHidden()
  await expect(page.locator('#submit')).toBeHidden()
  await page.setInputFiles('#file', sample)
  const panel = page.locator('#scanReport')
  await expect(panel).toContainText('Rectangular print area')
  await expect(panel).toContainText('middle right')
  await expect(page.locator('#verdictTitle')).toHaveText('Possible text replacement')
  await expect(panel).toBeHidden()
  await expect(page.locator('#verdictReason')).toContainText('four sides')
  await page.click('.visualDetails > summary')
  await expect(panel.locator('img')).toBeVisible()
  await page.click('.visualDetails > summary')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  if (process.env.CV_CAPTURE)
    await page.locator('#result').screenshot({ path: '/workspace/scratch/ai-result.png' })
  const download = page.waitForEvent('download')
  await page.click('#saveReport')
  const report = JSON.parse(readFileSync(await (await download).path()))
  expect(report.verdict.label).toBe('Possible text replacement')
  expect(report.comparisons).toEqual([])
  expect(report.registryStatus).toBeNull()
  expect(report.verdict.verified).toBe(false)
  expect(report.ai.pages[0].status).toBe('flag')
  expect(report.ai.pages[0].preview).toBeUndefined()
  expect(JSON.stringify(report).length).toBeLessThan(3000)
  await page.setInputFiles('#file', clean)
  await expect(panel).toContainText('No edit pattern detected')
  await expect(page.locator('#verdictTitle')).toHaveText('No clear signs of editing')
  await page.click('#issuerMode')
  await page.uncheck('#includeRegistry')
  await page.uncheck('#aiEnabled')
  await expect(panel).toHaveCount(0)
  await page.click('#submit')
  await expect(page.locator('#badge')).toHaveText('Inconclusive')
  await expect(panel).toHaveCount(0)
  await page.check('#aiEnabled')
  await page.setInputFiles('#file', {
    name: 'a.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('test'),
  })
  await page.click('#submit')
  await expect(panel).toContainText('Unavailable')
  expect(requests).toEqual([])
})

test('PDF scans run locally, disclose coverage, and distinguish layout from texture', async ({
  page,
}) => {
  await page.goto('/#compare')
  await page.context().setOffline(true)
  const panel = page.locator('#scanReport')
  await page.setInputFiles('#file', pdfFixture(6))
  await page.click('#submit')
  await expect(panel).toContainText('6 of 6')
  await expect(panel).toContainText('Rectangular print area')
  await page.setInputFiles('#file', pdfFixture(1, true))
  await page.click('#submit')
  await expect(panel).toContainText('Covered PDF text')
  await expect(panel).toContainText('PDF layout check')
  await page.setInputFiles('#file', 'assets/sample.pdf')
  await page.click('#submit')
  await expect(panel).toContainText('Insufficient detail')
  await expect(panel).not.toContainText('Could not render')
  await page.setInputFiles('#file', {
    name: 'truncated.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n000'),
  })
  await page.click('#submit')
  await expect(panel).toContainText('Unavailable')
  await expect(page.locator('#badge')).toHaveText('Review needed')
})

test('offline HTML includes the AI and a demonstration with no registry requests', async ({
  page,
}) => {
  await page.route('**/checker.html', (route) =>
    route.fulfill({ path: 'ChainVault-Check.html', contentType: 'text/html' }),
  )
  await page.goto('/checker.html')
  await page.context().setOffline(true)
  await expect(page.locator('#includeRegistry')).not.toBeChecked()
  await page.click('#demoOriginal')
  await expect(page.locator('#verdictTitle')).toHaveText('Unchanged since signing')
  await expect(page.locator('#verdictReason')).toContainText('embedded signature')
  if (process.env.CV_CAPTURE)
    await page
      .locator('#workspace')
      .screenshot({ path: '/workspace/scratch/cv-verified-original.png' })
  await page.click('#demoScan')
  await expect(page.locator('#verdictTitle')).toHaveText('Signed content mismatch')
  await expect(page.locator('#verdictReason')).toContainText('digest')
  if (process.env.CV_CAPTURE)
    await page.locator('#workspace').screenshot({ path: '/workspace/scratch/ai-workspace.png' })
})

test('a JPEG can be screened independently of an exact reference match', async ({ page }) => {
  await page.goto('/#compare')
  const bytes = await page.evaluate(async (src) => {
    const im = new Image()
    im.src = 'data:image/png;base64,' + src
    await im.decode()
    const canvas = document.createElement('canvas')
    canvas.width = im.width
    canvas.height = im.height
    canvas.getContext('2d').drawImage(im, 0, 0)
    return canvas.toDataURL('image/jpeg', 0.97).split(',')[1]
  }, readFileSync(sample).toString('base64'))
  const input = { name: 'score.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(bytes, 'base64') }
  await page.setInputFiles('#file', input)
  await page.setInputFiles('#original', input)
  await page.click('#submit')
  await expect(page.locator('#badge')).toHaveText('Exact match')
  await expect(page.locator('#scanReport')).toContainText(
    /Texture variation|Rectangular print area/,
  )
  await expect(page.locator('#verdictTitle')).toHaveText('Not verified')
  await expect(page.locator('#verdictReason')).toContainText('Confirm the reference')
  await page.check('#trustReference')
  await page.click('#submit')
  await expect(page.locator('#verdictTitle')).toHaveText('Original document verified')
  await expect(page.locator('#scanReport')).toBeHidden()
  await page.setInputFiles('#file', clean)
  await page.click('#submit')
  await expect(page.locator('#verdictTitle')).toHaveText('Not verified')
  await expect(page.locator('#badge')).toHaveText('Mismatch')
  await page.click('#remove')
  await expect(page.locator('#scanReport')).toHaveCount(0)
})

test('writable PDF fields are labeled separately from verification, even when AI is disabled', async ({
  page,
}) => {
  await page.goto('/#compare')
  await page.uncheck('#aiEnabled')
  for (const flags of [0, 1]) {
    await page.setInputFiles('#file', pdfFixture(1, false, flags))
    await page.click('#submit')
    await expect(page.locator('#verdictTitle')).toHaveText('Not verified')
    await expect(page.locator('#scanReport')).toHaveCount(0)
    if (flags === 0) await expect(page.locator('#editability')).toContainText('Editable PDF form')
    else await expect(page.locator('#editability')).toHaveCount(0)
    await expect(page.locator('#result')).not.toContainText('secret value')
  }
})

test('a replacement with the same filename is rehashed against the retained issuer reference', async ({
  page,
}) => {
  await page.goto('/#compare')
  const candidate = (score) => ({
    name: 'result.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Score ' + score),
  })
  await page.setInputFiles('#file', candidate(63))
  await page.setInputFiles('#original', candidate(63))
  await page.check('#trustReference')
  await page.click('#submit')
  await expect(page.locator('#verdictTitle')).toHaveText('Original document verified')
  await expect(page.locator('#editability')).toContainText('Editable format')
  const digest = await page.locator('#data code').innerText()
  await page.setInputFiles('#file', candidate(96))
  await expect(page.locator('#verdictTitle')).toHaveCount(0)
  await expect(page.locator('#badge')).toHaveText('Preview')
  await page.click('#submit')
  await expect(page.locator('#verdictTitle')).toHaveText('Not verified')
  await expect(page.locator('#badge')).toHaveText('Mismatch')
  await expect(page.locator('#data code')).not.toHaveText(digest)
  await page.setInputFiles('#original', candidate(96))
  await expect(page.locator('#trustReference')).not.toBeChecked()
  await page.click('#submit')
  await expect(page.locator('#verdictTitle')).toHaveText('Not verified')
  await expect(page.locator('#badge')).toHaveText('Exact match')
})

test('one uploaded PDF checks linked previous saves and the embedded signature without any second input', async ({
  page,
}) => {
  await page.goto('/#verify')
  await page.context().setOffline(true)
  const file = pdfFixture(6)
  const initial = file.buffer.toString('latin1')
  const prev = /startxref\s+(\d+)\s+%%EOF/.exec(initial)[1]
  const drawing = '0 g 20 20 140 100 re f'
  // Replace only the final page, beyond the old five-page cutoff.
  const last = /11 0 obj\n(.*?)\nendobj/.exec(initial)[1].replace('4 0 R', '12 0 R')
  const finalObject = '11 0 obj\n' + last + '\nendobj\n'
  const change =
    finalObject +
    '12 0 obj\n<< /Length ' +
    drawing.length +
    ' >>\nstream\n' +
    drawing +
    '\nendstream\nendobj\n'
  const trailer =
    'xref\n11 2\n' +
    String(initial.length).padStart(10, '0') +
    ' 00000 n \n' +
    String(initial.length + finalObject.length).padStart(10, '0') +
    ' 00000 n \ntrailer\n<< /Size 13 /Root 1 0 R /Prev ' +
    prev +
    ' >>\nstartxref\n' +
    (initial.length + change.length) +
    '\n%%EOF\n'
  await page.setInputFiles('#file', {
    ...file,
    buffer: Buffer.from(initial + change + trailer, 'latin1'),
  })
  await expect(page.locator('#verdictTitle')).toHaveText('Changes detected')
  await expect(page.locator('#verdictReason')).toContainText('Page 6')
  await page.setInputFiles('#file', 'test/fixtures/signed.pdf')
  await expect(page.locator('#verdictTitle')).toHaveText('Unchanged since signing')
  await page.setInputFiles('#file', pdfFixture(6))
  await expect(page.locator('#localReport')).toContainText('6 of 6 pages inspected')
  await page.setInputFiles('#file', {
    name: 'empty.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('not a pdf'),
  })
  await expect(page.locator('#verdictTitle')).toHaveText('Check incomplete')
})

function wordFile(tracked) {
  const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  const mark = '<w:r><w:t>PRIVATE</w:t></w:r>'
  const xml =
    '<w:document xmlns:w="' +
    ns +
    '"><w:body><w:p>' +
    (tracked ? '<w:ins w:id="1">' + mark + '</w:ins>' : mark) +
    '</w:p></w:body></w:document>'
  let body = Buffer.alloc(0),
    directory = Buffer.alloc(0)
  for (const [name, content] of [
    ['[Content_Types].xml', '<Types/>'],
    ['word/document.xml', xml],
  ]) {
    const raw = Buffer.from(content),
      data = deflateRawSync(raw),
      local = Buffer.alloc(30),
      central = Buffer.alloc(46)
    local.writeUInt32LE(0x04034b50)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(crc32(raw), 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(name.length, 26)
    central.writeUInt32LE(0x02014b50)
    local.copy(central, 6, 4, 30)
    central.writeUInt32LE(body.length, 42)
    directory = Buffer.concat([directory, central, Buffer.from(name)])
    body = Buffer.concat([body, local, Buffer.from(name), data])
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(2, 8)
  end.writeUInt16LE(2, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(body.length, 16)
  return {
    name: 'example.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.concat([body, directory, end]),
  }
}
test('Word changes are read locally, untracked text is inconclusive and no document text is displayed', async ({
  page,
}) => {
  await page.goto('/#check')
  await page.context().setOffline(true)
  for (const tracked of [true, false]) {
    await page.setInputFiles('#file', wordFile(tracked))
    await expect(page.locator('#verdictTitle')).toHaveText(
      tracked ? 'Tracked edits found' : 'No tracked edits found',
    )
    await expect(page.locator('#result')).not.toContainText('PRIVATE')
    await expect(page.locator('#editability')).toContainText('Editable format')
  }
})

test('a QR code is a local clue only, without navigating or retaining its contents', async ({
  page,
}) => {
  await page.goto('/#verify')
  const payload = 'https://example.invalid/PRIVATE123'
  const requests = []
  page.on('request', (r) => {
    if (r.url().includes('example.invalid')) requests.push(r.url())
  })
  await page.setInputFiles('#file', {
    name: 'code.png',
    mimeType: 'image/png',
    buffer: await QRCode.toBuffer(payload, { width: 460 }),
  })
  await expect(page.locator('#localReport')).toContainText('QR code')
  await expect(page.locator('#verdictTitle')).toHaveText('Not enough detail')
  await expect(page.locator('#localReport')).not.toContainText('PRIVATE123')
  const download = page.waitForEvent('download')
  await page.click('#saveReport')
  expect(readFileSync(await (await download).path(), 'utf8')).not.toContain('PRIVATE123')
  expect(requests).toEqual([])
})

test('one PDF distinguishes a covered replacement, OCR and a printed signature claim while offline', async ({
  page,
}) => {
  await page.goto('/#verify')
  await page.context().setOffline(true)
  await page.setInputFiles('#file', pdfFixture(1, true))
  await expect(page.locator('#verdictTitle')).toHaveText('Text replacement detected')
  await expect(page.locator('#localReport')).not.toContainText('OLD TEXT')
  const log = page.waitForEvent('download')
  await page.click('#saveReport')
  expect(readFileSync(await (await log).path(), 'utf8')).not.toMatch(/OLD TEXT|NEW TEXT/)
  const scenarios = [
    [
      'BT /F1 16 Tf 3 Tr 44 110 Td (OLD TEXT) Tj ET 1 g 40 108 110 32 re f 0 g BT /F1 16 Tf 0 Tr 44 110 Td (NEW TEXT) Tj ET',
      'Not enough detail',
    ],
    ['BT /F1 13 Tf 24 80 Td (Digitally signed by Test Board) Tj ET', 'Printed signature only'],
  ]
  for (const [ops, label] of scenarios) {
    await page.setInputFiles('#file', pdfFixture(1, ops))
    await expect(page.locator('#verdictTitle')).toHaveText(label)
  }
  await expect(page.locator('#localReport')).toContainText('No readable QR code found.')
})

test('one PDF cross-checks QR details, protects the crop and catches copied IDs without contacting a service', async ({
  page,
}) => {
  await page.goto('/#verify')
  await page.setViewportSize({ width: 390, height: 850 })
  const sent = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().endsWith('mark.svg')) sent.push(r.url())
  })
  await page.context().setOffline(true)
  const qr = await QRCode.toBuffer(
    'https://digilocker.gov.in/verify?certno=CERT-734321&rollNo=775536',
    { width: 610, margin: 4 },
  )
  const make = (id, width = 86) =>
    pdfFixture(
      1,
      'q ' +
        width +
        ' 0 0 ' +
        width +
        ' 56 165 cm /I Do Q BT /F1 12 Tf 20 90 Td (Certificate No. ' +
        id +
        ') Tj ET BT /F1 12 Tf 20 60 Td (Roll No. 775536) Tj ET',
      null,
      qr,
    )
  await page.setInputFiles('#file', make('CERT-734321'))
  await expect(page.locator('#verdictTitle')).toHaveText('QR details match')
  await expect(page.locator('#qrReport')).toContainText('DigiLocker record not checked')
  await expect(page.locator('#qrReport')).toContainText('certificate number and roll number')
  await expect(page.locator('#qrReport img')).toHaveCount(0)
  await page.click('#qrReport summary')
  await expect(page.locator('#qrReport img')).toBeVisible()
  await expect(page.locator('#qrReport .digiLink')).toHaveAttribute(
    'href',
    'https://www.digilocker.gov.in/web/about/faq',
  )
  if (process.env.CV_CAPTURE)
    await page.locator('#result').screenshot({ path: '/workspace/scratch/cv-qr-preview.png' })
  const download = page.waitForEvent('download')
  await page.click('#saveReport')
  const content = readFileSync(await (await download).path(), 'utf8')
  expect(content).not.toMatch(/734321|775536|qrPreviews|data:image|digilocker.gov.in/)
  expect(JSON.parse(content).qrCheck.officialCheck).toBe(false)
  await page.setInputFiles('#file', make('CERT-234891', 28))
  await expect(page.locator('#verdictTitle')).toHaveText('QR details differ')
  await expect(page.locator('#qrReport')).toContainText('Different certificate number')
  await expect(page.locator('#qrReport img')).toHaveCount(0)
  await page.setInputFiles('#file', 'test/fixtures/signed.pdf')
  await expect(page.locator('#verdictTitle')).toHaveText('Unchanged since signing')
  await expect(page.locator('#qrReport')).toHaveCount(0)
  expect(sent).toEqual([])
})
