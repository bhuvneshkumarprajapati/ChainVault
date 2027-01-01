// A local difference in paper texture is common. Require four straight
// boundaries, an unruled margin and separated dark strokes in the interior.
// This is still a visual clue: a printed sticker can look the same.
export function textPatch(pixels, w, h, x, y) {
  const left = Math.max(5, x - 300),
    right = Math.min(w - 5, x + 301)
  const top = Math.max(5, y - 95),
    bottom = Math.min(h - 5, y + 96)
  if (x < left || x >= right || y < top || y >= bottom) return null

  // Require a clean, brighter inner edge surrounded by light paper on each
  // side. Exclude dark rules and adjacent blocks of print at the boundary.
  function edge(start, step, out, length, shade) {
    let contrast = 0,
      dark = 0,
      flat = 0
    for (let j = 2; j < length - 2; j++) {
      const i = start + j * step
      const inner = pixels[i - out]
      const outer = (pixels[i + 2 * out] + pixels[i + 3 * out]) / 2
      if (Math.abs(inner - shade) <= 4) flat++
      if (outer < 168 || pixels[i + out] < 135) dark++
      if (inner - outer >= 6) contrast++
    }
    return flat >= 0.88 * (length - 4) && contrast >= 0.77 * (length - 4) && dark <= 0.04 * length
  }
  function hasInk(a, b, c, d, shade) {
    let strokes = 0,
      dark = 0,
      flat = 0,
      last = false
    for (let i = a + 2; i < c - 1; i++) {
      let filled = 0
      for (let j = b + 2; j < d - 1; j++) {
        const value = pixels[j * w + i]
        if (value < 130) {
          dark++
          filled++
        }
        if (Math.abs(value - shade) <= 4) flat++
      }
      const ink = filled >= 2
      if (ink && !last) strokes++
      last = ink
    }
    const area = (c - a - 3) * (d - b - 3)
    return (
      strokes >= 2 && dark >= Math.max(18, area * 0.012) && dark < area * 0.32 && flat > area * 0.55
    )
  }
  const starts = []
  // Search near the identified print, with bounded work even on a grid.
  for (let j = top; j < bottom; j++) {
    for (let i = left; i < right; ) {
      const a = i,
        shade = pixels[j * w + i++]
      if (shade < 232) continue
      while (i < right && Math.abs(pixels[j * w + i] - shade) <= 4) i++
      const width = i - a
      if (width < 38 || a > x + 4 || i < x - 4 || width > w * 0.62) continue
      if (j <= y - 5 && edge(j * w + a, 1, -w, width, shade))
        starts.push({ a, b: j, c: i - 1, shade })
      if (j < y + 5 || !starts.length || !edge(j * w + a, 1, w, width, shade)) continue
      for (const r of starts) {
        const height = j - r.b + 1
        if (
          height < 15 ||
          height > h * 0.24 ||
          width < height * 1.35 ||
          Math.abs(r.shade - shade) > 4 ||
          Math.abs(r.a - a) > 3 ||
          Math.abs(r.c - i + 1) > 3
        )
          continue
        const l = Math.max(r.a, a),
          end = Math.min(r.c, i - 1)
        if (
          edge(r.b * w + l, w, -1, height, shade) &&
          edge(r.b * w + end, w, 1, height, shade) &&
          hasInk(l, r.b, end, j, shade)
        )
          return {
            x: Math.round(((l + end) * 50) / w),
            y: Math.round(((r.b + j) * 50) / h),
            width: Math.round(((end - l + 1) * 100) / w),
            height: Math.round((height * 100) / h),
          }
      }
    }
  }
  return null
}
