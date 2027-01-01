import jsQR from 'jsqr'
import { compareQR } from './qr.js'

// Decode locally and retain only comparisons and a bounded, opt-in crop of
// the rendered code. Never turn the scanned data into a clickable link.
function locate(qr, w, h) {
  const { topLeftCorner, topRightCorner, bottomLeftCorner, bottomRightCorner } = qr.location
  const pts = [topLeftCorner, topRightCorner, bottomLeftCorner, bottomRightCorner]
  const xs = pts.map((v) => v.x),
    ys = pts.map((v) => v.y)
  const x = Math.max(0, Math.floor(Math.min(...xs))),
    y = Math.max(0, Math.floor(Math.min(...ys)))
  const width = Math.min(w, Math.ceil(Math.max(...xs))) - x,
    height = Math.min(h, Math.ceil(Math.max(...ys))) - y
  if (!(width >= 14 && height >= 14)) return null
  return { x, y, width, height }
}
async function crop(canvas, box) {
  const { x, y, width, height } = box
  const side = Math.max(width, height),
    scale = Math.min(4, 600 / side)
  const padded = Math.ceil(side * scale * 1.4)
  const display = new OffscreenCanvas(padded, padded)
  const ctx = display.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, padded, padded)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(
    canvas,
    x,
    y,
    width,
    height,
    (padded - width * scale) / 2,
    (padded - height * scale) / 2,
    width * scale,
    height * scale,
  )
  return display.convertToBlob({ type: 'image/png' })
}

export async function readCodes(ctx, rgba, printed, allowCrop, pdf, patch) {
  const codes = [],
    positions = []
  const previews = []
  const canvas = ctx.canvas
  async function scan(source, data, dx = 0, dy = 0, factor = 1, limit = 4) {
    const { width: w, height: h } = source
    for (let i = 0; i < limit && codes.length < 4; i++) {
      const qr = jsQR(data, w, h, { inversionAttempts: i === 0 ? 'attemptBoth' : 'dontInvert' })
      if (!qr) break
      const box = locate(qr, w, h)
      if (!box) break
      const x = dx + (box.x + box.width / 2) / factor,
        y = dy + (box.y + box.height / 2) / factor
      if (!positions.some((pos) => Math.abs(pos.x - x) < pos.r && Math.abs(pos.y - y) < pos.r)) {
        positions.push({ x, y, r: (Math.max(box.width, box.height) / factor) * 0.45 })
        codes.push(compareQR(qr.data, printed))
        if (allowCrop && previews.length < 2) {
          try {
            previews.push(await crop(source, box))
          } catch {
            /* Preview is optional. */
          }
        }
      }
      // Mask the first code only on a local pixel copy to find other codes.
      if (i + 1 < limit) {
        if (i === 0) data = data.slice()
        for (let row = box.y; row < box.y + box.height; row++) {
          const a = (row * w + box.x) * 4
          data.fill(255, a, a + box.width * 4)
        }
      }
    }
  }
  try {
    await scan(canvas, rgba)
    // Low-resolution page rendering can lose fine modules of secure codes.
    // Re-render a few small square image regions at higher resolution, using
    // the final PDF composition so hidden source images are never consulted.
    if (pdf) {
      const { page, viewport, squares } = pdf
      for (const r of squares) {
        if (codes.length >= 4) break
        const { x, y, w, h } = r
        if (positions.some((p) => Math.abs(p.x - x) < w / 2 && Math.abs(p.y - y) < h / 2)) continue
        const side = Math.max(w, h) * 1.15,
          factor = 640 / side
        const dx = x - side / 2,
          dy = y - side / 2
        const tile = new OffscreenCanvas(640, 640)
        const c = tile.getContext('2d', { willReadFrequently: true })
        await page.render({
          canvasContext: c,
          viewport,
          transform: [factor, 0, 0, factor, -dx * factor, -dy * factor],
        }).promise
        await scan(tile, c.getImageData(0, 0, 640, 640).data, dx, dy, factor, 1)
      }
    }
  } catch {
    return { qr: codes.length > 0, codes, qrError: true, qrPreviews: previews }
  }
  // A QR on the page should only suppress a patch overlapping that code.
  const overlaps = (patch) =>
    positions.some(
      ({ x, y, r }) =>
        Math.abs(x - (patch.x * canvas.width) / 100) <
          r * 1.25 + (patch.width * canvas.width) / 200 &&
        Math.abs(y - (patch.y * canvas.height) / 100) <
          r * 1.25 + (patch.height * canvas.height) / 200,
    )
  return {
    qr: codes.length > 0,
    codes,
    qrPreviews: previews,
    patchIsQR: patch ? overlaps(patch) : undefined,
  }
}
