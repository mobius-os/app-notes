// Shows the newest delete's undo (offered, restoring) as the kit's toast. The offer itself
// lives in useDeleteUndo, and App reports a failed one.
import { useEffect } from 'react'
import { useToast } from '@mobius/ui'

export default function UndoToast({ deleted, onUndo }) {
  const { show, dismiss } = useToast()
  useEffect(() => {
    if (!deleted) return undefined
    const id = deleted.restoring
      ? show(`Restoring “${deleted.label}”…`, { timeout: 0 })
      : show(`Deleted “${deleted.label}”.`, { timeout: 0, action: { label: 'Undo', onClick: onUndo } })
    return () => dismiss(id)
  }, [deleted, onUndo, show, dismiss])
  return null
}
