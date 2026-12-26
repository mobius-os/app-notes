// Save to Notes: Notes' component under a chat reply
// (mobius.json `contributes`). It shows what will be saved and
// writes nothing until the owner presses Save. The note goes through the same
// collection writer, index and offline queue as a note made in Notes.

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CSS } from './css.js'
import { newNote, contentHash } from '../lib/note.js'
import { makeNoteCollection } from '../lib/collection.js'
import { notePath } from '../lib/note-doc.js'
import { addToIndex } from '../lib/store.js'
import { readItem, suggestTitle, bodyUnder, previewText, noteIdFor, noteIntent, SAVE_FROM_CHAT } from '../lib/from-chat.js'

// The frame shows through to whatever Möbius puts it on.
const FRAME_CSS = 'html, body { background: transparent; }'

// The note this item would be, when it is already in Notes.
async function existingNote(id) {
  try {
    const doc = await window.mobius.storage.get(notePath(id))
    return doc?.meta?.id === id ? doc : null
  } catch { return null }
}

export default function SaveFromChat({ appId, session }) {
  const item = useMemo(() => readItem(session.data?.data?.item), [session])
  const [title, setTitle] = useState(() => (item ? suggestTitle(item.body) : ''))
  // ready | saving | saved | error
  const [status, setStatus] = useState('ready')
  const [already, setAlready] = useState(false)
  const [queued, setQueued] = useState(false)
  const [id, setId] = useState(null)
  const busy = useRef(false)
  const pressed = useRef(false)
  const root = useRef(null)
  const doneButton = useRef(null)
  const collection = useMemo(() => makeNoteCollection(), [])
  useEffect(() => () => collection.destroy?.(), [collection])

  const active = status === 'saving'
  const report = (extra) => {
    if (root.current) session.setState({ view: { height: root.current.offsetHeight, active, ...extra } })
  }
  const reportRef = useRef(report)
  reportRef.current = report
  useLayoutEffect(() => {
    reportRef.current()
    const observer = new ResizeObserver(() => reportRef.current())
    observer.observe(root.current)
    return () => observer.disconnect()
  }, [session, active])

  // Saved before (an earlier tap, or this component starting over): say so.
  useEffect(() => {
    if (!item) return undefined
    let live = true
    noteIdFor(item).then(async (noteId) => {
      if (!live) return
      setId(noteId)
      if (live && !busy.current && await existingNote(noteId)) { setAlready(true); setStatus('saved') }
    })
    return () => { live = false }
  }, [item])

  // Save is gone once it has saved, so the keyboard moves on to Done.
  useEffect(() => { if (status === 'saved' && pressed.current) doneButton.current?.focus() }, [status])

  const done = () => { if (!busy.current) report({ done: true }) }
  const save = async () => {
    if (!item || busy.current || status === 'saved') return
    busy.current = true
    pressed.current = true
    setStatus('saving')
    try {
      const noteId = id || await noteIdFor(item)
      setId(noteId)
      if (await existingNote(noteId)) { setAlready(true); setStatus('saved'); return }
      const meta = { ...newNote({ title: title.trim() }), id: noteId, savedFromChat: item.chatId || true }
      const body = bodyUnder(title, item.body)
      meta.content_hash = await contentHash(meta, body)
      const note = { meta, body }
      let result
      try {
        ;({ result } = await collection.create(noteId, note, { conflictContext: { kind: SAVE_FROM_CHAT } }))
      } catch (err) {
        if (err?.status !== 412) throw err
        // Saved meanwhile from somewhere else: that note stays as it is.
        setAlready(true); setStatus('saved'); return
      }
      setQueued(result?.durability === 'queued')
      addToIndex(note).catch(() => {})
      window.mobius?.signal?.('item_created', { type: 'note', source: 'chat' })
      setStatus('saved')
    } catch (err) {
      window.mobius?.signal?.('error', { message: err?.message ?? 'save failed', source: 'save-from-chat' })
      setStatus('error')
    } finally {
      busy.current = false
    }
  }
  const open = () => {
    window.parent.postMessage({ type: 'moebius:open-app', appId, intent: noteIntent(id) }, '*')
    done()
  }
  const onKeyDown = (e) => { if (e.key === 'Escape') { e.preventDefault(); done() } }

  let content
  if (!item) {
    content = <div className="nt-saver-row">
      <p className="nt-saver-note">There is no text here to save.</p>
      <button type="button" className="nt-saver-btn" onClick={done}>Done</button>
    </div>
  } else if (status === 'saved') {
    content = <div className="nt-saver-row">
      <button type="button" className="nt-saver-btn" onClick={open} disabled={!id}>Open note</button>
      <button type="button" className="nt-saver-btn is-primary" ref={doneButton} onClick={done}>Done</button>
    </div>
  } else {
    const body = bodyUnder(title, item.body)
    const lines = body.split('\n').length
    content = <form className="nt-saver-form" onSubmit={(e) => { e.preventDefault(); save() }}>
      <label className="nt-saver-label" htmlFor="nt-saver-title">Title</label>
      <input id="nt-saver-title" className="nt-saver-title" value={title} maxLength={120}
        placeholder="Untitled" autoComplete="off" onChange={(e) => setTitle(e.target.value)} />
      <div className={`nt-saver-preview${lines <= 5 && body.length < 320 ? ' is-short' : ''}`}
        role="group" aria-label="What will be saved">{previewText(body)}</div>
      <div className="nt-saver-row">
        {status === 'error' ? <p className="nt-saver-note is-error" role="alert">Could not save. Try again.</p>
          : item.clipped ? <p className="nt-saver-note">Only the first 200,000 characters fit in one note.</p> : null}
        <button type="button" className="nt-saver-btn" onClick={done} disabled={status === 'saving'}>Cancel</button>
        <button type="submit" className="nt-saver-btn is-primary" disabled={status === 'saving'}>
          {status === 'saving' ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  }
  return <div ref={root} className="nt-saver" onKeyDown={onKeyDown}>
    <style>{CSS + FRAME_CSS}</style>
    {/* Always here, so a screen reader hears it change. */}
    <p className="nt-saver-done" role="status">{status !== 'saved' ? ''
      : already ? 'This is already in Notes.' : queued ? 'Saved to Notes. It syncs when you are back online.' : 'Saved to Notes.'}</p>
    {content}
  </div>
}
