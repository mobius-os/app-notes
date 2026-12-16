// Storage IO for Notes — the glue that touches window.mobius.storage for the
// non-note-document concerns: attachments (content-addressed blobs) and the
// derived index cache. The per-note documents themselves
// live behind collection.js (each note is a JSON document at notes/<id>.json,
// written through the platform's useDocument-style serialized writer). Pure logic
// (parse/serialize/hash/index) lives in the other src/lib/* modules so it
// stays unit-testable; this glue is browser-only.
//
// Canonical notes live at notes/<id>.json ({ meta, body }); body is the markdown
// string. Attachments are content-addressed blobs at attachments/<sha>.<ext>
// (immutable, dedup'd). index.json is a DERIVED cache (titles/snippets) — rebuilt
// from the notes, never authoritative.

import { buildIndex } from './index-cache.js'
import { attachmentPath, extFromType, noteAttachmentRefs, referencedAttachments } from './attachments.js'
import { notePath } from './note-doc.js'
import { parseFrontmatter } from './frontmatter.js'
import { leaseAttachment, releaseAttachment, inflightAttachmentPaths, attachmentLeaseRevision } from './attachment-leases.js'

// Re-export so callers that already reach for attachments through the store can
// release a lease without a second import; the editor also imports it directly.
export { releaseAttachment }

const S = () => window.mobius.storage
const offline = () => window.mobius?.online === false

