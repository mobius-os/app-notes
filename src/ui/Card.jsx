// A single note card on the wall: color, title, rendered markdown preview and one
// quiet bottom line that turns into the card's tools on hover, keyboard focus or
// long-press. Clicking the text starts editing right there (Grid swaps the card for
// the editor); clicking a checkbox just ticks it.
import { useState, useEffect, useRef, useMemo, useCallback, memo } from 'react'
import { normalizeColorName } from './colors.js'
import { localImageRefs, renderPreviewHTML } from '../lib/preview.js'
import ColorPicker from './ColorPicker.jsx'
import FolderPicker from './FolderPicker.jsx'
import { Icon } from './icons.jsx'
import { noteOpenLabel } from '../lib/note-label.js'
import { countTasks, toggleTask } from '../lib/tasks.js'
import { sourceOffset } from '../lib/caret.js'
import { clipBody, findMathSpans } from '../lib/math-scan.js'

// Card previews are useful before they enter the viewport, but parsing/sanitizing
// every note and resolving every thumbnail during the first grid paint is not.
// One observer is shared by the entire grid so a large notebook does not create
// one native observer per card. Parsed HTML stays cached after first view, while
// offscreen DOM and object URLs are released so memory stays bounded as users
// scroll through a large notebook.
const nearCardCallbacks = new WeakMap()
const observers = new WeakMap()
// Cards that were already shown render at once when they come back (closing the
// in-place editor remounts its card), so the wall never blinks.
const shownCards = new Set()

function observeNearCard(node, callback) {
  if (typeof window === 'undefined' || typeof window.IntersectionObserver !== 'function') {
    callback(true)
    return () => {}
  }
  // The margin only applies to the scroller itself, so it has to be the root.
  const root = node.closest('.nt-scroll') || document.documentElement
  let nearCardObserver = observers.get(root)
  if (!nearCardObserver) {
    nearCardObserver = new window.IntersectionObserver((entries) => {
      for (const entry of entries) {
        const show = nearCardCallbacks.get(entry.target)
        show?.(entry.isIntersecting)
      }
    }, { root: root === document.documentElement ? null : root, rootMargin: '720px 0px' })
    observers.set(root, nearCardObserver)
  }
  nearCardCallbacks.set(node, callback)
  nearCardObserver.observe(node)
  return () => {
    nearCardCallbacks.delete(node)
    nearCardObserver.unobserve(node)
  }
}

function useNearViewport(ref, id) {
  const [near, setNear] = useState(() => shownCards.has(id)
    || typeof window === 'undefined' || typeof window.IntersectionObserver !== 'function')
  useEffect(() => {
    const node = ref.current
    if (!node) {
      // Non-DOM renderers and unusual mount races should show content, never leave
      // a permanently blank card because there was nothing observable yet.
      setNear(true)
      return undefined
    }
    return observeNearCard(node, setNear)
  }, [ref])
  useEffect(() => { if (near) shownCards.add(id) }, [near, id])
  return near
}

// Rendered previews by markdown source, so a remounted or restored card paints its
// text in the first frame. Bounded; oldest entries go first.
const previewCache = new Map()
function cachePreview(markdown, html) {
  previewCache.set(markdown, html)
  if (previewCache.size > 300) previewCache.delete(previewCache.keys().next().value)
}

// Where in the note did this click land? { area, pos } for the editor's caret.
function clickedPlace(event, card, body) {
  const spans = findMathSpans(body)
  // Clicking a formula opens it for editing, with the caret at its end.
  const formula = event.target.closest?.('.nt-math')
  const span = formula && spans[Number(formula.dataset.math)]
  if (span) return { area: 'body', pos: body.slice(0, span.to - span.open).trimEnd().length }

  const point = document.caretPositionFromPoint?.(event.clientX, event.clientY)
  const range = point ? null : document.caretRangeFromPoint?.(event.clientX, event.clientY)
  const node = point ? point.offsetNode : range?.startContainer
  const offset = point ? point.offset : range?.startOffset
  if (node?.nodeType !== 3 || !card.contains(node)) return { area: 'body', pos: null }
  if (node.parentElement.closest('.nt-card-title')) return { area: 'title', pos: offset }
  const preview = node.parentElement.closest('.nt-card-preview')
  if (!preview) return { area: 'body', pos: null }
  let occurrence = 0
  const walker = document.createTreeWalker(preview, 4 /* SHOW_TEXT */)
  while (walker.nextNode() && walker.currentNode !== node) {
    const run = walker.currentNode
    if (!run.parentElement.closest('.nt-math') && run.data.includes(node.data.trim())) occurrence += 1
  }
  // Drawn formulas don't read like their source, so their source can't match either.
  const prose = spans.reduce((text, s) => text.slice(0, s.from) + '\ue000'.repeat(s.to - s.from) + text.slice(s.to), body)
  return { area: 'body', pos: sourceOffset(prose, node.data, occurrence, offset) }
}

