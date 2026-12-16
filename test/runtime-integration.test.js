// Integration test against the REAL platform runtime (mobius-runtime.js):
// drives window.mobius.createUseDocument(React)'s actual last-write-wins hook,
// proving the app's persistence target works end-to-end — not just against the
// in-repo storage mock. The runtime source is
// NOT in this repo; set `MOBIUS_FRONTEND` to a current Möbius `frontend/` checkout
// to run these tests. With it unset (a fresh clone / the app's own CI) the suite
// SKIPS rather than fails, so `npm test` stays green.
//
// We reuse the platform's headless harness (fake-indexeddb + a controlled
// fetch/online flag) and its hand-rolled React shim — the same way the runtime's
// own useDocument tests render the hook with no DOM.

import { test } from 'node:test'
import assert from 'node:assert'
import { webcrypto } from 'node:crypto'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { notePath } from '../src/lib/note-doc.js'

if (!globalThis.crypto || !globalThis.crypto.subtle) globalThis.crypto = webcrypto

function appToken(appId = '1') {
  const payload = Buffer.from(JSON.stringify({ scope: 'app', app_id: appId, rev: '1' })).toString('base64url')
  return `header.${payload}.signature`
}

// This suite runs against the REAL platform runtime, which lives in a Möbius
// frontend checkout — NOT in this repo. Point `MOBIUS_FRONTEND` at a current
// checkout's `frontend/` dir to run it; with the env var UNSET (a fresh clone,
// the app's own CI) the suite SKIPS so `npm test` stays green. We deliberately do
// NOT fall back to any contributor's absolute host path: a stale/drifted local
// runtime would make these tests fail on an unrelated clone.
const HERE = dirname(fileURLToPath(import.meta.url))
const FRONTEND = process.env.MOBIUS_FRONTEND || (
  process.env.MOBIUS_FRONTEND_NODE_MODULES
    ? dirname(process.env.MOBIUS_FRONTEND_NODE_MODULES)
    : null
)
const RUNTIME = FRONTEND ? resolve(FRONTEND, 'public/mobius-runtime.js') : null
const HARNESS = FRONTEND ? resolve(FRONTEND, 'src/lib/__tests__/mobiusRuntimeHarness.mjs') : null

const HAVE_RUNTIME = !!(FRONTEND && existsSync(RUNTIME) && existsSync(HARNESS))

// A minimal React shim that runs a single hook instance and re-renders on
// setState, mirroring the platform's own useDocument test driver. Effects run
// once after the initial render; we expose the latest handle + state.
function makeReact() {
  const stateSlots = []
  const refSlots = []
  const memoSlots = []
  const callbackSlots = []
  const effectSlots = []
  const effects = []
  let si = 0, ri = 0, mi = 0, ci = 0, ei = 0, rerender = () => {}
  const sameDeps = (a, b) => (
    Array.isArray(a) && Array.isArray(b) &&
    a.length === b.length && a.every((value, index) => Object.is(value, b[index]))
  )
  const React = {
    useState(init) {
      const i = si++
      if (!(i in stateSlots)) stateSlots[i] = typeof init === 'function' ? init() : init
      return [stateSlots[i], (next) => { stateSlots[i] = typeof next === 'function' ? next(stateSlots[i]) : next; rerender() }]
    },
    useRef(init) { const i = ri++; if (!(i in refSlots)) refSlots[i] = { current: init }; return refSlots[i] },
    useCallback(fn, deps) {
      const i = ci++
      if (!callbackSlots[i] || !sameDeps(callbackSlots[i].deps, deps)) callbackSlots[i] = { deps, value: fn }
      return callbackSlots[i].value
    },
    useEffect(fn, deps) {
      const i = ei++
      if (effectSlots[i] && sameDeps(effectSlots[i].deps, deps)) return
      effectSlots[i] = { deps }
      effects.push(fn)
    },
    useMemo(fn, deps) {
      const i = mi++
      if (!memoSlots[i] || !sameDeps(memoSlots[i].deps, deps)) memoSlots[i] = { deps, value: fn() }
      return memoSlots[i].value
    },
  }
  return {
    React,
    reset: () => { si = 0; ri = 0; mi = 0; ci = 0; ei = 0 },
    effects,
    setRerender: (fn) => { rerender = fn },
  }
}

