// The folder view: one tree of folders and notes, with the open note as a page.
// On a wide pane the tree stays beside the page; on a phone the page covers it.
// Notes without a folder are listed after the folders, with no folder of their own.
import { useState } from 'react'
import { folderLabel, treeRows } from '../lib/folders.js'
import { noteDisplayName } from '../lib/note-label.js'
import { normalizeColorName } from './colors.js'
import { Icon } from './icons.jsx'

// Inline name field for a new or renamed folder. Enter or leaving the field keeps
// the name, Escape or an empty field drops it.
function NameField({ initial = '', label, onDone }) {
  const [name, setName] = useState(initial)
  return (
    <input
      autoFocus
      value={name}
      onChange={(e) => setName(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => onDone(name)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter') e.currentTarget.blur()
        else if (e.key === 'Escape') { e.stopPropagation(); onDone('') }
      }}
      name="folder-name"
      autoComplete="off"
      enterKeyHint="done"
      aria-label={label}
      placeholder="Folder name"
      className="nt-name-field"
    />
  )
}

function RowTool({ icon, label, onClick, danger }) {
  return (
    <button type="button" className={`nt-icon-btn${danger ? ' is-danger' : ''}`} aria-label={label} title={label} onClick={onClick}>
      <Icon name={icon} size={16} />
    </button>
  )
}

const depthClass = (depth) => `nt-row nt-depth-${Math.min(depth, 6)}`

function NoteRow({ note, depth, isOpen, trail, onOpenNote }) {
  const { meta, body } = note
  const tone = normalizeColorName(meta.color)
  return (
    <li
      className={`${depthClass(depth)}${isOpen ? ' is-current' : ''}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/x-note-id', meta.id)
        e.dataTransfer.effectAllowed = 'move'
      }}
    >
      <button
        type="button"
        className="nt-row-main"
        data-note-id={meta.id}
        aria-current={isOpen ? 'page' : undefined}
        onClick={() => onOpenNote(meta.id)}
      >
        <span className={`nt-row-icon${tone ? ` nt-ink--${tone}` : ''}`}><Icon name={meta.type === 'checklist' ? 'checklist' : 'note'} size={17} /></span>
        <span className="nt-row-name">{noteDisplayName(meta, body)}</span>
        {trail && <span className="nt-row-trail">{trail}</span>}
        {meta.pinned && <Icon name="pin" size={13} aria-label="Pinned" aria-hidden={undefined} role="img" />}
        {meta.locked && <Icon name="lock" size={13} aria-label="Locked" aria-hidden={undefined} role="img" />}
      </button>
    </li>
  )
}

export default function FolderView({
  folders, notes, searching, openId, expanded, current,
  onSelectFolder, onOpenNote, onNewNote, onCreateFolder, onRenameFolder, onDeleteFolder, onMoveNote,
  children,
}) {
  // { id } while renaming, { parent } while naming a new folder.
  const [naming, setNaming] = useState(null)
  const [dropOn, setDropOn] = useState(undefined)

  const startFolder = (parent) => {
    if (parent && !expanded.has(parent)) onSelectFolder(parent, true)
    setNaming({ parent })
  }
  const newFolderRow = (depth) => (
    <li className={`${depthClass(depth)} is-folder`} key="new-folder">
      <div className="nt-row-main">
        <span className="nt-row-chevron" />
        <span className="nt-row-icon"><Icon name="folder" size={17} /></span>
        <NameField label="New folder name" onDone={(name) => { onCreateFolder(name, naming.parent); setNaming(null) }} />
      </div>
    </li>
  )
  const dropTarget = (id) => ({
    onDragOver: (e) => {
      if (!e.dataTransfer.types.includes('text/x-note-id')) return
      e.preventDefault()
      e.stopPropagation()
      if (dropOn !== id) setDropOn(id)
    },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDropOn(undefined) },
    onDrop: (e) => {
      const noteId = e.dataTransfer.getData('text/x-note-id')
      setDropOn(undefined)
      if (!noteId) return
      e.preventDefault()
      e.stopPropagation()
      onMoveNote(noteId, id)
    },
  })

  const folderRow = ({ folder, depth, open, count }) => (
    <li
      key={folder.id}
      className={`${depthClass(depth)} is-folder${current === folder.id ? ' is-selected' : ''}${dropOn === folder.id ? ' is-drop' : ''}`}
      {...dropTarget(folder.id)}
    >
      {naming?.id === folder.id
        ? (
          <div className="nt-row-main">
            <span className="nt-row-chevron" />
            <span className="nt-row-icon"><Icon name="folder" size={17} /></span>
            <NameField initial={folder.name} label={`Rename ${folder.name}`} onDone={(name) => { onRenameFolder(folder.id, name); setNaming(null) }} />
          </div>
        )
        : (
          <>
            <button type="button" className="nt-row-main" aria-expanded={open} onClick={() => onSelectFolder(folder.id)}>
              <span className={`nt-row-chevron${open ? ' is-open' : ''}`}><Icon name="chevron" size={14} /></span>
              <span className="nt-row-icon"><Icon name={open ? 'folderOpen' : 'folder'} size={17} /></span>
              <span className="nt-row-name">{folder.name}</span>
              {count > 0 && <span className="nt-row-count">{count}</span>}
            </button>
            <div className="nt-row-tools">
              <RowTool icon="plus" label={`New note in ${folder.name}`} onClick={() => onNewNote(folder.id)} />
              <RowTool icon="folderPlus" label={`New folder in ${folder.name}`} onClick={() => startFolder(folder.id)} />
              <RowTool icon="edit" label={`Rename ${folder.name}`} onClick={() => setNaming({ id: folder.id })} />
              <RowTool icon="trash" danger label={`Delete ${folder.name}`} onClick={() => onDeleteFolder(folder.id)} />
            </div>
          </>
        )}
    </li>
  )

  const rows = []
  if (searching) {
    for (const note of notes) {
      rows.push(<NoteRow key={note.meta.id} note={note} depth={0} isOpen={note.meta.id === openId} trail={folderLabel(folders, note.meta.folder)} onOpenNote={onOpenNote} />)
    }
  } else {
    if (naming && !naming.id && !naming.parent) rows.push(newFolderRow(0))
    for (const row of treeRows(folders, notes, expanded)) {
      if (row.kind === 'folder') {
        rows.push(folderRow(row))
        if (naming && !naming.id && naming.parent === row.id) rows.push(newFolderRow(row.depth + 1))
      } else if (row.kind === 'note') {
        rows.push(<NoteRow key={row.id} note={row.note} depth={row.depth} isOpen={row.id === openId} onOpenNote={onOpenNote} />)
      } else if (naming?.parent !== row.id.slice('empty:'.length)) {
        rows.push(<li key={row.id} className={`${depthClass(row.depth)} nt-row-empty`}>Empty</li>)
      }
    }
  }

  return (
    <div className="nt-folders">
      <nav className={`nt-tree nt-scroll${dropOn === null ? ' is-drop' : ''}`} aria-label="Folders" {...dropTarget(null)}>
        <ul className="nt-rows">{rows}</ul>
        {searching
          ? notes.length === 0 && <p className="nt-tree-hint">No matching notes</p>
          : (
            <button type="button" className="nt-new-folder" onClick={() => startFolder(null)}>
              <Icon name="folderPlus" size={17} />New folder
            </button>
          )}
      </nav>
      {children}
    </div>
  )
}
