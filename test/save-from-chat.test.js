// Save to Notes from a chat (mobius.json `contributes`): what Möbius hands the
// component becomes a note through the app's own writer, only when Save is
// pressed, once, online or offline.

import { test, before, after } from 'node:test'
import assert from 'node:assert'
import { readFileSync, rmSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { makeMockStorage, DurableWriteError } from './mobius-storage-mock.mjs'
import { bundleForRender, RENDER_SHIM } from './render-bundle.mjs'
import { readItem, suggestTitle, bodyUnder, noteIdFor, noteIdFromIntent, noteIntent, SAVE_FROM_CHAT } from '../src/lib/from-chat.js'
import { withNote } from '../src/lib/index-cache.js'
import { makeNoteCollection } from '../src/lib/collection.js'
import { notePath } from '../src/lib/note-doc.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const BUNDLE = resolve(ROOT, '.tmp-save-from-chat-bundle.mjs')
const REPLY = '## Bread at home\n\n- flour\n- water\n\n```sh\necho "<b>hi</b>"\n```'
const message = (extra = {}) => ({ kind: 'message', chatId: 'c1', messageId: 'm2', text: 'Bread at home flour water', markdown: REPLY, ...extra })

test('a reply keeps its formatting; plain text works; junk gives nothing', () => {
  assert.equal(readItem(message()).body, REPLY)
  assert.equal(readItem(message({ markdown: '' })).body, 'Bread at home flour water')
  assert.deepEqual(readItem({ kind: 'message', chatId: 'c1', text: '  some words \r\n' }),
    { kind: 'message', chatId: 'c1', messageId: '', body: 'some words', clipped: false })
  for (const junk of [null, 'text', {}, { kind: 'chat', text: 'x' }, { kind: 'message', text: 42 }, { kind: 'message', text: '   ' }, { kind: 'composer', draft: 'x' }]) {
    assert.equal(readItem(junk), null)
  }
  assert.equal(readItem({ kind: 'message', chatId: { evil: 1 }, text: 'x' }).chatId, '')
  const huge = readItem({ kind: 'message', text: 'x'.repeat(200001) })
  assert.equal(huge.body.length, 200000)
  assert.equal(huge.clipped, true)
})

test('the suggested title is the first line with words, without markdown', () => {
  assert.equal(suggestTitle(REPLY), 'Bread at home')
  assert.equal(suggestTitle('```js\nconst a = 1\n```'), 'const a = 1')
  assert.equal(suggestTitle('\n\n- [x] **Buy** [milk](https://x.y):'), 'Buy milk')
  assert.equal(suggestTitle('---\n> 1. Quote'), 'Quote')
  assert.equal(suggestTitle(''), '')
  const long = suggestTitle('word '.repeat(40))
  assert.ok(long.length <= 81 && long.endsWith('…'), long)
})

test('a leading heading that repeats the title is not saved twice', () => {
  assert.equal(bodyUnder('Bread at home', REPLY), REPLY.slice('## Bread at home\n\n'.length))
  assert.equal(bodyUnder('My bread', REPLY), REPLY, 'a changed title keeps the heading')
  assert.equal(bodyUnder('', REPLY), REPLY)
  assert.equal(bodyUnder('Plain', 'Plain\n\ntext'), 'Plain\n\ntext', 'only a heading is dropped')
  assert.equal(bodyUnder('Only', '# Only'), '# Only', 'never an empty note')
})

test('the same words from the same place make the same uuid-shaped note id', async () => {
  const a = await noteIdFor(readItem(message()))
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.equal(await noteIdFor(readItem(message())), a)
  assert.notEqual(await noteIdFor(readItem(message({ messageId: 'm4' }))), a)
  assert.equal(noteIdFromIntent(noteIntent(a)), a)
  for (const bad of ['note:', 'note:../x', 'open:abc', 42, `note:${'a'.repeat(81)}`]) assert.equal(noteIdFromIntent(bad), null)
})

test('the index gains the saved note in its place', () => {
  const old = { notes: [{ id: 'p', pinned: true, updated: '2020' }, { id: 'o', pinned: false, updated: '2021' }] }
  const next = withNote(old, { meta: { id: 'n', title: 'T', updated: '2026' }, body: '# T\n\nbody' })
  assert.deepEqual(next.notes.map((e) => e.id), ['p', 'n', 'o'])
  assert.equal(next.notes[1].snippet, 'T body')
  assert.deepEqual(withNote(null, { meta: { id: 'n' }, body: '' }).notes.map((e) => e.id), ['n'])
})

test('a Save to Notes is create-only; refused, it is already saved, so it is not copied into a recovery note', async () => {
  const h = makeMockStorage()
  const prev = globalThis.window
  let handler = null
  h.storage.onConflict = (cb) => { handler = cb; return () => {} }
  globalThis.window = { mobius: { storage: h.storage, online: true, runtimeFeatures: { authoritativeVersionedReads: true }, signal() {} } }
  try {
    const c = makeNoteCollection()
    const writes = []
    const durableWrite = h.storage.durableWrite
    h.storage.durableWrite = (path, value, options) => { writes.push({ path, options }); return durableWrite(path, value, options) }
    let reads = 0
    h.storage.getWithVersion = async () => { reads += 1; throw new TypeError('Failed to fetch') }
    await c.create('n1', { meta: { id: 'n1' }, body: 'b' }, { conflictContext: { kind: SAVE_FROM_CHAT } })
    assert.deepEqual(writes[0].options, { kind: 'json', ifNoneMatch: true, conflictContext: { kind: SAVE_FROM_CHAT } })
    assert.equal(reads, 0, 'a create reads nothing first, so a dropped connection cannot stop it')
    const refused = { path: notePath('n1'), status: 412, writeId: 'w', ifNoneMatch: true, refusedValue: { meta: { id: 'n1' }, body: 'b' } }
    assert.equal(await handler({ ...refused, conflictContext: { kind: SAVE_FROM_CHAT } }), true)
    assert.equal(writes.length, 1, 'nothing was copied')
    c.destroy()
  } finally { globalThis.window = prev }
})

// ── The component itself, rendered with the test React shim ─────────────────
let shim, Saver, resized
before(async () => {
  await bundleForRender({
    entry: resolve(ROOT, 'src/ui/SaveFromChat.jsx'),
    outfile: BUNDLE,
    stubs: [{ match: /css\.js$/, code: 'export const CSS = ""' }],
  })
  globalThis.ResizeObserver = class { constructor(cb) { resized = cb } observe() {} disconnect() {} }
  shim = await import(pathToFileURL(RENDER_SHIM).href)
  Saver = (await import(pathToFileURL(BUNDLE).href)).default
})
after(() => { try { rmSync(BUNDLE) } catch {} })

const flush = () => new Promise((r) => setTimeout(r, 20))
const textOf = (n) => (n == null || typeof n === 'boolean' ? '' : typeof n !== 'object' ? String(n)
  : Array.isArray(n) ? n.map(textOf).join('') : textOf(n.children))
// The shim's find() starts over at the root on an element with no children.
const find = (pred, n = shim.tree()) => (n == null || typeof n !== 'object' ? null
  : Array.isArray(n) ? n.reduce((hit, c) => hit || find(pred, c), null)
    : pred(n) ? n : find(pred, n.children ?? null))
const byText = (text) => find((n) => typeof n.type === 'string' && textOf(n.children).includes(text))
const button = (label) => find((n) => n.type === 'button' && textOf(n.children) === label)
const submit = () => find((n) => n.type === 'form').props.onSubmit({ preventDefault() {} })

async function render(item, { online = true, h = makeMockStorage() } = {}) {
  h.setOnline(online)
  const posted = []
  const states = []
  globalThis.window = {
    mobius: { storage: h.storage, online, runtimeFeatures: { authoritativeVersionedReads: true }, signal() {} },
    parent: { postMessage: (m) => posted.push(m) },
  }
  h.storage.onConflict = () => () => {}
  const session = { features: ['component-v1'], data: { component: 'saver', place: 'message', data: { action: 'save', item } },
    setState: (s) => states.push(s.view) }
  const draw = () => Saver({ appId: 7, session })
  shim.mount(draw)
  find((n) => n.props?.className === 'nt-saver').props.ref.current = { offsetHeight: 180 }
  resized()
  await flush()
  return { h, posted, states }
}

const noteFiles = (h) => [...h.server.keys(), ...h.overlay.keys()].filter((p) => p.startsWith('notes/'))

test('nothing is written until Save; then one note with the reply as written, and its index entry', async () => {
  const { h, states } = await render(message())
  assert.deepEqual(noteFiles(h), [], 'opening writes nothing')
  assert.equal(find((n) => n.type === 'input').props.value, 'Bread at home')
  assert.ok(byText('echo "<b>hi</b>"'), 'the preview shows the text as text')
  assert.equal(states.at(-1).height, 180)

  let calls = 0
  const durableWrite = h.storage.durableWrite
  h.storage.durableWrite = (...args) => { calls += 1; return durableWrite(...args) }
  submit(); submit() // a double tap
  await flush()
  assert.equal(calls, 1, 'one write for two taps')
  const [path] = noteFiles(h)
  const doc = h.server.get(path).value
  assert.equal(doc.body, REPLY.replace('## Bread at home\n\n', ''), 'the formatting is kept; the title is not repeated')
  assert.equal(doc.meta.title, 'Bread at home')
  assert.equal(doc.meta.id, path.slice(6, -5))
  assert.equal(doc.meta.mobius_rev, 1)
  assert.match(doc.meta.content_hash, /^[0-9a-f]{64}$/)
  assert.equal(h.server.get('index.json').value.notes[0].id, doc.meta.id)
  assert.ok(byText('Saved to Notes.'))
})

test('the same reply again finds its note instead of copying it, and offers to open it', async () => {
  const h = makeMockStorage()
  await render(message(), { h })
  submit(); await flush()
  const { posted, states } = await render(message(), { h })
  assert.ok(byText('This is already in Notes.'))
  assert.equal(noteFiles(h).length, 1)
  button('Open note').props.onClick()
  assert.deepEqual(posted, [{ type: 'moebius:open-app', appId: 7, intent: noteIntent(noteFiles(h)[0].slice(6, -5)) }])
  assert.equal(states.at(-1).done, true)
})

test('offline, the save is queued and says it will sync', async () => {
  const { h } = await render({ kind: 'message', chatId: 'c1', text: 'offline words' }, { online: false })
  submit(); await flush()
  assert.ok(byText('It syncs when you are back online.'))
  assert.equal(noteFiles(h).length, 1)
  assert.ok(h.overlay.has(noteFiles(h)[0]), 'queued, not yet on the server')
  await h.drain()
  assert.equal(h.server.get(noteFiles(h)[0]).value.body, 'offline words')
})

test('saved meanwhile somewhere else: the create is refused and it says it is already in Notes', async () => {
  const h = makeMockStorage()
  h.storage.durableWrite = async () => { throw new DurableWriteError('exists', { code: 'conflict', status: 412 }) }
  await render({ kind: 'message', chatId: 'c1', text: 'raced words' }, { h })
  submit(); await flush()
  assert.ok(byText('This is already in Notes.'))
  assert.equal(h.server.has('index.json'), false, 'the other copy’s entry in the list is left alone')
})

test('a refused save says so and can be tried again', async () => {
  const h = makeMockStorage()
  h.storage.durableWrite = async () => { throw new DurableWriteError('no', { status: 500 }) }
  await render({ kind: 'message', chatId: 'c1', text: 'draft words' }, { h })
  submit(); await flush()
  assert.ok(byText('Could not save. Try again.'))
  assert.equal(button('Save').props.type, 'submit')
})

test('the component never renders incoming text as HTML', () => {
  const src = readFileSync(resolve(ROOT, 'src/ui/SaveFromChat.jsx'), 'utf8')
  assert.doesNotMatch(src, /dangerouslySetInnerHTML|innerHTML/)
})

test('the manifest offers one Save to Notes action opening a frame component', () => {
  const m = JSON.parse(readFileSync(resolve(ROOT, 'mobius.json'), 'utf8'))
  assert.deepEqual(m.contributes.actions, [{ id: 'save', title: 'Save to Notes', in: ['message'], opens: 'saver' }])
  assert.deepEqual(m.contributes.components, [{ id: 'saver', title: 'Save to Notes' }])
  for (const f of ['src/ui/SaveFromChat.jsx', 'src/lib/from-chat.js']) assert.ok(m.source_files.includes(f), f)
  assert.match(readFileSync(resolve(ROOT, 'index.jsx'), 'utf8'), /export const appBlockSessions = true/)
})
