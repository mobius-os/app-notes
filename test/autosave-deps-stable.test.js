// Low-bug regression (L3): useDocument returns a FRESH handle object every render,
// so depending on the whole `liveDoc` inside writeNote rebuilt writeNote → persist
// (the editor's onSave) → the editor's flushSave → its autosave effect on EVERY
// unrelated parent re-render, churning the ~600ms debounce so a pending save could
// keep resetting and never land. The fix reads liveDoc through a ref and drops it
// from writeNote's deps, so persist keeps a STABLE identity across unrelated
// re-renders.
//
// This test forces HAS_RUNTIME_DOC = true (it installs window.mobius.createUseDocument
// BEFORE importing the App bundle, so the module-top binding picks up the real hook
// path). The mock useDocument returns a fresh handle each render — exactly the churn
// source. We mount App, open a note, capture the onSave passed to the (stubbed)
// EditorPanel, cause an UNRELATED re-render (a search-query change), and assert the
// onSave identity is unchanged. Before the fix it changed on every re-render.

import { test, before, after } from 'node:test'
import assert from 'node:assert'
import { webcrypto } from 'node:crypto'
import { resolve, dirname } from 'node:path'
import { rmSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { notePath } from '../src/lib/note-doc.js'
import { bundleForRender, RENDER_SHIM as SHIM } from './render-bundle.mjs'

if (!globalThis.crypto || !globalThis.crypto.subtle) globalThis.crypto = webcrypto

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const BUNDLE = resolve(ROOT, '.tmp-autosave-deps-bundle.mjs')

const STUB = 'export default function Stub(){return null};'
  + 'export const Icon=()=>null; export const createPortal=()=>null;'

let App, shim, env

// A window.mobius carrying storage + createUseDocument, so HAS_RUNTIME_DOC is true.
function installMobius() {
  const store = new Map()
  const pathSubs = new Map()
  const docSubs = new Map()
  let docEffectRuns = 0
  const documentPaths = []
  function notify(path) {
    const v = store.has(path) ? store.get(path) : null
    for (const cb of pathSubs.get(path) || []) { try { cb(v) } catch {} }
    for (const cb of docSubs.get(path) || []) { try { cb(v) } catch {} }
  }
  const storage = {
    async get(path) { return store.has(path) ? JSON.parse(JSON.stringify(store.get(path))) : null },
    async set(path, obj) { store.set(path, obj); notify(path); return { synced: true } },
    async setText(path, t) { store.set(path, t); return { synced: true } },
    async getText(path) { return store.has(path) ? store.get(path) : null },
    async setBlob(path, b) { store.set(path, b); return { synced: true } },
    async getBlob(path) { return store.get(path) || null },
    async remove(path) { store.delete(path); notify(path); return { synced: true } },
    async durableWrite(path, v) { store.set(path, v); notify(path); return { durability: 'synced', path } },
    async list(prefix) {
      const base = (prefix || '').replace(/^\/+|\/+$/g, '')
      const out = []
      for (const p of store.keys()) {
        if (!p.startsWith(base + '/')) continue
        const rest = p.slice(base.length + 1)
        if (rest.includes('/')) continue
        out.push({ name: rest, path: p, type: 'file' })
      }
      return out
    },
    subscribe(path, cb) {
      let s = pathSubs.get(path); if (!s) { s = new Set(); pathSubs.set(path, s) }
      s.add(cb)
      Promise.resolve().then(() => cb(store.has(path) ? store.get(path) : null))
      return () => pathSubs.get(path)?.delete(cb)
    },
    async pendingCount() { return 0 },
    isOnline() { return true },
  }
  function createUseDocument(React) {
    return function useDocument(path, opts) {
      documentPaths.push(path)
      const [value, setValue] = React.useState(opts?.initial ?? null)
      const baseRef = React.useRef(null)
      React.useEffect(() => {
        if (!path) return undefined
        docEffectRuns++
        let s = docSubs.get(path); if (!s) { s = new Set(); docSubs.set(path, s) }
        const cb = (v) => { baseRef.current = v; setValue(v) }
        s.add(cb)
        const cur = store.has(path) ? store.get(path) : null
        baseRef.current = cur; setValue(cur)
        return () => docSubs.get(path)?.delete(cb)
      }, [path, opts?.identity, opts?.merge, opts?.mode])
      const update = async (fn) => {
        const mine = fn(value)
        const theirs = store.has(path) ? store.get(path) : null
        const merged = opts?.merge ? opts.merge(baseRef.current, mine, theirs) : mine
        store.set(path, merged); baseRef.current = merged; setValue(merged); notify(path)
        return { durability: 'synced', path }
      }
      // A FRESH handle object every render — the churn source L3 fixes.
      return { value, status: 'idle', lastError: null, update, set: update, refresh: async () => {} }
    }
  }
  globalThis.window = {
    location: { origin: 'http://localhost', search: '' },
    addEventListener() {}, removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    mobius: {
      storage,
      online: true,
      signal() {},
      createUseDocument,
      runtimeFeatures: { idleDocument: true },
    },
  }
  globalThis.fetch = async () => { throw new Error('no network') }
  globalThis.document = {
    addEventListener() {}, removeEventListener() {}, visibilityState: 'visible',
    querySelector() { return null },
    createElement() { return { setAttribute() {}, set textContent(_) {}, get textContent() { return '' } } },
    head: { appendChild() {} },
  }
  return {
    store,
    documentPaths,
    seed(path, val) { store.set(path, val) },
    get docEffectRuns() { return docEffectRuns },
  }
}

before(async () => {
  await bundleForRender({
    entry: resolve(ROOT, 'src/app.jsx'),
    outfile: BUNDLE,
    stubs: [
      { match: /(Editor|ColorPicker|FolderPicker|FolderView|EditorPanel|Grid|ConfirmModal|icons)\.jsx$/, code: STUB },
      { match: /^(marked|dompurify|katex|codemirror|@codemirror\/|@lezer\/)/, code: STUB },
    ],
  })
  // Install window.mobius (with createUseDocument) BEFORE importing App so its
  // module-top HAS_RUNTIME_DOC check is true and it binds the real useDocument path.
  env = installMobius()
  shim = await import(pathToFileURL(SHIM).href)
  App = (await import(pathToFileURL(BUNDLE).href)).default
})

after(() => { try { shim.unmount() } catch {} ; try { rmSync(BUNDLE) } catch {} })

async function flush(n = 16) {
  for (let i = 0; i < n; i++) { await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)) }
}
function safeFind(pred, root = shim.tree()) {
  const stack = [root]; const seen = new Set(); let guard = 0
  while (stack.length) {
    const n = stack.pop()
    if (++guard > 200000) return null
    if (n == null || typeof n !== 'object') continue
    if (seen.has(n)) continue; seen.add(n)
    if (Array.isArray(n)) { for (const c of n) stack.push(c); continue }
    if (pred(n)) return n
    if (n.children !== undefined) stack.push(n.children)
  }
  return null
}
// On the wall the editor's props travel through the Grid, which places the editor in
// the edited card's tile.
const editorProps = () => safeFind((x) => typeof x.props?.editor?.onSave === 'function')?.props.editor || null
// TopBar is a real (unstubbed) function component the shim doesn't render, so reach
// its onQuery prop on the element to drive a search-query state change.
// The kit's frame takes it as its `header`.
const topBar = () => safeFind((n) => typeof n.props?.header?.props?.onQuery === 'function')?.props.header

