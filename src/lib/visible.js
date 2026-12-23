// Pure selection logic for the home grid: which notes show for a search query,
// and in what order. Kept out of app.jsx so the ordering contract — pinned
// first, then most-recently-EDITED first — is unit-testable.
//
// `updated` is stamped only by real content changes (persist compares content
// hashes before stamping; see app.jsx), so this sort moves a note to the top
// when it is edited, never when it is merely opened. Legacy fields from
// removed features (meta.archived, meta.tags) are deliberately ignored: an
// archived note from v1.1 simply appears in the main list.
export function visibleNotes(notes, query) {
  const q = (query || '').trim().toLowerCase()
  let list = notes
  if (q) {
    list = list.filter((n) =>
      (n.meta.title || '').toLowerCase().includes(q) ||
      (n.body || '').toLowerCase().includes(q))
  }
  return [...list].sort((a, b) => {
    if (!!a.meta.pinned !== !!b.meta.pinned) return a.meta.pinned ? -1 : 1
    return (b.meta.updated || '').localeCompare(a.meta.updated || '')
  })
}

// Freeze the wall while a note is edited in place. `hold` is the [{id, pinned}]
// order at the moment editing began: autosaves restamp `updated`, a new pin
// changes the section, and typing can stop matching the search, but none of
// those may move the card out from under the cursor. Notes that appear during
// the edit (a new draft) go first.
export function wallSections(notes, hold = null) {
  if (!hold) {
    return {
      pinned: notes.filter((n) => n.meta.pinned),
      others: notes.filter((n) => !n.meta.pinned),
    }
  }
  const byId = new Map(notes.map((n) => [n.meta.id, n]))
  const held = new Set(hold.map((h) => h.id))
  const take = (pinned) => hold.filter((h) => h.pinned === pinned && byId.has(h.id)).map((h) => byId.get(h.id))
  return { pinned: take(true), others: [...notes.filter((n) => !held.has(n.meta.id)), ...take(false)] }
}

export function holdWall(notes) {
  return notes.map((n) => ({ id: n.meta.id, pinned: !!n.meta.pinned }))
}
