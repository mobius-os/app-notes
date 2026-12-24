// Changes made on a note's card (pin, color, lock, a ticked item), exercised through the WHOLE App over
// the real platform storage runtime and a simulated server. The grid's copy of
// a note can be older than the server's: a change must apply to the document read
// inside the conditional update, not re-send the grid's body, must not recreate a
// note that was deleted elsewhere, and must be taken back when it is refused.

import { test, before, after } from 'node:test'
import assert from 'node:assert'
import { webcrypto } from 'node:crypto'
import { existsSync, rmSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { notePath } from '../src/lib/note-doc.js'
import { bundleForRender, RENDER_SHIM as SHIM } from './render-bundle.mjs'

if (!globalThis.crypto || !globalThis.crypto.subtle) globalThis.crypto = webcrypto

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const BUNDLE = resolve(ROOT, '.tmp-grid-metadata-actions-bundle.mjs')

// Like collection.test.js, the runtime comes from an explicit platform checkout.
const FRONTEND = process.env.MOBIUS_FRONTEND || (
  process.env.MOBIUS_FRONTEND_NODE_MODULES ? dirname(process.env.MOBIUS_FRONTEND_NODE_MODULES) : null
)
const RUNTIME = FRONTEND ? resolve(FRONTEND, 'public/mobius-runtime.js') : null
const HARNESS = FRONTEND ? resolve(FRONTEND, 'src/lib/__tests__/mobiusRuntimeHarness.mjs') : null
const HAVE_RUNTIME = !!(RUNTIME && HARNESS && existsSync(RUNTIME) && existsSync(HARNESS))
const skip = !HAVE_RUNTIME ? 'platform runtime not present' : false

const STUB = 'export default function Stub(){return null};'
  + 'export const Icon=()=>null; export const createPortal=()=>null;'

let App, shim, storage

before(async () => {
  if (!HAVE_RUNTIME) return
  // Loaded before any stub `window`: its fake IndexedDB then installs IDBKeyRange globally, as a browser does.
  await import(HARNESS)
  await bundleForRender({
    entry: resolve(ROOT, 'src/app.jsx'),
    outfile: BUNDLE,
    stubs: [
      { match: /(Editor|ColorPicker|EditorPanel|Grid|ConfirmModal|icons)\.jsx$/, code: STUB },
      { match: /^(marked|dompurify|katex|codemirror|@codemirror\/|@lezer\/)/, code: STUB },
    ],
  })
  shim = await import(pathToFileURL(SHIM).href)
  // The app binds its open-note hook on import; this one writes like the runtime's.
  const useDocument = (path) => ({
    value: null, status: 'ready', lastError: null,
    update: (fn) => storage.durableWrite(path, fn(null), { kind: 'json' }),
  })
  globalThis.window = { mobius: { createUseDocument: () => useDocument, runtimeFeatures: { idleDocument: true } } }
  App = (await import(pathToFileURL(BUNDLE).href)).default
})

after(() => {
  try { shim?.unmount() } catch {}
  storage?._destroy()
  try { rmSync(BUNDLE) } catch {}
})

async function flush(n = 16) {
  for (let i = 0; i < n; i++) { await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)) }
}

function findEl(match, root = shim.tree()) {
  const stack = [root]; const seen = new Set()
  while (stack.length) {
    const n = stack.pop()
    if (n == null || typeof n !== 'object' || seen.has(n)) continue
    seen.add(n)
    if (Array.isArray(n)) { stack.push(...n); continue }
    if (n.props && match(n.props)) return n
    if (n.children !== undefined) stack.push(n.children)
  }
  return null
}

const gridEl = () => findEl((props) => Array.isArray(props.notes) && typeof props.onPin === 'function')
const card = (id) => gridEl().props.notes.find((n) => n.meta.id === id)
const banner = () => !!findEl((props) => props.className === 'nt-save-err')

async function until(check, message) {
  for (let i = 0; i < 100; i++) {
    if (check()) return
    await flush(2)
  }
  assert.fail(`timed out: ${message}`)
}

const note = (id, body) => ({
  meta: { id, title: id, type: 'note', color: null, pinned: false, locked: false, attachments: [], mobius_rev: 1, updated: '2026-01-01T00:00:00.000Z' },
  body,
})

