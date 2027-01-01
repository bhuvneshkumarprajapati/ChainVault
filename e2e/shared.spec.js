import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { PNG } from 'pngjs'
import jsQR from 'jsqr'
import { openStore } from '../server/store.js'
import { createApp } from '../server/http.js'

const origin = 'http://127.0.0.1:18180'
const sample = 'assets/sample.pdf'
const digest = '0x' + createHash('sha256').update(readFileSync(sample)).digest('hex')
let store, server, key
test.beforeAll(async () => {
  store = openStore(':memory:')
  key = store.provision('College')
  server = await createApp({ store, origin })
  server.listen(18180, '127.0.0.1')
  await once(server, 'listening')
})
test.afterAll(async () => {
  await new Promise((resolve) => server.close(resolve))
  store.close()
})

async function signIn(page) {
  await page.click('#authButton')
  await page.fill('#issuerName', 'College')
  await page.fill('#issuerKey', key)
  await page.locator('#signinForm button').click()
  await expect(page.locator('#signedIn')).toHaveText('College')
}
test('shared issuance and QR verification in a different browser profile', async ({
  page,
  browser,
}) => {
  // This test spans three browser profiles, two PDF scans and a full issue/revoke cycle.
  test.setTimeout(75000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(origin + '/#issue')
  await expect(page.locator('#access')).toBeVisible()
  await page.click('#chainBar')
  await expect(page.locator('#proofData')).toContainText('Chain ID 883301')
  await page.click('#proofDialog .close')
  await signIn(page)
  const writes = []
  page.on('request', (req) => {
    if (req.method() === 'POST') writes.push(req.postDataJSON())
  })
  await page.setInputFiles('#file', sample)
  await page.click('#submit')
  await expect(page.locator('#badge')).toHaveText('Active')
  expect(writes).toEqual([
    { digest },
    { digest, docType: 'Certificate', expiresAt: 0, cid: '' },
    { digest },
  ])
  await expect(page.locator('#viewProof')).toContainText('Signature verified · Block #2')
  if (process.env.CV_CAPTURE)
    await page.screenshot({ path: '/tmp/cv-verified.png', fullPage: true })
  await page.click('#viewProof')
  await expect(page.locator('#proofData')).toContainText('Issued · Block #2')
  if (process.env.CV_CAPTURE) await page.screenshot({ path: '/tmp/cv-proofnew.png' })
  const proofDownload = page.waitForEvent('download')
  await page.click('#downloadProof')
  const saved = JSON.parse(readFileSync(await (await proofDownload).path(), 'utf8'))
  expect(saved.proof.issue.transaction).toMatch(/^0x[a-f0-9]{64}$/)
  await page.click('#proofDialog .close')
  const qr = page.waitForEvent('download')
  await page.click('#save')
  const png = PNG.sync.read(readFileSync(await (await qr).path()))
  const link = jsQR(new Uint8ClampedArray(png.data), png.width, png.height).data
  expect(link).toBe(origin + '/#proof/' + digest + '/server/' + saved.proof.contract)
  await page.reload()
  await expect(page.locator('#signedIn')).toHaveText('College')
  const verifier = await browser.newPage({ viewport: { width: 390, height: 880 } })
  await verifier.goto(link)
  await expect(verifier.locator('#badge')).toHaveText('Active')
  await expect(verifier.locator('#verdictTitle')).toHaveCount(0)
  await expect(verifier.locator('#data')).toContainText('College')
  await expect(verifier.locator('#revoke')).toBeHidden()
  expect(await verifier.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await verifier.setInputFiles('#file', sample)
  await verifier.click('#submit')
  await expect(verifier.locator('#data')).toContainText('Hashes match')
  await expect(verifier.locator('#verdictTitle')).toHaveText('Original document verified')
  await expect(verifier.locator('#verdictReason')).toContainText('College')
  await page.click('nav a[href="#audit"]')
  await expect(page.locator('#lookupCount')).toHaveText('2')
  await expect(page.locator('#activeCount')).toHaveText('1')
  const guest = await browser.newPage()
  await guest.goto(origin + '/#verify')
  await guest.setInputFiles('#file', sample)
  await expect(guest.locator('#verdictTitle')).toHaveText('No clear signs of editing')
  await expect(guest.locator('#digiPanel')).toContainText('DigiLocker comparison unavailable')
  await expect(guest.locator('#digiStart')).toHaveCount(0)
  const sent = guest.waitForRequest((r) => r.url() === origin + '/api/verify')
  await guest.click('#issuerLookup')
  expect((await sent).postDataJSON()).toEqual({ digest })
  await expect(guest.locator('#verdictTitle')).toHaveText('Original document verified')
  await expect(guest.locator('#verdictReason')).toContainText('College')
  await expect(guest.locator('#localReport')).not.toContainText('IssuerUnverified')
  await expect(guest.locator('#save')).toBeHidden()
  if (process.env.CV_CAPTURE) await page.screenshot({ path: '/tmp/cv-auditnew.png' })
  await page.click('.record')
  await page.click('#revoke')
  await page.fill('#reason', 'Reissued')
  await page.locator('#revokeForm button').click()
  await expect(page.locator('#badge')).toHaveText('Revoked')
  await guest.click('#issuerLookup')
  await expect(guest.locator('#verdictTitle')).toHaveText('Not verified')
  await expect(guest.locator('#verdictReason')).toContainText('revoked')
  await guest.close()
  await verifier.reload()
  await expect(verifier.locator('#badge')).toHaveText('Revoked')
  await expect(verifier.locator('#data')).toContainText('Reissued')
  await verifier.click('#viewProof')
  await expect(verifier.locator('#proofData')).toContainText('Revoked · Block #3')
  await expect(verifier.locator('#proofData')).toContainText(saved.proof.issue.transaction)
  await verifier.click('#proofDialog .close')
  await verifier.setInputFiles('#file', sample)
  await verifier.click('#submit')
  await expect(verifier.locator('#verdictTitle')).toHaveText('Not verified')
  await expect(verifier.locator('#verdictReason')).toContainText('revoked')
  await verifier.goto(origin + '/#proof/' + digest + '/server/0x' + '0'.repeat(40))
  await expect(verifier.locator('#notice')).toContainText('different contract')
  await verifier.click('nav a[href="#audit"]')
  await expect(verifier.locator('#access')).toBeVisible()
  await verifier.close()
  await page.click('nav a[href="#audit"]')
  const log = page.waitForEvent('download')
  await page.click('#exportHistory')
  const events = JSON.parse(readFileSync(await (await log).path(), 'utf8'))
  expect(events.map((e) => e.action)).toEqual(['issued', 'revoked'])
  await page.click('#authButton')
  await expect(page.locator('#access')).toBeVisible()
  await expect(page.locator('.record')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('#access')).toBeVisible()
  expect(errors).toEqual([])
})
test('switches registries explicitly and never falls back on failed requests', async ({ page }) => {
  await page.goto(origin + '/#evidence')
  await expect(page.locator('#networkName')).toHaveText('Shared registry')
  await page.click('#network')
  await page.click('#local')
  await expect(page.locator('#networkName')).toHaveText('Browser demo')
  await page.fill('#expected', digest)
  await page.click('#submit')
  await expect(page.locator('#badge')).toHaveText('Unregistered')
  await page.click('#network')
  await page.click('#shared')
  await page.route('**/api/verify', (route) => route.abort())
  await page.fill('#expected', digest)
  await page.click('#submit')
  await expect(page.locator('#notice')).toContainText('Cannot reach')
  await expect(page.locator('#badge')).toHaveText('Waiting')
})

test('the browser rejects a record with a modified issuer before displaying Active', async ({
  page,
}) => {
  const hash = '0x' + 'a7'.repeat(32)
  await page.goto(origin + '/#issue')
  await signIn(page)
  const result = await page.request.post(origin + '/api/records', {
    headers: { 'X-ChainVault': '1', 'X-Issuer': 'College' },
    data: { digest: hash, docType: 'Contract' },
  })
  expect(result.status()).toBe(201)
  await page.route('**/api/verify', async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    json.record.issuer = 'AnotherCollege'
    await route.fulfill({ response, json })
  })
  await page.goto(origin + '/#proof/' + hash + '/server')
  await expect(page.locator('#notice')).toContainText('Blockchain proof mismatch')
  await expect(page.locator('#badge')).toHaveText('Waiting')
  await expect(page.locator('#viewProof')).toBeHidden()
})

test('private contact requests reach the issuer inbox, can be resolved and stay out of the public UI', async ({
  page,
}) => {
  await page.goto(origin)
  await expect(page.locator('#contactLink')).toBeVisible()
  for (const width of [1440, 390, 320, 768, 1024]) {
    await page.setViewportSize({ width, height: width === 1440 ? 940 : 850 })
    await page.evaluate(() => document.fonts.ready)
    if (process.env.CV_CAPTURE) await page.screenshot({ path: '/tmp/home' + width + '.png' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await page.setViewportSize({ width: 390, height: 850 })
  await page.click('#contactLink')
  await page.fill('#contactForm [name=name]', 'Example contact')
  await page.fill('#contactForm [name=email]', 'test@example.org')
  await page.fill('#contactForm textarea', 'Please check my certificate. <b>test</b>')
  await page.click('#contactForm button')
  await expect(page.locator('#sent')).toBeVisible()
  await page.click('#contactDialog .close')
  await page.click('#issuerMode')
  await signIn(page)
  await page.click('nav a[href="#audit"]')
  await expect(page.locator('#pendingCount')).toContainText('1 open')
  await page.click('#openInbox')
  await expect(page.locator('#messages')).toContainText('<b>test</b>')
  await page.click('#messages button')
  await expect(page.locator('#messages button')).toHaveText('Reopen')
  await page.click('#mailDialog .close')
  await expect(page.locator('#pendingCount')).toContainText('0 open')
  await page.click('#authButton')
  await expect(page.locator('#overview')).toBeHidden()
  await expect(page.locator('#messages')).toBeEmpty()
})

test('device-only checks never send a fingerprint and an unavailable registry keeps the local result', async ({
  page,
}) => {
  await page.goto(origin + '/#compare')
  await expect(page.locator('#includeRegistry')).not.toBeChecked()
  const posts = []
  page.on('request', (r) => {
    if (r.method() === 'POST') posts.push(r.postDataJSON())
  })
  await page.setInputFiles('#file', sample)
  await page.setInputFiles('#original', sample)
  await page.click('#submit')
  await expect(page.locator('#badge')).toHaveText('Exact match')
  expect(posts).toEqual([])
  await page.route('**/api/verify', (route) => route.abort())
  await page.check('#includeRegistry')
  await page.click('#submit')
  await expect(page.locator('#badge')).toHaveText('Exact match')
  await expect(page.locator('#data')).toContainText('Registry result unavailable')
  expect(posts).toEqual([{ digest }])
})

test('guest single-file screening never calls the shared registry or sends document data', async ({
  page,
}) => {
  await page.goto(origin + '/#verify')
  await expect(page.locator('#singleMode')).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('#authButton')).toBeHidden()
  await expect(page.locator('#originalRow')).toBeHidden()
  await expect(page.locator('#lookupOption')).toBeHidden()
  const outgoing = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().endsWith('mark.svg')) outgoing.push(r.url())
  })
  if (process.env.CV_CAPTURE)
    await page.screenshot({ path: '/workspace/scratch/single-initial.png' })
  await page.setInputFiles('#file', 'assets/scan-original.png')
  await expect(page.locator('#verdictTitle')).toHaveText('No clear signs of editing')
  await page.setInputFiles('#file', 'assets/scan-demo.png')
  await expect(page.locator('#verdictTitle')).toHaveText('Possible text replacement')
  expect(outgoing).toEqual([])
  await page.click('#issuerLookup')
  await expect(page.locator('#localReport')).toContainText('No match here')
  await expect(page.locator('#verdictTitle')).toHaveText('Possible text replacement')
  await page.route('**/api/verify', (r) => r.abort())
  await page.click('#issuerLookup')
  await expect(page.locator('#localReport')).toContainText('Lookup failed')
  await page.setInputFiles('#file', 'assets/scan-original.png')
  await expect(page.locator('#localReport')).not.toContainText('Lookup failed')
})
