// Note model helpers: content identity (contentHash) and lifecycle (newNote,
// bumpRev). These are pure functions over plain `{meta, body}` records — no IO.
// The storage-IO layer (Phase E `store.js`) is what reads/writes the actual
// files; this module just defines what a note *is* and how its identity is
// computed (DESIGN §5, plan Phase C / Tasks C2–C3).

import {sha256Hex} from './hash.js'

// The fields that define a note's *content identity*. Everything else in
// frontmatter is volatile bookkeeping (updated, content_hash, mobius_rev,
// parent_rev, created, id) and must NOT feed the hash — otherwise two devices
// that made the same semantic edit would compute different hashes and content
// equality would become unstable. The app uses this hash to suppress no-op writes.
//
// We normalize to a canonical shape with a fixed key order and defaulted values
// so the hash is invariant under meta key reordering and missing-vs-default
// fields. `JSON.stringify` of this fixed-shape object is the digest input.
//
// `tags` and `archived` belong to REMOVED features (v1.2) but stay in the hash
// input with their defaults: stored hashes were computed over them, and dropping
// them would make every legacy note look edited on its first comparison. New
// notes never set them, so normalize()'s defaults keep their hashes identical
// to an explicit `tags: [], archived: false`.
//
// Attachments are content too: a stranded image/file can live only in
// meta.attachments, so an attachment-only update must not look like a no-op.
function normalize(meta, body) {
  return {
    title: meta.title ?? '',
    body: String(body ?? ''),
    pinned: meta.pinned ?? false,
    locked: meta.locked ?? false,
    color: meta.color ?? null,
    tags: Array.isArray(meta.tags) ? meta.tags : [],
    attachments: Array.isArray(meta.attachments) ? meta.attachments : [],
    type: meta.type ?? 'note',
    archived: meta.archived ?? false,
    folder: meta.folder || null,
  }
}

export async function contentHash(meta, body) {
  const canonical = normalize(meta, body)
  // Fixed key order: build the JSON from an explicit field list, not from
  // Object.keys, so reordering the input meta can never change the digest.
  const fields = [
    canonical.title,
    canonical.body,
    canonical.pinned,
    canonical.locked,
    canonical.color,
    canonical.tags,
    canonical.attachments,
    canonical.type,
    canonical.archived,
  ]
  // `folder` came later: it joins the digest only when set, so every hash stored
  // before folders existed stays valid.
  if (canonical.folder) fields.push(canonical.folder)
  return sha256Hex(JSON.stringify(fields))
}

// Did the owner's writing change, as opposed to how the note is organised? Pin,
// color, lock and folder changes are saved but must not make an old note look
// freshly edited, because the wall is sorted by `updated`.
export function sameWriting(a, b) {
  const x = normalize(a.meta, a.body)
  const y = normalize(b.meta, b.body)
  return x.title === y.title && x.body === y.body && x.type === y.type
    && JSON.stringify(x.attachments) === JSON.stringify(y.attachments)
}

function nowIso() {
  return new Date().toISOString()
}

// A brand-new note: a fresh uuid, rev 1 based on the implicit empty rev 0, and
// the design's default frontmatter (DESIGN §5). created === updated at birth.
// `type` defaults to 'note'; pass 'checklist' to start in checklist mode.
// No `tags`/`archived` — those features are gone; normalize() defaults keep
// the content hash identical to the explicit-default form legacy notes carry.
export function newNote({title, type, folder} = {}) {
  const ts = nowIso()
  return {
    id: globalThis.crypto.randomUUID(),
    title: title ?? '',
    pinned: false,
    locked: false,
    color: null,
    type: type ?? 'note',
    created: ts,
    updated: ts,
    mobius_rev: 1,
    parent_rev: 0,
    attachments: [],
    ...(folder ? {folder} : {}),
  }
}

export function isBlankNote(meta = {}, body = '') {
  const hasTitle = Boolean((meta.title || '').trim())
  const hasBody = Boolean(String(body || '').trim())
  const hasAttachments = Array.isArray(meta.attachments) && meta.attachments.length > 0
  return !hasTitle && !hasBody && !hasAttachments
}

// Advance a note one canonical revision: the new rev's parent is the rev we
// based this write on, and `updated` is refreshed. Returns a NEW object — the
// caller's input is never mutated, so a failed write can't leave a half-bumped
// meta behind.
export function bumpRev(meta) {
  const oldRev = meta.mobius_rev ?? 0
  return {
    ...meta,
    mobius_rev: oldRev + 1,
    parent_rev: oldRev,
    updated: nowIso(),
  }
}
