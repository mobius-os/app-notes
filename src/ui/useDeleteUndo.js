// The way back after a delete. The newest delete can be undone for a few seconds. An undo
// that fails holds the only copy of its note, so it is kept apart from that offer: later
// deletes replace the offer, and only a successful retry or a dismissal ends a failed one.
import { useCallback, useEffect, useRef, useState } from 'react'

// `restoreNote` puts the note back and answers whether that worked.
export function useDeleteUndo(restoreNote) {
  const [undoable, setUndoable] = useState(null)
  const [failedUndos, setFailedUndos] = useState([])
  const undoableRef = useRef(undoable)
  const failedRef = useRef(failedUndos)
  const timer = useRef(null)
  const setUndoableNow = useCallback((next) => {
    clearTimeout(timer.current)
    undoableRef.current = next
    setUndoable(next)
  }, [])
  const setFailedNow = useCallback((updater) => {
    failedRef.current = updater(failedRef.current)
    setFailedUndos(failedRef.current)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  // Replaces the entry in place, or adds it back if it was dismissed during a retry.
  const keepFailed = useCallback((failed) => {
    const isSame = (deleted) => deleted.note.meta.id === failed.note.meta.id
    setFailedNow((prev) => (
      prev.some(isSame) ? prev.map((deleted) => (isSame(deleted) ? failed : deleted)) : [...prev, failed]
    ))
  }, [setFailedNow])

  const endUndo = useCallback(() => setUndoableNow(null), [setUndoableNow])
  const offerUndo = useCallback((note, label) => {
    setUndoableNow({ note, label, restoring: false })
    timer.current = setTimeout(endUndo, 6500)
  }, [setUndoableNow, endUndo])

  const undoDelete = useCallback(async () => {
    const deleted = undoableRef.current
    if (!deleted || deleted.restoring) return
    const attempt = { ...deleted, restoring: true }
    setUndoableNow(attempt)
    const restored = await restoreNote(deleted.note)
    if (!restored) keepFailed(deleted)
    // Another note may have been deleted meanwhile; its own offer stays.
    if (undoableRef.current === attempt) endUndo()
  }, [restoreNote, setUndoableNow, keepFailed, endUndo])

  const dismissFailedUndo = useCallback((id) => {
    setFailedNow((prev) => prev.filter((deleted) => deleted.note.meta.id !== id))
  }, [setFailedNow])
  const retryUndo = useCallback(async (id) => {
    const failed = failedRef.current.find((deleted) => deleted.note.meta.id === id)
    if (!failed || failed.restoring) return
    keepFailed({ ...failed, restoring: true })
    if (await restoreNote(failed.note)) dismissFailedUndo(id)
    else keepFailed(failed)
  }, [restoreNote, keepFailed, dismissFailedUndo])

  return { undoable, failedUndos, offerUndo, undoDelete, retryUndo, dismissFailedUndo }
}
