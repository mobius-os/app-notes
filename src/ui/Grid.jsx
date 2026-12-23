// The wall: every note, newest first, packed into columns. Pinned notes get
// their own section on top. The card being edited is swapped for the editor in
// the same tile, so editing happens in place and in the same column.
import { memo } from 'react'
import Card from './Card.jsx'
import EditorPanel from './EditorPanel.jsx'
import Masonry from './Masonry.jsx'
import { folderById } from '../lib/folders.js'
import { wallSections } from '../lib/visible.js'

function Grid({ notes, hold, editor, folders, ...cardActions }) {
  const editingId = editor ? editor.note.meta.id : null
  const { pinned, others } = wallSections(notes, hold)

  const wall = (list) => {
    const byId = new Map(list.map((n) => [n.meta.id, n]))
    return (
      <Masonry
        ids={list.map((n) => n.meta.id)}
        editingId={editingId}
        renderItem={(id) => (id === editingId
          ? <EditorPanel variant="card" {...editor} />
          : <Card
              note={byId.get(id)}
              folderName={folderById(folders, byId.get(id).meta.folder)?.name || ''}
              folders={folders}
              {...cardActions}
            />)}
      />
    )
  }

  return (
    <div className="nt-grid-wrap">
      {pinned.length > 0 && <section className="nt-section"><h2 className="nt-section-head">Pinned</h2>{wall(pinned)}</section>}
      {others.length > 0 && <section className="nt-section">{pinned.length > 0 && <h2 className="nt-section-head">Others</h2>}{wall(others)}</section>}
    </div>
  )
}

export default memo(Grid)
