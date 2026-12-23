// Measured column wall. Tiles stay in one parent, in reading order, and are only
// moved by position: a card keeps its DOM (and its live editor) wherever it lands,
// and keyboard order always follows recency. The packing itself is pure
// and lives in lib/masonry.js. Not transforms, because sticky positioning (the
// editor's toolbar) ignores them.
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { packColumns } from '../lib/masonry.js'

function Tile({ id, box, register, children }) {
  const ref = useRef(null)
  useLayoutEffect(() => register(id, ref.current), [id, register])
  // A new card appears in its place; it glides only on moves after that.
  useEffect(() => {
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => ref.current?.classList.add('is-settled')))
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <div
      ref={ref}
      className="nt-tile"
      style={{ width: box.width, left: box.x, top: box.y }}
    >{children}</div>
  )
}

export default function Masonry({ ids, editingId, renderItem }) {
  const hostRef = useRef(null)
  const heights = useRef(new Map())
  const columns = useRef(null)
  const observer = useRef(null)
  const [width, setWidth] = useState(0)
  const [, repack] = useReducer((n) => n + 1, 0)

  const register = useCallback((id, node) => {
    const measure = () => {
      const height = node.offsetHeight
      // A hidden app frame reports zero; keep the last real layout.
      if (!height || heights.current.get(id) === height) return
      heights.current.set(id, height)
      repack()
    }
    observer.current ||= new ResizeObserver((entries) => entries.forEach((e) => e.target.ntMeasure?.()))
    node.ntMeasure = measure
    measure()
    observer.current.observe(node)
    return () => { observer.current?.unobserve(node); heights.current.delete(id) }
  }, [])

  useLayoutEffect(() => {
    const host = hostRef.current
    const measure = () => { if (host.clientWidth) setWidth(host.clientWidth) }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(host)
    return () => watch.disconnect()
  }, [])
  useEffect(() => () => { observer.current?.disconnect(); observer.current = null }, [])
  // Text, formulas and photos keep changing card heights while a wall fills, so
  // cards are simply placed until the reader first does something; then they glide.
  useEffect(() => {
    const wake = () => hostRef.current?.classList.add('is-live')
    const options = { capture: true, once: true }
    window.addEventListener('pointerdown', wake, options)
    window.addEventListener('keydown', wake, options)
    return () => {
      window.removeEventListener('pointerdown', wake, options)
      window.removeEventListener('keydown', wake, options)
    }
  }, [])

  const holding = editingId != null && ids.includes(editingId)
  const wall = packColumns({
    ids,
    width,
    heights: heights.current,
    held: holding ? columns.current : null,
    spanId: holding && width < 560 ? editingId : null,
  })
  useLayoutEffect(() => { if (width) columns.current = wall.columns })

  return (
    <div ref={hostRef} className="nt-masonry" style={{ height: wall.height }}>
      {width > 0 && ids.map((id) => (
        <Tile key={id} id={id} box={wall.boxes.get(id)} register={register}>{renderItem(id)}</Tile>
      ))}
    </div>
  )
}
