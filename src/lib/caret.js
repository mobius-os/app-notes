// Map a click in a rendered card preview to a position in its markdown source,
// so editing starts where the owner clicked rather than at the start or end.
//
// `text` is the clicked text run exactly as rendered, `occurrence` counts equal
// runs before it, and `offset` is the caret inside it. Formatting splits rendered
// text into runs that each appear verbatim in the source, so counting runs is
// enough. Returns null when the run cannot be found (the caller uses the end).
export function sourceOffset(body, text, occurrence, offset) {
  const source = String(body || '')
  const lead = text.length - text.trimStart().length
  const run = text.trim()
  if (!run) return null
  let at = -1
  for (let i = 0; i <= occurrence; i += 1) {
    at = source.indexOf(run, at + 1)
    if (at < 0) return null
  }
  return at + Math.max(0, Math.min(offset - lead, run.length))
}
