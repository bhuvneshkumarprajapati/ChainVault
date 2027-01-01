import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
const sample = 'assets/sample.pdf'
const hash = '0x' + createHash('sha256').update(readFileSync(sample)).digest('hex')

async function issue(page) {
  await page.locator('nav a[href="#issue"]').click()
  await page.setInputFiles('#file', sample)
  await expect(page.locator('#badge')).toHaveText('Preview')
  if (await page.isVisible('#agree')) await page.check('#agree')
  await page.click('#submit')
  await expect(page.locator('#badge')).toHaveText('Active')
}
async function revoke(page) {
  await page.click('#revoke')
  await page.fill('#reason', 'Replaced by new version')
  await page.locator('#revokeForm button').click()
  await expect(page.locator('#badge')).toHaveText('Revoked')
  await expect(page.locator('#data')).toContainText('Replaced by new version')
  await expect(page.locator('#save')).toBeHidden()
}
for (const width of [390, 1366]) {
  test('browser workflow at ' + width + 'px', async ({ page }) => {
    const errors = []
    const traffic = []
    // Chromium exposes worker startup as a GET, even for a memory-only URL.
    const workers = new Set()
    page.on('worker', (worker) => {
      if (worker.url().startsWith('blob:http://127.0.0.1:18177/')) workers.add(worker.url())
    })
    page.on('pageerror', (e) => errors.push(e.message))
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/#evidence')
    page.on('request', (r) => {
      if (r.method() !== 'GET' || r.url() !== 'http://127.0.0.1:18177/assets/mark.svg')
        traffic.push(r)
    })
    await page.setInputFiles('#file', sample)
    await page.click('#submit')
    await expect(page.locator('#badge')).toHaveText('Unregistered')
    await page.click('#issueLink')
    await issue(page)
    const receipt = page.waitForEvent('download')
    await page.click('#save')
    expect((await receipt).suggestedFilename()).toContain(hash.slice(2, 14))
    const png = PNG.sync.read(readFileSync(await (await receipt).path()))
    const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height)
    expect(decoded.data).toBe(new URL('/#proof/' + hash + '/demo', page.url()).href)
    await page.click('#submit')
    await expect(page.locator('#notice')).toContainText('Already registered')
    await page.evaluate(() => {
      location.hash = 'evidence'
    })
    await page.fill('#expected', 'a'.repeat(64))
    await page.click('#submit')
    await expect(page.locator('#badge')).toHaveText('Mismatch')
    await page.fill('#expected', hash)
    await page.click('#submit')
    await expect(page.locator('#data')).toContainText('Hashes match')
    await page.click('nav a[href="#audit"]')
    await page.fill('#query', hash)
    await page.locator('#search button').first().click()
    await page.click('.record')
    await revoke(page)
    expect(workers.size).toBe(3)
    const external = traffic.filter((r) => r.method() !== 'GET' || !workers.has(r.url()))
    expect(external.map((r) => r.url())).toEqual([])
    await page.goto(decoded.data)
    await page.reload()
    await expect(page.locator('#badge')).toHaveText('Revoked')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    expect(errors).toEqual([])
  })
}
test('errors and expiry', async ({ page }) => {
  await page.goto('/#issue')
  await page.setInputFiles('#file', {
    name: 'foo.exe',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('abc'),
  })
  await expect(page.locator('#notice')).toContainText('PDF')
  await page.setInputFiles('#file', sample)
  await page.fill('#expiry', '2001-01-01')
  await page.click('#submit')
  await expect(page.locator('#notice')).toContainText('future')
  const now = Date.now()
  await page.fill('#expiry', new Date(now + 86400000).toISOString().slice(0, 10))
  await page.click('#submit')
  await expect(page.locator('#badge')).toHaveText('Active')
  await page.clock.setFixedTime(new Date(now + 2 * 86400000))
  await page.evaluate(() => {
    location.hash = 'evidence'
  })
  await page.click('#submit')
  await expect(page.locator('#badge')).toHaveText('Expired')
  await expect(page.locator('#revoke')).toBeHidden()
  await page.click('#network')
  await page.fill('#address', '0x' + 'a'.repeat(40))
  await page.click('#connect')
  await expect(page.locator('#settings .error')).toContainText('wallet')
})
test('wallet UI deploys, issues, reopens, and revokes through Anvil', async ({ page }) => {
  // Only this test bridges RPC calls to an isolated, ephemeral development chain.
  await page.exposeFunction('rpc', async ({ method, params }) => {
    const res = await fetch('http://127.0.0.1:18549', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: method === 'eth_requestAccounts' ? 'eth_accounts' : method,
        params: params || [],
      }),
    })
    const { result, error } = await res.json()
    if (error) throw Error(error.message)
    return result
  })
  await page.addInitScript(() => {
    window.ethereum = { request: window.rpc }
  })
  await page.goto('/#evidence')
  await page.click('#network')
  await page.locator('#settings summary').click()
  await page.click('#deploy')
  await expect(page.locator('#networkName')).toHaveText('Local EVM', { timeout: 10000 })
  const address = (await page.innerText('#notice')).match(/0x[0-9a-f]{40}/i)[0]
  await issue(page)
  await expect(page.locator('#data')).toContainText('Transaction confirmed')
  await page.goto('/#proof/' + hash + '/31337/' + address)
  await page.reload()
  await expect(page.locator('#address')).toHaveValue(address)
  await page.click('#connect')
  await expect(page.locator('#badge')).toHaveText('Active')
  await page.click('nav a[href="#audit"]')
  await page.click('.record')
  await revoke(page)
})

