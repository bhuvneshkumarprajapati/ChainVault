import model from './scan-model.json' with { type: 'json' }

const failed = 'Could not read this file. Try an unlocked PDF, a JPG or a PNG of the page.'
const unscanned = (message) => ({ status: 'Unavailable', message, pages: [], model: model.version })
function scan(bytes, mime) {
  return new Promise((resolve) => {
    let worker, url, timer
    function finish(result) {
      clearTimeout(timer)
      worker?.terminate()
      if (url) URL.revokeObjectURL(url)
      resolve(result)
    }
    try {
      // Replaced with the bundled scanner by scripts/build.js.
      url = URL.createObjectURL(new Blob([__CV_SCAN_WORKER__], { type: 'text/javascript' }))
      worker = new Worker(url, { type: 'module' })
      timer = setTimeout(() => finish(unscanned('Scan timed out. Try one page at a time.')), 18000)
      worker.onerror = (e) => {
        e.preventDefault()
        finish(
          unscanned('The local scanner could not start. Try a current Chrome or Edge browser.'),
        )
      }
      worker.onmessage = ({ data }) => {
        if (data.type === 'screened') finish(data.result || unscanned(failed))
      }
      const copy = bytes.slice()
      worker.postMessage({ bytes: copy, mime }, [copy.buffer])
    } catch {
      finish(unscanned('The scanner is unavailable in this browser. Other file checks still work.'))
    }
  })
}
export function summarize({ pages, total }) {
  const analyzed = pages.filter((p) => p.status === 'flag' || p.status === 'clear').length
  const flags = pages.filter((p) => p.status === 'flag' || p.layer)
  if (pages.every((p) => p.status === 'unavailable' && !p.layer))
    return { ...unscanned(failed), pages, total, analyzed }
  const status = flags.some((p) => p.status === 'flag')
    ? 'Possible local edit'
    : flags.length
      ? 'Overlapping text'
      : analyzed
        ? 'No edit pattern detected'
        : 'Insufficient detail'
  const message = flags.length
    ? 'Check the marked area with the issuer. Compression, OCR and legitimate corrections can also cause these patterns.'
    : analyzed
      ? 'The model found no matching texture anomaly in the areas it could assess. A clean scan cannot prove authenticity.'
      : 'The model needs textured paper with dark print. Digital pages, small images and smooth scans may have too little evidence.'
  return { model: model.version, status, message, analyzed, total, pages }
}

// Bound the decoded source before allocating the browser bitmap.
function dimensions(bytes, mime) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (mime === 'image/png') {
    if (
      bytes.length < 24 ||
      data.getUint32(0) !== 0x89504e47 ||
      data.getUint32(4) !== 0x0d0a1a0a ||
      data.getUint32(12) !== 0x49484452
    )
      return null
    return [data.getUint32(16), data.getUint32(20)]
  }
  if (bytes[0] !== 255 || bytes[1] !== 216) return null
  for (let i = 2; i + 9 < bytes.length; ) {
    if (bytes[i++] !== 255) return null
    while (bytes[i] === 255) i++
    if (i + 8 > bytes.length) return null
    const tag = bytes[i++]
    const size = data.getUint16(i)
    if (size < 2 || size + i > bytes.length || tag === 0xda) return null
    if ([0xc0, 0xc1, 0xc2].includes(tag) && size >= 8)
      return [data.getUint16(i + 5), data.getUint16(i + 3)]
    i += size
  }
  return null
}

export async function screen(file, format) {
  const mime = format.pdf
    ? 'application/pdf'
    : format.kind === 'PNG'
      ? 'image/png'
      : format.kind === 'JPEG'
        ? 'image/jpeg'
        : ''
  if (!mime)
    return unscanned(
      'AI screening supports PDF, JPG and PNG. Export a page as an image to screen it.',
    )
  if (mime !== 'application/pdf') {
    const dims = dimensions(file.bytes, mime)
    if (!dims || !dims[0] || !dims[1]) return unscanned(failed)
    if (dims[0] * dims[1] > 24000000 || Math.max(...dims) > 32767)
      return unscanned('Choose an image under 24 megapixels and 32,768 pixels per side.')
  }
  const result = await scan(file.bytes, mime)
  return result.status ? result : summarize(result)
}

// Keep visual findings independent from proof of file identity or signatures.
export function attachScreen(report, ai) {
  const flag = ai.pages.some((page) => page.status === 'flag' || page.layer)
  if (!flag || report.state !== 'Inconclusive') return { ...report, ai }
  return {
    ...report,
    ai,
    state: 'Review needed',
    tone: 'warning',
    reason:
      'A visual check flagged part of this document. Only the issuer can confirm the details.',
  }
}
