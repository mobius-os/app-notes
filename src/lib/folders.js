// Folder model: pure functions over plain folder records, no IO.
//
// A folder is one small JSON document at folders/<id>.json:
//   { id, name, parent, created, usedAt }
// `parent` is another folder id or null for the top level. `usedAt` is stamped
// whenever a note is moved into the folder, so "recent folders" is a sort over
// the records themselves rather than a second list that could drift.
//
// A note names its folder in meta.folder. A note with no folder, or with the id
// of a folder that no longer exists, simply sits at the top level. That default
// place is never shown as a folder of its own.

export const MAX_FOLDER_NAME = 80

export const folderPath = (id) => `folders/${id}.json`

export function cleanFolderName(name) {
  return String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_FOLDER_NAME)
}

export function newFolder(name, parent = null) {
  return {
    id: globalThis.crypto.randomUUID(),
    name: cleanFolderName(name),
    parent: parent || null,
    created: new Date().toISOString(),
    usedAt: null,
  }
}

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })

// Root-first chain of folders ending at `id`; [] when the folder is unknown.
// Two devices re-parenting offline could in principle produce a loop, so the
// walk stops at the first repeat instead of trusting the data.
export function folderTrail(folders, id) {
  const byId = new Map(folders.map((f) => [f.id, f]))
  const trail = []
  const seen = new Set()
  let cur = byId.get(id)
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id)
    trail.unshift(cur)
    cur = byId.get(cur.parent)
  }
  return trail
}

export function folderLabel(folders, id) {
  return folderTrail(folders, id).map((f) => f.name).join(' / ')
}

export function folderById(folders, id) {
  return (id && folders.find((f) => f.id === id)) || null
}

export function recentFolders(folders, limit = 4) {
  return folders
    .filter((f) => f.usedAt)
    .sort((a, b) => b.usedAt.localeCompare(a.usedAt))
    .slice(0, limit)
}

// What the move picker lists for a typed query: recent folders first, then the
// rest by full path. While typing, every match is one plain list.
export function pickerFolders(folders, query = '') {
  const labelled = folders.map((f) => ({ id: f.id, name: f.name, label: folderLabel(folders, f.id) }))
  const byLabel = (a, b) => byName({ name: a.label }, { name: b.label })
  const q = cleanFolderName(query).toLowerCase()
  if (q) {
    return { recent: [], rest: labelled.filter((f) => f.label.toLowerCase().includes(q)).sort(byLabel) }
  }
  const recentIds = recentFolders(folders).map((f) => f.id)
  return {
    recent: recentIds.map((id) => labelled.find((f) => f.id === id)),
    rest: labelled.filter((f) => !recentIds.includes(f.id)).sort(byLabel),
  }
}

// Flatten folders and notes into the visible rows of the tree. Folders sort by
// name; notes keep the order they arrive in (pinned, then recent). `open` is the
// Set of expanded folder ids.
export function treeRows(folders, notes, open) {
  const known = new Set(folders.map((f) => f.id))
  const foldersIn = new Map()
  for (const f of folders) {
    // A folder caught in a parent loop has no path to the top; show it there.
    const rooted = folderTrail(folders, f.id)[0]
    const parent = known.has(f.parent) && !known.has(rooted.parent) ? f.parent : null
    foldersIn.set(parent, [...(foldersIn.get(parent) || []), f])
  }
  const notesIn = new Map()
  for (const n of notes) {
    const home = known.has(n.meta.folder) ? n.meta.folder : null
    notesIn.set(home, [...(notesIn.get(home) || []), n])
  }
  const rows = []
  const walk = (parent, depth) => {
    for (const folder of [...(foldersIn.get(parent) || [])].sort(byName)) {
      const isOpen = open.has(folder.id)
      const count = (notesIn.get(folder.id) || []).length
      const empty = count === 0 && !(foldersIn.get(folder.id) || []).length
      rows.push({ kind: 'folder', id: folder.id, folder, depth, open: isOpen, count })
      if (!isOpen) continue
      walk(folder.id, depth + 1)
      if (empty) rows.push({ kind: 'empty', id: `empty:${folder.id}`, depth: depth + 1 })
    }
    for (const note of notesIn.get(parent) || []) rows.push({ kind: 'note', id: note.meta.id, note, depth })
  }
  walk(null, 0)
  return rows
}