test('standalone build works without external assets', async ({ page }) => {
  await page.route('**/portable.html', (route) =>
    route.fulfill({ path: '.artifacts/ChainVault.html', contentType: 'text/html' }),
  )
  await page.goto('/portable.html')
  await page.context().setOffline(true)
  await issue(page)
  await page.click('nav a[href="#audit"]')
  await expect(page.locator('.record')).toHaveCount(1)
})

test('home, architecture and privacy stay inside the app on mobile', async ({ page }) => {
  await page.route('https://**', (r) => r.abort())
  await page.setViewportSize({ width: 390, height: 880 })
  await page.goto('/')
  await expect(page.locator('#home')).toBeVisible()
  await page.click('nav a[href="#architecture"]')
  await expect(page.locator('#architecture')).toBeInViewport()
  await page.click('footer a[href="#privacy"]')
  await expect(page.locator('#privacy')).toHaveAttribute('open', '')
  await page.click('nav a[href="#verify"]')
  await expect(page.locator('#title')).toHaveText('Check a document for edits')
  await expect(page.locator('#home')).toBeHidden()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})
test('concurrent browser tabs cannot issue a duplicate', async ({ context, page }) => {
  const second = await context.newPage()
  const tabs = [page, second]
  await Promise.all(
    tabs.map(async (tab) => {
      await tab.goto('/#issue')
      await tab.setInputFiles('#file', sample)
      await expect(tab.locator('#badge')).toHaveText('Preview')
    }),
  )
  await Promise.all(tabs.map((tab) => tab.click('#submit')))
  await expect
    .poll(
      async () =>
        (await Promise.all(tabs.map((tab) => tab.isVisible('#notice')))).filter(Boolean).length,
    )
    .toBe(1)
  await page.goto('/#audit')
  await expect(page.locator('.record')).toHaveCount(1)
})

test('Sepolia setup requires an explicit click and never deploys on another network', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.calls = []
    window.ethereum = {
      request: async ({ method }) => {
        window.calls.push(method)
        if (method === 'eth_chainId') return '0x7a69'
        if (method === 'wallet_switchEthereumChain') return null
        throw Error('Unexpected signing request')
      },
    }
  })
  await page.goto('/#sepolia')
  await expect(page.locator('#deploy')).toHaveText('Deploy on Sepolia')
  expect(await page.evaluate(() => window.calls)).toEqual([])
  await page.click('#deploy')
  await expect(page.locator('#settings .error')).toContainText('Switch your wallet')
  expect(await page.evaluate(() => window.calls)).toContain('wallet_switchEthereumChain')
  expect(await page.evaluate(() => window.calls)).not.toContain('eth_sendTransaction')
})

test('portable file checker works without registration or a network', async ({ page }) => {
  await page.route('**/checker.html', (route) =>
    route.fulfill({ path: '.artifacts/ChainVault-Check.html', contentType: 'text/html' }),
  )
  await page.goto('/checker.html#compare')
  const requests = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url())
  })
  await page.context().setOffline(true)
  await expect(page.locator('#includeRegistry')).not.toBeChecked()
  await page.setInputFiles('#file', 'test/fixtures/signed.pdf')
  await page.click('#submit')
  await expect(page.locator('#badge')).toHaveText('Signature intact')
  await expect(page.locator('#verdictTitle')).toHaveText('Not verified')
  await page.click('#advancedProof summary')
  await page.setInputFiles('#certificate', 'test/fixtures/test-only.crt')
  await page.check('#trustReference')
  await page.click('#submit')
  await expect(page.locator('#badge')).toHaveText('Signer matched')
  await page.click('#advancedProof summary')
  if (process.env.CV_CAPTURE) await page.screenshot({ path: '/tmp/cv-check-desktop.png' })
  const download = page.waitForEvent('download')
  await page.click('#saveReport')
  const report = JSON.parse(readFileSync(await (await download).path()))
  expect(report.state).toBe('Signer matched')
  expect(report.verdict.label).toBe('Original document verified')
  expect(report.evidence.fingerprint).toMatch(/^0x[0-9a-f]{64}$/)
  await page.click('#remove')
  await expect(page.locator('#saveReport')).toBeHidden()
  await page.setViewportSize({ width: 360, height: 860 })
  await page.setInputFiles('#file', sample)
  await page.click('#submit')
  await expect(page.locator('#badge')).toHaveText('Inconclusive')
  await page.setInputFiles('#original', sample)
  await page.click('#submit')
  await expect(page.locator('#badge')).toHaveText('Exact match')
  await page.setInputFiles('#original', 'test/fixtures/signed.pdf')
  await page.click('#submit')
  await expect(page.locator('#badge')).toHaveText('Mismatch')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  if (process.env.CV_CAPTURE) await page.screenshot({ path: '/tmp/cv-check-mobile.png' })
  expect(requests).toEqual([])
})
