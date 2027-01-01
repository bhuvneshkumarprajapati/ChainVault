// A window describes the light paper around dark strokes. Ignore strong
// edges when estimating the high-frequency background texture.
const size = 32
const step = size / 2
function patch(pixels, width, x, y) {
  let count = 0,
    bright = 0,
    light = 0,
    variation = 0,
    flat = 0,
    ink = 0,
    edge = 0
  for (let j = 1; j < size - 1; j++) {
    let i = (y + j) * width + x + 1
    for (let k = 1; k < size - 1; k++, i++) {
      const c = pixels[i]
      const a = pixels[i - 1],
        b = pixels[i + 1],
        u = pixels[i - width],
        d = pixels[i + width]
      if (c < 144) ink++
      const diff = Math.max(c, a, b, u, d) - Math.min(c, a, b, u, d)
      if (diff > 65) edge++
      if (c < 155 || diff > 44) continue
      count++
      light += c
      bright += c === 255
      const r = Math.abs(4 * c - a - b - u - d)
      variation += Math.min(50, r)
      if (r < 2) flat++
    }
  }
  if (count < 370) return null
  return [variation / count, flat / count, light / count, bright / count, ink / 900, edge / 900]
}

function median(values) {
  values.sort((a, b) => a - b)
  return values[values.length >> 1]
}

// The training tool and the offline browser use this exact feature pipeline.
export function windows(pixels, width, height) {
  const grid = [],
    rows = []
  for (let y = 0; y <= height - size; y += step) {
    const line = []
    for (let x = 0; x <= width - size; x += step) line.push(patch(pixels, width, x, y))
    grid.push(line)
  }
  for (let j = 2; j < grid.length - 2; j++) {
    for (let i = 2; i < grid[j].length - 2; i++) {
      const center = grid[j][i]
      if (!center || center[4] < 0.008 || center[5] < 0.01) continue
      const ring = []
      for (const dy of [-2, 0, 2])
        for (const dx of [-2, 0, 2]) {
          const p = grid[j + dy][i + dx]
          if (p && (dx || dy)) ring.push(p)
        }
      if (ring.length < 5) continue
      const base = center.map((_, n) => median(ring.map((p) => p[n])))
      // Constant white backgrounds and severely smoothed images lack evidence.
      if (base[0] < 1 || base[2] < 177) continue
      const features = [
        ...center,
        ...base,
        ...center.map((v, n) => v - base[n]),
        (center[0] + 0.3) / (base[0] + 0.3),
        ...[0, 1, 2, 3].map((n) => median(ring.map((p) => Math.abs(p[n] - base[n])))),
      ]
      rows.push({ x: i * step + step, y: j * step + step, features })
    }
  }
  return rows
}