function IconBtn({ children, title, onClick, active, danger, disabled }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); if (!disabled && typeof onClick === 'function') onClick() }}
      className={`nt-icon-btn${active ? ' is-active' : ''}${danger ? ' is-danger' : ''}`}
    >{children}</button>
  )
}

const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

function formatCardDate(meta) {
  const raw = meta.updated || meta.created
  if (!raw) return ''
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return ''
  return DATE_FORMATTER.format(d)
}

// How much of a note the wall shows, and a rough height for cards not drawn yet.
const PREVIEW_CHARS = 1200
const estimateHeight = (title, body) => {
  const lines = body.split('\n').reduce((n, line) => n + Math.ceil((line.length || 1) / 32), 0)
  return 64 + (title ? 24 : 0) + Math.min(12, lines) * 20
}

function Card({
  note, folderName = '', folders = [],
  onOpen, onPin, onColor, onLock, onMove, onCreateFolder, onDelete, onEditBody, resolveAttachment,
}) {
  const { meta, body } = note
  const previewBody = useMemo(() => clipBody(body, PREVIEW_CHARS), [body])
  const [html, setHtml] = useState(() => previewCache.get(previewBody) || '')
  const [picker, setPicker] = useState(null) // 'color' | 'folder' | null
  const [thumbs, setThumbs] = useState({}) // attachment ref -> object URL, or null when missing
  const [toolsOpen, setToolsOpen] = useState(false)
  const renderedPreviewBody = useRef(html ? previewBody : null)
  const colorBtnRef = useRef(null)
  const folderBtnRef = useRef(null)
  const longPressTimer = useRef(null)
  const cardRef = useRef(null)
  const lastHeight = useRef(0)
  const nearViewport = useNearViewport(cardRef, meta.id)
  // Set true the instant a long-press opens the tools, so the finger-up click that
  // fires next (the pointerup → click sequence a touch always produces) is consumed
  // by the body handler instead of opening the editor over the just-revealed tools.
  const suppressNextClick = useRef(false)

  useEffect(() => {
    if (!nearViewport) return undefined
    if (renderedPreviewBody.current === previewBody) return undefined
    let live = true
    const show = (h) => {
      renderedPreviewBody.current = previewBody
      setHtml(h)
    }
    if (previewCache.has(previewBody)) { show(previewCache.get(previewBody)); return undefined }
    renderPreviewHTML(previewBody)
      .then((h) => {
        cachePreview(previewBody, h)
        if (live) show(h)
      })
      .catch(() => {})
    return () => { live = false }
  }, [nearViewport, previewBody])

  useEffect(() => {
    if (nearViewport) {
      // Remember the drawn height: a released card keeps its place in the column.
      return () => { lastHeight.current = cardRef.current?.offsetHeight || lastHeight.current }
    }
    // A portaled picker cannot follow an anchor after its offscreen toolbar is
    // released. Dismiss transient card tools before that happens.
    setPicker(null)
    setToolsOpen(false)
    return undefined
  }, [nearViewport])

  // Only the image refs (not the whole meta object) drive thumbnail resolution.
  // Keying the effect on a stable serialization of the refs stops it re-running
  // — and re-reading blobs / re-creating object URLs (a visible flash) — on
  // unrelated metadata changes like pin/color toggles, which mint a new `meta`
  // object reference every time.
  const imageRefs = useMemo(
    () => nearViewport ? localImageRefs(meta, body, 4) : [],
    [nearViewport, meta, body],
  )
  const imageRefsKey = imageRefs.join('\n')

  useEffect(() => {
    let live = true
    const urls = []
    const refs = imageRefsKey ? imageRefsKey.split('\n') : []
    if (!refs.length || !resolveAttachment) return () => {}
    refs.forEach(async (ref) => {
      const url = await resolveAttachment(ref).catch(() => null)
      if (!live) { if (url) URL.revokeObjectURL(url); return }
      if (url) urls.push(url)
      setThumbs((prev) => ({ ...prev, [ref]: url }))
    })
    return () => {
      live = false
      urls.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [imageRefsKey, resolveAttachment])
  // Boxes are drawn before their image arrives, so nothing jumps when it does.
  const shownImages = imageRefs.filter((ref) => thumbs[ref] !== null)

  // Close the long-press tools when pressing outside the card.
  useEffect(() => {
    if (!toolsOpen) return undefined
    const onPointerDown = (e) => {
      if (cardRef.current?.contains(e.target) || e.target?.closest?.('[data-nt-popover]')) return
      setToolsOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [toolsOpen])

  // Tone class drives the card color (css.js TONE_CSS);
  // legacy stored names (violet, sky, …) normalize to a current tone on read.
  const tone = normalizeColorName(meta.color)
  const empty = !meta.title && !(body || '').trim() && !imageRefs.length
  const locked = !!meta.locked
  const cardDate = formatCardDate(meta)
  const openLabel = `${noteOpenLabel(meta, body, cardDate)}${locked ? ', locked' : ''}`
  const toolsShown = toolsOpen || picker !== null

  // Long-press detection (~300ms) via pointer events. Touch/pen only — a mouse
  // reveals the tools on hover, so arming a long-press for it would wrongly suppress
  // a slow desktop click. pointerdown arms the timer; pointerup/move/cancel/leave
  // clear it. When the timer fires it opens the tools AND flags suppressNextClick,
  // so the click the OS synthesizes on finger release doesn't also open the editor.
  // (The old touch-timing version called e.preventDefault() inside the timer, after
  // the original touch event had already dispatched — too late to stop the click.)
  const onPointerDown = useCallback((e) => {
    if (e.pointerType === 'mouse') return
    longPressTimer.current = setTimeout(() => {
      longPressTimer.current = null
      setToolsOpen(true)
      suppressNextClick.current = true
    }, 300)
  }, [])
  const cancelLongPress = useCallback(() => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current)
      longPressTimer.current = null
    }
  }, [])

  // Clicking a preview checkbox ticks that item without opening the note.
  const tickedTask = (event) => {
    const item = event.target.closest?.('li')
    const box = item?.querySelector(':scope > input[type="checkbox"]')
    if (locked || !box || event.clientX > box.getBoundingClientRect().right + 6) return false
    const boxes = [...cardRef.current.querySelectorAll('.nt-card-preview input[type="checkbox"]')]
    if (boxes.length !== countTasks(previewBody)) return false
    const next = toggleTask(body, boxes.indexOf(box))
    if (next === null) return false
    onEditBody(meta.id, next)
    return true
  }

  const onBodyClick = (event) => {
    // A long-press just opened the tools; swallow the release-click so it
    // doesn't open the editor over them. One-shot: clear and bail.
    if (suppressNextClick.current) { suppressNextClick.current = false; return }
    if (!event) { onOpen(meta.id); return }
    // Selecting text to copy is not a request to edit.
    const selection = window.getSelection?.()
    if (selection && !selection.isCollapsed && cardRef.current.contains(selection.anchorNode)) return
    if (tickedTask(event)) return
    onOpen(meta.id, clickedPlace(event, cardRef.current, body))
  }

  return (
    <div
      ref={cardRef}
      className={`nt-card${tone ? ` nt-card--${tone}` : ''}${toolsShown ? ' nt-card--tools' : ''}${locked ? ' is-locked' : ''}`}
      onPointerDown={onPointerDown}
      onPointerUp={cancelLongPress}
      onPointerMove={cancelLongPress}
      onPointerCancel={cancelLongPress}
      onPointerLeave={cancelLongPress}
      style={nearViewport ? undefined : { minHeight: lastHeight.current || estimateHeight(meta.title, previewBody) }}
    >
      {/* The card body is the open affordance. It can't be a real <button>:
          it holds flow content (the thumbnail grid + the markdown preview's
          block-level dangerouslySetInnerHTML), which is invalid inside a
          button. So it carries the button SEMANTICS instead — role=button +
          keyboard focus + Enter/Space activation + an aria-label naming the
          note — so keyboard and screen-reader users get the same open action
          pointer users get from the click. */}
      <div
        className="nt-card-body"
        role="button"
        tabIndex={0}
        data-note-id={meta.id}
        aria-label={openLabel}
        onClick={onBodyClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onOpen(meta.id)
          }
        }}
      >
        {nearViewport && (
          <>
            {shownImages.length > 0 && (
              <div className={`nt-card-thumbs nt-card-thumbs--${shownImages.length}`} aria-hidden="true">
                {shownImages.map((ref, index) => (
                  <div key={ref} className={`nt-card-thumb${shownImages.length === 3 && index === 0 ? ' is-wide' : ''}`}>
                    {thumbs[ref] && <img src={thumbs[ref]} alt="" />}
                  </div>
                ))}
              </div>
            )}
            <div className="nt-card-main" aria-hidden="true">
              {meta.title && <div className="nt-card-title">{meta.title}</div>}
              {empty
                ? <div className="nt-card-empty">Empty note</div>
                : <div
                    className="note-preview nt-card-preview"
                    dangerouslySetInnerHTML={{ __html: html }}
                  />}
            </div>
          </>
        )}
      </div>

      {nearViewport && (
        <div className="nt-card-bar" onClick={onBodyClick}>
          <div className="nt-card-meta" aria-hidden="true">
            {locked && <Icon name="lock" size={14} />}
            {folderName && <span className="nt-card-folder"><Icon name="folder" size={14} /><span>{folderName}</span></span>}
            {cardDate && <span className="nt-card-date">{cardDate}</span>}
          </div>
          <div className="nt-card-tools">
            <IconBtn
              title={meta.pinned ? 'Unpin' : 'Pin'}
              active={meta.pinned}
              onClick={() => onPin(meta.id)}
            ><Icon name="pin" size={16} /></IconBtn>
            <span ref={colorBtnRef} className="nt-tool-anchor">
              <IconBtn title="Color" onClick={() => setPicker((p) => (p === 'color' ? null : 'color'))}><Icon name="palette" size={16} /></IconBtn>
            </span>
            <span ref={folderBtnRef} className="nt-tool-anchor">
              <IconBtn title="Move to folder" onClick={() => setPicker((p) => (p === 'folder' ? null : 'folder'))}><Icon name="folder" size={16} /></IconBtn>
            </span>
            <IconBtn
              title={locked ? 'Unlock' : 'Lock'}
              active={locked}
              onClick={() => onLock(meta.id)}
            ><Icon name={locked ? 'lock' : 'unlock'} size={16} /></IconBtn>
            <IconBtn
              title={locked ? 'Unlock before deleting' : 'Delete'}
              danger
              disabled={locked}
              onClick={() => onDelete(meta.id)}
            ><Icon name="trash" size={16} /></IconBtn>
          </div>
        </div>
      )}
      {picker === 'color' && (
        <ColorPicker
          anchorRef={colorBtnRef}
          current={meta.color}
          onPick={(c) => { onColor(meta.id, c); setPicker(null) }}
          onDismiss={() => setPicker(null)}
        />
      )}
      {picker === 'folder' && (
        <FolderPicker
          anchorRef={folderBtnRef}
          folders={folders}
          current={folderName ? meta.folder : null}
          onPick={(id) => { onMove(meta.id, id); setPicker(null) }}
          onCreate={(name) => { onMove(meta.id, onCreateFolder(name)); setPicker(null) }}
          onDismiss={() => setPicker(null)}
        />
      )}
    </div>
  )
}

export default memo(Card)
