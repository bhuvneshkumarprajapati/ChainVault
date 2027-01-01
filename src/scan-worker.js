// This worker is built into the app. No document, model or font fetches.
import 'pdfjs-dist/build/pdf.worker.mjs'
import { getDocument } from 'pdfjs-dist/build/pdf.mjs'
import { scanPixels, overlap } from './scan.js'

const pageLimit = 5
const maxSide = 1550
const maxPixels = 24000000
self.fetch = async () => {
  throw Error('Network disabled for scan')
}
const canvasDoc = {
  fonts: self.fonts,
  createElement(tag) {
    if (tag !== 'canvas') throw Error('Unsupported PDF element')
    return new OffscreenCanvas(1, 1)
  },
}

function surface(width, height) {
  if (
    !Number.isFinite(width + height) ||
    width < 1 ||
    height < 1 ||
    Math.max(width, height) > maxSide + 1
  )
    throw Error('Page dimensions')
  const canvas = new OffscreenCanvas(Math.round(width), Math.round(height))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  return ctx
}

async function inspectPage(ctx, page, layer) {
  const { width: w, height: h } = ctx.canvas
  const data = ctx.getImageData(0, 0, w, h).data
  const gray = new Uint8Array(w * h)
  for (let i = 0; i < gray.length; i++) {
    const a = i * 4
    gray[i] = (77 * data[a] + 150 * data[a + 1] + 29 * data[a + 2]) >> 8
  }
  const result = { page, ...scanPixels(gray, w, h), layer }
  const spot = result.status === 'flag' ? result : layer
  if (spot) {
    const scale = Math.min(1, 500 / Math.max(w, h))
    const mini = surface(w * scale, h * scale)
    mini.drawImage(ctx.canvas, 0, 0, mini.canvas.width, mini.canvas.height)
    const x = (spot.x / 100) * mini.canvas.width,
      y = (spot.y / 100) * mini.canvas.height
    const rx = Math.max(25, 90 * scale),
      ry = Math.max(12, 23 * scale)
    for (const [color, weight] of [
      ['#211b38', 5],
      ['#ffb12c', 3],
    ]) {
      mini.lineWidth = weight
      mini.strokeStyle = color
      mini.strokeRect(x - rx, y - ry, rx * 2, ry * 2)
    }
    // Never export a page image in a report.
    result.preview = await mini.canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 })
  }
  return result
}

async function image(bytes, mime) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: mime }))
  try {
    if (bmp.width * bmp.height > maxPixels) throw Error('Image size')
    const factor = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
    const ctx = surface(bmp.width * factor, bmp.height * factor)
    ctx.drawImage(bmp, 0, 0, ctx.canvas.width, ctx.canvas.height)
    return { total: 1, pages: [await inspectPage(ctx, 1, null)] }
  } finally {
    bmp.close()
  }
}
async function pdf(bytes, analyze) {
  const task = getDocument({
    data: bytes,
    ownerDocument: canvasDoc,
    maxImageSize: maxPixels,
    disableAutoFetch: true,
    disableStream: true,
    disableRange: true,
    useWorkerFetch: false,
    useWasm: false,
    disableWorkerRendering: true,
    enableXfa: false,
    stopAtErrors: true,
    verbosity: 0,
  })
  try {
    const doc = await task.promise
    // Only a boolean leaves the worker. Form values can be sensitive.
    let editableFields = false
    try {
      const fields = await doc.getFieldObjects()
      const types = new Set(['text', 'checkbox', 'radiobutton', 'combobox', 'listbox'])
      editableFields = Array.from(fields?.values() || []).some((group) =>
        group.some((field) => field?.editable && !field.hidden && types.has(field.type)),
      )
    } catch {
      /* Unknown permissions do not establish read-only status. */
    }
    if (!analyze) return { editableFields }
    const pages = []
    for (let n = 1; n <= Math.min(doc.numPages, pageLimit); n++) {
      let page
      let layer = null
      try {
        page = await doc.getPage(n)
        const base = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({
          scale: Math.min(2, maxSide / Math.max(base.width, base.height)),
        })
        const ctx = surface(viewport.width, viewport.height)
        try {
          const text = await page.getTextContent()
          layer = overlap(text.items, viewport) || false
        } catch {
          /* Image analysis can still run without a text layer. */
        }
        await page.render({ canvasContext: ctx, viewport }).promise
        pages.push(await inspectPage(ctx, n, layer))
      } catch {
        pages.push({ page: n, status: 'unavailable', layer })
      } finally {
        page?.cleanup()
      }
    }
    return { total: doc.numPages, pages, editableFields }
  } finally {
    await task.destroy()
  }
}

self.onmessage = async ({ data }) => {
  try {
    const result =
      data.mime === 'application/pdf'
        ? await pdf(data.bytes, data.analyze)
        : await image(data.bytes, data.mime)
    self.postMessage({ type: 'screened', result })
  } catch {
    self.postMessage({ type: 'screened', result: null })
  }
}
