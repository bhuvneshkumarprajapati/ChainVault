import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { PNG } from 'pngjs'

const sample = 'assets/scan-demo.png'
const clean = 'test/fixtures/scan-clean.png'

// A small fixture with known image dimensions, no linked resources.
function pdfFixture(pages, layer = false) {
  const { width: w, height: h, data } = PNG.sync.read(readFileSync(sample))
  const pixels = deflateSync(data.filter((_, i) => i % 4 === 0)).toString('latin1')
  const ops = layer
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
  await page.goto('/#check')
  await page.setViewportSize({ width: 360, height: 870 })
  const requests = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().endsWith('mark.svg')) requests.push(r.url())
  })
  await page.context().setOffline(true)
  await page.click('#demoScan')
  const panel = page.locator('#scanReport')
  await expect(panel).toContainText('Possible local edit')
  await expect(panel).toContainText('middle right')
  await expect(page.locator('#badge')).toHaveText('Review needed')
  await expect(panel.locator('img')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  if (process.env.CV_CAPTURE)
    await page.locator('#result').screenshot({ path: '/workspace/scratch/ai-result.png' })
  const download = page.waitForEvent('download')
  await page.click('#saveReport')
  const report = JSON.parse(readFileSync(await (await download).path()))
  expect(report.ai.pages[0].status).toBe('flag')
  expect(report.ai.pages[0].preview).toBeUndefined()
  expect(JSON.stringify(report).length).toBeLessThan(3000)
  await page.setInputFiles('#file', clean)
  await page.click('#submit')
  await expect(panel).toContainText('No edit pattern detected')
  await expect(page.locator('#badge')).toHaveText('Inconclusive')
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
  await page.goto('/#check')
  await page.context().setOffline(true)
  const panel = page.locator('#scanReport')
  await page.setInputFiles('#file', pdfFixture(6))
  await page.click('#submit')
  await expect(panel).toContainText('5 of 6')
  await expect(panel).toContainText('Possible local edit')
  await page.setInputFiles('#file', pdfFixture(1, true))
  await page.click('#submit')
  await expect(panel).toContainText('Overlapping text')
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
  await page.click('#demoScan')
  await expect(page.locator('#scanReport')).toContainText('Possible local edit')
  if (process.env.CV_CAPTURE)
    await page.locator('#workspace').screenshot({ path: '/workspace/scratch/ai-workspace.png' })
})

test('a JPEG can be screened independently of an exact reference match', async ({ page }) => {
  await page.goto('/#check')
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
  await expect(page.locator('#scanReport')).toContainText('Possible local edit')
  await page.click('#remove')
  await expect(page.locator('#scanReport')).toHaveCount(0)
})