async function mountWith(seed, prepare = () => {}) {
  try { shim.unmount() } catch {}
  storage?._destroy()
  const listeners = new Map()
  globalThis.window = {
    location: { origin: 'https://mobius.test', search: '' },
    addEventListener(type, cb) { let s = listeners.get(type); if (!s) { s = new Set(); listeners.set(type, s) } s.add(cb) },
    removeEventListener(type, cb) { listeners.get(type)?.delete(cb) },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  }
  globalThis.document = {
    addEventListener() {}, removeEventListener() {}, visibilityState: 'visible',
    querySelector() { return null },
    createElement() { return { setAttribute() {}, set textContent(_) {}, get textContent() { return '' } } },
    head: { appendChild() {} },
  }
  const { freshEnv } = await import(HARNESS)
  const { makeStorage } = await import(RUNTIME)
  const { server } = freshEnv()
  for (const [id, body] of seed) server.seed(notePath(id), note(id, body))
  prepare(server)
  const payload = Buffer.from(JSON.stringify({ scope: 'app', app_id: '1', rev: '1' })).toString('base64url')
  storage = makeStorage({
    appId: '1',
    getToken: async () => `header.${payload}.signature`,
    isOnline: () => window.mobius.online,
  })
  window.mobius = {
    storage, online: true, signal() {},
    runtimeFeatures: { authoritativeVersionedReads: true },
  }
  shim.mount(() => App({ appId: '1', token: 't' }))
  for (let i = 0; i < 20 && !gridEl(); i++) await flush()
  assert.ok(gridEl(), 'the grid rendered the seeded notes')
  return server
}

for (const [action, run, field, expected] of [
  ['pin', (grid, id) => grid.props.onPin(id), 'pinned', true],
  ['color', (grid, id) => grid.props.onColor(id, 'blue'), 'color', 'blue'],
  ['lock', (grid, id) => grid.props.onLock(id), 'locked', true],
]) {
  test(`a ${action} on a stale grid card keeps the newer body from another device`, { skip }, async () => {
    const server = await mountWith([['a', 'grid body']])
    const path = notePath('a')
    const newer = note('a', 'newer body from another device')
    newer.meta.mobius_rev = 2
    server.seed(path, newer)

    run(gridEl(), 'a')
    await until(() => card('a').body === newer.body, 'the card shows the document that was saved')

    const saved = server.serverValue(path)
    assert.equal(saved.body, 'newer body from another device', 'the stale grid body was not written back')
    assert.equal(saved.meta[field], expected)
    assert.equal(saved.meta.mobius_rev, 3, 'the revision advances from the document that was read')
    assert.equal(saved.meta.updated, newer.meta.updated, 'organising a note does not make it look freshly edited')
    assert.equal(card('a').meta[field], expected)
  })
}

test('a pin on a card whose note was deleted elsewhere removes the card instead of recreating the note', { skip }, async () => {
  const server = await mountWith([['keep', 'still here'], ['gone', 'deleted elsewhere']])
  await server.fetch(`/api/storage/apps/1/${notePath('gone')}`, { method: 'DELETE' })
  assert.equal(server.serverHas(notePath('gone')), false)

  gridEl().props.onPin('gone')
  await until(() => !card('gone'), 'the stale card left the grid')

  assert.equal(server.serverHas(notePath('gone')), false, 'the deleted note was not recreated')
  assert.equal(await storage.pendingCount(), 0, 'nothing was queued to recreate it later')
  assert.deepEqual(gridEl().props.notes.map((n) => n.meta.id), ['keep'], 'only the stale card left the grid')
})

test('a refused change is taken back, and a later change does not bring it along', { skip }, async () => {
  const server = await mountWith([['a', 'body']])
  const path = notePath('a')
  const { fetch } = globalThis
  globalThis.fetch = async (url, init = {}) => (url.endsWith(path) && (init.method || 'GET') === 'GET'
    ? { ok: false, status: 503, headers: { get: () => null } }
    : fetch(url, init))
  gridEl().props.onPin('a')
  await until(banner, 'the refusal is reported')
  assert.equal(card('a').meta.pinned, false, 'the card shows what is stored')

  globalThis.fetch = fetch
  gridEl().props.onColor('a', 'blue')
  await until(() => server.serverValue(path).meta.color === 'blue', 'the next change is saved')
  await flush()
  assert.equal(server.serverValue(path).meta.pinned, false)
  assert.equal(card('a').meta.pinned, false)
  assert.equal(banner(), true, 'the refused pin is still reported')

  gridEl().props.onPin('a')
  await until(() => !banner(), 'pinning again clears the report')
  assert.equal(server.serverValue(path).meta.pinned, true)
})