async function renderDoc(storage, path, opts) {
  const { React, reset, effects, setRerender } = makeReact()
  const mod = await import(RUNTIME)
  const useDocument = mod.createUseDocument(storage, React)
  let handle
  const render = () => { reset(); handle = useDocument(path, opts) }
  setRerender(render)
  render()
  const cleanups = effects.map((fn) => fn()).filter(Boolean)
  return {
    get: () => handle,
    cleanup: () => cleanups.forEach((fn) => fn()),
  }
}

test('runtime useDocument: a null path is idle and performs no storage work', { skip: !HAVE_RUNTIME ? 'platform runtime not present' : false }, async () => {
  const calls = []
  const storage = {
    async get() { calls.push('get'); return null },
    async getWithVersion() { calls.push('getWithVersion'); return { value: null, version: null } },
    async durableWrite() { calls.push('durableWrite'); return { durability: 'synced' } },
    subscribe() { calls.push('subscribe'); return () => {} },
  }
  const doc = await renderDoc(storage, null, { initial: null })
  assert.equal(doc.get().status, 'idle')
  assert.deepEqual(calls, [])
  await assert.rejects(doc.get().update(() => ({ body: 'must not write' })), /document path/)
  assert.deepEqual(calls, [])
  doc.cleanup()
})

test('runtime useDocument LWW: an edit on an existing note lands durably', { skip: !HAVE_RUNTIME ? 'platform runtime not present' : false }, async () => {
  const { freshEnv, waitFor } = await import(HARNESS)
  const { server } = freshEnv()
  const { makeStorage } = await import(RUNTIME)
  const storage = makeStorage({ appId: '1', getToken: async () => appToken() })

  // Seed the server canonical note, then open the doc and write through the real
  // durable writer without any app-supplied merge callback.
  const path = notePath('n1')
  server.seed(path, { meta: { id: 'n1', title: '', created: 'c', mobius_rev: 1 }, body: 'one\ntwo\nthree' })

  const doc = await renderDoc(storage, path, {
    initial: null,
    identity: (d) => (d && d.meta ? d.meta.id : undefined),
    mode: 'lww',
  })
  await waitFor(() => doc.get().status === 'ready' && doc.get().value?.body === 'one\ntwo\nthree')
  assert.equal(doc.get().value.body, 'one\ntwo\nthree')

  const res = await doc.get().update((prev) => ({ ...prev, body: 'ONE\ntwo\nthree' }))
  assert.equal(res.durability, 'synced')
  // The edit landed canonically through the real runtime; it is never lost.
  assert.equal(server.serverValue(path).body, 'ONE\ntwo\nthree')
  assert.equal(doc.get().value.body, 'ONE\ntwo\nthree')
  assert.equal(doc.get().lastError, null)
  doc.cleanup()
})

test('runtime useDocument: a queued offline write is durable success, not an error', { skip: !HAVE_RUNTIME ? 'platform runtime not present' : false }, async () => {
  const { freshEnv, waitFor } = await import(HARNESS)
  const { server } = freshEnv()
  const { makeStorage } = await import(RUNTIME)
  const storage = makeStorage({ appId: '1', getToken: async () => appToken() })
  const path = notePath('n2')

  const doc = await renderDoc(storage, path, {
    initial: null, identity: (d) => d?.meta?.id, mode: 'lww',
  })
  await waitFor(() => doc.get().status === 'ready')

  server.setOnline(false)
  const res = await doc.get().update(() => ({ meta: { id: 'n2', title: '', mobius_rev: 1 }, body: 'offline' }))
  // Queued = durable success; status reflects an unflushed-but-durable write.
  assert.equal(res.durability, 'queued')
  assert.equal(doc.get().lastError, null)
  assert.equal(doc.get().value.body, 'offline')
  doc.cleanup()
})

