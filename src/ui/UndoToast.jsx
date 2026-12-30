// The way back after a delete. App owns the undo window and its state (offered,
// restoring) and reports a failed restore itself; this shows the rest as the kit's toast.
import { useEffect } from 'react'
import { useToast } from '@mobius/ui'

export default function UndoToast({ deleted, onUndo }) {
  const { show, dismiss } = useToast()
  useEffect(() => {
    if (!deleted || deleted.error) return undefined
    const id = deleted.restoring
      ? show(`Restoring “${deleted.label}”…`, { timeout: 0 })
      : show(`Deleted “${deleted.label}”.`, { timeout: 0, action: { label: 'Undo', onClick: onUndo } })
    return () => dismiss(id)
  }, [deleted, onUndo, show, dismiss])
  return null
}
