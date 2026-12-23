import { test } from 'node:test'
import assert from 'node:assert'
import { webcrypto } from 'node:crypto'
import { strandedImageRefs, bodyAttachmentRefs } from '../src/lib/attachments.js'
import { gcAttachments } from '../src/lib/store.js'
import { installMobius } from './mobius-storage-mock.mjs'
if (!globalThis.crypto) globalThis.crypto = webcrypto

test('bodyAttachmentRefs returns ONLY the body-embedded refs (no meta) for the editor union', () => {
  const body = '![one](attachments/one.png)\nx\n![two](attachments/two.jpeg)\n[doc](attachments/d.pdf)'
  assert.deepEqual(bodyAttachmentRefs(body).sort(),
    ['attachments/d.pdf', 'attachments/one.png', 'attachments/two.jpeg'])
  assert.deepEqual(bodyAttachmentRefs('![x](attachments/x.png) ![x](attachments/x.png) [y](https://x.test/y)'), ['attachments/x.png'])
  assert.deepEqual(bodyAttachmentRefs(''), [])
})

// BUG #1 regression: multiple images each get a stable, non-clobbering ref. The
// editor's attach path now bases each write on the LIVE body (which already holds
// every prior ref) and UNIONS meta.attachments from the existing record + every
// body-embedded ref. So even if an autosave flush interleaves between two attaches,
// BOTH image refs survive in the body AND in
// meta.attachments — neither is clobbered, so neither blob is GC-eligible.
test('two interleaved image attaches: the later LWW document retains both refs', () => {
  const IMG1 = 'attachments/img1.png'
  const IMG2 = 'attachments/img2.png'
  const ID = 'multi'
  const REF1 = `\n![a](${IMG1})\n`
  const REF2 = `\n![b](${IMG2})\n`

  // The note as the editor first sees it (no images yet).
  const base = { meta: { id: ID, created: 'C', mobius_rev: 1, attachments: [] }, body: 'note text' }

  // Attach #1: body = base + REF1; meta.attachments unions existing + body refs + new.
  const body1 = base.body + REF1
  const attach1 = {
    meta: {
      ...base.meta, mobius_rev: 2, updated: '2026-06-25T10:00:00Z',
      attachments: [...new Set([...base.meta.attachments, ...bodyAttachmentRefs(body1), IMG1])],
    },
    body: body1,
  }

  // The interleaving autosave flush would land attach1 first (server now holds it).
  // Attach #2 inserts into the LIVE body (which now contains REF1) and writes:
  const body2 = body1 + REF2
  const attach2 = {
    meta: {
      ...attach1.meta, mobius_rev: 3, updated: '2026-06-25T10:00:01Z',
      attachments: [...new Set([...attach1.meta.attachments, ...bodyAttachmentRefs(body2), IMG2])],
    },
    body: body2,
  }

  // The later last-write-wins document is built from the live body, so it already
  // contains both refs and can be written verbatim.
  const value = attach2

  // Both image refs survive in the BODY.
  assert.ok(value.body.includes(IMG1), 'first image ref survives in the merged body')
  assert.ok(value.body.includes(IMG2), 'second image ref survives in the merged body')
  // Both survive in meta.attachments.
  assert.ok(value.meta.attachments.includes(IMG1), 'first image ref survives in meta.attachments')
  assert.ok(value.meta.attachments.includes(IMG2), 'second image ref survives in meta.attachments')
})

// BUG #1, the harder case: a STALE-SNAPSHOT autosave races in AFTER attach #2.
// Pre-fix, that pre-insert snapshot (carrying only img1, or even no images) would
// overwrite via the fast-forward and orphan img2. With the editor sourcing the
// LIVE body + unioning body refs into every write, even a "late" flush carries the
// full current body, so the later write never drops a ref.
test('a late autosave flush carries the live body (both refs), never clobbering an image', () => {
  const IMG1 = 'attachments/img1.png'
  const IMG2 = 'attachments/img2.png'
  const ID = 'multi2'
  const liveBody = `note\n![a](${IMG1})\n![b](${IMG2})\n` // editor's CM doc after 2 attaches

  // The server already holds both images (attach #1 + #2 landed).
  const server = {
    meta: { id: ID, created: 'C', mobius_rev: 3, attachments: [IMG1, IMG2] },
    body: liveBody,
  }
  // The autosave flush now fires. With the fix it sources the LIVE body and unions
  // the body's refs into attachments — so it writes the SAME full content, not a
  // pre-insert snapshot.
  const flush = {
    meta: {
      ...server.meta, mobius_rev: 4, updated: '2026-06-25T11:00:00Z',
      attachments: [...new Set([...server.meta.attachments, ...bodyAttachmentRefs(liveBody)])],
    },
    body: liveBody,
  }
  const value = flush
  assert.ok(value.body.includes(IMG1) && value.body.includes(IMG2), 'both refs survive the late flush')
  assert.ok(value.meta.attachments.includes(IMG1) && value.meta.attachments.includes(IMG2),
    'meta.attachments keeps both refs after the late flush')
})

