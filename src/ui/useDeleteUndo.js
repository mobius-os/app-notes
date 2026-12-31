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
    if (!restored) {
      const { id } = deleted.note.meta
      setFailedNow((prev) => [...prev.filter((failed) => failed.note.meta.id !== id), deleted])
    }
    // Another note may have been deleted meanwhile; its own offer stays.
    if (undoableRef.current === attempt) endUndo()
  }, [restoreNote, setUndoableNow, setFailedNow, endUndo])

  const dismissFailedUndo = useCallback((id) => {
    setFailedNow((prev) => prev.filter((deleted) => deleted.note.meta.id !== id))
  }, [setFailedNow])
  const retryUndo = useCallback(async (id) => {
    const failed = failedRef.current.find((deleted) => deleted.note.meta.id === id)
    if (!failed || failed.restoring) return
    const setRestoring = (restoring) => setFailedNow((prev) => (
      prev.map((deleted) => (deleted.note.meta.id === id ? { ...deleted, restoring } : deleted))
    ))
    setRestoring(true)
    if (await restoreNote(failed.note)) dismissFailedUndo(id)
    else setRestoring(false)
  }, [restoreNote, setFailedNow, dismissFailedUndo])

  return { undoable, failedUndos, offerUndo, undoDelete, retryUndo, dismissFailedUndo }
}
