// Risk-2 regression lock: the editor must NOT close as if saved when the Back
// button's flush is dead-lettered (a server-refused save). EditorPanel's Back
// handler does `try { await flushSave() } catch { return }` — on a rejected save
// it returns WITHOUT calling onBack, so the editor STAYS OPEN and the user sees
// the 'Save failed' status instead of a silent close-as-saved (data-loss UX).
//
// We render EditorPanel in ISOLATION (not the full App — that needs useId/
// useLayoutEffect/window.mobius/document) by Rolldown-transpiling its JSX with
// `react`/`react/jsx-runtime` aliased to the shared hook+jsx shim in
// editor-render-shim.mjs (kept EXTERNAL so the bundle and this test share one
// module instance), and the heavy children (Editor=CodeMirror, ColorPicker=
// react-dom portal) stubbed to inert components. The shim records the element
// tree; we locate the Back button by aria-label and fire its onClick.
//
// The save outcome is driven through the onSave prop: a rejected promise models
// a DurableWriteError dead-letter; a resolved promise models a queued/synced
// durable success. We assert the handler's branch, not the storage internals —
// the dead-letter mechanics themselves are pinned in runtime-integration.test.js
// and mobius-storage-mock.mjs.

import { test, before, after } from 'node:test'
import assert from 'node:assert'
import { resolve } from 'node:path'
import { rmSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname } from 'node:path'
import { bundleForRender, RENDER_SHIM as SHIM } from './render-bundle.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const BUNDLE = resolve(ROOT, '.tmp-editor-back-bundle.mjs')

// Heavy children stubbed to inert components (avoid bundling CodeMirror /
// react-dom; the jsx shim never invokes them anyway — it only records type).
const STUB = 'export default function Stub(){return null}; export const Icon=()=>null; export const createPortal=()=>null;'

let EditorPanel, shim

