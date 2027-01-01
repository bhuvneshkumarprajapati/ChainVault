// Follow the final trailer's /Prev pointer only if its linked revision also
// has a matching startxref and EOF. A stray date or an EOF by itself is not
// evidence of an edit. No prior text or image is returned to the caller.
export function previousRevision(bytes) {
  const text = new TextDecoder('latin1').decode(bytes)
  const markers = []
  for (const match of text.matchAll(/startxref\s+(\d{1,10})\s+%%EOF/g)) {
    if (markers.length >= 80) return null
    markers.push({ xref: Number(match[1]), start: match.index, end: match.index + match[0].length })
  }
  if (markers.length < 2) return null
  const final = markers.pop()
  if (final.xref >= final.start || text.slice(final.end).trim()) return null
  const index = text.slice(final.xref, final.start)
  const trailer = index.startsWith('xref')
    ? index.slice(index.lastIndexOf('trailer'))
    : index.split(/\bstream\b/, 1)[0]
  const previous = /\/Prev\s+(\d{1,10})\b/.exec(trailer)
  if (!previous) return null
  const prior = markers
    .reverse()
    .find((m) => m.xref === Number(previous[1]) && m.xref < m.start && m.end <= final.xref)
  if (!prior || !/^(xref\b|\d+\s+\d+\s+obj\b)/.test(text.slice(prior.xref, prior.xref + 64)))
    return null
  return bytes.slice(0, prior.end)
}

export function visuallyChanged(present, prior) {
  if (present.length !== prior.length) return true
  let changed = 0
  for (let i = 0; i < present.length; i += 4) {
    const delta =
      Math.abs(present[i] - prior[i]) +
      Math.abs(present[i + 1] - prior[i + 1]) +
      Math.abs(present[i + 2] - prior[i + 2])
    if (delta > 150 && ++changed >= 16) return true
  }
  return false
}
