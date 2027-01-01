import model from './scan-model.json' with { type: 'json' }
import { textPatch } from './patch.js'
import { hasBand } from './bands.js'
import { windows } from './texture.js'

// The split thresholds and leaf weights are learned by ml/train.py. A score is
// used only to select regions. It is not a probability of document fraud.
function candidate(features) {
  let sum = model.bias
  for (const tree of model.trees) {
    let node = tree[0]
    while (node.length > 1) node = tree[features[node[0]] <= node[1] ? node[2] : node[3]]
    sum += node[0]
  }
  return sum >= Math.log(model.threshold / (1 - model.threshold))
}

export function scanPixels(gray, width, height) {
  if (width * height !== gray.length || Math.min(width, height) < 144)
    return { status: 'limited', windows: 0 }
  const rows = windows(gray, width, height)
  const hits = new Map()
  let region
  for (const { x, y, features } of rows) {
    if (!candidate(features)) continue
    // Only flag if a neighboring, overlapping window corroborates this one.
    for (const [dx, dy] of [
      [-16, 0],
      [-16, -16],
      [0, -16],
      [16, -16],
    ]) {
      if (!hits.has((y + dy) * width + x + dx)) continue
      const strength = Math.abs(features[18] - 1)
      if (region && region.strength >= strength) continue
      region = {
        x: x + dx / 2,
        y: y + dy / 2,
        strength,
        reason: features[18] < 0.75 ? 'smoother' : features[18] > 1.25 ? 'rougher' : 'different',
      }
    }
    hits.set(y * width + x, true)
  }
  if (!region) return { status: rows.length < 6 ? 'limited' : 'clear', windows: rows.length }
  const band = hasBand(gray, width, height, region.x, region.y)
  const patch =
    band && region.reason === 'smoother' && textPatch(gray, width, height, region.x, region.y)
  return {
    status: 'flag',
    windows: rows.length,
    reason: region.reason,
    band,
    patch: patch || undefined,
    x: Math.round((region.x / width) * 100),
    y: Math.round((region.y / height) * 100),
  }
}

// An auxiliary PDF layout check. Compare distinct text runs in almost the
// same place. Do not expose their contents, which could include redactions.
export function overlap(items, viewport) {
  const lines = new Map()
  for (const item of items.slice(0, 5000)) {
    const text = item.str?.trim()
    if (!text || text.length < 2 || item.width < 8 || item.height < 4) continue
    const [a, b, c, d, x, y] = item.transform
    if (a <= 0 || d <= 0 || Math.abs(b) + Math.abs(c) > 0.05) continue
    const key = Math.floor(y / 5)
    for (const k of [key - 1, key, key + 1]) {
      for (const r of lines.get(k) || []) {
        if (Math.abs(y - r.y) > Math.min(4, item.height * 0.23)) continue
        if (Math.abs(r.h - item.height) > r.h * 0.3 || text === r.text) continue
        const width = Math.min(x + item.width, r.x + r.w) - Math.max(x, r.x)
        if (width < 0.7 * Math.max(item.width, r.w)) continue
        const [px, py] = viewport.convertToViewportPoint(
          Math.max(x, r.x) + width / 2,
          y + item.height / 2,
        )
        if (px < 0 || py < 0 || px >= viewport.width || py >= viewport.height) continue
        return {
          x: Math.round((px / viewport.width) * 100),
          y: Math.round((py / viewport.height) * 100),
        }
      }
    }
    if (!lines.has(key)) lines.set(key, [])
    const line = lines.get(key)
    if (line.length < 80) line.push({ x, y, w: item.width, h: item.height, text })
  }
  return null
}