test('grid mode uses the runtime idle-document contract instead of a sentinel file', async () => {
  shim.mount(() => App({ appId: '1', token: 't' }))
  await flush()
  assert.equal(env.documentPaths.at(-1), null)
  assert.equal(env.documentPaths.includes('__notes_no_open__.json'), false)
  shim.unmount()
})

test('onSave (persist) keeps a stable identity across an unrelated re-render (autosave deps do not churn)', async () => {
  env.seed(notePath('n1'), { meta: { id: 'n1', title: 'T', type: 'note', color: null, pinned: false, attachments: [], updated: '2026-01-01T00:00:00.000Z' }, body: 'hello' })
  shim.mount(() => App({ appId: '1', token: 't' }))
  await flush()

  // Open the note so the editor (stubbed) mounts and exposes onSave.
  const grid = safeFind((n) => n.props && typeof n.props.onOpen === 'function')
  assert.ok(grid, 'grid rendered')
  grid.props.onOpen('n1')
  await flush()

  const p1 = editorProps()
  assert.ok(p1, 'editor mounted with an onSave')
  const onSave1 = p1.onSave
  const effectsBefore = env.docEffectRuns

  // An UNRELATED state change: change the search query. This re-renders App (and
  // mints a fresh useDocument handle) but must not change persist's identity.
  const tb = topBar()
  assert.ok(tb, 'TopBar present')
  tb.props.onQuery('zzz')
  await flush()

  const p2 = editorProps()
  assert.ok(p2, 'editor still mounted after the re-render')
  assert.equal(p2.onSave, onSave1, 'onSave identity is stable across the unrelated re-render (no autosave-dep churn)')
  assert.equal(env.docEffectRuns, effectsBefore, 'stable hook options do not refresh/re-subscribe the open document')
  shim.unmount()
})