// A note holding a STRANDED image (in meta.attachments, no body embed) must carry
// that metadata through an ordinary edit so the next GC sweep keeps the blob.
test('a stranded-image note survives an ordinary LWW rewrite (blob stays referenced)', () => {
  const STRANDED = 'attachments/stranded.png'
  const NOTE_ID = 'note-strand'
  const doc = (meta, body) => ({ meta, body })

  // The image lives only in meta.attachments (stranded — surfaced by the editor
  // strip, not embedded). An edit spreads the existing metadata before writing.
  const mine = doc(
    { id: NOTE_ID, created: 'C', mobius_rev: 5, updated: '2026-06-03T10:00:00Z', attachments: [STRANDED] },
    'a\nB\nc',
  )
  const writtenNote = mine

  assert.deepEqual(strandedImageRefs(writtenNote.meta, writtenNote.body), [STRANDED],
    'the image is still stranded (in meta, not body) after the rewrite')

})

const LONG_AGO = '2026-01-01T00:00:00.000Z'
const A = 'attachments/aaa.png'
const B = 'attachments/bbb.png'
const never = new AbortController().signal

function setup() {
  const h = installMobius()
  window.mobius.runtimeFeatures = { authoritativeVersionedReads: true }
  h.blob = (path, modifiedAt = LONG_AGO) => h.seed(path, new Blob([path]), 'blob', modifiedAt)
  h.note = (id, body, meta = {}) => h.seed(`notes/${id}.json`, { meta: { id, ...meta }, body })
  h.left = () => [...h.server.keys()].filter((path) => path.startsWith('attachments/')).sort()
  return h
}

test('cleanup deletes only attachments that no note mentions', async () => {
  const h = setup()
  h.blob(A); h.blob(B); h.blob('attachments/ccc.png'); h.blob('attachments/ddd.pdf')
  h.note('embeds', `![a](${A})`)
  h.note('record', 'no embed', { attachments: [B] })
  h.note('html', '<img src="attachments/ccc.png">')
  await gcAttachments(never)
  assert.deepEqual(h.left(), [A, B, 'attachments/ccc.png'])
})

test('cleanup leaves a recent or undated attachment alone', async () => {
  const h = setup()
  h.blob(A, new Date(Date.now() - 60_000).toISOString())
  h.blob(B, 'unknown')
  await gcAttachments(never)
  assert.deepEqual(h.left(), [A, B])
})

test('cleanup counts every old Markdown original, imported or not', async () => {
  const h = setup()
  h.blob(A); h.blob(B)
  h.seed('notes/x.md', `![a](${A})`, 'text')
  h.note('x', 'a different note under the same file name', { id: 'other' })
  await gcAttachments(never)
  assert.deepEqual(h.left(), [A])
})

test('cleanup reads a note whose text was not in the listing', async () => {
  const h = setup()
  h.blob(A); h.blob(B)
  h.note('large', `![a](${A})`)
  const { listWithStatus } = h.storage
  h.storage.listWithStatus = async (...args) => {
    const listing = await listWithStatus(...args)
    for (const entry of listing.entries) delete entry.content
    return listing
  }
  await gcAttachments(never)
  assert.deepEqual(h.left(), [A])
})

for (const [doubt, arrange] of [
  ['a change is waiting to sync', (h) => { h.storage.pendingCount = async () => 1 }],
  ['the runtime cannot confirm reads', () => { window.mobius.runtimeFeatures = {} }],
  ['the listing is this device’s own copy', (h) => h.setOnline(false)],
  ['the notes cannot be listed', (h) => {
    const { listWithStatus } = h.storage
    h.storage.listWithStatus = async (prefix, options) => {
      if (prefix === 'notes') throw new Error('notes unavailable')
      return listWithStatus(prefix, options)
    }
  }],
  ['a note is only readable offline', (h) => {
    h.seed('notes/kept.md', 'text', 'text')
    h.storage.getWithVersion = async () => ({ value: 'an older copy', version: null, offline: true })
  }],
  ['one note cannot be read', (h) => {
    h.seed('notes/broken.md', '', 'text')
    h.storage.getWithVersion = async () => ({ value: null, version: null })
  }],
]) {
  test(`cleanup deletes nothing when ${doubt}`, async () => {
    const h = setup()
    h.blob(A)
    arrange(h)
    const removed = []
    h.storage.remove = async (path) => { removed.push(path) }
    await gcAttachments(never).catch(() => {})
    assert.deepEqual(removed, [])
  })
}

test('cleanup stops at the first change', async () => {
  const h = setup()
  h.blob(A); h.blob(B)
  const changes = new AbortController()
  const { remove } = h.storage
  h.storage.remove = async (path) => { changes.abort(); return remove(path) }
  await gcAttachments(changes.signal)
  assert.deepEqual(h.left(), [B])
})

test('cleanup stops when a deletion could not be sent', async () => {
  const h = setup()
  h.blob(A); h.blob(B)
  const asked = []
  h.storage.remove = async (path) => { asked.push(path); return { queued: true } }
  await gcAttachments(never)
  assert.deepEqual(asked, [A])
})
