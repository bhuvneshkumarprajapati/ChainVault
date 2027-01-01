// No local document data is included in any request. Only the selected opaque item
// ID and this tab's random flow identifier go back to the same-origin backend.
async function request(action, flow, item) {
  const headers = { 'X-ChainVault': '1' }
  if (flow) headers['X-DigiLocker-Flow'] = flow
  if (item) headers['X-DigiLocker-Item'] = item
  const response = await fetch('/api/digilocker/' + action, {
    method: 'POST',
    headers,
    cache: 'no-store',
    mode: 'same-origin',
    redirect: 'error',
    keepalive: action === 'cancel',
    signal: AbortSignal.timeout(50000),
  })
  const data = await response.json()
  if (!response.ok) throw Error(data.error)
  return data
}

const errors = {
  denied: 'DigiLocker approval was declined. No new comparison was made.',
  empty:
    'No issued PDF was shared. Choose an issued certificate in DigiLocker and allow access to it.',
  expired: 'The DigiLocker session expired or another tab started a check.',
  setup: 'DigiLocker access is unavailable on this site.',
  selection: 'That issued PDF is no longer available. Start a new check.',
  popup: 'Allow a new tab for DigiLocker sign-in and try again.',
}

export function digiPanel(area, enabled, element, report, digest, complete) {
  const panel = element('section', undefined, 'digiPanel')
  panel.id = 'digiPanel'
  area.append(panel)
  const heading = element('h4', 'DigiLocker')
  const message = element('p')
  message.setAttribute('role', 'status')
  const controls = element('div')
  panel.append(heading, message, controls)
  if (!enabled) {
    heading.textContent = 'DigiLocker comparison unavailable'
    message.textContent =
      'This site needs approved DigiLocker access. You can scan a secure QR with the DigiLocker app to check the certificate details.'
    return
  }
  let flow,
    channel,
    timer,
    closed = false,
    pending = false
  function button(label, click) {
    const b = element('button', label, 'outline')
    b.type = 'button'
    b.onclick = click
    controls.append(b)
    return b
  }
  function clean() {
    channel?.close()
    clearTimeout(timer)
    window.removeEventListener('pagehide', cancel)
    if (flow) request('cancel', flow).catch(() => {})
    flow = null
    closed = true
  }
  function cancel() {
    clean()
    reset('Comparison cancelled.')
  }
  function reset(reason) {
    controls.replaceChildren()
    message.textContent =
      (reason ? reason + ' ' : '') +
      'Sign in to DigiLocker and approve access. ChainVault reads the list of issued documents and one PDF for comparison. If several PDFs are available, you choose one. Your file stays here.'
    button(report.digilocker ? 'Compare again' : 'Compare with DigiLocker', start).id = 'digiStart'
  }
  function fail(error) {
    clean()
    reset(errors[error.message] || 'DigiLocker could not complete the check. Try again later.')
  }
  function wait() {
    message.textContent =
      'Approve access in the DigiLocker tab. If the check doesn’t resume automatically, select Continue.'
    controls.replaceChildren()
    button('Continue', () => compare())
    button('Cancel', cancel)
  }
  async function compare(item) {
    if (closed || pending || !flow) return
    pending = true
    message.textContent = 'Checking the issued PDF with DigiLocker…'
    controls.replaceChildren()
    const active = flow
    try {
      const result = await request(item ? 'compare' : 'issued', active, item)
      if (closed || flow !== active) return
      if (result.waiting) return wait()
      channel?.close()
      if (result.items?.length) {
        message.textContent = 'Which issued certificate should ChainVault compare?'
        const select = element('select')
        select.setAttribute('aria-label', 'Issued certificate')
        const placeholder = element('option', 'Choose a certificate')
        placeholder.value = ''
        select.append(placeholder)
        for (const entry of result.items) {
          const option = element(
            'option',
            [entry.name, entry.issuer, entry.date].filter(Boolean).join(' · '),
          )
          option.value = entry.id
          select.append(option)
        }
        controls.append(select)
        const confirm = button('Compare PDF', () => compare(select.value))
        confirm.disabled = true
        select.onchange = () => {
          confirm.disabled = !select.value
        }
        button('Cancel', cancel)
        select.focus()
        return
      }
      if (!/^0x[a-f0-9]{64}$/.test(result.digest)) throw Error('unavailable')
      flow = null
      clean()
      complete(result.digest === digest)
    } catch (error) {
      if (!closed && active === flow) fail(error)
    } finally {
      pending = false
    }
  }
  async function start() {
    const popup = window.open('about:blank', '_blank')
    if (!popup) return fail(Error('popup'))
    popup.opener = null
    closed = false
    pending = false
    controls.replaceChildren()
    message.textContent = 'Opening DigiLocker…'
    try {
      const data = await request('start')
      if (closed) {
        popup.close()
        return
      }
      const url = new URL(data.url)
      if (
        url.origin !== 'https://api.digitallocker.gov.in' ||
        url.pathname !== '/public/oauth2/1/authorize' ||
        !data.flow
      )
        throw Error('unavailable')
      flow = data.flow
      if (window.BroadcastChannel) {
        channel = new BroadcastChannel('cv-digilocker')
        channel.onmessage = (e) => {
          if (e.data === 'return') compare()
        }
      }
      timer = setTimeout(() => fail(Error('expired')), 300000)
      window.addEventListener('pagehide', cancel)
      popup.location.replace(url.href)
      wait()
    } catch (error) {
      popup.close()
      if (!closed) fail(error)
    }
  }
  reset()
  return clean
}