test('a real edit advances revision metadata once and stores its precomputed content hash', async () => {
  env.seed(notePath('n2'), {
    meta: { id: 'n2', title: 'T', type: 'note', attachments: [], mobius_rev: 4, parent_rev: 3, updated: '2026-01-01T00:00:00.000Z' },
    body: 'before',
  })
  shim.mount(() => App({ appId: '1', token: 't' }))
  await flush()
  const grid = safeFind((n) => n.props && typeof n.props.onOpen === 'function')
  grid.props.onOpen('n2')
  await flush()

  const p = editorProps()
  await p.onSave(p.note.meta, 'after')
  await flush()

  const saved = env.store.get(notePath('n2'))
  assert.equal(saved.meta.mobius_rev, 5)
  assert.equal(saved.meta.parent_rev, 4)
  assert.match(saved.meta.content_hash, /^[a-f0-9]{64}$/)
  shim.unmount()
})

// The whole app is mounted here, so this also covers where a refused undo is reported.
test('a failed undo is shown on the phone page that covers the home screen', async () => {
  const note = (id) => ({ meta: { id, title: id, type: 'note', color: null, pinned: false, attachments: [], updated: '2026-01-01T00:00:00.000Z' }, body: id })
  env.seed('layout.json', { view: 'folders' })
  env.seed(notePath('gone'), note('gone'))
  env.seed(notePath('open'), note('open'))
  shim.mount(() => App({ appId: '1', token: 't' }))
  await flush()
  const within = (className) => safeFind((n) => n.props?.className === className)
  const withProp = (name, root) => safeFind((n) => n.props && name in n.props, root)
  const failure = (root) => safeFind((n) => n.props?.dismissLabel?.startsWith('Dismiss restore error'), root)

  withProp('onOpenNote').props.onOpenNote('gone')
  await flush()
  withProp('onDelete', within('nt-page-cover')).props.onDelete('gone')
  await flush()
  safeFind((n) => n.props?.title === 'Delete note?').props.onConfirm()
  await flush()
  assert.equal(env.store.has(notePath('gone')), false, 'the note is deleted')

  withProp('onOpenNote').props.onOpenNote('open')
  await flush()
  const { storage } = window.mobius
  const write = storage.durableWrite
  storage.durableWrite = async () => { throw new Error('refused') }
  await withProp('onUndo').props.onUndo()
  await flush()
  storage.durableWrite = write

  const banner = failure(within('nt-page-cover'))
  assert.ok(banner, 'the failure is on the open page')
  assert.equal(failure(within('nt-home')), null, 'and not hidden behind it as well')
  await banner.props.action.props.onClick()
  await flush()
  assert.ok(env.store.has(notePath('gone')), 'trying again brings the note back')
  assert.equal(failure(), null)
  shim.unmount()
})

