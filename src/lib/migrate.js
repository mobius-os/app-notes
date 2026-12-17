// One-time, idempotent migration of legacy markdown notes to the per-note JSON
// document model. Before this app version every note lived at notes/<id>.md as
// frontmatter-markdown; useDocument is JSON-only, so the canonical envelope moved
// to notes/<id>.json holding { meta, body } (body is still the markdown string).
// Existing installs have .md files on disk that the new code never reads, so
// without this pass the user's notes would vanish from the grid. This runs once
// at startup, BEFORE the first list/load, and is safe to re-run.
//
// Conservative order per note (never lose a note mid-migration):
//   1. If notes/<id>.json already exists, the note is already migrated. Never
//      re-put it: a re-put of our stale local copy could clobber a newer edit
//      from another device. Retire a leftover .md only when an online versioned
//      read shows the server holds that .json (a plain read could be a queued
//      local write). Until then the .md stays: notes never read it, but cleanup
//      keeps its attachments.
//   2. Otherwise read the legacy notes/<id>.md (getText), parse frontmatter →
//      { meta, body }; skip anything without a valid id.
//   3. durableWrite notes/<id>.json. The .md is deleted ONLY when that write
//      resolves durability === 'synced' (the server confirmed it). A 'queued'
//      (offline) write KEEPS the .md (queued is not proof of server arrival); a
//      dead-lettered write KEEPS the .md and the next startup retries. So the .md
//      is never removed unless its .json is provably on the server.
//
// `list('notes')` returns BOTH .md and .json during the transition; the new
// collection.list() ignores non-.json entries, so a half-migrated dir still
// renders every already-converted note.

import { parseFrontmatter } from './frontmatter.js'
import { notePath, legacyPath } from './note-doc.js'

const S = () => window.mobius.storage

const idFromMd = (name) => (name.endsWith('.md') ? name.slice(0, -3) : null)

// Migrate one legacy note id. Returns:
//   'migrated' — JSON written and the server CONFIRMED it (durability 'synced');
//                only then is the legacy .md removed.
//   'queued'   — JSON durably outboxed offline (durability 'queued', guaranteed
//                retry). The .md is KEPT: 'queued' is NOT proof the .json reached
//                the server (the queued write can still dead-letter on drain). The
//                .md stays a dormant, harmless fallback — collection.list() ignores
//                non-.json entries, so it never double-shows the note.
//   'already'  — a .json already exists for this id. It is never re-written:
//                durableWrite is last-write-wins, so a re-put of our stale local
//                copy could clobber a newer edit landed from another device. The
//                leftover .md is removed only once the server's own copy of the
//                .json is read back (getWithVersion online); a queued import keeps
//                it until then.
//   'skipped'  — no readable legacy note (already gone / malformed).
//   'deferred' — the JSON write dead-lettered (a fatal 4xx the server refused);
//                the .md is KEPT and the next startup retries.
// Never throws.
//
// The .md is removed in two places: the 'synced' branch below, where the server
// confirmed the write this run made, and retireConfirmedLegacy, where the server
// returned the .json itself. It is never removed on a local get() (which overlays
// un-synced pending writes), never on 'queued', and never by re-putting a
// pre-existing .json. That is the invariant: a note's .md fallback disappears only
// once its .json is provably on the server.
export async function migrateNote(id) {
  let json
  try { json = await S().get(notePath(id)) } catch { json = undefined }
  if (json && json.meta && json.meta.id === id) {
    // A .json already exists for this exact id. Do not re-write it (clobber risk,
    // see above); drop the .md only if the server already holds the .json.
    await retireConfirmedLegacy(id)
    return 'already'
  }

  // No .json yet — this run migrates the note. Parse the legacy .md.
  let text
  try { text = await S().getText(legacyPath(id)) } catch { text = null }
  if (text == null) return 'skipped'
  const { meta, body } = parseFrontmatter(text)
  if (!meta || !meta.id) return 'skipped'

  // durableWrite resolves DURABLE (synced | queued) or REJECTS DurableWriteError on
  // a dead-letter (a fatal 4xx). set() is NOT used: it falsely reports {synced} for
  // a dead-lettered write, which would delete the .md while the .json never landed.
  let res
  try { res = await S().durableWrite(notePath(id), { meta, body }, { kind: 'json' }) }
  catch { return 'deferred' } // dead-lettered — keep the .md, retry next startup
  if (res && res.durability === 'synced') {
    // Server CONFIRMED the .json. Only now is the .md fallback safe to remove.
    try { await S().remove(legacyPath(id)) } catch {}
    return 'migrated'
  }
  return 'queued' // durably outboxed but NOT server-confirmed — keep the .md
}

// An earlier queued import keeps its .md as the only durable copy. Once the
// server returns this note's .json, the .md is redundant, and keeping it would
// make attachment cleanup hold blobs the note has since dropped. An offline
// versioned read carries the local overlay, so it confirms nothing.
async function retireConfirmedLegacy(id) {
  if (typeof S().getWithVersion !== 'function') return
  let confirmed
  try { confirmed = await S().getWithVersion(notePath(id)) } catch { return }
  if (!confirmed || confirmed.offline || confirmed.value?.meta?.id !== id) return
  try { await S().remove(legacyPath(id)) } catch {}
}

// Sweep notes/ once: migrate every legacy .md that has no .json yet. Best-effort
// and idempotent — a failed read/list leaves the dir as-is for the next startup.
// Returns the per-id results (handy for tests / a startup signal).
export async function migrateLegacyNotes() {
  let entries
  try { entries = await S().list('notes') } catch { return [] }
  const results = []
  for (const e of entries || []) {
    if (e.type !== 'file') continue
    const id = idFromMd(e.name)
    if (!id) continue
    results.push([id, await migrateNote(id)])
  }
  return results
}
