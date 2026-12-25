// The way back after a delete. App owns the undo window and its state (offered,
// restoring, failed); this only shows the current one as the kit's toast.
import { useEffect } from 'react'
import { useToast } from '@mobius/ui'

export default function UndoToast({ deleted, onUndo }) {
  const { show, dismiss } = useToast()
  useEffect(() => {
    if (!deleted) return undefined
    const id = deleted.restoring
      ? show(`Restoring “${deleted.label}”…`, { timeout: 0 })
      : show(deleted.error || `Deleted “${deleted.label}”.`, {
        timeout: 0,
        tone: deleted.error ? 'danger' : undefined,
        action: { label: deleted.error ? 'Try again' : 'Undo', onClick: onUndo },
      })
    return () => dismiss(id)
  }, [deleted, onUndo, show, dismiss])
  return null
}