// Hash raw bytes for content-addressed attachments (crypto.subtle is available
// in the same-origin secure-context iframe). hash.js handles string hashing for
// note content; binary is hashed here to avoid a lossy string round-trip.
async function sha256Bytes(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function extFromName(name) {
  const m = /\.([A-Za-z0-9]+)$/.exec(name || '')
  return m ? m[1].toLowerCase() : null
}

// Deleting blobs needs membership the server has just reported. A
// last-known listing is complete enough to draw the grid, but it can miss a
// note another device saved while this one was offline, and a removal issued
// offline is queued and replayed later without a fresh check.
async function serverListing(prefix) {
  let listing
  try {
    listing = typeof S().listWithStatus === 'function'
      ? await S().listWithStatus(prefix)
      : { entries: await S().list(prefix), complete: true, source: offline() ? 'cache' : 'server' }
  } catch { return null }
  if (!listing || listing.complete !== true || listing.source !== 'server') return null
  return Array.isArray(listing.entries) ? listing.entries : null
}

// Only attachment cleanup uses this enumeration. A deferred or queued
// import can leave the Markdown file as the sole durable copy, so count
// its references too without adding a second note to the collection.
// Markdown needs no note id for that: any readable text yields its links
// and frontmatter attachments. Fail closed only where references really
// cannot be determined (an unreadable file or a JSON body that is missing).
export async function listNotes() {
  const entries = await serverListing('notes')
  if (!entries) return null
  const out = []
  for (const e of entries) {
    if (e.type !== 'file') continue
    try {
      if (e.name.endsWith('.md')) {
        const text = await S().getText(e.path)
        if (typeof text !== 'string') return null
        out.push(parseFrontmatter(text))
      } else if (e.name.endsWith('.json')) {
        // Complete directory membership does not imply every member body is
        // cached. GC must stop if even one listed note is missing or malformed.
        const doc = await S().get(e.path)
        if (!doc || !doc.meta || !doc.meta.id) return null
        out.push({ meta: doc.meta, body: doc.body ?? '' })
      }
    } catch { return null }
  }
  return out
}

export async function loadNote(id) {
  let doc
  try { doc = await S().get(notePath(id)) } catch { return null }
  return doc && doc.meta && doc.meta.id ? { meta: doc.meta, body: doc.body ?? '' } : null
}

// Rewrite the derived index from the current in-memory notes. A cache for fast
// cold-load + the dreaming agent; discard-and-rebuild if ever stale.
export async function writeIndex(notes) {
  return S().set('index.json', buildIndex(notes))
}

export async function readIndex() {
  try { return await S().get('index.json') } catch { return null }
}

// Store a File/Blob as a content-addressed attachment; returns
// {sha, ext, path, name}. Same bytes -> same sha -> same path (dedupe). The
// 25 MiB cap is enforced by setBlob (throws); callers surface an in-app message.
// The returned path is LEASED as in-flight (GC-pinned) from before the blob hits
// disk; the caller MUST releaseAttachment(path) once a note durably references it
// (or the blob is otherwise abandoned), or the pin persists until reload.
export async function putAttachment(file) {
  const buf = await file.arrayBuffer()
  const sha = await sha256Bytes(buf)
  const ext = extFromType(file.type) || extFromName(file.name) || 'bin'
  const path = attachmentPath(sha, ext)
  // Lease BEFORE the write: if setBlob makes the blob visible to list() before its
  // promise settles, a concurrent GC must already see this path as referenced.
  leaseAttachment(path)
  try {
    await S().setBlob(path, file, { contentType: file.type || 'application/octet-stream' })
  } catch (err) {
    // The blob never landed — drop the lease so we don't pin a nonexistent path.
    releaseAttachment(path)
    throw err
  }
  return { sha, ext, path, name: file.name || `${sha}.${ext}` }
}

// Garbage-collect orphaned attachment blobs: build the referenced set from the
// AUTHORITATIVE on-disk notes, then remove any blob in attachments/ that nothing
// still references. Content-addressed blobs are shared, so a blob survives while
// ANY note keeps it. Runs after a delete or an editor save, so deleting a note —
// or editing an image/file ref out of a body — eventually frees its now-
// unreachable blobs. Best-effort: a failed list/remove is swallowed (the blob
// persists until the next sweep). Resolves 'deferred' when it stopped before
// finishing (offline, unreadable notes, or a lease changed mid-sweep), so the
// caller can sweep again once it reconnects; otherwise 'complete'.
//
// Unlike the pre-migration version, there is no separate "pending working copy"
// union to add: the runtime's read-your-writes means listNotes() already sees an
// in-flight edit's attachment ref (the queued write overlays the canonical read),
// so the authoritative note set is the complete referenced set.
// `pin` is an extra set/array of attachment paths to treat as referenced even if
// no on-disk note record names them yet — the OPEN editor's live body refs. A GC
// can fire (the 1.5s debounce) before a just-attached image's note write has
// settled to the canonical file; listNotes() then misses that fresh ref and would
// free the blob the editor is actively showing (a momentary stale revision could
// also transiently drop a ref). Pinning the open body's refs closes that window so
// a transient stale write can never orphan an in-use blob.
export async function gcAttachments(pin = []) {
  const revision = attachmentLeaseRevision()
  const entries = await serverListing('attachments')
  if (!entries) return 'deferred'
  const live = entries.filter((e) => e.type === 'file' && e.path.startsWith('attachments/'))
  if (!live.length) return 'complete'
  const notes = await listNotes().catch(() => null)
  if (notes == null) return 'deferred' // couldn't read the authoritative set — never free blindly
  const referenced = referencedAttachments(notes)
  for (const p of pin) if (typeof p === 'string') referenced.add(p)
  // Pin every in-flight attachment: its blob exists but no note references it YET
  // (the note write is still in flight). Freeing it here is the multi-image race.
  for (const p of inflightAttachmentPaths()) referenced.add(p)
  for (const e of live) {
    // A save, reattachment or Undo hold during any await invalidates our
    // snapshot, and going offline would queue the removal. Leave remaining
    // orphans for the next sweep.
    if (attachmentLeaseRevision() !== revision || offline()) return 'deferred'
    if (referenced.has(e.path)) continue
    try { await S().remove(e.path) } catch {}
  }
  return 'complete'
}

// Hold a deleted note's attachments for its Undo window. Its JSON is gone, so
// no sweep can see these references; the lease also stops a sweep that read
// the note set earlier. Call the returned release once Undo has restored the
// note or the window has closed; extra calls do nothing.
export function holdNoteAttachments(meta, body) {
  const paths = [...noteAttachmentRefs(meta, body)]
  for (const p of paths) leaseAttachment(p)
  let held = true
  return () => {
    if (!held) return
    held = false
    for (const p of paths) releaseAttachment(p)
  }
}

// Resolve an attachment path to an object URL for <img>/download. The caller
// OWNS the URL lifetime — revoke it on unmount / next render.
export async function attachmentURL(path) {
  let blob
  try { blob = await S().getBlob(path) } catch { return null }
  return blob ? URL.createObjectURL(blob) : null
}

export const pendingCount = () => S().pendingCount()
export const isOnline = () => (window.mobius ? window.mobius.online : true)
