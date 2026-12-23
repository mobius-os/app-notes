// Column packing for the wall: each card goes to the shortest column, in order.
//
// `held` is a previous id → column map. While a note is being edited in place
// its card grows line by line; repacking from scratch would make other cards
// jump between columns under the reader, so held cards keep their column and
// only slide down within it. `spanId` names one card that takes the full width
// (the note being edited on a phone, where a single column is too narrow). It
// stays at the height it was tapped at; whatever it would cover moves below it.

export const WALL_GAP = 12
const UNMEASURED = 120

export function columnCount(width) {
  const min = width < 560 ? 150 : 228
  return Math.max(1, Math.floor((width + WALL_GAP) / (min + WALL_GAP)))
}

export function packColumns({ ids, heights, width, held = null, spanId = null, gap = WALL_GAP }) {
  const count = columnCount(width)
  const columnWidth = (width - gap * (count - 1)) / count
  const heightOf = (id) => heights.get(id) ?? UNMEASURED
  const columns = new Map()
  const boxes = new Map()

  const fill = (list, bottoms, span = null) => {
    for (const id of list) {
      const kept = columns.get(id) ?? held?.get(id)
      const column = kept != null && kept < count ? kept : bottoms.indexOf(Math.min(...bottoms))
      columns.set(id, column)
      let y = bottoms[column]
      if (span && y + heightOf(id) > span.top) y = Math.max(y, span.bottom)
      boxes.set(id, { x: column * (columnWidth + gap), y, width: columnWidth })
      bottoms[column] = y + heightOf(id) + gap
    }
    return bottoms
  }

  let bottoms = fill(ids, new Array(count).fill(0))
  if (spanId != null && boxes.has(spanId) && count > 1) {
    const top = boxes.get(spanId).y
    const span = { top, bottom: top + heightOf(spanId) + gap }
    bottoms = fill(ids.filter((id) => id !== spanId), new Array(count).fill(0), span)
    boxes.set(spanId, { x: 0, y: top, width })
    bottoms.push(span.bottom)
  }
  return { boxes, columns, height: Math.max(0, Math.max(...bottoms) - gap) }
}