before(async () => {
  await bundleForRender({
    entry: resolve(ROOT, 'src/ui/EditorPanel.jsx'),
    outfile: BUNDLE,
    stubs: [{ match: /(Editor|ColorPicker|FolderPicker|icons)\.jsx$/, code: STUB }],
    // Any other bare library specifier is stubbed for this render-only test.
    stubBareImports: STUB,
  })

  // Minimal globals EditorPanel's effects/handlers touch (no DOM, no react-dom).
  if (!globalThis.document) globalThis.document = { addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' }
  if (!globalThis.window) globalThis.window = { addEventListener() {}, removeEventListener() {}, location: { origin: 'http://localhost' } }

  shim = await import(pathToFileURL(SHIM).href)
  EditorPanel = (await import(pathToFileURL(BUNDLE).href)).default
})

after(() => { try { rmSync(BUNDLE) } catch {} })

// Props built ONCE per render-session and reused across re-renders, so memo/effect
// deps (note.meta, body) keep stable identity (a fresh note object each render
// would re-fire the strandedUrls effect and loop). forceSave=true bypasses the
// content-hash no-op guard so flushSave actually issues the (failing) save even
// though the buffer equals the note prop after an optimistic update.
function props(onSave, onBack) {
  return {
    note: { meta: { id: 'n1', title: 'T', type: 'note', color: null, pinned: false }, body: 'hello' },
    onSave, onBack,
    onPin() {}, onColor() {}, onDelete() {},
    resolveAttachment: async () => null, putAttachment: null,
    status: '', forceSave: true,
  }
}

function clickBack() {
  const btn = shim.find((n) => n.props && n.props['aria-label'] === 'Back to Notes')
  assert.ok(btn && typeof btn.props.onClick === 'function', 'Back button with onClick is rendered')
  return btn.props.onClick()
}

function findSafe(pred) {
  const stack = [shim.tree()]
  const seen = new Set()
  while (stack.length) {
    const node = stack.pop()
    if (node == null || typeof node !== 'object' || seen.has(node)) continue
    seen.add(node)
    if (Array.isArray(node)) { stack.push(...node); continue }
    if (pred(node)) return node
    stack.push(node.children)
  }
  return null
}

function clickPin() {
  const btn = findSafe((n) => n.props && n.props['aria-label'] === 'Pin')
  assert.ok(btn && typeof btn.props.onClick === 'function', 'Pin button with onClick is rendered')
  return btn.props.onClick()
}

test('Back keeps the editor open when the save is dead-lettered (no silent close-as-saved)', async () => {
  let backCalls = 0
  const onSave = () => Promise.reject(Object.assign(new Error('refused'), { name: 'DurableWriteError', code: 'dead_letter' }))
  // Build props ONCE so note/meta/body keep stable identity across re-renders
  // (a fresh note object each render re-fires the buffer-sync effect → loop).
  const p = props(onSave, () => { backCalls++ })
  shim.mount(() => EditorPanel(p))
  await clickBack()
  assert.equal(backCalls, 0, 'onBack must NOT be called when flushSave rejects — the editor stays open so the failure is visible')
  shim.unmount()
})

test('Back closes the editor when the save resolves (queued offline write is durable success)', async () => {
  let backCalls = 0
  const onSave = () => Promise.resolve({ durability: 'queued' })
  const p = props(onSave, () => { backCalls++ })
  shim.mount(() => EditorPanel(p))
  await clickBack()
  assert.equal(backCalls, 1, 'onBack IS called when flushSave resolves — a queued/synced save closes normally')
  shim.unmount()
})

test('shell Back uses the same flush-before-close path as the visible Back button', async () => {
  let resolveSave
  const save = new Promise((resolve) => { resolveSave = resolve })
  const backArgs = []
  const closeRequestRef = { current: null }
  const p = { ...props(() => save, (fromShell) => backArgs.push(fromShell)), closeRequestRef }
  shim.mount(() => EditorPanel(p))

  assert.equal(typeof closeRequestRef.current, 'function', 'EditorPanel registers a shell close handler')
  const close = closeRequestRef.current(true)
  await Promise.resolve()
  assert.deepEqual(backArgs, [], 'shell Back waits for the durable save')

  resolveSave({ durability: 'synced' })
  await close
  assert.deepEqual(backArgs, [true], 'shell Back leaves only after save and preserves shell ownership')
  shim.unmount()
})

test('Back waits for an optimistic save that is still durably in flight', async () => {
  let resolveSave
  const save = new Promise((resolve) => { resolveSave = resolve })
  let backCalls = 0
  const closeRequestRef = { current: null }
  const p = { ...props(() => save, () => { backCalls++ }), forceSave: false, closeRequestRef }
  shim.mount(() => EditorPanel(p))

  clickPin() // starts a save and makes latest.current look optimistically current
  const close = closeRequestRef.current(false)
  await Promise.resolve()
  assert.equal(backCalls, 0, 'matching optimistic content does not bypass the pending durable write')

  resolveSave({ durability: 'synced' })
  await close
  assert.equal(backCalls, 1, 'the editor closes after the outstanding save settles')
  shim.unmount()
})

test('Escape closes from CodeMirror even when the editor consumed the key first', async () => {
  let backCalls = 0
  const p = { ...props(() => Promise.resolve({ durability: 'synced' }), () => { backCalls++ }), forceSave: false }
  shim.mount(() => EditorPanel(p))
  const page = findSafe((n) => n.type === 'section' && typeof n.props.onKeyDown === 'function')
  assert.ok(page, 'the note surface handles its own keys')

  page.props.onKeyDown({
    key: 'Escape',
    defaultPrevented: true,
    preventDefault() {},
    stopPropagation() {},
  })
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(backCalls, 1, 'Escape wins over CodeMirror key handling')
  shim.unmount()
})

function clickDone() {
  const btn = findSafe((n) => n.type === 'button' && n.children === 'Done')
  assert.ok(btn, 'an edited card shows Done')
  return btn.props.onClick()
}

test('an edited card stays open when its save is refused, and closes when it lands', async () => {
  let backCalls = 0
  const refused = () => Promise.reject(Object.assign(new Error('refused'), { name: 'DurableWriteError', code: 'dead_letter' }))
  const failing = { ...props(refused, () => { backCalls++ }), variant: 'card' }
  shim.mount(() => EditorPanel(failing))
  await clickDone()
  assert.equal(backCalls, 0, 'Done must not hide text that was not saved')
  shim.unmount()

  const landing = { ...props(() => Promise.resolve({ durability: 'synced' }), () => { backCalls++ }), variant: 'card' }
  shim.mount(() => EditorPanel(landing))
  await clickDone()
  assert.equal(backCalls, 1)
  shim.unmount()
})

test('leaving for another note reports whether this one could be left', async () => {
  const closeRequestRef = { current: null }
  const refused = { ...props(() => Promise.reject(new Error('refused')), () => {}), closeRequestRef }
  shim.mount(() => EditorPanel(refused))
  assert.equal(await closeRequestRef.current(false, true), false, 'the next note must wait')
  shim.unmount()

  const landed = { ...props(() => Promise.resolve({ durability: 'queued' }), () => {}), closeRequestRef }
  shim.mount(() => EditorPanel(landed))
  assert.equal(await closeRequestRef.current(false, true), true)
  shim.unmount()
})
