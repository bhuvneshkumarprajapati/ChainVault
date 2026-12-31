import QRCode from 'qrcode'

export function linkFor(record, registry) {
  const url = new URL(location.href)
  if (url.protocol === 'file:') return record.digest
  url.search = ''
  const source = registry.shared
    ? 'server/' + record.proof.contract
    : registry.address
      ? registry.chainId + '/' + registry.address
      : 'demo'
  url.hash = 'proof/' + record.digest + '/' + source
  return url.href
}

// A receipt points to a fresh lookup. It must never be accepted as a signed credential.
export async function download(record, registry) {
  const canvas = document.createElement('canvas')
  canvas.width = 1280
  canvas.height = 850
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#201834'
  ctx.fillRect(0, 0, 1280, 850)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(30, 30, 1220, 790)
  function line(y, text, font = '24px monospace', color = '#211834', width = 1100) {
    ctx.font = font
    ctx.fillStyle = color
    ctx.fillText(text, 82, y, width)
  }
  line(116, 'ChainVault    /    Registry receipt', 'bold 40px sans-serif')
  line(
    180,
    registry.shared
      ? 'Shared registry • ' + location.host
      : registry.address
        ? registry.label + ' test record'
        : 'Browser demo • local record only',
    'bold 27px sans-serif',
    '#6032ce',
  )
  line(238, 'Document type   ' + record.docType, undefined, undefined, 700)
  line(288, 'Issued          ' + new Date(record.issuedAt * 1000).toISOString())
  line(
    338,
    'Expires         ' +
      (record.expiresAt ? new Date(record.expiresAt * 1000).toISOString() : 'No expiry'),
  )
  line(388, 'Issuer          ' + (record.issuer || registry.issuer), undefined, undefined, 740)
  line(
    438,
    'Registry        ' +
      (registry.shared ? location.host : registry.address || 'Originating browser profile'),
    undefined,
    undefined,
    740,
  )
  line(517, 'SHA-256', 'bold 21px sans-serif', '#6032ce')
  line(560, record.digest)
  if (record.proof)
    line(
      603,
      'Local EVM block ' + record.proof.issue.height + '   ' + record.proof.issue.transaction,
      '19px monospace',
      '#6032ce',
    )
  line(653, 'Check current status before relying on this receipt.', 'bold 27px sans-serif')
  line(
    704,
    location.protocol === 'file:'
      ? 'QR contains the fingerprint. Paste it in the original registry to recheck the record.'
      : registry.shared
        ? 'Scan to check the current record. Confirm the website and issuer independently.'
        : registry.address
          ? 'Verify the contract address with the issuer. The QR opens a registry lookup.'
          : 'The QR works only in the original browser and site with its local data intact.',
    '23px sans-serif',
  )
  line(
    750,
    'This image cannot establish authenticity or current registry status.',
    '23px sans-serif',
  )
  const qr = document.createElement('canvas')
  await QRCode.toCanvas(qr, linkFor(record, registry), { width: 340, margin: 4 })
  ctx.drawImage(qr, 865, 130)
  const a = document.createElement('a')
  a.href = canvas.toDataURL('image/png')
  a.download = 'ChainVault-' + record.digest.slice(2, 14) + '.png'
  a.click()
}
