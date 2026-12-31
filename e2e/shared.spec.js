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
  server = createApp({ store, origin })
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
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(origin + '/#issue')
  await expect(page.locator('#access')).toBeVisible()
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
  const qr = page.waitForEvent('download')
  await page.click('#save')
  const png = PNG.sync.read(readFileSync(await (await qr).path()))
  const link = jsQR(new Uint8ClampedArray(png.data), png.width, png.height).data
  expect(link).toBe(origin + '/#proof/' + digest + '/server')
  await page.reload()
  await expect(page.locator('#signedIn')).toHaveText('College')
  const verifier = await browser.newPage({ viewport: { width: 390, height: 880 } })
  await verifier.goto(link)
  await expect(verifier.locator('#badge')).toHaveText('Active')
  await expect(verifier.locator('#data')).toContainText('College')
  await expect(verifier.locator('#revoke')).toBeHidden()
  expect(await verifier.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await verifier.setInputFiles('#file', sample)
  await verifier.click('#submit')
  await expect(verifier.locator('#data')).toContainText('Hashes match')
  await page.click('nav a[href="#audit"]')
  await page.click('.record')
  await page.click('#revoke')
  await page.fill('#reason', 'Reissued')
  await page.locator('#revokeForm button').click()
  await expect(page.locator('#badge')).toHaveText('Revoked')
  await verifier.reload()
  await expect(verifier.locator('#badge')).toHaveText('Revoked')
  await expect(verifier.locator('#data')).toContainText('Reissued')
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
  await page.goto(origin)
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
