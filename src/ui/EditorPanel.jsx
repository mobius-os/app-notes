// The one note editor, in two shapes that share all saving behaviour:
//   variant="card"  the wall card itself becomes editable, in its own column;
//   variant="page"  a full note page, used by the folder view.
// Image attachments the body no longer embeds render in a strip below the text
// (see strandedImageRefs).
import { useState, useEffect, useImperativeHandle, useRef, useCallback, useMemo } from 'react'
import { strandedImageRefs, bodyAttachmentRefs } from '../lib/attachments.js'
import { releaseAttachment } from '../lib/attachment-leases.js'
import { toSdrImage } from '../lib/sdr-image.js'
import ColorPicker from './ColorPicker.jsx'
import FolderPicker from './FolderPicker.jsx'
import { normalizeColorName } from './colors.js'
import { folderById, folderLabel } from '../lib/folders.js'
import Editor from '../editor/Editor.jsx'
import { insertFormula, openInsertMenu, undo } from '../editor/suggest.js'
import { Icon } from './icons.jsx'

const AUTOSAVE_MS = 600
const EDITOR_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

function editorDate(meta) {
  const raw = meta.updated || meta.created
  if (!raw) return 'Draft'
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return 'Draft'
  return `Edited ${EDITOR_DATE_FORMATTER.format(d)}`
}

function wordCount(body) {
  const words = String(body || '').trim().match(/\S+/g)
  return words ? words.length : 0
}

function taskSummary(body) {
  const tasks = String(body || '').match(/^- \[[ x]\] /gim) || []
  if (!tasks.length) return ''
  const done = tasks.filter((task) => /\[[xX]\]/.test(task)).length
  return `${tasks.length} task${tasks.length === 1 ? '' : 's'} · ${done} done`
}

// The toolbar buttons keep focus in the text while pressed with a pointer, so a
// phone keyboard does not close and reopen around every action.
const keepFocus = (event) => event.preventDefault()

