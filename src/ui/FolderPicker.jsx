// "Move to" picker: recently used folders first, then the rest, with typing to
// filter or to name a new folder. Anchored beside the button on a wide screen,
// a bottom sheet on a phone. Portaled for the same reason as ColorPicker.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cleanFolderName, pickerFolders } from '../lib/folders.js'
import { Icon } from './icons.jsx'

const WIDTH = 272
const MAX_HEIGHT = 360
const MARGIN = 12

function placeBeside(anchor) {
  const r = anchor.getBoundingClientRect()
  const below = window.innerHeight - r.bottom - MARGIN - 6
  const above = r.top - MARGIN - 6
  const left = Math.max(MARGIN, Math.min(r.left, window.innerWidth - WIDTH - MARGIN))
  return below >= Math.min(MAX_HEIGHT, above)
    ? { left, top: r.bottom + 6, maxHeight: Math.min(MAX_HEIGHT, below) }
    : { left, bottom: window.innerHeight - r.top + 6, maxHeight: Math.min(MAX_HEIGHT, above) }
}

export default function FolderPicker({ anchorRef, folders, current, onPick, onCreate, onDismiss }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [pos, setPos] = useState(null)
  const panelRef = useRef(null)
  const inputRef = useRef(null)
  const listId = useId()
  const isSheet = typeof window !== 'undefined' && window.innerWidth < 560

  const { recent, rest } = pickerFolders(folders, query)
  const name = cleanFolderName(query)
  const taken = folders.some((f) => f.name.toLowerCase() === name.toLowerCase())
  const options = [
    ...recent.map((f, i) => ({ ...f, heading: i === 0 ? 'Recent' : null })),
    ...rest.map((f, i) => ({ ...f, heading: i === 0 && recent.length ? 'All folders' : null })),
    ...(current && !name ? [{ id: null, label: 'Remove from folder', icon: 'back' }] : []),
    ...(name && !taken ? [{ create: true, id: 'new', label: `Create “${name}”`, icon: 'folderPlus' }] : []),
  ]
  const at = Math.min(active, options.length - 1)

  const choose = (option) => {
    if (!option) return
    if (option.create) onCreate(name)
    else onPick(option.id)
  }

  useLayoutEffect(() => {
    if (isSheet || !anchorRef.current) return undefined
    const place = () => { if (anchorRef.current?.isConnected) setPos(placeBeside(anchorRef.current)) }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [anchorRef, isSheet])

  useEffect(() => {
    const opener = document.activeElement
    return () => { if (opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true }) }
  }, [])
  // The panel is hidden, and so can't take focus, until it has a place. With
  // folders to tap, a phone keeps its keyboard down until the field is used.
  const ready = isSheet || pos !== null
  useEffect(() => {
    if (!ready) return
    if (isSheet && folders.length) panelRef.current?.focus()
    else inputRef.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  const dismissRef = useRef(onDismiss)
  dismissRef.current = onDismiss
  useEffect(() => {
    const onDown = (e) => {
      if (panelRef.current?.contains(e.target) || anchorRef.current?.contains(e.target)) return
      dismissRef.current()
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [anchorRef])

  const onKeyDown = (e) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape' || e.key === 'Tab') onDismiss()
    else if (e.key === 'ArrowDown') setActive(options.length ? (at + 1) % options.length : 0)
    else if (e.key === 'ArrowUp') setActive(options.length ? (at - 1 + options.length) % options.length : 0)
    else if (e.key === 'Enter' && e.target === inputRef.current) choose(options[at])
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  return createPortal(
    <div className={`nt-folder-layer${isSheet ? ' is-sheet' : ''}`} data-nt-popover="">
      <div
        ref={panelRef}
        role="dialog"
        aria-label="Move to folder"
        tabIndex={-1}
        className="nt-folder-picker"
        style={isSheet ? undefined : { ...pos, width: WIDTH, visibility: pos ? 'visible' : 'hidden' }}
        onKeyDown={onKeyDown}
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setActive(0) }}
          name="folder-name"
          autoComplete="off"
          enterKeyHint="done"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={options.length ? `${listId}-${at}` : undefined}
          aria-label="Find or create a folder"
          placeholder={folders.length ? 'Move to…' : 'Name your first folder'}
          className="nt-folder-query"
        />
        <div id={listId} role="listbox" aria-label="Folders" className="nt-folder-options">
          {options.map((option, i) => (
            <div key={option.id ?? 'none'} role="presentation">
              {option.heading && <div className="nt-folder-heading" role="presentation">{option.heading}</div>}
              <div
                id={`${listId}-${i}`}
                role="option"
                aria-selected={option.id === current}
                className={`nt-folder-option${i === at ? ' is-active' : ''}`}
                onPointerEnter={() => setActive(i)}
                onClick={() => choose(option)}
              >
                <Icon name={option.icon || 'folder'} size={16} />
                <span>{option.label}</span>
                {option.id && option.id === current && <Icon name="check" size={16} />}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  )
}
