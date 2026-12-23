// Pure helpers for content-addressed attachments. NO IO lives here — the
// actual blob read/write (`putAttachment`, `getAttachmentURL`) happens in the
// storage-IO layer (Phase F/G). This module only computes the canonical path
// for a given content hash and renders the markdown that references it.
//
// Attachments are content-addressed: a blob's path is derived from the sha-256
// of its bytes, so identical content maps to one path and storing it twice is a
// no-op dedupe (DESIGN §4–5). The note body just holds a markdown ref; changing
// the referenced bytes means a new sha, never an in-place mutation.

// The on-disk path under the app data root for a blob with content hash `sha`.
export function attachmentPath(sha, ext) {
  return `attachments/${sha}.${ext}`
}

// Map a MIME type to a file extension. Covers the image/doc/text types the
// editor's attach UI produces. Returns null for an unrecognized type so the
// caller can fall back to the FILENAME's extension before defaulting to `bin`
// (returning 'bin' here short-circuited that fallback, so a .zip/.csv upload
// landed as .bin). Case-insensitive and parameter-tolerant
// (`text/plain; charset=utf-8` → `txt`).
const TYPE_TO_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
}

export function extFromType(type) {
  if (!type) return null
  const base = String(type).split(';')[0].trim().toLowerCase()
  return TYPE_TO_EXT[base] ?? null
}

// Inline image embed: `![alt](attachments/<sha>.<ext>)`. The live-preview editor
// replaces this with an <img> widget; card previews render it via marked.
export function imageRefMarkdown(alt, sha, ext) {
  return `![${alt ?? ''}](${attachmentPath(sha, ext)})`
}

// Non-image file reference rendered as a download chip: a plain markdown link
// (not an embed) so it shows as a clickable filename, not an inline image.
export function fileChipMarkdown(name, sha, ext) {
  return `[${name}](${attachmentPath(sha, ext)})`
}

// The attachment paths a BODY embeds (its `](attachments/…)` link/embed targets). The
// editor unions these into every write's meta.attachments, so a per-write record can
// never drop a ref the body still shows (a write carrying an older attachments set).
const BODY_ATTACHMENT_REF = /\]\((attachments\/[^)\s]+)\)/g
export function bodyAttachmentRefs(body = '') {
  return [...new Set([...String(body || '').matchAll(BODY_ATTACHMENT_REF)].map((m) => m[1]))]
}

// Image attachments the note still owns (meta.attachments) but whose markdown
// embed is gone from the body — e.g. a body that was overwritten by a lossy
// snippet, or an embed the user deleted while the attachment record remained.
// Without surfacing these, the image shows on the card (which reads
// meta.attachments) but is invisible inside the opened note — stranded data.
// The editor renders them in a strip below the body.
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif)$/i
export function strandedImageRefs(meta = {}, body = '') {
  if (!Array.isArray(meta.attachments)) return []
  const bodyRefs = bodyAttachmentRefs(body)
  return meta.attachments.filter((p) =>
    typeof p === 'string' && p.startsWith('attachments/') && IMAGE_EXT.test(p) && !bodyRefs.includes(p))
}
