// The app's one header row: search, the Notes | Folders switch, and New note.
import { useState } from 'react'
import { AppHeader, IconButton, SearchField, SegmentedControl } from '@mobius/ui'
import { Icon } from './icons.jsx'

// A phone shows only the icons; the names stay for screen readers (css.js).
const VIEWS = [
  { value: 'wall', title: 'Notes', label: <><Icon name="grid" size={16} /><span>Notes</span></> },
  { value: 'folders', title: 'Folders', label: <><Icon name="folder" size={16} /><span>Folders</span></> },
]

export default function TopBar({ appId, layout, onLayout, query, onQuery, onCreate, ...rest }) {
  const [iconOk, setIconOk] = useState(true)

  return (
    <AppHeader
      className="nt-topbar"
      title="Notes"
      icon={iconOk
        ? <img src={`/api/apps/${appId}/icon?size=128`} alt="" width={34} height={34} onError={() => setIconOk(false)} />
        : <Icon name="note" size={20} />}
      actions={(
        <>
          <SearchField
            className="nt-search"
            value={query}
            onChange={onQuery}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return
              e.preventDefault()
              if (query) onQuery('')
              else e.currentTarget.blur()
            }}
            name="notes-search"
            autoComplete="off"
            label="Search notes" title="Search ( / )" aria-keyshortcuts="/"
          />
          <SegmentedControl className="nt-views" label="View" options={VIEWS} value={layout} onChange={onLayout} />
          <IconButton
            variant="strong"
            className="nt-new-note"
            label="New note"
            title="New note ( N )"
            aria-keyshortcuts="n"
            icon={<Icon name="plus" size={18} />}
            onClick={() => onCreate()}
          />
        </>
      )}
      {...rest}
    />
  )
}
