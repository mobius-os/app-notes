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

import { buildIndex, withNote } from './index-cache.js'
import { attachmentPath, extFromType } from './attachments.js'
import { folderPath } from './folders.js'

const S = () => window.mobius.storage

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

// Rewrite the derived index from the current in-memory notes. A cache for fast
// cold-load + the dreaming agent; discard-and-rebuild if ever stale.
export async function writeIndex(notes) {
  return S().set('index.json', buildIndex(notes))
}

// Add one note written outside the open app. The open app rewrites the index
// from its own list later; the next full list puts this note back if it did not
// know it yet.
export async function addToIndex(note) {
  return S().set('index.json', withNote(await readIndex(), note))
}

export async function readIndex() {
  try { return await S().get('index.json') } catch { return null }
}

// Every folder record, or null when the list can't be known yet (a cold offline
// start), so the caller keeps what it has instead of treating it as empty.
export async function listFolders() {
  let listing
  try {
    listing = typeof S().listWithStatus === 'function'
      ? await S().listWithStatus('folders')
      : { entries: await S().list('folders'), complete: window.mobius?.online !== false }
  } catch { return null }
  if (!listing || listing.complete !== true) return null
  const files = (listing.entries || []).filter((e) => e.type === 'file' && e.name.endsWith('.json'))
  const docs = await Promise.all(files.map((e) => S().get(e.path).catch(() => null)))
  return docs.filter((d) => d && d.id && d.name)
}

export const saveFolder = (folder) => S().set(folderPath(folder.id), folder)
export const removeFolder = (id) => S().remove(folderPath(id))

// How the owner left the app: which view, and which folders were expanded.
export async function readLayout() {
  try { return await S().get('layout.json') } catch { return null }
}
export const writeLayout = (layout) => S().set('layout.json', layout)

// Store a File/Blob as a content-addressed attachment; returns
// {sha, ext, path, name}. Same bytes -> same sha -> same path (dedupe). The
// 25 MiB cap is enforced by setBlob (throws); callers surface an in-app message.
export async function putAttachment(file) {
  const buf = await file.arrayBuffer()
  const sha = await sha256Bytes(buf)
  const ext = extFromType(file.type) || extFromName(file.name) || 'bin'
  const path = attachmentPath(sha, ext)
  await S().setBlob(path, file, { contentType: file.type || 'application/octet-stream' })
  return { sha, ext, path, name: file.name || `${sha}.${ext}` }
}

const DAY = 24 * 60 * 60 * 1000

// Delete attachments that no file in notes/ mentions any more, old Markdown originals
// included. The app runs this once after it loads and aborts `signal` at the first
// change, so it never races an edit, an attach or an Undo made here. It trusts only
// what the server holds right now, with nothing unsent on this device; any doubt (a
// failed read, a partial listing) deletes nothing. An attachment is stored before the
// note that shows it, so a recent one is left alone.
export async function gcAttachments(signal) {
  const storage = S()
  if (window.mobius.runtimeFeatures?.authoritativeVersionedReads !== true) return
  if (await storage.pendingCount()) return
  const listFiles = async (prefix, options) => {
    const { entries, complete, source } = await storage.listWithStatus(prefix, options)
    if (!complete || source !== 'server') throw new Error(`could not list ${prefix}`)
    return entries.filter((e) => e.type === 'file')
  }
  const old = (await listFiles('attachments')).filter((e) => Date.parse(e.modified_at) < Date.now() - DAY)
  if (!old.length) return

  const texts = []
  for (const { name, path, content } of await listFiles('notes', { includeContent: true })) {
    let text = content
    if (text == null) { // too large to be listed inline, or not JSON
      const read = await storage.getWithVersion(path, name.endsWith('.json') ? 'json' : 'text')
      if (read.offline || read.value == null) throw new Error(`could not read ${path}`)
      text = read.value
    }
    texts.push(JSON.stringify(text))
  }

  for (const { path } of old) {
    if (texts.some((text) => text.includes(path))) continue
    if (signal.aborted) return
    if ((await storage.remove(path))?.queued) return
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
