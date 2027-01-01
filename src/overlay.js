// Inspect PDF.js paint order without exporting glyphs or covered content.
// Only a light rectangular fill between two different visible runs at the
// same position qualifies. Invisible OCR and text overlap alone do not.
export function watchPaint(ops) {
  let state = { fill: '#000000', mode: 0, opaque: true }
  const images = []
  const stack = [],
    events = []
  function observe(index, { fnArray, argsArray }) {
    const fn = fnArray[index],
      args = argsArray[index]
    if ((fn === ops.paintImageXObject || fn === ops.paintInlineImageXObject) && images.length < 128)
      images.push(index)
    if (fn === ops.save || fn === ops.paintFormXObjectBegin) stack.push({ ...state })
    else if (fn === ops.restore || fn === ops.paintFormXObjectEnd)
      state = stack.pop() || { opaque: false }
    else if (fn === ops.setTextRenderingMode) state.mode = args[0]
    else if (fn === ops.setFillRGBColor) state.fill = args[0]
    else if (fn === ops.setFillColorN || fn === ops.setFillTransparent) state.fill = null
    else if (fn === ops.setGState) {
      for (const [key, value] of args[0]) {
        if (key === 'ca') state.opaque = value === 1
        if (key === 'SMask' && value) state.opaque = false
      }
    } else if (state.opaque && typeof state.fill === 'string') {
      const color = state.fill
      if (fn === ops.showText && state.mode === 0 && !/^#(?:[ef][0-9a-f]){3}$/i.test(color)) {
        const glyphs = args[0]
        if (glyphs.length > 400) return
        const text = glyphs
          .map((g) => g?.unicode || '')
          .join('')
          .trim()
        if (text) events.push({ index, text })
      } else if (
        fn === ops.constructPath &&
        [ops.fill, ops.eoFill].includes(args[0]) &&
        /^#(?:[ef][0-9a-f]){3}$/i.test(color)
      ) {
        const path = args[1]?.[0]
        if (
          path?.length === 13 &&
          path[0] === 0 &&
          path[3] === 1 &&
          path[6] === 1 &&
          path[9] === 1 &&
          path[12] === 4 &&
          path[1] === path[10] &&
          path[2] === path[5] &&
          path[4] === path[7] &&
          path[8] === path[11]
        )
          events.push({ index })
      }
    }
  }
  let disabled = false
  return {
    filter(i, list) {
      if (!disabled && events.length < 5000 && stack.length < 256) {
        try {
          observe(i, list)
        } catch {
          disabled = true
        }
      } else disabled = true
      return true
    },
    squares(boxes, viewport) {
      if (!boxes) return []
      const result = []
      for (const i of images) {
        if (i >= boxes.length || boxes.isEmpty(i)) continue
        const w = (boxes.maxX(i) - boxes.minX(i)) * viewport.width
        const h = (boxes.maxY(i) - boxes.minY(i)) * viewport.height
        if (Math.min(w, h) < 24 || Math.max(w, h) > 390 || Math.abs(w - h) > 0.19 * Math.max(w, h))
          continue
        result.push({
          x: boxes.minX(i) * viewport.width + w / 2,
          y: boxes.minY(i) * viewport.height + h / 2,
          w,
          h,
        })
        if (result.length === 4) break
      }
      return result
    },
    result(boxes) {
      if (disabled || !boxes) return null
      const text = [],
        masks = []
      for (const event of events) {
        const i = event.index
        if (i >= boxes.length || boxes.isEmpty(i)) continue
        const l = boxes.minX(i),
          t = boxes.minY(i),
          w = boxes.maxX(i) - l,
          h = boxes.maxY(i) - t
        const box = { x: l + w / 2, y: t + h / 2, w, h }
        if (!event.text) {
          if (w <= 0.85 && h <= 0.28 && w * h < 0.12)
            masks.push({ ...box, prior: text.slice(-60).filter((run) => covers(box, run)) })
          if (masks.length > 24) masks.shift()
          continue
        }
        const run = { ...box, text: event.text }
        for (const mask of masks) {
          if (!covers(mask, run)) continue
          if (
            mask.prior.some(
              (other) =>
                other.text !== run.text &&
                Math.abs(other.y - run.y) < 0.42 * Math.max(run.h, other.h) &&
                Math.abs(other.x - run.x) < 0.45 * Math.max(run.w, other.w),
            )
          ) {
            return {
              x: Math.round(100 * box.x),
              y: Math.round(100 * box.y),
              width: Math.ceil(100 * mask.w),
              height: Math.ceil(100 * mask.h),
            }
          }
        }
        text.push(run)
      }
      return null
    },
  }
}
function covers(mask, run) {
  return (
    Math.abs(mask.x - run.x) + 0.25 * run.w <= 0.5 * mask.w + 0.004 &&
    Math.abs(mask.y - run.y) + 0.2 * run.h <= 0.5 * mask.h + 0.004
  )
}