test('runtime useDocument: a dead-lettered write surfaces lastError (no false save)', { skip: !HAVE_RUNTIME ? 'platform runtime not present' : false }, async () => {
  const { freshEnv, waitFor } = await import(HARNESS)
  const { server } = freshEnv()
  const { makeStorage } = await import(RUNTIME)
  const storage = makeStorage({ appId: '1', getToken: async () => appToken() })
  const path = notePath('n3')

  const doc = await renderDoc(storage, path, {
    initial: null, identity: (d) => d?.meta?.id, mode: 'lww',
  })
  await waitFor(() => doc.get().status === 'ready')

  // Force the server to refuse the write with a fatal 4xx (dead-letter).
  server.forceWrite(path, 413)
  await assert.rejects(
    () => doc.get().update(() => ({ meta: { id: 'n3', title: '', mobius_rev: 1 }, body: 'doomed' })),
    (e) => e && e.name === 'DurableWriteError',
  )
  await waitFor(() => doc.get().status === 'error')
  assert.ok(doc.get().lastError, 'lastError is set — the failure is visible, not a false save')
  doc.cleanup()
})

// A create-only legacy import that loses to a note another device created must
// leave that note alone and must not come back as a "recovered offline edit".
async function importAgainstExistingNote({ offline }) {
  const { freshEnv, waitFor, tick } = await import(HARNESS)
  const { server } = freshEnv()
  const { makeStorage } = await import(RUNTIME)
  const { makeNoteCollection } = await import('../src/lib/collection.js')
  const { migrateNote } = await import('../src/lib/migrate.js')
  const storage = makeStorage({ appId: '1', getToken: async () => appToken() })
  const prev = globalThis.window.mobius
  globalThis.window.mobius = { storage, runtimeFeatures: { authoritativeVersionedReads: true }, signal() {} }
  const delivered = []
  const detach = storage.onConflict((conflict) => { delivered.push(conflict) })
  const collection = makeNoteCollection()
  try {
    const current = { meta: { id: 'a', title: 'Current' }, body: 'current body' }
    server.seed('notes/a.md', '---\nid: a\ntitle: Old\n---\nold body', 'text', 'text/markdown')
    const getText = storage.getText
    storage.getText = async (path) => {
      const text = await getText(path)
      // Between the absence check and the create, the destination appears on
      // the server (another device), or this device drops offline.
      if (offline) server.setOnline(false)
      else server.seed(notePath('a'), current)
      return text
    }
    assert.equal(await migrateNote('a'), offline ? 'queued' : 'deferred')
    if (offline) {
      server.seed(notePath('a'), current)
      server.setOnline(true)
      await storage._drain()
    }
    await waitFor(() => delivered.length === 1)
    // Registration replays every unacknowledged conflict. Once none replays,
    // the collection's listener has finished handling (and acknowledged) it.
    await waitFor(async () => {
      const replayed = []
      const probe = storage.onConflict((conflict) => { replayed.push(conflict) })
      await tick(5)
      probe()
      return replayed.length === 0
    })
    assert.deepStrictEqual(server.serverValue(notePath('a')), current)
    assert.ok(server.serverHas('notes/a.md'), 'the legacy source is kept')
    const listed = (await storage.list('notes')).map((entry) => entry.name).sort()
    assert.deepEqual(listed, ['a.json', 'a.md'], 'no recovery note is created')
  } finally {
    collection.destroy()
    detach()
    globalThis.window.mobius = prev
  }
}

test('runtime: a legacy import refused online leaves no recovery note', { skip: !HAVE_RUNTIME ? 'platform runtime not present' : false }, () => importAgainstExistingNote({ offline: false }))

test('runtime: a queued legacy import refused on reconnect leaves no recovery note', { skip: !HAVE_RUNTIME ? 'platform runtime not present' : false }, () => importAgainstExistingNote({ offline: true }))
