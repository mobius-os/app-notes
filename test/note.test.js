import {test} from 'node:test'
import assert from 'node:assert'
import {sha256Hex} from '../src/lib/hash.js'
import {contentHash, newNote, bumpRev, isBlankNote, sameWriting} from '../src/lib/note.js'
import {
  attachmentPath,
  extFromType,
  imageRefMarkdown,
  fileChipMarkdown,
} from '../src/lib/attachments.js'

// ---------------------------------------------------------------------------
// hash.js — sha256Hex
// ---------------------------------------------------------------------------

test('sha256Hex returns the known SHA-256 hex digest', async () => {
  // Reference vector: sha256("abc")
  const h = await sha256Hex('abc')
  assert.equal(h, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
})

test('sha256Hex of empty string is the canonical empty digest', async () => {
  const h = await sha256Hex('')
  assert.equal(h, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
})

// ---------------------------------------------------------------------------
// note.js — contentHash (stable / volatility)
// ---------------------------------------------------------------------------

test('contentHash is stable across meta key reordering', async () => {
  const a = await contentHash({title: 'Hi', pinned: true, color: 'violet', tags: ['x', 'y']}, 'body')
  const b = await contentHash({tags: ['x', 'y'], color: 'violet', pinned: true, title: 'Hi'}, 'body')
  assert.equal(a, b)
})

test('contentHash ignores volatile fields (updated, content_hash, mobius_rev)', async () => {
  const base = {title: 'T', pinned: false, color: null, tags: []}
  const withVolatile = {
    ...base,
    updated: '2026-06-03T10:00:00Z',
    content_hash: 'deadbeef',
    mobius_rev: 99,
    parent_rev: 98,
    created: '2026-06-03T09:00:00Z',
    id: 'some-uuid',
  }
  const a = await contentHash(base, 'body')
  const b = await contentHash(withVolatile, 'body')
  assert.equal(a, b)
})

test('contentHash changes when body changes', async () => {
  const meta = {title: 'T', pinned: false, color: null, tags: []}
  const a = await contentHash(meta, 'body one')
  const b = await contentHash(meta, 'body two')
  assert.notEqual(a, b)
})

test('contentHash changes when title changes', async () => {
  const a = await contentHash({title: 'A', pinned: false, color: null, tags: []}, 'body')
  const b = await contentHash({title: 'B', pinned: false, color: null, tags: []}, 'body')
  assert.notEqual(a, b)
})

test('contentHash changes when pinned/locked/color/tags change', async () => {
  const m = {title: 'T', pinned: false, color: null, tags: []}
  const pin = await contentHash({...m, pinned: true}, 'b')
  const lock = await contentHash({...m, locked: true}, 'b')
  const col = await contentHash({...m, color: 'violet'}, 'b')
  const tag = await contentHash({...m, tags: ['x']}, 'b')
  const base = await contentHash(m, 'b')
  assert.notEqual(base, pin)
  assert.notEqual(base, lock)
  assert.notEqual(base, col)
  assert.notEqual(base, tag)
})

test('contentHash changes when attachments change', async () => {
  const meta = { title: 'T', pinned: false, color: null, tags: [], attachments: [] }
  const base = await contentHash(meta, 'b')
  const withAttachment = await contentHash({ ...meta, attachments: ['attachments/a.png'] }, 'b')
  assert.notEqual(base, withAttachment)
})

test('contentHash is order-insensitive within tags only by value, not reordering meaning', async () => {
  // tags are a set semantically but the hash includes them as given;
  // here we assert identical tag arrays hash identically.
  const a = await contentHash({title: 'T', pinned: false, color: null, tags: ['a', 'b']}, 'x')
  const b = await contentHash({title: 'T', pinned: false, color: null, tags: ['a', 'b']}, 'x')
  assert.equal(a, b)
})

test('contentHash returns a 64-char hex string', async () => {
  const h = await contentHash({title: 'T', tags: []}, 'body')
  assert.match(h, /^[0-9a-f]{64}$/)
})

// ---------------------------------------------------------------------------
// note.js — newNote
// ---------------------------------------------------------------------------

test('newNote returns a fresh meta with sane defaults', () => {
  const m = newNote({title: 'Weekend list'})
  assert.equal(m.title, 'Weekend list')
  assert.match(m.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
  assert.equal(m.mobius_rev, 1)
  assert.equal(m.parent_rev, 0)
  assert.equal(m.pinned, false)
  assert.equal(m.locked, false)
  assert.equal(m.color, null)
  assert.deepEqual(m.attachments, [])
  // created/updated are ISO strings and start equal
  assert.match(m.created, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
  assert.match(m.updated, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
  assert.equal(m.created, m.updated)
})

test('newNote gives each note a distinct id', () => {
  const a = newNote({title: 'a'})
  const b = newNote({title: 'b'})
  assert.notEqual(a.id, b.id)
})

test('newNote defaults title to empty string when omitted', () => {
  const m = newNote({})
  assert.equal(m.title, '')
  const m2 = newNote()
  assert.equal(m2.title, '')
})

test('newNote does not share array references between notes', () => {
  const a = newNote({title: 'a'})
  const b = newNote({title: 'b'})
  a.attachments.push('y')
  assert.deepEqual(b.attachments, [])
})

test('isBlankNote treats a fresh empty draft as blank', () => {
  assert.equal(isBlankNote(newNote(), ''), true)
})

test('isBlankNote commits drafts with title, body, or attachments', () => {
  assert.equal(isBlankNote({title: '  hello  '}, ''), false)
  assert.equal(isBlankNote({title: ''}, '\n- thing'), false)
  assert.equal(isBlankNote({title: '', attachments: ['attachments/a.png']}, ''), false)
})

test('isBlankNote ignores purely visual draft choices', () => {
  assert.equal(isBlankNote({title: '', pinned: true, color: 'sky', tags: []}, '   '), true)
})

// ── P2 feature tests (1.1) ──────────────────────────────────────────────────

// newNote with type
test('newNote defaults type to note', () => {
  const m = newNote({})
  assert.equal(m.type, 'note')
})

test('newNote accepts type checklist', () => {
  const m = newNote({type: 'checklist'})
  assert.equal(m.type, 'checklist')
})

test('newNote carries no removed-feature fields (tags, archived)', () => {
  // The fields are gone from new notes, but normalize()'s defaults keep their
  // content hash identical to the explicit-default form legacy notes carry
  // (see the absent-vs-explicit hash tests below).
  const m = newNote({})
  assert.equal('tags' in m, false)
  assert.equal('archived' in m, false)
})

// contentHash still digests type and the legacy archived/tags fields — stored
// base hashes were computed over them, so the digest input cannot change.
test('contentHash changes when type changes', async () => {
  const meta = {title: 'T', pinned: false, color: null, tags: []}
  const note = await contentHash({...meta, type: 'note'}, 'body')
  const checklist = await contentHash({...meta, type: 'checklist'}, 'body')
  assert.notEqual(note, checklist)
})

test('contentHash changes when archived changes', async () => {
  const meta = {title: 'T', pinned: false, color: null, tags: [], type: 'note'}
  const active = await contentHash({...meta, archived: false}, 'body')
  const archived = await contentHash({...meta, archived: true}, 'body')
  assert.notEqual(active, archived)
})

test('contentHash treats absent type as note (default)', async () => {
  const meta = {title: 'T', pinned: false, color: null, tags: []}
  const explicit = await contentHash({...meta, type: 'note'}, 'body')
  const absent = await contentHash(meta, 'body')
  assert.equal(explicit, absent)
})

test('contentHash treats absent archived as false (default)', async () => {
  const meta = {title: 'T', pinned: false, color: null, tags: [], type: 'note'}
  const explicit = await contentHash({...meta, archived: false}, 'body')
  const absent = await contentHash(meta, 'body')
  assert.equal(explicit, absent)
})

test('contentHash treats absent locked as false (default)', async () => {
  const meta = {title: 'T', pinned: false, color: null, tags: [], type: 'note'}
  const explicit = await contentHash({...meta, locked: false}, 'body')
  const absent = await contentHash(meta, 'body')
  assert.equal(explicit, absent)
})

test('contentHash treats absent tags as [] — a v1.2 note hashes like its legacy form', async () => {
  const legacy = await contentHash({title: 'T', pinned: false, color: null, tags: [], archived: false, type: 'note'}, 'body')
  const current = await contentHash({title: 'T', pinned: false, color: null, type: 'note'}, 'body')
  assert.equal(legacy, current)
})

// ---------------------------------------------------------------------------
// note.js — bumpRev
// ---------------------------------------------------------------------------

test('bumpRev increments mobius_rev and sets parent_rev to the old rev', () => {
  const m = newNote({title: 't'}) // rev 1, parent 0
  const next = bumpRev(m)
  assert.equal(next.mobius_rev, 2)
  assert.equal(next.parent_rev, 1)
})

test('bumpRev refreshes updated (>= original) and preserves created', async () => {
  const m = newNote({title: 't'})
  m.updated = '2000-01-01T00:00:00.000Z'
  const next = bumpRev(m)
  assert.notEqual(next.updated, '2000-01-01T00:00:00.000Z')
  assert.match(next.updated, /^\d{4}-\d{2}-\d{2}T/)
  assert.equal(next.created, m.created)
})

test('bumpRev does not mutate the input meta', () => {
  const m = newNote({title: 't'})
  const before = {...m}
  bumpRev(m)
  assert.equal(m.mobius_rev, before.mobius_rev)
  assert.equal(m.parent_rev, before.parent_rev)
})

test('bumpRev chains correctly across multiple bumps', () => {
  let m = newNote({title: 't'}) // rev 1, parent 0
  m = bumpRev(m) // rev 2, parent 1
  m = bumpRev(m) // rev 3, parent 2
  assert.equal(m.mobius_rev, 3)
  assert.equal(m.parent_rev, 2)
})

// ---------------------------------------------------------------------------
// attachments.js — content-addressed paths + ref markdown (pure, no IO)
// ---------------------------------------------------------------------------

test('attachmentPath builds attachments/<sha>.<ext>', () => {
  assert.equal(attachmentPath('ab12cd', 'png'), 'attachments/ab12cd.png')
})

test('same bytes (same sha) yield the same path → dedupe by construction', () => {
  // Content addressing means identical content has one sha and one path;
  // storing it twice can never create a duplicate file.
  const a = attachmentPath('deadbeef', 'jpg')
  const b = attachmentPath('deadbeef', 'jpg')
  assert.equal(a, b)
})

test('extFromType maps the common mime types', () => {
  assert.equal(extFromType('image/png'), 'png')
  assert.equal(extFromType('image/jpeg'), 'jpeg')
  assert.equal(extFromType('image/gif'), 'gif')
  assert.equal(extFromType('image/webp'), 'webp')
  assert.equal(extFromType('application/pdf'), 'pdf')
  assert.equal(extFromType('text/plain'), 'txt')
})

test('extFromType returns null for unknown types (caller falls back to filename, then bin)', () => {
  assert.equal(extFromType('application/x-weird'), null)
  assert.equal(extFromType(''), null)
  assert.equal(extFromType(undefined), null)
})

test('extFromType is case-insensitive and ignores parameters', () => {
  assert.equal(extFromType('IMAGE/PNG'), 'png')
  assert.equal(extFromType('text/plain; charset=utf-8'), 'txt')
})

test('imageRefMarkdown emits ![alt](attachments/<sha>.<ext>)', () => {
  assert.equal(
    imageRefMarkdown('receipt', 'ab12', 'jpg'),
    '![receipt](attachments/ab12.jpg)',
  )
})

test('imageRefMarkdown tolerates an empty alt', () => {
  assert.equal(imageRefMarkdown('', 'ab12', 'png'), '![](attachments/ab12.png)')
})

test('fileChipMarkdown differs from an image ref (a link, not an embed)', () => {
  const chip = fileChipMarkdown('report.pdf', 'cafe', 'pdf')
  assert.equal(chip, '[report.pdf](attachments/cafe.pdf)')
  // It must NOT be the image-embed form.
  assert.ok(!chip.startsWith('!'))
})

test('moving a note is a real change, but notes without a folder keep their old hash', async () => {
  const meta = { title: 'T', type: 'note', color: null, pinned: false, attachments: [] }
  const loose = await contentHash(meta, 'b')
  assert.equal(await contentHash({ ...meta, folder: null }, 'b'), loose, 'no rewrite of notes saved before folders existed')
  assert.notEqual(await contentHash({ ...meta, folder: 'work' }, 'b'), loose)
})

test('only writing counts as an edit: pin, color, lock and folder do not', () => {
  const base = { meta: { title: 'T', type: 'note', attachments: [] }, body: 'b' }
  const tidy = { ...base, meta: { ...base.meta, pinned: true, color: 'moss', locked: true, folder: 'work' } }
  assert.equal(sameWriting(base, tidy), true)
  assert.equal(sameWriting(base, { ...base, body: 'c' }), false)
  assert.equal(sameWriting(base, { ...base, meta: { ...base.meta, title: 'U' } }), false)
})
