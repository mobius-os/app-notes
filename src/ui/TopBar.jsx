// The app's one header row: search, the Notes | Folders switch, and New note.
import { useState } from 'react'
import { Icon } from './icons.jsx'

const VIEWS = [
  { id: 'wall', label: 'Notes', icon: 'grid' },
  { id: 'folders', label: 'Folders', icon: 'folder' },
]

export default function TopBar({ appId, layout, onLayout, query, onQuery, onCreate }) {
  const [iconOk, setIconOk] = useState(true)

  return (
    <header className="nt-topbar">
      <div className="nt-topbar-inner">
        {/* Brand mark: the app's own glossy icon (downscaled + cached by the
            backend). Falls back to the accent dot if this install has no custom
            icon (the route 404s). */}
        {iconOk
          ? <img
              src={`/api/apps/${appId}/icon?size=128`}
              alt=""
              width={34} height={34}
              className="nt-brand-icon"
              onError={() => setIconOk(false)}
            />
          : <span className="nt-brand-fallback" aria-hidden="true">·</span>}
        <h1 className="nt-app-title">Notes</h1>
        <div className="nt-search-wrap" role="search">
          <Icon name="search" size={17} />
          <input
            value={query} onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return
              if (query) onQuery('')
              else e.currentTarget.blur()
            }}
            name="notes-search"
            autoComplete="off"
            placeholder="Search" aria-label="Search notes" title="Search ( / )" aria-keyshortcuts="/"
            className="nt-search"
          />
          {query && (
            <button
              type="button"
              className="nt-search-clear"
              onClick={() => onQuery('')}
              aria-label="Clear search"
            >Clear</button>
          )}
        </div>
        <div className="nt-views" role="group" aria-label="View">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              className={`nt-view-btn${layout === v.id ? ' is-active' : ''}`}
              aria-pressed={layout === v.id}
              aria-label={v.label}
              title={v.label}
              onClick={() => onLayout(v.id)}
            ><Icon name={v.icon} size={17} /><span>{v.label}</span></button>
          ))}
        </div>
        <button
          type="button"
          className="nt-new-note-btn"
          onClick={() => onCreate()}
          aria-label="New note"
          title="New note ( N )"
          aria-keyshortcuts="n"
        ><Icon name="plus" size={20} /></button>
      </div>
    </header>
  )
}