test('a change made after Möbius comes back sends the earlier offline change first', { skip }, async () => {
  const server = await mountWith([['a', 'body']])
  const path = notePath('a')
  await storage.getWithVersion(path)
  window.mobius.online = false
  gridEl().props.onPin('a')
  await until(() => card('a').meta.pinned, 'the card is pinned')
  await flush()
  assert.equal(server.serverValue(path).meta.pinned, false, 'not sent yet')

  window.mobius.online = true // the shell's own verdict: no browser event wakes the queue
  gridEl().props.onColor('a', 'blue')
  await until(() => server.serverValue(path).meta.color === 'blue', 'the new change is saved')
  assert.equal(server.serverValue(path).meta.pinned, true)
  await flush()
  assert.equal(banner(), false)
  assert.deepEqual([card('a').meta.pinned, card('a').meta.color], [true, 'blue'])
})

test('two quick changes to one card are both kept', { skip }, async () => {
  const server = await mountWith([['a', 'body']])
  gridEl().props.onPin('a')
  gridEl().props.onColor('a', 'blue')
  await until(() => server.serverValue(notePath('a')).meta.color === 'blue', 'both changes are saved')
  await flush()
  assert.equal(server.serverValue(notePath('a')).meta.pinned, true)
  assert.deepEqual([card('a').meta.pinned, card('a').meta.color], [true, 'blue'])
})

test('ticking an item on a stale card never overwrites newer text', { skip }, async () => {
  const server = await mountWith([['a', '- [ ] milk']])
  const path = notePath('a')
  server.seed(path, note('a', '- [ ] milk\n- [ ] eggs'))
  gridEl().props.onEditBody('a', '- [x] milk')
  await until(banner, 'the refusal is reported')
  assert.equal(server.serverValue(path).body, '- [ ] milk\n- [ ] eggs')
  assert.equal(card('a').body, '- [ ] milk\n- [ ] eggs', 'the card now shows the newer text')

  gridEl().props.onEditBody('a', '- [x] milk\n- [ ] eggs')
  await until(() => server.serverValue(path).body.startsWith('- [x]'), 'the tick is saved')
  assert.notEqual(server.serverValue(path).meta.updated, note('a').meta.updated, 'a tick is an edit')
})

const changes = {
  'a change on a card': () => gridEl().props.onPin('a'),
  'a delete': async () => {
    const confirm = () => findEl((props) => props.open && typeof props.onConfirm === 'function')
    gridEl().props.onDelete('a')
    await until(confirm, 'the delete is asked about')
    await confirm().props.onConfirm()
  },
  'a save of the open note': async () => {
    gridEl().props.onOpen('a')
    await until(() => gridEl().props.editor, 'the note is open')
    await gridEl().props.editor.onSave(note('a').meta, 'typed')
  },
  'an attach': async () => {
    gridEl().props.onOpen('a')
    await until(() => gridEl().props.editor, 'the note is open')
    await gridEl().props.editor.putAttachment(new File(['new'], 'new.png', { type: 'image/png' }))
  },
  'a recovered conflict': () => storage._receiveConflict({
    path: notePath('a'), status: 412, writeId: 'w1', refusedValue: note('a', 'refused'),
  }),
}

for (const [name, change] of [['nothing', null], ...Object.entries(changes)]) {
  test(change ? `${name} stops the attachment cleanup` : 'an unused attachment is cleared after the notes load', { skip }, async () => {
    const blob = 'attachments/unused.png'
    let release
    const held = new Promise((resolve) => { release = resolve })
    let reading = false
    const writes = []
    const server = await mountWith([['a', 'body']], (server) => {
      server.seed(blob, new Blob(['x']), 'blob', 'image/png')
      const { fetch } = globalThis
      globalThis.fetch = async (url, init) => {
        if (url.includes('include_content')) { reading = true; await held }
        const response = await fetch(url, init)
        if (/\/(notes|attachments)\/[^?]+$/.test(url) && init?.method) writes.push(init.method)
        if (!url.includes('/attachments?')) return response
        const listing = await response.json()
        for (const entry of listing.entries) entry.modified_at = '2026-01-01T00:00:00.000Z'
        return { ...response, json: async () => listing }
      }
    })
    await until(() => reading, 'the cleanup is reading the notes')
    if (change) {
      await change()
      await until(() => writes.some((method) => method !== 'GET'), 'the change is sent')
    }
    release()
    if (change) await flush(40)
    else await until(() => !server.serverHas(blob), 'the unused attachment is deleted')
    assert.equal(server.serverHas(blob), !!change)
  })
}
