import { test, expect } from '@playwright/test'
import { createHmac, randomBytes, createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { handleDigi } from '../server/digilocker.js'

// Exercise the real cookie, popup, redirect, BroadcastChannel and comparison paths
// over intercepted HTTPS. The identity provider and all issued files are fixtures.
test('one local PDF, consent, exact match, selection, different bytes and denial', async ({
  page,
  context,
}) => {
  const origin = 'https://chainvault.test'
  const callback = origin + '/api/digilocker/callback'
  const env = {
    DIGILOCKER_CLIENT_ID: 'test',
    DIGILOCKER_CLIENT_SECRET: randomBytes(24).toString('hex'),
    DIGILOCKER_REDIRECT_URI: callback,
  }
  const pdf = readFileSync('assets/sample.pdf')
  const fingerprint = createHash('sha256').update(pdf).digest('hex')
  const doc = {
    name: 'Sample certificate',
    issuer: 'Test board',
    type: 'file',
    uri: 'in.gov.test-HSCER-123456',
    mime: 'application/pdf',
  }
  let mode = 'one'
  const requested = []
  const transport = async (url) => {
    if (url.endsWith('/token'))
      return Response.json({ token_type: 'Bearer', access_token: 'private', expires_in: 600 })
    if (url.endsWith('/revoke')) return new Response()
    if (url.endsWith('/issued'))
      return Response.json({
        items:
          mode === 'one'
            ? [doc]
            : [doc, { ...doc, name: 'Other PDF', uri: 'in.gov.test-HSCER-222222' }],
      })
    const content = url.endsWith(doc.uri) ? pdf : Buffer.from('%PDF-1.7\nOther PDF')
    return new Response(content, {
      headers: {
        'content-type': 'application/pdf',
        hmac: createHmac('sha256', env.DIGILOCKER_CLIENT_SECRET).update(content).digest('base64'),
      },
    })
  }
  await context.route('https://**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === 'https://api.digitallocker.gov.in') {
      const query = mode === 'denied' ? 'error=access_denied' : 'code=fixture'
      return route.fulfill({
        contentType: 'text/html',
        body:
          '<script>location.replace(' +
          JSON.stringify(callback + '?' + query + '&state=' + url.searchParams.get('state')) +
          ')</script>',
      })
    }
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: readFileSync('index.html', 'utf8').replace(
          '<html lang="en">',
          '<html lang="en" data-registry="server">',
        ),
      })
    if (url.pathname === '/api/session')
      return route.fulfill({ json: { issuer: null, digilocker: true, time: 1700000000 } })
    if (url.pathname.startsWith('/api/digilocker/')) {
      requested.push(url.pathname)
      const headers = await request.allHeaders()
      expect(request.postData()).toBeNull()
      expect(JSON.stringify(headers) + url.href).not.toContain(fingerprint)
      const result = await handleDigi(url, request.method(), new Headers(headers), env, transport)
      // Playwright does not intercept the next hop of an HTTP redirect.
      if (result.status === 303) {
        expect(result.headers.get('location')).toBe('/api/digilocker/finished')
        return route.fulfill({
          contentType: 'text/html',
          headers: { 'set-cookie': result.headers.get('set-cookie') },
          body: '<script>location.replace("/api/digilocker/finished")</script>',
        })
      }
      return route.fulfill({
        status: result.status,
        headers: Object.fromEntries(result.headers),
        body: await result.text(),
      })
    }
    if (/^\/(assets\/[-a-zA-Z0-9.]+|app.css|app.min.js)$/.test(url.pathname))
      return route.fulfill({ path: url.pathname.slice(1) })
    return route.abort()
  })
  await page.goto(origin + '/#verify')
  await page.setInputFiles('#file', 'assets/sample.pdf')
  await expect(page.locator('#digiStart')).toBeVisible()
  expect(requested).toEqual([])
  await page.click('#digiStart')
  await expect(page.locator('#verdictTitle')).toHaveText('Matches DigiLocker issued PDF')
  expect(await page.evaluate(() => document.cookie)).not.toContain('cv-digi')
  mode = 'two'
  await page.click('#digiStart')
  const select = page.getByLabel('Issued certificate')
  await expect(select).toBeVisible()
  await select.selectOption({ index: 2 })
  await page.getByRole('button', { name: 'Compare PDF' }).click()
  await expect(page.locator('#verdictTitle')).toHaveText('PDF differs from DigiLocker copy')
  mode = 'denied'
  await page.click('#digiStart')
  await expect(page.locator('#digiPanel')).toContainText('declined')
  await page.setInputFiles('#file', 'assets/scan-original.png')
  await expect(page.locator('#digiPanel')).toHaveCount(0)
})