export default function EditorPanel({
  note, onSave, onBack, onDelete, resolveAttachment, putAttachment, status, forceSave,
  closeRequestRef, actionsRef, inactive = false, isDraft = false,
  variant = 'page', showBack = true, toolsBelow = false, focusOn = null,
  folders = [], onCreateFolder, onFolderUsed, onOpenPage,
}) {
  const inCard = variant === 'card'
  const [title, setTitle] = useState(note.meta.title || '')
  const [body, setBody] = useState(note.body || '')
  const [showColors, setShowColors] = useState(false)
  const [showFolders, setShowFolders] = useState(false)
  const [attachErr, setAttachErr] = useState('')
  const [closing, setClosing] = useState(false)
  const timer = useRef(null)
  const viewRef = useRef(null)
  const sheetRef = useRef(null)
  const titleRef = useRef(null)
  const focusTimer = useRef(null)
  const closeInFlight = useRef(null)
  const pendingSaves = useRef(new Set())
  const attachmentRef = useRef(null)
  const colorBtnRef = useRef(null)
  const folderBtnRef = useRef(null)
  // `latest` always names the note the title/body BUFFER currently belongs to.
  // It is only re-pointed at a new note AFTER that note's edits have been
  // flushed (see the id-change effect), so a debounced flush never writes the
  // outgoing buffer under the incoming note's meta.
  const latest = useRef({ note, title: note.meta.title || '', body: note.body || '' })
  // Last body received through the note prop. A same-note change is the platform's
  // current last-write-wins value and must repaint the editor. Submitted local
  // bodies are tracked separately so an older optimistic echo cannot jump the
  // user's cursor backward while they continue typing.
  const incomingBodyRef = useRef(note.body || '')
  const reconciledTitle = useRef(note.meta.title || '')
  const localWriteBodies = useRef(new Set())

  const isChecklist = note.meta.type === 'checklist'
  const locked = !!note.meta.locked

  const folder = folderById(folders, note.meta.folder)

  const toggleColorPicker = useCallback((event) => {
    colorBtnRef.current = event.currentTarget
    setShowFolders(false)
    setShowColors((visible) => !visible)
  }, [])

  const toggleFolderPicker = useCallback((event) => {
    folderBtnRef.current = event.currentTarget
    setShowColors(false)
    setShowFolders((visible) => !visible)
  }, [])

  useEffect(() => {
    // Keep the buffer in sync only while the note identity is unchanged; the
    // id-change effect below owns the note swap (and the pre-swap flush).
    if (latest.current.note.meta.id === note.meta.id) {
      latest.current = { note, title, body }
    }
  }, [note, title, body])

  const saveCurrentNote = useCallback((meta, nextBody) => {
    localWriteBodies.current.add(nextBody ?? '')
    let request
    try { request = Promise.resolve(onSave(meta, nextBody)) }
    catch (err) { request = Promise.reject(err) }
    pendingSaves.current.add(request)
    const clear = () => pendingSaves.current.delete(request)
    request.then(clear, clear)
    return request
  }, [onSave])

  const liveBody = useCallback(() => (
    viewRef.current ? viewRef.current.state.doc.toString() : latest.current.body
  ), [])

  const replaceEditorBody = useCallback((nextBody) => {
    const v = viewRef.current
    if (v) {
      const cur = v.state.doc.toString()
      if (cur !== nextBody) {
        v.dispatch({ changes: { from: 0, to: cur.length, insert: nextBody } })
      }
    } else {
      setBody(nextBody)
    }
  }, [])

  const saveMetaPatch = useCallback((patch, bodyOverride) => {
    const cur = latest.current
    if (!cur?.note) return Promise.resolve()
    if (timer.current) clearTimeout(timer.current)
    const nextBody = bodyOverride ?? liveBody()
    const attachments = Array.from(new Set([
      ...(cur.note.meta.attachments || []),
      ...bodyAttachmentRefs(nextBody),
    ]))
    const nextMeta = { ...cur.note.meta, title: cur.title, attachments, ...patch }
    latest.current = { note: { ...cur.note, meta: nextMeta, body: nextBody }, title: cur.title, body: nextBody }
    return saveCurrentNote(nextMeta, nextBody)
  }, [liveBody, saveCurrentNote])

  const flushSave = useCallback(() => {
    const cur = latest.current
    if (!cur?.note) return Promise.resolve()
    if (cur.note.meta.locked && !forceSave) return Promise.resolve()
    // Source the body from the LIVE CodeMirror doc, not the lagging React `body`
    // state: an image insert dispatches into the editor and returns the new doc
    // synchronously, but the React state that the autosave debounce captured may
    // still be a pre-insert snapshot. Persisting that snapshot would drop a just-
    // inserted `![](attachments/…)` ref (the multi-image broken-link bug). The CM
    // doc is the single source of truth for the visible body, so flush it.
    const currentBody = liveBody()
    // Normally a buffer that equals the note is a no-op. But after a REFUSED save
    // the optimistic note prop already equals the buffer, so that equality would
    // make us skip the retry and close as if saved. `forceSave` (the app flagging
    // this id's last write as failed) overrides the skip so the write is re-issued
    // until it actually lands.
    if (!forceSave && cur.title === (cur.note.meta.title || '') && currentBody === (cur.note.body || '')) {
      // The prop can already equal the buffer because writeNote optimistically
      // upserts before its durable write settles. That is not a true no-op on
      // exit: wait for every save already in flight so a slow write cannot be
      // mistaken for saved content and bypass the close gate.
      return pendingSaves.current.size
        ? Promise.all([...pendingSaves.current]).then(() => undefined)
        : Promise.resolve()
    }
    if (timer.current) clearTimeout(timer.current)
    // Preserve both existing attachment records and every attachment reference in
    // the live body, so an autosave can never drop an image mid-attach.
    const attachments = Array.from(new Set([
      ...(cur.note.meta.attachments || []),
      ...bodyAttachmentRefs(currentBody),
    ]))
    const alreadyPending = [...pendingSaves.current]
    const request = saveCurrentNote({ ...cur.note.meta, title: cur.title, attachments }, currentBody)
    return Promise.all([...alreadyPending, request]).then(() => undefined)
  }, [saveCurrentNote, forceSave, liveBody])

  // Resolves true once the note is saved and left, false when it has to stay open.
  // `switching` means another note opens next, so the app keeps its place.
  const closeEditor = useCallback((fromShell = false, switching = false) => {
    if (closeInFlight.current) return closeInFlight.current
    setShowColors(false)
    setShowFolders(false)
    setClosing(true)
    const run = (async () => {
      try {
        await flushSave()
      } catch {
        setClosing(false)
        return false
      }
      setClosing(false)
      return (await onBack(fromShell, switching)) !== false
    })()
    closeInFlight.current = run
    const clear = () => { if (closeInFlight.current === run) closeInFlight.current = null }
    run.then(clear, clear)
    return run
  }, [flushSave, onBack])

  // Give the owner shell the exact same close path as the visible Back button.
  // This closes the debounce-loss bypass where shell Back unmounted the editor
  // before its pending buffer had been flushed.
  useEffect(() => {
    if (!closeRequestRef) return undefined
    closeRequestRef.current = closeEditor
    return () => {
      if (closeRequestRef.current === closeEditor) closeRequestRef.current = null
    }
  }, [closeEditor, closeRequestRef])

  // Start writing where the owner pointed: `focusOn` is { area, pos } from the
  // clicked card, or null for a page that was only opened to read. On close, focus
  // goes back to the card or row this note was opened from.
  useEffect(() => {
    const later = typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
      ? (fn) => window.requestAnimationFrame(fn)
      : (fn) => setTimeout(fn, 0)
    let live = true
    later(() => {
      if (!live) return
      // A clicked word is already on screen; moving the page would lose the place.
      if (inCard && focusOn?.pos == null) sheetRef.current?.scrollIntoView?.({ block: 'nearest' })
      if (!focusOn) return
      if (locked) { sheetRef.current?.focus?.({ preventScroll: true }); return }
      if (focusOn.area === 'title' && titleRef.current?.focus) {
        titleRef.current.focus({ preventScroll: true })
        const at = focusOn.pos ?? titleRef.current.value.length
        titleRef.current.setSelectionRange(at, at)
        return
      }
      const v = viewRef.current
      if (!v?.focus) return
      const end = v.state.doc.length
      v.dispatch({ selection: { anchor: Math.min(focusOn.pos ?? end, end) } })
      v.focus()
    })
    return () => {
      live = false
      if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return
      later(() => {
        if (document.activeElement && document.activeElement !== document.body) return
        document.querySelector(`[data-note-id="${note.meta.id}"]`)?.focus?.({ preventScroll: true })
      })
    }
    // Focus is an open/close concern; a later lock toggle must not steal focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // An edited card closes when the owner clicks anywhere else. A click that began
  // inside (dragging a selection out of the card) or in one of its pickers doesn't
  // count, nor does the click that opened it.
  const closeRef = useRef(closeEditor)
  closeRef.current = closeEditor
  useEffect(() => {
    if (!inCard || inactive || typeof document === 'undefined') return undefined
    const openedAt = typeof performance === 'undefined' ? 0 : performance.now()
    let beganInside = false
    const isInside = (target) => !!(sheetRef.current?.contains(target) || target?.closest?.('[data-nt-popover]'))
    const onDown = (e) => { beganInside = isInside(e.target) }
    const onClick = (e) => {
      if (e.timeStamp <= openedAt || beganInside || isInside(e.target)) return
      closeRef.current()
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('click', onClick)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('click', onClick)
    }
  }, [inCard, inactive])

  const onEditorKeyDown = useCallback((e) => {
    if (inactive || e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    if (showColors) setShowColors(false)
    else if (showFolders) setShowFolders(false)
    else closeEditor()
  }, [closeEditor, inactive, showColors, showFolders])

  // Titles wrap instead of scrolling sideways, so the field grows with its text.
  // Browsers without field-sizing need the height measured.
  useEffect(() => {
    const el = titleRef.current
    if (!el?.style || typeof CSS === 'undefined' || CSS.supports?.('field-sizing', 'content')) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [title])

  // Switching directly from one note to another in the editor: flush the
  // OUTGOING note's pending edits (held in `latest`, still pointing at the old
  // note) BEFORE resetting the buffer to the incoming note. Without this, the
  // debounced autosave for the old note never fires and its unsaved edits are
  // silently dropped.
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current)
    flushSave().catch(() => {}) // a refused save surfaces via the saveError banner; don't throw on note-swap
    latest.current = { note, title: note.meta.title || '', body: note.body || '' }
    incomingBodyRef.current = note.body || ''
    reconciledTitle.current = note.meta.title || ''
    localWriteBodies.current.clear()
    setTitle(note.meta.title || '')
    setBody(note.body || '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.meta.id])

  useEffect(() => {
    if (latest.current.note.meta.id !== note.meta.id) return
    const incoming = note.meta.title || ''
    const base = reconciledTitle.current
    if (incoming === base) return
    if (title === base) setTitle(incoming)
    reconciledTitle.current = incoming
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.meta.title, note.meta.id, title])

  // Repaint the editor when the platform publishes a new last-write-wins value for
  // the open note. The only exception is a local write echo: it may describe an
  // older autosave while the user has already typed further, so adopting it would
  // cause cursor jumps and duplicated text. No three-way merge or conflict gate is
  // needed here; the platform value wins for genuinely external changes.
  useEffect(() => {
    if (latest.current.note.meta.id !== note.meta.id) return // a swap; handled above
    const incoming = note.body || ''
    if (incoming === incomingBodyRef.current) return
    incomingBodyRef.current = incoming
    const v = viewRef.current
    const current = v ? v.state.doc.toString() : body
    // A local save echo is not an external rewrite. It may be older than the live
    // editor if the user kept typing after autosave started; never push it back.
    if (localWriteBodies.current.has(incoming)) {
      localWriteBodies.current.delete(incoming)
      return
    }
    if (current === incoming) {
      setBody(incoming)
      return
    }
    if (v) {
      const head = v.state.selection.main.head
      v.dispatch({
        changes: { from: 0, to: current.length, insert: incoming },
        selection: { anchor: Math.min(head, incoming.length) },
      })
    } else {
      setBody(incoming)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.body])

  useEffect(() => {
    if (locked) {
      if (timer.current) clearTimeout(timer.current)
      return undefined
    }
    if (title === (note.meta.title || '') && body === (note.body || '')) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => { flushSave().catch(() => {}) }, AUTOSAVE_MS)
    return () => clearTimeout(timer.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, body, flushSave, locked])

  useEffect(() => {
    const flushOnHide = () => { if (document.visibilityState === 'hidden') flushSave().catch(() => {}) }
    const flushOnUnload = () => { flushSave().catch(() => {}) }
    document.addEventListener('visibilitychange', flushOnHide)
    window.addEventListener('beforeunload', flushOnUnload)
    return () => {
      document.removeEventListener('visibilitychange', flushOnHide)
      window.removeEventListener('beforeunload', flushOnUnload)
    }
  }, [flushSave])

  // Toggle note type between 'note' and 'checklist'. When switching TO checklist
  // and the body has no list items yet, prepend a starter item.
  const toggleType = useCallback(() => {
    if (locked) return
    const nextType = isChecklist ? 'note' : 'checklist'
    const currentBody = liveBody()
    let nextBody = currentBody
    if (nextType === 'checklist' && currentBody.trim() && !/^- \[[ x]\] /m.test(currentBody)) {
      // Wrap existing content as first checklist item
      nextBody = currentBody.replace(/^(.+)/m, '- [ ] $1')
    } else if (nextType === 'checklist' && !currentBody.trim()) {
      nextBody = '- [ ] '
    }
    if (nextBody !== currentBody) replaceEditorBody(nextBody)
    // A refused save rejects; the saveError banner surfaces it. Swallow here so a
    // type-toggle doesn't raise an unhandled rejection.
    saveMetaPatch({ type: nextType }, nextBody).catch(() => {})
  }, [isChecklist, liveBody, replaceEditorBody, saveMetaPatch, locked])

  const moveTo = useCallback((folderId) => {
    setShowFolders(false)
    if ((folderId || null) === (latest.current?.note?.meta?.folder || null)) return
    if (folderId) onFolderUsed?.(folderId)
    saveMetaPatch({ folder: folderId || null }).catch(() => {})
  }, [onFolderUsed, saveMetaPatch])

  // For the app, when something outside the editor affects the open note.
  useImperativeHandle(actionsRef, () => ({ save: flushSave, moveTo }), [flushSave, moveTo])

  function insertMarkdown(md) {
    if (locked) return liveBody()
    const v = viewRef.current
    if (v) {
      v.dispatch(v.state.replaceSelection(md))
      v.focus()
      return v.state.doc.toString()
    }
    const next = body + md
    setBody(next)
    return next
  }

  async function handleFile(e) {
    const f = e.target.files && e.target.files[0]
    e.target.value = ''
    if (locked) return
    if (!f || !putAttachment) return
    // CANCEL the pending autosave before the (slow) async attach work. The SDR
    // flatten (toSdrImage) re-encodes through a canvas, which widens the window in
    // which a debounce armed by a keystroke BEFORE the attach could fire a PRE-
    // insert snapshot mid-await — a second writer that clobbers the just-inserted
    // image ref (the multi-image broken-link race). With the timer cleared, the
    // single write below is the only one in flight for this attach.
    if (timer.current) clearTimeout(timer.current)
    const isImage = (f.type || '').startsWith('image/')
    let res
    let nextBody
    try {
      // Flatten images to SDR sRGB before storing: an Android "Ultra HDR" capture
      // would otherwise promote the whole display surface to HDR on render and
      // tone-shift the surrounding SDR UI (shell + app). toSdrImage drops the gain
      // map by re-encoding through a 2D canvas; on any decode/encode failure it
      // returns the original file so the attachment is never lost.
      const upload = isImage ? await toSdrImage(f) : f
      res = await putAttachment(upload)
      // Escape brackets in the filename before it becomes markdown alt/link text:
      // a literal `]` would terminate the `![alt]`/`[text]` span early and leave
      // raw filename characters visible (or break the ref). The URL comes from
      // res.path (sha-based, bracket-free), so only the display name needs it.
      const label = String(res.name || '').replace(/[[\]]/g, '')
      const md = isImage ? `\n![${label}](${res.path})\n` : `[${label}](${res.path})`
      // Insert into the LIVE editor and read back the resulting doc — this already
      // contains EVERY prior image ref plus the one just inserted, so basing the
      // write on it (not a captured React snapshot) is what makes a second/third
      // image survive.
      nextBody = insertMarkdown(md)
    } catch (err) {
      // The ATTACH itself failed (SDR flatten, putAttachment, or the 25 MB cap):
      // the image was never inserted, so the live body is unchanged. Show the
      // attach error and rescue the pre-existing unsaved text (its autosave was
      // cancelled up-front, so a crash before the next trigger would lose it).
      setAttachErr(String(err && err.message || err).includes('limit') ? 'File too large (max 25 MB).' : 'Could not attach file.')
      setTimeout(() => setAttachErr(''), 3500)
      flushSave().catch(() => {})
      return
    }
    // The blob landed and the ref is in the body; now persist. Union meta.attachments
    // from the note's existing record AND every ref the live body now embeds, so no
    // ref is ever dropped and no in-body blob is left without an attachments record
    // for the GC to reclaim.
    const attachments = Array.from(new Set([
      ...(note.meta.attachments || []),
      ...bodyAttachmentRefs(nextBody),
      res.path,
    ]))
    // putAttachment leased res.path as in-flight (GC-pinned) before the blob hit
    // disk. Hold that lease across onSave so a debounced GC firing in the pre-write
    // window can't free the brand-new blob, then release ONLY after onSave resolves
    // — the note now durably references the path, so the listNotes()-derived
    // referenced set covers it.
    try {
      await saveCurrentNote({ ...note.meta, title, attachments }, nextBody)
      releaseAttachment(res.path)
      setAttachErr('')
      window.mobius?.signal?.('attachment_added', { kind: isImage ? 'image' : 'file', bytes: f.size || 0, flattened: isImage })
    } catch (err) {
      // The SAVE was refused (durable-write dead-letter), NOT the attach. The app
      // surfaces this via its own 'Save failed' banner (writeNote sets saveError) —
      // do NOT mislabel it "Could not attach file" (the attach succeeded and the
      // image IS in the editor). KEEP the in-flight lease so a retry can't let the
      // GC free the still-referenced blob.
    }
  }

  // Image attachments with no embed left in the body — render them in a strip
  // so they stay visible inside the note (they already show on the card).
  const stranded = useMemo(() => strandedImageRefs(note.meta, body), [note.meta, body])
  const strandedKey = stranded.join('\n')
  const [strandedItems, setStrandedItems] = useState([])
  useEffect(() => {
    let live = true
    let urls = []
    const refs = strandedKey ? strandedKey.split('\n') : []
    setStrandedItems([])
    if (!refs.length || !resolveAttachment) return () => {}
    Promise.all(refs.map(async (ref) => ({ ref, url: await resolveAttachment(ref).catch(() => null) })))
      .then((resolved) => {
        const next = resolved.filter((item) => item.url)
        if (!live) { next.forEach((item) => URL.revokeObjectURL(item.url)); return }
        urls = next.map((item) => item.url)
        setStrandedItems(next)
      })
      .catch(() => {})
    return () => { live = false; urls.forEach((u) => URL.revokeObjectURL(u)) }
  }, [strandedKey, resolveAttachment])

  const count = wordCount(body)
  const tasks = taskSummary(body)
  const tone = normalizeColorName(note.meta.color)
  const iconSize = inCard ? 16 : 18

  const action = (name, label, onClick, { active, danger, disabled } = {}) => (
    <button
      type="button"
      onPointerDown={keepFocus}
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={label}
      disabled={disabled || closing}
      className={`nt-icon-btn${active ? ' is-active' : ''}${danger ? ' is-danger' : ''}`}
    ><Icon name={name} size={iconSize} /></button>
  )

  const toolbar = (
    <div className="nt-editor-actions" role="toolbar" aria-label="Note actions">
      {action('pin', note.meta.pinned ? 'Unpin' : 'Pin', () => {
        saveMetaPatch({ pinned: !latest.current?.note?.meta?.pinned }).catch(() => {})
      }, { active: !!note.meta.pinned })}
      {action('palette', 'Color', toggleColorPicker)}
      {action('folder', folder ? `Move from ${folder.name}` : 'Move to folder', toggleFolderPicker)}
      {action(locked ? 'lock' : 'unlock', locked ? 'Unlock' : 'Lock', () => {
        saveMetaPatch({ locked: !locked }).catch(() => {})
      }, { active: locked })}
      {inCard && onOpenPage && action('expand', 'Open as page', () => onOpenPage(note.meta.id))}
      {action('trash', locked ? 'Unlock before deleting' : 'Delete', () => onDelete(note.meta.id), { danger: true, disabled: locked })}
    </div>
  )

  // What you put in the note, apart from what you do with it. In a card it shares the
  // last row with Done; on a phone page it sits above the keyboard.
  const writing = (run) => () => { if (viewRef.current) run(viewRef.current) }
  const writingTools = (
    <div className="nt-writing-tools" role="toolbar" aria-label="Writing tools">
      {action('plus', 'Insert heading, list or quote', writing(openInsertMenu), { disabled: locked })}
      {action('checklist', isChecklist ? 'Switch to note' : 'Switch to checklist', toggleType, { active: isChecklist, disabled: locked })}
      {action('formula', 'Insert formula', writing(insertFormula), { disabled: locked })}
      {action('paperclip', 'Attach image or file', () => attachmentRef.current?.click(), { disabled: locked })}
      <span className="nt-touch-only">{action('undo', 'Undo typing', writing(undo), { disabled: locked })}</span>
    </div>
  )

  const titleField = (
    <textarea
      ref={titleRef}
      rows={1}
      name="note-title"
      autoComplete="off"
      value={title}
      readOnly={locked || closing}
      onChange={(e) => { if (!locked && !closing) setTitle(e.target.value.replace(/\n/g, ' ')) }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.nativeEvent?.isComposing) return
        e.preventDefault()
        viewRef.current?.focus()
      }}
      placeholder="Title"
      aria-label="Note title"
      enterKeyHint="next"
      className="nt-title-input"
    />
  )

  const bodyField = (
    <Editor
      value={body}
      onChange={locked || closing ? () => {} : setBody}
      resolveAttachment={resolveAttachment}
      viewRef={viewRef}
      syncKey={note.meta.id}
      readOnly={locked || closing}
    />
  )

  const strip = strandedItems.length > 0 && (
    <div className="nt-attach-strip" aria-label="Attached images">
      {strandedItems.map((item, index) => (
        <img
          key={item.ref}
          src={item.url}
          alt={`Attached image ${index + 1}`}
          className="nt-attach-thumb"
        />
      ))}
    </div>
  )

  const extras = (
    <>
      <input ref={attachmentRef} type="file" name="note-attachment" onChange={handleFile} disabled={locked} className="nt-file-input" />
      {showColors && (
        <ColorPicker
          anchorRef={colorBtnRef}
          placement={inCard ? 'above' : 'below'}
          current={note.meta.color}
          onPick={(c) => { saveMetaPatch({ color: c }).catch(() => {}); setShowColors(false) }}
          onDismiss={() => setShowColors(false)}
        />
      )}
      {showFolders && (
        <FolderPicker
          anchorRef={folderBtnRef}
          folders={folders}
          current={folder?.id || null}
          onPick={moveTo}
          onCreate={(name) => moveTo(onCreateFolder(name))}
          onDismiss={() => setShowFolders(false)}
        />
      )}
    </>
  )

  const shownStatus = closing ? 'Saving…' : status
  const statusLine = shownStatus && (
    <span className="nt-status is-default" role="status" aria-live="polite">{shownStatus}</span>
  )
  const attachError = attachErr && <div className="nt-attach-err" role="alert">{attachErr}</div>

  if (inCard) {
    return (
      <section
        ref={sheetRef}
        tabIndex={-1}
        className={`nt-card is-editing${tone ? ` nt-card--${tone}` : ''}${locked ? ' is-locked' : ''}`}
        aria-busy={closing ? 'true' : undefined}
        aria-label={`Editing ${title || 'untitled note'}`}
        inert={inactive ? true : undefined}
        onKeyDown={onEditorKeyDown}
      >
        <div className="nt-card-edit">{titleField}{bodyField}</div>
        {strip}
        {attachError}
        <footer className="nt-card-dock">
          {toolbar}
          <div className="nt-card-dock-foot">
            {!locked && writingTools}
            {statusLine || (
              <span className="nt-card-dock-note">
                {(locked || folder) && <Icon name={locked ? 'lock' : 'folder'} size={14} />}
                <span>{locked ? 'Locked' : folder ? folder.name : isDraft ? 'New note' : editorDate(note.meta)}</span>
              </span>
            )}
            <button type="button" className="nt-done-btn" onClick={() => closeEditor()} disabled={closing}>Done</button>
          </div>
        </footer>
        {extras}
      </section>
    )
  }

  return (
    <section
      ref={sheetRef}
      tabIndex={-1}
      className={`nt-page${tone ? ` nt-page--${tone}` : ''}${locked ? ' is-locked' : ''}`}
      aria-busy={closing ? 'true' : undefined}
      aria-label={title || 'Untitled note'}
      inert={inactive ? true : undefined}
      onKeyDown={onEditorKeyDown}
    >
      <header className="nt-page-bar">
        {showBack && (
          <button type="button" onClick={() => closeEditor()} aria-label="Back" title="Back" disabled={closing} className="nt-icon-btn">
            <Icon name="back" size={18} />
          </button>
        )}
        {statusLine || <span className="nt-page-trail">{folder ? folderLabel(folders, folder.id) : ''}</span>}
        {!locked && !toolsBelow && writingTools}
        {toolbar}
        {extras}
      </header>
      {attachError}
      <div className="nt-page-scroll">
        <div className="nt-page-column">
          {titleField}
          <div className="nt-page-meta" aria-label="Note details">
            {locked && <span className="nt-locked-tag"><Icon name="lock" size={13} />Locked</span>}
            <span>{isDraft ? 'New note' : editorDate(note.meta)}</span>
            <span>{count} word{count === 1 ? '' : 's'}</span>
            {tasks && <span>{tasks}</span>}
          </div>
          {bodyField}
          {strip}
        </div>
      </div>
      {!locked && toolsBelow && <footer className="nt-page-tools">{writingTools}</footer>}
    </section>
  )
}