const failedUndo = () => safeFind((n) => n.props?.dismissLabel?.startsWith('Dismiss restore error'))
const undoToast = () => safeFind((n) => n.props && 'onUndo' in n.props).props
async function mountFolders(...ids) {
  env.seed('layout.json', { view: 'folders' })
  for (const id of ids) {
    env.seed(notePath(id), { meta: { id, title: id, type: 'note', color: null, pinned: false, attachments: [], updated: '2026-01-01T00:00:00.000Z' }, body: `${id} text` })
  }
  shim.mount(() => App({ appId: '1', token: 't' }))
  await flush()
}
async function deleteNote(id) {
  safeFind((n) => n.props && 'onOpenNote' in n.props).props.onOpenNote(id)
  await flush()
  safeFind((n) => n.props && 'onDelete' in n.props).props.onDelete(id)
  await flush()
  safeFind((n) => n.props?.title === 'Delete note?').props.onConfirm()
  await flush()
}

test('a note whose undo failed survives deleting another note', async () => {
  await mountFolders('first', 'second', 'third')
  const { storage } = window.mobius
  const write = storage.durableWrite

  await deleteNote('first')
  storage.durableWrite = async () => { throw new Error('refused') }
  await undoToast().onUndo()
  await flush()
  assert.ok(failedUndo(), 'the failed undo is reported')

  await deleteNote('second')
  assert.ok(failedUndo(), 'the first note can still be brought back')
  assert.match(failedUndo().props.dismissLabel, /first/)
  assert.equal(undoToast().deleted.label, 'second', 'and the second delete can be undone')

  // Deleting a third note while the second is still being restored.
  let refuse
  storage.durableWrite = () => new Promise((_, reject) => { refuse = () => reject(new Error('refused')) })
  const restoring = undoToast().onUndo()
  await flush()
  await deleteNote('third')
  refuse()
  await restoring
  await flush()
  assert.equal(undoToast().deleted.label, 'third', 'the late failure leaves the newest undo alone')
  storage.durableWrite = write

  while (failedUndo()) {
    await failedUndo().props.action.props.onClick()
    await flush()
  }
  await undoToast().onUndo()
  await flush()
  for (const id of ['first', 'second', 'third']) assert.equal(env.store.get(notePath(id))?.body, `${id} text`)
  shim.unmount()
})

test('a refused delete leaves the previous undo in place', async () => {
  await mountFolders('first', 'second')
  const { storage } = window.mobius
  const erase = storage.remove

  await deleteNote('first')
  storage.remove = async () => { throw new Error('refused') }
  await deleteNote('second')
  storage.remove = erase
  assert.ok(env.store.has(notePath('second')), 'the second note is still here')

  assert.equal(undoToast().deleted?.label, 'first')
  await undoToast().onUndo()
  await flush()
  assert.ok(env.store.has(notePath('first')))
  shim.unmount()
})

test('dismissing a failed undo while it is retried keeps the note if the retry fails too', async () => {
  await mountFolders('first')
  const { storage } = window.mobius
  const write = storage.durableWrite
  await deleteNote('first')
  let refuse
  storage.durableWrite = async () => { throw new Error('refused') }
  await undoToast().onUndo()
  await flush()

  storage.durableWrite = () => new Promise((_, reject) => { refuse = () => reject(new Error('refused')) })
  const retrying = failedUndo().props.action.props.onClick()
  await flush()
  failedUndo().props.onDismiss()
  assert.equal(failedUndo(), null)
  refuse()
  await retrying
  await flush()
  assert.ok(failedUndo(), 'the message is back, because nothing else has the note')
  storage.durableWrite = write
  await failedUndo().props.action.props.onClick()
  await flush()
  assert.equal(env.store.get(notePath('first'))?.body, 'first text')
  shim.unmount()
})
