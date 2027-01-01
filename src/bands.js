// Look for two boundaries around the model's proposed region. A change in
// texture by itself is common on genuine scans. Compare the paper on both
// sides with the inside, excluding most dark strokes from the measurements.
export function hasBand(gray, w, h, x, y) {
  for (const dx of [0, -22, 22]) {
    const left = Math.max(1, x + dx - 30),
      right = Math.min(w, x + dx + 30)
    if (right - left < 42) continue
    const strips = new Map()
    function sample(row) {
      if (strips.has(row)) return strips.get(row)
      if (row < 0 || row + 6 > h) return null
      let n = 0,
        mean = 0,
        diff = 0
      for (let j = row; j < row + 6; j++) {
        for (let i = j * w + left; i < j * w + right; i++) {
          const a = gray[i],
            b = gray[i - 1]
          if (a < 170 || b < 170 || Math.abs(a - b) > 26) continue
          mean += a
          diff += Math.abs(a - b)
          n++
        }
      }
      const strip = n < 150 ? null : { mean: mean / n, noise: diff / n }
      strips.set(row, strip)
      return strip
    }
    for (let top = y - 48; top <= y - 6; top += 2) {
      const before = sample(top - 7),
        first = sample(top + 1)
      if (!before || !first || before.noise < 1.1 || first.noise > before.noise * 0.65) continue
      for (let bottom = y + 6; bottom <= Math.min(top + 90, y + 48); bottom += 2) {
        const after = sample(bottom + 1),
          last = sample(bottom - 7)
        if (!after || !last || after.noise < 1.1 || last.noise > after.noise * 0.65) continue
        const outer = Math.min(before.noise, after.noise)
        const inner = Math.max(first.noise, last.noise)
        if (Math.abs(before.mean - after.mean) > 10 || Math.abs(first.mean - last.mean) > 10)
          continue
        const a = first.mean - before.mean,
          b = last.mean - after.mean
        if (inner < 0.32 * outer || (a * b > 0 && Math.min(Math.abs(a), Math.abs(b)) > 4))
          return true
      }
    }
  }
  return false
}
