// The derived grid index: a small projection of every note (id, title,
// snippet, pinned, locked, color, folder, updated) so the home grid loads fast without parsing
// every note body. It is STRICTLY DERIVED from `notes/*.md` — never merged,
// never authoritative. If `index.json` is ever stale or conflicting, discard it
// and `rebuildFromFiles` (DESIGN §5, plan Task C5). Pure functions, no IO.

const SNIPPET_LEN = 140

// Reduce a markdown body to a short plain-text preview: drop the structural
// markers (headings, emphasis, code fences, list/quote bullets, link/image
// syntax) so the grid shows readable prose, then collapse whitespace and clip.
// This is a lightweight strip for previews — not a full markdown parser; the
// card itself renders real markdown via marked+DOMPurify.
function stripMarkdown(body) {
  let s = String(body ?? '')
  // Images: ![alt](url) → alt. Do images before links (same bracket shape).
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
  // Links: [text](url) → text.
  s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  // Inline/code-fence backticks.
  s = s.replace(/`+/g, '')
  // Emphasis runs: ** __ * _ ~~.
  s = s.replace(/(\*\*|__|~~|\*|_)/g, '')
  // Leading line markers: heading #, blockquote >, list bullets, ordered nums.
  s = s.replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+\.\s+)/gm, '')
  // Collapse all whitespace (incl. newlines) to single spaces.
  s = s.replace(/\s+/g, ' ').trim()
  return s
}

function snippetOf(body) {
  const text = stripMarkdown(body)
  return text.length > SNIPPET_LEN ? text.slice(0, SNIPPET_LEN) : text
}

// Project one `{meta, body}` to its index entry. Legacy fields from removed
// features (tags, archived) are not projected — the grid no longer reads them.
function toEntry({meta, body}) {
  return {
    id: meta.id,
    title: meta.title ?? '',
    snippet: snippetOf(body),
    pinned: meta.pinned ?? false,
    locked: meta.locked ?? false,
    color: meta.color ?? null,
    type: meta.type ?? 'note',
    updated: meta.updated,
    ...(meta.folder ? {folder: meta.folder} : {}),
  }
}

// Pinned notes first, then most-recently-updated first within each group.
// String comparison on ISO timestamps is chronological, so we sort on the raw
// `updated` value (missing → sorts last via empty string).
function byPinnedThenUpdatedDesc(a, b) {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
  const ua = a.updated ?? ''
  const ub = b.updated ?? ''
  if (ua === ub) return 0
  return ua < ub ? 1 : -1
}

// Build the derived index from an array of `{meta, body}` notes. Does not mutate
// the input (sorts a copy).
export function buildIndex(notes) {
  const entries = (notes ?? []).map(toEntry)
  entries.sort(byPinnedThenUpdatedDesc)
  return {notes: entries}
}

// The index with one note added or replaced, for a note written outside the open
// app (Save to Notes), so an offline start shows it before the full list arrives.
export function withNote(index, note) {
  const entries = index && Array.isArray(index.notes) ? index.notes : []
  const next = [toEntry(note), ...entries.filter((e) => e && e.id !== note.meta.id)]
  next.sort(byPinnedThenUpdatedDesc)
  return {notes: next}
}

// Alias used by the reconcile/storage layers when they rebuild the cache from
// the canonical files on disk. Same pure projection — named for the call site.
export function rebuildFromFiles(arr) {
  return buildIndex(arr)
}

// Reconstitute lightweight `{meta, body}` placeholders from a previously written
// index.json so the grid can paint instantly on cold load, before the canonical
// notes/*.md files are enumerated and parsed. The index has no full body, so the
// snippet stands in as the preview text until collection.list() replaces these with
// the authoritative notes (a brief transient — thumbnails/attachments appear on
// the full load). Returns [] for a missing/malformed index.
//
// `placeholder: true` marks each record as DISPLAY-ONLY. The snippet is a lossy
// projection (stripMarkdown reduces `![alt](path)` to bare alt text), so a
// placeholder body must never reach the editor: editing one and flushing it
// would overwrite the canonical markdown with the stripped snippet — exactly
// the data-destruction bug that erased image embeds from real notes. The app
// loads the authoritative note before opening the editor (see openEditor).
export function notesFromIndex(index) {
  const entries = index && Array.isArray(index.notes) ? index.notes : []
  return entries
    .filter((e) => e && e.id)
    .map((e) => ({
      meta: {
        id: e.id,
        title: e.title ?? '',
        pinned: e.pinned ?? false,
        locked: e.locked ?? false,
        color: e.color ?? null,
        type: e.type ?? 'note',
        updated: e.updated,
        ...(e.folder ? {folder: e.folder} : {}),
      },
      body: e.snippet ?? '',
      placeholder: true,
    }))
}
