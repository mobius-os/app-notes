// Notes — a markdown notes app for Möbius.
//
// Source entry. build.mjs (npm run build) Rolldown-bundles this +
// src/{lib,ui,editor}/* into the single index.jsx the platform installs. The
// platform's Rolldown compiler then embeds React, CodeMirror, KaTeX, Marked,
// DOMPurify, and their dependency graphs into the installed module; the render
// tests bundle with Rolldown too. Pure logic (frontmatter, hashing, indexing)
// lives in src/lib/* and is unit-tested with `node --test`.
//
// PERSISTENCE (migrated to the platform useDocument primitive): each note is a
// JSON document at notes/<id>.json holding { meta, body } (body is the markdown
// string). The platform runtime owns durability — its serialized per-path writer
// + offline outbox replace the app's old shadow-IndexedDB outbox, seq-CAS
// promote, and reconcile driver (all deleted). A note write is durable on a
// 'synced' or 'queued' result; a server refusal rejects DurableWriteError, which
// surfaces as an error (never a false "saved"). Same-note writes use the
// platform's conditional transport; if two offline devices diverge, Notes keeps
// the refused full document as a separate recovery note rather than guessing at
// a character-level merge or silently losing one version. See DESIGN.md.

import React, { useState, useEffect, useMemo, useCallback, useRef, useDeferredValue } from 'react'
import { CSS } from './ui/css.js'
import { newNote, bumpRev, contentHash, isBlankNote, sameWriting } from './lib/note.js'
import { notesFromIndex } from './lib/index-cache.js'
import { holdWall, visibleNotes } from './lib/visible.js'
import { folderById, folderTrail } from './lib/folders.js'
import * as store from './lib/store.js'
import { bodyAttachmentRefs } from './lib/attachments.js'
import { makeNoteCollection } from './lib/collection.js'
import { notePath } from './lib/note-doc.js'
import { migrateLegacyNotes } from './lib/migrate.js'
import { useFolders } from './ui/useFolders.js'
import TopBar from './ui/TopBar.jsx'
import Grid from './ui/Grid.jsx'
import FolderView from './ui/FolderView.jsx'
import EditorPanel from './ui/EditorPanel.jsx'
import ConfirmModal from './ui/ConfirmModal.jsx'
import { Icon } from './ui/icons.jsx'
import { idleDocumentPath } from './lib/runtime-compat.js'
import { noteDisplayName } from './lib/note-label.js'

// A no-op document handle: the value the open-note hook returns under the
// unit-test harness, where window.mobius
// is absent. Keeps a stable shape so callers can read .value/.status/.lastError
// unconditionally.
const NO_DOC = { value: null, status: 'idle', lastError: null, update: async () => {}, set: async () => {}, refresh: async () => {} }
const NOTE_DOC_IDENTITY = (doc) => (doc && doc.meta ? doc.meta.id : undefined)

// Bind the platform document hook ONCE at module top with the app's own React,
// as the runtime requires (window.mobius.useDocument is intentionally NOT
// self-bound — see mobius-runtime.js: it must run on the app's React instance).
// When the runtime is absent (the node:test unit harness imports this bundle),
// fall back to a trivial hook that returns NO_DOC, so the hook is ALWAYS called
// (one fixed position in the hook order — never a conditional hook call).
const HAS_RUNTIME_DOC =
  typeof window !== 'undefined' && !!(window.mobius && window.mobius.createUseDocument)
const useDocument = HAS_RUNTIME_DOC
  ? window.mobius.createUseDocument(React)
  : () => NO_DOC
const IDLE_DOCUMENT_PATH = idleDocumentPath(
  HAS_RUNTIME_DOC ? window.mobius.runtimeFeatures : null,
)

// The metadata of a note's next revision. Organising a note (pin, color, lock, folder)
// is not editing it, so only new writing moves it up the wall.
const nextMeta = (prev, next) => {
  const meta = bumpRev(next.meta)
  if (prev?.meta.updated && sameWriting(prev, next)) meta.updated = prev.meta.updated
  return meta
}

// Wide enough to keep the folder tree beside the open page.
const WIDE = 820

function LoadingGrid() {
  return (
    <div className="nt-loading-grid" role="status" aria-live="polite" aria-label="Loading notes">
      <div className="nt-loading-label">
        <span className="nt-spinner" aria-hidden="true" />
        <span>Loading notes…</span>
      </div>
      <div className="nt-skeleton-grid" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <div className="nt-skeleton-card" key={i}>
            <span className="nt-skeleton-line is-title" />
            <span className="nt-skeleton-line" />
            <span className="nt-skeleton-line" />
            <span className="nt-skeleton-line is-short" />
          </div>
        ))}
      </div>
    </div>
  )
}

function EmptyState({ filtered, unavailableOffline, onCreate, onClear }) {
  return (
    <div className="nt-empty">
      <div className="nt-empty-icon"><Icon name={filtered ? 'search' : 'note'} size={26} /></div>
      <div className="nt-empty-msg">{
        filtered ? 'No matching notes'
          : unavailableOffline ? 'No notes are available offline yet'
            : 'No notes yet'
      }</div>
      <div className="nt-empty-hint">
        {filtered
          ? 'Try another word or clear search to return to your notes.'
          : unavailableOffline
            ? 'Reconnect to load your notes.'
            : 'Jot a thought, a list, or a draft. Your agent can read and tidy them later.'}
      </div>
      {!filtered && (
        <button type="button" className="nt-empty-action" onClick={() => onCreate()}>
          New note
        </button>
      )}
      {filtered && (
        <button type="button" className="nt-empty-action nt-empty-action--secondary" onClick={onClear}>
          Clear search
        </button>
      )}
    </div>
  )
}

// A render error boundary around the app content: a crash in the grid/editor/preview
// subtree emits a `error {source:'boundary'}` signal (so Reflection sees render
// crashes, not just caught ones) and shows a plain recover-by-reopening message
// instead of a blank frame. It can only catch errors thrown by its CHILDREN, which
// is where the heavy render work (CodeMirror, markdown preview) lives.
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { crashed: false }
  }
  static getDerivedStateFromError() {
    return { crashed: true }
  }
  componentDidCatch(err) {
    window.mobius?.signal?.('error', { message: err?.message ?? 'render crash', source: 'boundary' })
  }
  render() {
    if (this.state.crashed) {
      return (
        <div className="nt-empty" role="alert">
          <div className="nt-empty-msg">Something went wrong</div>
          <div className="nt-empty-hint">Close and reopen Notes to recover. Your notes are safe.</div>
        </div>
      )
    }
    return this.props.children
  }
}

export default function App({ appId }) {
  // KaTeX's renderToString output (used by the live-preview editor for $…$ and
  // $$…$$ math) needs katex.min.css for its fraction/sizing/positioning rules;
  // without it every formula renders as overlapping fallback glyphs. Load the
  // platform's unversioned same-origin stylesheet, which always matches the KaTeX it
  // bundles into apps (a pinned version disappears on a platform update). Its font
  // URLs stay under the same /vendor tree, satisfy CSP/CORS, and are available
  // from the platform's offline precache. No proxy or third-party network hop is
  // part of rendering.
  useEffect(() => {
    if (document.querySelector('link[data-nt-katex]')) return undefined
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = '/vendor/katex/katex.min.css'
    link.setAttribute('data-nt-katex', '1')
    document.head.appendChild(link)
    return undefined
  }, [])

  const [notes, setNotes] = useState([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  // Which view is showing and which note is open in it. `hold` freezes the wall
  // while a card is edited in place, `focusOn` is where its caret starts, and
  // `from` is the view to return to when a wall note was opened as a page.
  const [view, setView] = useState({ layout: 'wall', id: null, hold: null, focusOn: null, from: null })
  const viewRef = useRef(view)
  const [expanded, setExpanded] = useState(() => new Set())
  // The folder last tapped in the tree; the header's New note goes there.
  const [currentFolder, setCurrentFolder] = useState(null)
  const [deletingFolder, setDeletingFolder] = useState(null)
  const [wide, setWide] = useState(false)
  const rootRef = useRef(null)
  const [draft, setDraft] = useState(null)
  const [confirmId, setConfirmId] = useState(null)
  const [recentlyDeleted, setRecentlyDeleted] = useState(null)
  const [saveError, setSaveError] = useState(null)
  // Ids whose LAST durable write was REFUSED (dead-lettered). The optimistic
  // upsert leaves such a note's in-memory value equal to its editor buffer, which
  // would make flushSave()/persist() short-circuit as 'nothing changed' and never
  // retry — closing the editor as if saved. Membership here forces the next flush
  // to re-issue the write regardless of buffer equality, until it lands.
  const [failedSaveIds, setFailedSaveIds] = useState(() => new Set())
  const gcTimer = useRef(null)
  const indexTimer = useRef(null)
  const deleteUndoTimer = useRef(null)
  const navRef = useRef(null)
  // EditorPanel installs its durability-aware close function here. Shell Back
  // must use the same flush-before-leave path as the visible Back button; calling
  // App.back() directly would unmount the editor and cancel its 600ms autosave.
  const editorCloseRef = useRef(null)
  const editorActionsRef = useRef(null)
  // Mirrors of the open-note id and the notes array for the DEBOUNCED gc callback,
  // which fires ~1.5s later and must read the CURRENT values, not the ones closed
  // over when scheduleGc was last created (a stale closure would pin the wrong
  // note's refs). Kept fresh by the effect below.
  const openIdRef = useRef(null)
  const notesRef = useRef([])
  const draftRef = useRef(null)
  const failedSaveIdsRef = useRef(new Set())
  const recentlyDeletedRef = useRef(null)
  // Connectivity as REACTIVE state (not a render-time store.isOnline() read, which
  // never updated until an unrelated re-render). Driven by the window online/offline
  // events; going online also re-lists the canonical notes (see the effect below),
  // because list() has no offline mirror so a cold offline load can't enumerate.
  const [online, setOnline] = useState(() => store.isOnline())
  const [collectionUnavailable, setCollectionUnavailable] = useState(false)
  const setDraftNow = useCallback((next) => {
    draftRef.current = typeof next === 'function' ? next(draftRef.current) : next
    setDraft(draftRef.current)
  }, [])

  // The view also lives in a ref: opening a note first waits for the
  // previous one to save, and must then see the current view, not the old render.
  const setViewNow = useCallback((updater) => {
    viewRef.current = typeof updater === 'function' ? updater(viewRef.current) : updater
    setView(viewRef.current)
  }, [])
  const folderFailed = useCallback((err) => {
    window.mobius?.signal?.('error', { message: err?.message ?? 'folder save failed', source: 'folders' })
    setSaveError({ id: 'folders', message: 'Could not save that folder change. Try again.' })
  }, [])
  const {
    folders, foldersRef, setFoldersNow, loadFolders, createFolder, renameFolder, markFolderUsed,
  } = useFolders(folderFailed)

  const setNotesNow = useCallback((updater) => {
    const next = typeof updater === 'function' ? updater(notesRef.current) : updater
    notesRef.current = next
    setNotes(next)
    return next
  }, [])

  const setRecentlyDeletedNow = useCallback((next) => {
    recentlyDeletedRef.current = typeof next === 'function' ? next(recentlyDeletedRef.current) : next
    setRecentlyDeleted(recentlyDeletedRef.current)
  }, [])

  // The per-note document collection for notes not currently open. Built once so
  // a dynamic, unbounded note set works without
  // breaking React's rules of hooks. The open editor note ALSO gets a real
  // useDocument hook below — its writes and the collection's never target the
  // same path (grid actions act on closed notes; editor actions on the open one).
  const collection = useMemo(() => makeNoteCollection(), [])
  useEffect(() => () => collection.destroy?.(), [collection])

  // The live document hook for the currently-open note (literal per-note
  // useDocument). It provides the open note's optimistic value, save status, and
  // lastError. Notes owns conflict recovery; the platform only supplies CAS.
  const openId = view.id
  const openRecord = openId ? notes.find((n) => n.meta.id === openId && !n.placeholder) : null
  const openPath = openId
    ? (openRecord?.storagePath || notePath(openId))
    : IDLE_DOCUMENT_PATH
  // Keep the debounced-gc mirrors current (read in scheduleGc's setTimeout body).
  useEffect(() => { openIdRef.current = openId }, [openId])
  useEffect(() => { notesRef.current = notes }, [notes])
  useEffect(() => { draftRef.current = draft }, [draft])
  useEffect(() => { failedSaveIdsRef.current = failedSaveIds }, [failedSaveIds])
  // A null path is the current runtime's explicit idle document state: no read,
  // subscription, or write. Older embedded runtimes keep the prior sentinel
  // fallback until the app is recompiled, avoiding a bogus "null" document.
  // Keeping the live options stable also prevents an unrelated render from
  // re-arming an open note's subscription.
  const supportsConflictRecovery = typeof window.mobius?.storage?.onConflict === 'function'
  const openDocOptions = useMemo(() => ({
    initial: null,
    identity: NOTE_DOC_IDENTITY,
    mode: supportsConflictRecovery ? 'cas' : 'lww',
  }), [supportsConflictRecovery])
  // Always called at a stable hook position; the test harness returns NO_DOC.
  const liveDoc = useDocument(openPath, openDocOptions)
  // useDocument returns a FRESH handle object every render, so depending on the whole
  // `liveDoc` in writeNote would rebuild writeNote → persist → the editor's flushSave
  // → its autosave effect on every unrelated parent re-render, churning the debounce
  // timer. Read the stable pieces through a ref instead; writeNote depends only on
  // openId, not the handle identity.
  const liveDocRef = useRef(liveDoc)
  liveDocRef.current = liveDoc

  // Surface the open note's durable-write failure as an actionable error (never a
  // silent loss, never a false save). A 'queued' result is durable success and
  // leaves status 'saving' with no lastError — so we only treat lastError as a
  // failure.
  useEffect(() => {
    if (openId && liveDoc.lastError) {
      setSaveError({ id: openId, message: 'Could not save — your edit is kept. Retrying when possible.' })
      setFailedSaveIds((s) => (s.has(openId) ? s : new Set(s).add(openId)))
    }
  }, [openId, liveDoc.lastError])

  // Mirror the platform's current durable value back into the grid's `notes`
  // array. The editor buffer reconciles via its own note-prop effect.
  useEffect(() => {
    const v = liveDoc.value
    if (!openId || !v || !v.meta || v.meta.id !== openId) return
    setNotesNow((prev) => {
      const cur = prev.find((n) => n.meta.id === openId)
      if (cur && cur.body === v.body && cur.meta.content_hash === v.meta.content_hash) return prev
      return prev.map((n) => (n.meta.id === openId ? { ...n, meta: v.meta, body: v.body } : n))
    })
  }, [openId, liveDoc.value, setNotesNow])

  // Pure state updater — no IO. The derived index.json cache is (re)written by the
  // committed-notes effect below, NOT inside this updater: a side effect inside a
  // setNotes(prev => …) runs on React's StrictMode double-invoke too, which would
  // persist an index for state that gets discarded.
  const upsert = useCallback((meta, body) => {
    setNotesNow((prev) => (prev.some((n) => n.meta.id === meta.id)
      ? prev.map((n) => (n.meta.id === meta.id ? { ...n, meta, body, storagePath: n.storagePath } : n))
      : [{ meta, body }, ...prev]))
  }, [setNotesNow])

  // Debounced attachment GC. Deletes and body edits can orphan content-addressed
  // blobs; sweep them after the dust settles (the durable write has landed)
  // against the current authoritative note set. We PIN the open note's current
  // attachment refs (meta.attachments + every blob its body embeds) as referenced
  // even if the on-disk note write hasn't settled yet — a just-attached image's
  // ref can lag the GC's listNotes() read, and freeing the blob the editor is
  // actively showing is exactly the multi-image broken-link symptom.
  const scheduleGc = useCallback(() => {
    if (gcTimer.current) clearTimeout(gcTimer.current)
    gcTimer.current = setTimeout(() => {
      const open = openIdRef.current
      const cur = open ? notesRef.current.find((n) => n.meta.id === open) : null
      const pin = cur
        ? [...(cur.meta.attachments || []), ...bodyAttachmentRefs(cur.body || '')]
        : []
      store.gcAttachments(pin).catch(() => {})
    }, 1500)
  }, [])

  const canGcAfterDurableResult = useCallback((result) => (
    !(result && (result.durability === 'queued' || result.queued === true))
  ), [])

  // Initial load: migrate any legacy markdown notes to the JSON document model
  // (idempotent, before the first read so old notes never vanish), paint the
  // derived index.json cache for an instant grid, then read the canonical note
  // documents (the runtime overlays any queued offline write, so an offline edit
  // survives a reload).
  useEffect(() => {
    let live = true
    ;(async () => {
      await migrateLegacyNotes().catch(() => {})
      const layout = await store.readLayout()
      if (!live) return
      if (layout?.view === 'folders') setViewNow((v) => ({ ...v, layout: 'folders' }))
      if (Array.isArray(layout?.expanded)) setExpanded(new Set(layout.expanded))
      // Fast cold-load: the index is a strictly-derived cache, so render its
      // placeholders immediately while the authoritative files are enumerated.
      store.readIndex()
        .then((index) => {
          const cached = notesFromIndex(index)
          if (live && cached.length) {
            setNotesNow((prev) => (prev.length ? prev : cached))
            setLoading(false)
          }
        })
        .catch(() => {})
      const [canonical] = await Promise.all([collection.list().catch(() => null), loadFolders()])
      if (!live) return
      setLoading(false)
      if (canonical == null) {
        setCollectionUnavailable(notesRef.current.length === 0)
        // Enumeration is UNAVAILABLE (offline cold load — list() has no offline
        // mirror). Do NOT wipe to empty: keep whatever the index.json cache already
        // painted, and report app_ready as offline with the currently-visible count.
        // The online event re-lists the moment we reconnect (effect below).
        window.mobius?.signal?.('app_ready', { item_count: notesRef.current.length, offline: true })
      } else {
        setCollectionUnavailable(false)
        setNotesNow(canonical)
        window.mobius?.signal?.('app_ready', { item_count: canonical.length, offline: false })
      }
    })()
    return () => { live = false }
  }, [collection, setNotesNow, loadFolders, setViewNow])

  useEffect(() => {
    const root = rootRef.current
    if (!root || typeof ResizeObserver !== 'function') return undefined
    let last = false
    const observer = new ResizeObserver(() => {
      const next = root.clientWidth >= WIDE
      if (!root.clientWidth || next === last) return
      last = next
      // An open page moves between the pane and full screen, into a new editor that
      // starts from the saved text, so what was just typed is saved first.
      editorActionsRef.current?.save().catch(() => {})
      setWide(next)
    })
    observer.observe(root)
    return () => observer.disconnect()
  }, [])

  // Connectivity: keep `online` reactive to window events, and re-enumerate on
  // reconnect (a cold offline load couldn't list()). A successful re-list replaces
  // the index placeholders with the authoritative records.
  useEffect(() => {
    const goOnline = () => {
      setOnline(true)
      loadFolders()
      collection.list().then((canonical) => {
        if (canonical != null) {
          setCollectionUnavailable(false)
          setNotesNow(canonical)
          setLoading(false)
        }
      }).catch(() => {})
    }
    const goOffline = () => setOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [collection, setNotesNow, loadFolders])

  // Persist the derived index cache as a PURE effect on committed notes — never as a
  // side effect inside a setNotes updater (see upsert). Skip the pre-load paint so
  // we don't rewrite the index from a transient empty state.
  useEffect(() => {
    if (loading) return
    if (indexTimer.current) clearTimeout(indexTimer.current)
    indexTimer.current = setTimeout(() => {
      indexTimer.current = null
      store.writeIndex(notesRef.current).catch(() => {})
    }, 250)
    return () => {
      if (indexTimer.current) clearTimeout(indexTimer.current)
      indexTimer.current = null
    }
  }, [notes, loading])

  // Clear pending debounce timers on unmount.
  useEffect(() => () => {
    if (gcTimer.current) clearTimeout(gcTimer.current)
    if (indexTimer.current) clearTimeout(indexTimer.current)
    if (deleteUndoTimer.current) clearTimeout(deleteUndoTimer.current)
  }, [])

  // Device Back closes the open note. The note itself opens without waiting for the
  // shell: if it can't give us a back step, Back just behaves as it did before.
  const ownBack = useCallback(() => {
    const nav = typeof window === 'undefined' ? null : window.mobius?.nav
    if (navRef.current || typeof nav?.open !== 'function') return
    const handle = nav.open('notes-editor', () => {
      navRef.current = null
      shellBackRef.current?.()
    })
    navRef.current = handle
    handle.outcome?.then(({ status }) => {
      if (status !== 'owned' && navRef.current === handle) navRef.current = null
    })
  }, [])
  const releaseBack = useCallback(() => {
    navRef.current?.close()
    navRef.current = null
  }, [])

  // Cold-load placeholders (reconstituted from index.json) are DISPLAY-ONLY:
  // their body is a lossy markdown-stripped snippet and their meta is a partial
  // projection (no attachments / rev fields). Any path that edits, opens, or
  // deletes a note must first swap in the authoritative note from storage —
  // flushing a placeholder buffer back to disk is what destroyed image embeds
  // (`![alt](attachments/…)` collapsed to bare alt text) in real notes.
  // Returns the authoritative record, or null when it can't be loaded yet.
  const ensureAuthoritative = useCallback(async (id) => {
    const cur = notesRef.current.find((n) => n.meta.id === id)
    if (!cur) return null
    if (!cur.placeholder) return cur
    const loaded = await collection.load(id).catch(() => null)
    if (!loaded || !loaded.meta || !loaded.meta.id) return null
    setNotesNow((prev) => prev.map((n) => (n.meta.id === id ? loaded : n)))
    return loaded
  }, [collection, setNotesNow])

  // Save and leave the open note, if any. False when its save was refused, in which
  // case it stays open and nothing else may replace it.
  const leaveOpenNote = useCallback(async () => {
    if (!viewRef.current.id) return true
    const closeEditor = editorCloseRef.current
    return typeof closeEditor === 'function' ? closeEditor(false, true) : true
  }, [])

  const queryRef = useRef(query)
  queryRef.current = query
  const showNote = useCallback((id, { layout, focusOn = null, from = null }) => {
    const wallNotes = () => holdWall(visibleNotes(notesRef.current, queryRef.current))
    setViewNow((v) => ({
      layout,
      id,
      focusOn,
      from,
      // Going straight from one card to the next keeps the wall still.
      hold: layout === 'wall' ? v.hold || wallNotes() : null,
    }))
    ownBack()
  }, [ownBack, setViewNow])

  const openNote = useCallback(async (id, options = {}) => {
    const cur = notesRef.current.find((n) => n.meta.id === id)
    const { layout } = viewRef.current
    if (viewRef.current.id === id && !options.layout) return
    window.mobius?.signal?.('item_opened', { type: cur?.meta?.type || 'note' })
    setSaveError((e) => (e && failedSaveIdsRef.current.has(e.id) ? e : null))
    if (cur && cur.placeholder && !(await ensureAuthoritative(id))) {
      // The authoritative note isn't cached and we're offline, so it can't be
      // opened without clobbering the display-only placeholder. Tell the user
      // instead of silently no-op'ing; the grid stays put.
      setSaveError({ id, message: 'This note is not cached yet. Reconnect to open it.' })
      return
    }
    if (!(await leaveOpenNote())) return
    showNote(id, { layout, ...options })
  }, [ensureAuthoritative, leaveOpenNote, showNote])

  const revealFolder = useCallback((id) => {
    const trail = folderTrail(foldersRef.current, id).map((f) => f.id)
    if (trail.length) setExpanded((prev) => new Set([...prev, ...trail]))
  }, [])

  const createNote = useCallback(async (folder = null) => {
    if (!(await leaveOpenNote())) return
    const { layout } = viewRef.current
    const meta = newNote({ folder })
    setDraftNow({ meta, body: '' })
    if (folder) revealFolder(folder)
    showNote(meta.id, { layout, focusOn: { area: layout === 'wall' ? 'body' : 'title', pos: null } })
  }, [leaveOpenNote, revealFolder, setDraftNow, showNote])

  // `/` searches and `n` starts a note, whenever the keys aren't going into text or a dialog.
  const newNoteHere = () => createNote(view.layout === 'folders' ? currentFolder : null)
  const newNoteRef = useRef(null)
  newNoteRef.current = newNoteHere
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || e.repeat) return
      if (e.target.isContentEditable || e.target.closest?.('input, textarea, select')) return
      if (document.querySelector('[role="dialog"], [role="radiogroup"]')) return
      if (e.key === '/') rootRef.current?.querySelector('.nt-search')?.focus()
      else if (e.key === 'n' || e.key === 'N') newNoteRef.current()
      else return
      e.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  // From a card: start editing in place, at the clicked spot when there was one.
  const handleOpen = useCallback((id, place) => {
    openNote(id, { focusOn: place || { area: 'body', pos: null } }).catch(() => {})
  }, [openNote])
  const openPage = useCallback((id) => {
    revealFolder(notesRef.current.find((n) => n.meta.id === id)?.meta.folder)
    openNote(id, { layout: 'folders', from: 'wall' }).catch(() => {})
  }, [openNote, revealFolder])
  const openRow = useCallback((id) => { openNote(id).catch(() => {}) }, [openNote])

  // Persist a note's full document ({ meta, body }). EXACTLY ONE writer touches a
  // given note path: the OPEN editor note writes through its live useDocument
  // hook (liveDoc.update — the literal per-note document); every other note writes
  // through the collection's serialized conditional writes (here, or changeNote for a
  // change made on its card). The routing is exclusive — the editor overlay owns the
  // open note, so the grid never acts on that same note — and the two writers can
  // never target the same path concurrently. Both serialize writes per path and
  // resolve DURABLE (synced/queued) or REJECT
  // DurableWriteError on a server refusal. We optimistically upsert the in-memory
  // note, then on a rejection keep the edit and surface an error so it is never
  // lost AND never falsely reported saved.
  const writeNote = useCallback(async (meta, body, { isDraftCommit = false, precomputedHash = null } = {}) => {
    const id = meta.id
    const m = { ...meta, updated: meta.updated || new Date().toISOString() }
    m.content_hash = precomputedHash || await contentHash(m, body)
    upsert(m, body)
    const writeThroughHook = HAS_RUNTIME_DOC && openId === id
    try {
      let result
      if (writeThroughHook) {
        // Read the live document through a ref — the handle identity changes every
        // render, so depending on it would churn this callback (and the editor's
        // autosave debounce) on every unrelated re-render.
        result = await liveDocRef.current.update(() => ({ meta: m, body }))
      } else {
        ;({ result } = await collection.update(id, () => ({ meta: m, body })))
      }
      setSaveError((e) => (e && e.id === id ? null : e))
      setFailedSaveIds((s) => { if (!s.has(id)) return s; const n = new Set(s); n.delete(id); return n })
      if (isDraftCommit) {
        setDraftNow(null)
        // First durable save of a draft == a real creation (distinct from autosaves).
        window.mobius?.signal?.('item_created', { type: m.type || 'note' })
      } else {
        window.mobius?.signal?.('item_updated', { type: m.type || 'note', durability: result?.durability })
      }
      if (canGcAfterDurableResult(result)) scheduleGc()
      return m
    } catch (err) {
      // Durable write REFUSED by the server (DurableWriteError). Do not claim a
      // save and do not lose the edit: keep the optimistic in-memory note (so the
      // buffer is preserved and the user can retry) and surface a visible error.
      // (An OFFLINE write does NOT land here — it resolves 'queued', durable
      // success.) We RE-THROW so callers learn the save failed: the editor's back
      // button must stay open (not close as if saved). The saveError we set here
      // drives the visible 'Save failed' status.
      window.mobius?.signal?.('error', { message: err?.message ?? 'save failed', source: 'writeNote' })
      setSaveError({ id, message: 'Could not save — your edit is kept. Retrying when possible.' })
      setFailedSaveIds((s) => (s.has(id) ? s : new Set(s).add(id)))
      throw err
    }
  }, [openId, upsert, collection, scheduleGc, setDraftNow, canGcAfterDurableResult])

  // Persist an edit from the editor or a draft. `updated` is stamped only when
  // the content actually changed (hash compare): the grid sorts on it, so a real
  // edit bumps the note to the top while opening a note — or a flush that didn't
  // change anything — never does.
  const persist = useCallback(async (meta, body) => {
    const currentDraft = draftRef.current
    if (currentDraft && currentDraft.meta.id === meta.id) {
      const next = { meta: { ...currentDraft.meta, ...meta }, body }
      setDraftNow(next)
      if (isBlankNote(next.meta, next.body)) return
      const nextHash = await contentHash(next.meta, next.body)
      await writeNote(next.meta, next.body, { isDraftCommit: true, precomputedHash: nextHash })
      return
    }
    const prev = notesRef.current.find((n) => n.meta.id === meta.id)
    if (prev && prev.placeholder) return // display-only; never persist a snippet
    const [nextHash, prevHash] = await Promise.all([
      contentHash(meta, body),
      prev ? contentHash(prev.meta, prev.body) : Promise.resolve(null),
    ])
    const retryingFailedWrite = failedSaveIdsRef.current.has(meta.id) && prevHash === nextHash
    // Skip a no-op write — UNLESS this id's last write FAILED. The optimistic
    // upsert makes `prev` equal the buffer, so the hash matches even though the
    // edit never reached the server; force the retry instead of silently dropping.
    if (!failedSaveIdsRef.current.has(meta.id) && prevHash != null && nextHash === prevHash) return
    // A genuinely new semantic edit advances the canonical revision. A retry of
    // the exact optimistic value keeps the already-bumped revision instead of
    // inventing a revision that was never accepted by storage.
    const stamped = retryingFailedWrite
      ? { ...meta, updated: new Date().toISOString() }
      : nextMeta(prev, { meta, body })
    await writeNote(stamped, body, { precomputedHash: nextHash })
  }, [writeNote, setDraftNow])

  // Change a note from outside its editor (card tools, a ticked checkbox, a drop in
  // the tree). The open note's own toolbar saves through the editor instead, which
  // holds the unsaved text. The card may be older than the stored note, so only the
  // change itself is applied to the note read at save time. A refused change is taken
  // back: the card always shows what is stored.
  const changeNote = useCallback(async (id, change) => {
    const shown = await ensureAuthoritative(id)
    if (!shown) return
    const { body: newBody, ...patch } = change(shown)
    const what = Object.keys(patch).join() // which kind of change an error is about
    const changed = (n) => ({ meta: { ...n.meta, ...patch }, body: newBody ?? n.body })
    const next = { ...shown, ...changed(shown) }
    if (await contentHash(next.meta, next.body) === await contentHash(shown.meta, shown.body)) return
    // Settle the card, unless a later change to it is already showing.
    const settle = (note) => setNotesNow((prev) => prev.flatMap((n) => (n.meta !== next.meta ? [n] : note ? [note] : [])))
    upsert(next.meta, next.body)
    try {
      const saved = await collection.change(id, async (stored) => {
        if (newBody != null && stored.body !== shown.body) throw new Error('the note was edited elsewhere')
        const { meta, body } = changed(stored)
        const stamped = nextMeta(stored, { meta, body })
        return { meta: { ...stamped, content_hash: await contentHash(stamped, body) }, body }
      })
      settle(saved && { ...next, ...saved.value }) // null: deleted elsewhere, so the card goes too
      setSaveError((e) => (e && e.id === id && e.what === what ? null : e))
      if (saved) window.mobius?.signal?.('item_updated', { type: next.meta.type || 'note', durability: saved.result?.durability })
    } catch (err) {
      window.mobius?.signal?.('error', { message: err?.message ?? 'save failed', source: 'changeNote' })
      settle((await collection.load(id).catch(() => null)) || shown)
      setSaveError({ id, what, message: 'Could not save that change. Try again.' })
      throw err
    }
  }, [collection, ensureAuthoritative, setNotesNow, upsert])
  const quietly = (promise) => { promise.catch(() => {}) } // saveError surfaces via the banner
  const togglePin = useCallback((id) => quietly(changeNote(id, (n) => ({ pinned: !n.meta.pinned }))), [changeNote])
  const setColor = useCallback((id, color) => quietly(changeNote(id, () => ({ color }))), [changeNote])
  const toggleLock = useCallback((id) => quietly(changeNote(id, (n) => ({ locked: !n.meta.locked }))), [changeNote])
  const editBody = useCallback((id, body) => quietly(changeNote(id, () => ({ body }))), [changeNote])

  const moveNote = useCallback((id, folder) => {
    const from = notesRef.current.find((n) => n.meta.id === id)?.meta.folder || null
    if (from === (folder || null)) return
    // The open editor holds text that may not be saved yet, so it does the saving.
    if (id === viewRef.current.id && editorActionsRef.current) { editorActionsRef.current.moveTo(folder); return }
    if (folder) markFolderUsed(folder)
    quietly(changeNote(id, () => ({ folder: folder || null })))
  }, [changeNote, markFolderUsed])

  // Deleting a folder never deletes notes: everything inside moves up one level,
  // and the folder goes only after all of it has moved.
  const deleteFolder = useCallback(async (id) => {
    setDeletingFolder(null)
    const folder = folderById(foldersRef.current, id)
    if (!folder || !(await leaveOpenNote())) return
    setViewNow((v) => ({ ...v, id: null, hold: null }))
    releaseBack()
    try {
      for (const child of foldersRef.current.filter((f) => f.parent === id)) {
        await store.saveFolder({ ...child, parent: folder.parent })
        setFoldersNow((prev) => prev.map((f) => (f.id === child.id ? { ...f, parent: folder.parent } : f)))
      }
      for (const n of notesRef.current.filter((x) => x.meta.folder === id)) {
        await changeNote(n.meta.id, () => ({ folder: folder.parent }))
      }
      await store.removeFolder(id)
      setFoldersNow((prev) => prev.filter((f) => f.id !== id))
      setCurrentFolder((f) => (f === id ? null : f))
    } catch (err) { folderFailed(err) }
  }, [changeNote, folderFailed, leaveOpenNote, releaseBack, setFoldersNow, setViewNow])
  const askDeleteFolder = useCallback((id) => {
    const used = notesRef.current.some((n) => n.meta.folder === id) || foldersRef.current.some((f) => f.parent === id)
    if (used) setDeletingFolder(id)
    else deleteFolder(id)
  }, [deleteFolder])

  const saveLayout = (next) => { store.writeLayout(next).catch(() => {}) }
  const selectFolder = useCallback((id, open) => {
    setCurrentFolder(id)
    const next = new Set(expanded)
    if (open ?? !next.has(id)) next.add(id)
    else next.delete(id)
    setExpanded(next)
    saveLayout({ view: 'folders', expanded: [...next] })
  }, [expanded])
  const changeLayout = useCallback(async (layout) => {
    if (viewRef.current.layout === layout && !viewRef.current.from) return
    if (!(await leaveOpenNote())) return
    releaseBack()
    setViewNow({ layout, id: null, hold: null, focusOn: null, from: null })
    saveLayout({ view: layout, expanded: [...expanded] })
  }, [expanded, leaveOpenNote, releaseBack, setViewNow])

  // Delete a note: remove its canonical document via the collection (the runtime
  // queues the delete offline and drains it on reconnect), then sweep orphaned
  // attachments after.
  const queueDelete = useCallback(async (id, { deferGc = false } = {}) => {
    const result = await collection.remove(id)
    if (!deferGc && canGcAfterDurableResult(result)) scheduleGc()
    return result
  }, [collection, scheduleGc, canGcAfterDurableResult])

  const finishDeleteUndoWindow = useCallback(() => {
    if (!recentlyDeletedRef.current) return
    if (deleteUndoTimer.current) clearTimeout(deleteUndoTimer.current)
    deleteUndoTimer.current = null
    setRecentlyDeletedNow(null)
    scheduleGc()
  }, [scheduleGc, setRecentlyDeletedNow])

  // Leave the open note: back to the wall or tree it was opened from.
  const showHome = useCallback(() => {
    setViewNow((v) => ({ layout: v.from || v.layout, id: null, hold: null, focusOn: null, from: null }))
  }, [setViewNow])

  const doDelete = useCallback(async (id) => {
    setConfirmId(null)
    if (draft && draft.meta.id === id) {
      // An uncommitted draft (never durably saved) — discarding it is not a
      // deletion of a persisted item, so it emits no item_deleted signal.
      releaseBack()
      setDraftNow(null)
      showHome()
      return
    }
    const n = notes.find((x) => x.meta.id === id)
    if (n?.meta?.locked) {
      setSaveError({ id, kind: 'delete', message: 'Unlock this note before deleting it.' })
      return
    }
    if (n) {
      try {
        if (recentlyDeletedRef.current) finishDeleteUndoWindow()
        await queueDelete(id, { deferGc: true })
        window.mobius?.signal?.('item_deleted', { type: n.meta.type || 'note' })
      } catch (err) {
        window.mobius?.signal?.('error', { message: err?.message ?? 'delete failed', source: 'deleteNote' })
        setSaveError({ id, kind: 'delete', message: 'Could not delete — the note is still here. Try again.' })
        return
      }
    }
    // index.json is rewritten by the committed-notes effect; no write inside the updater.
    setNotesNow((prev) => prev.filter((note) => note.meta.id !== id))
    if (viewRef.current.id === id) {
      releaseBack()
      showHome()
    }
    if (n) {
      const pending = {
        note: { meta: n.meta, body: n.body },
        label: noteDisplayName(n.meta, n.body),
        restoring: false,
        error: '',
      }
      setRecentlyDeletedNow(pending)
      deleteUndoTimer.current = setTimeout(finishDeleteUndoWindow, 6500)
    }
  }, [draft, notes, releaseBack, showHome, queueDelete, setDraftNow, setNotesNow, finishDeleteUndoWindow, setRecentlyDeletedNow])

  const undoDelete = useCallback(async () => {
    const pending = recentlyDeletedRef.current
    if (!pending || pending.restoring) return
    if (deleteUndoTimer.current) clearTimeout(deleteUndoTimer.current)
    deleteUndoTimer.current = null
    setRecentlyDeletedNow({ ...pending, restoring: true, error: '' })
    const { meta, body } = pending.note
    try {
      await collection.update(meta.id, () => ({ meta, body }))
      setNotesNow((prev) => (
        prev.some((note) => note.meta.id === meta.id)
          ? prev
          : [{ meta, body }, ...prev]
      ))
      setRecentlyDeletedNow(null)
      window.mobius?.signal?.('item_restored', { type: meta.type || 'note' })
    } catch (err) {
      window.mobius?.signal?.('error', { message: err?.message ?? 'restore failed', source: 'undoDelete' })
      setRecentlyDeletedNow({
        ...pending,
        restoring: false,
        error: 'Could not restore the note. Try again.',
      })
    }
  }, [collection, setNotesNow, setRecentlyDeletedNow])

  // The editor calls this once its text is saved. `switching` means another note
  // opens next, so only the blank-note cleanup applies. False keeps the note open.
  const back = useCallback(async (fromShell = false, switching = false) => {
    const { id } = viewRef.current
    const leave = () => {
      if (switching) return
      if (fromShell) navRef.current = null
      else releaseBack()
      showHome()
    }
    const currentDraft = draftRef.current
    if (currentDraft && currentDraft.meta.id === id) {
      setDraftNow(null)
      leave()
      return true
    }
    const n = notesRef.current.find((x) => x.meta.id === id)
    if (n && !n.placeholder && isBlankNote(n.meta, n.body)) {
      try {
        await queueDelete(n.meta.id)
      } catch (err) {
        window.mobius?.signal?.('error', { message: err?.message ?? 'delete failed', source: 'deleteBlankNote' })
        setSaveError({ id: n.meta.id, kind: 'delete', message: 'Could not delete — the note is still here. Try again.' })
        return false
      }
      // index.json is rewritten by the committed-notes effect; no write inside the updater.
      setNotesNow((prev) => prev.filter((x) => x.meta.id !== n.meta.id))
    }
    leave()
    return true
  }, [releaseBack, showHome, queueDelete, setDraftNow, setNotesNow])

  const shellBackRef = useRef(null)
  shellBackRef.current = async () => {
    const closeEditor = editorCloseRef.current
    const left = typeof closeEditor === 'function' ? await closeEditor(true) : await back(true)
    if (!left) ownBack() // the save was refused: the note stays open, and so does its Back
  }

  // Keep the controlled search field immediate while the potentially large grid
  // update is interruptible. Combined with near-viewport card hydration, clearing
  // a search no longer blocks the next keystroke on large local notebooks.
  const deferredQuery = useDeferredValue(query)
  const visible = useMemo(() => visibleNotes(notes, deferredQuery), [notes, deferredQuery])

  // A search that lands on zero results, debounced so we emit once per STABLE query
  // (not per keystroke). Only the query LENGTH is sent — never the query text (no
  // PII). Reflection can propose tags/fuzzy search from real failed retrievals.
  useEffect(() => {
    const q = deferredQuery.trim()
    if (loading || !q || visible.length > 0) return undefined
    const h = setTimeout(() => {
      window.mobius?.signal?.('search_no_results', { query_len: q.length })
    }, 700)
    return () => clearTimeout(h)
  }, [deferredQuery, visible.length, loading])

  // The editor only ever mounts an authoritative note (or an in-memory draft) —
  // never a cold-load placeholder; openEditor swaps placeholders out first.
  const editing = view.id
    ? (notes.find((n) => n.meta.id === view.id && !n.placeholder) || (draft && draft.meta.id === view.id ? draft : null))
    : null
  const editingIsDraft = !!(editing && draft && draft.meta.id === editing.meta.id)
  const confirmTarget = confirmId
    ? (notes.find((note) => note.meta.id === confirmId) || (draft && draft.meta.id === confirmId ? draft : null))
    : null
  const confirmIsDraft = !!(confirmTarget && draft && draft.meta.id === confirmTarget.meta.id)
  const confirmName = confirmTarget ? noteDisplayName(confirmTarget.meta, confirmTarget.body) : 'this note'
  // Standard: silent when healthy. Saving/pending is plumbing — only Offline and
  // hard save/delete errors surface.
  const status = saveError && editing && saveError.id === editing.meta.id
    ? (saveError.kind === 'delete' ? 'Delete failed' : 'Save failed')
    : !online ? 'Offline'
    : null

  // While a card is edited its neighbours stay put, even if a save would re-sort
  // them or the text stops matching the search (see wallSections).
  const wallNotes = useMemo(() => {
    const list = !view.hold ? visible : notes.filter((n) => n.meta.id === view.id || view.hold.some((h) => h.id === n.meta.id))
    return editingIsDraft && !list.some((n) => n.meta.id === draft.meta.id) ? [draft, ...list] : list
  }, [draft, editingIsDraft, notes, view.hold, view.id, visible])

  const searching = !!deferredQuery.trim()
  const deletingFolderRecord = folderById(folders, deletingFolder)
  const deletingInto = folderById(folders, deletingFolderRecord?.parent)
  const editor = editing && {
    note: editing,
    onSave: persist,
    onBack: back,
    onDelete: setConfirmId,
    resolveAttachment: store.attachmentURL,
    putAttachment: store.putAttachment,
    status,
    forceSave: failedSaveIds.has(editing.meta.id),
    closeRequestRef: editorCloseRef,
    actionsRef: editorActionsRef,
    inactive: !!confirmId,
    isDraft: editingIsDraft,
    focusOn: view.focusOn,
    folders,
    onCreateFolder: createFolder,
    onFolderUsed: markFolderUsed,
    onOpenPage: openPage,
  }
  const pageOnly = view.layout === 'folders' && !!editing && !wide

  return (
    <div className={`nt-root${wide ? ' is-wide' : ''}`} ref={rootRef}>
      <style>{CSS}</style>
      <ErrorBoundary>
      <div
        className="nt-home"
        aria-hidden={pageOnly ? 'true' : undefined}
        inert={pageOnly ? true : undefined}
      >
      <TopBar
        appId={appId}
        layout={view.layout}
        onLayout={changeLayout}
        query={query}
        onQuery={setQuery}
        onCreate={newNoteHere}
      />
      {/* A change made outside the open editor (a card's tools, a folder, a delete)
          that was refused has no editor status to show it, so it is reported here. */}
      {saveError && saveError.id !== editing?.meta.id && (
        <div className="nt-save-err" role="alert" aria-live="assertive">
          <span className="nt-save-err-msg">{saveError.message}</span>
          <button
            type="button"
            className="nt-save-err-btn"
            onClick={() => setSaveError(null)}
            aria-label="Dismiss save error"
          >Dismiss</button>
        </div>
      )}
      {view.layout === 'wall' || loading
        ? (
          <main className="nt-scroll">
            {loading
              ? <LoadingGrid />
              : wallNotes.length === 0
                ? <EmptyState
                    filtered={searching}
                    unavailableOffline={!online && collectionUnavailable}
                    onCreate={createNote}
                    onClear={() => setQuery('')}
                  />
                : <Grid
                    notes={wallNotes}
                    hold={view.hold}
                    editor={editor}
                    folders={folders}
                    onOpen={handleOpen}
                    onPin={togglePin}
                    onColor={setColor}
                    onLock={toggleLock}
                    onMove={moveNote}
                    onCreateFolder={createFolder}
                    onEditBody={editBody}
                    onDelete={setConfirmId}
                    resolveAttachment={store.attachmentURL}
                  />}
          </main>
        )
        : (
          <FolderView
            folders={folders}
            notes={visible}
            searching={searching}
            openId={view.id}
            expanded={expanded}
            current={currentFolder}
            onSelectFolder={selectFolder}
            onOpenNote={openRow}
            onNewNote={createNote}
            onCreateFolder={createFolder}
            onRenameFolder={renameFolder}
            onDeleteFolder={askDeleteFolder}
            onMoveNote={moveNote}
          >
            {wide && (
              <main className="nt-page-pane">
                {editor
                  ? <EditorPanel key={editing.meta.id} {...editor} showBack={!!view.from} />
                  : <p className="nt-page-hint">{notes.length ? 'Pick a note to read or edit it here.' : 'No notes yet. Your first one opens here.'}</p>}
              </main>
            )}
          </FolderView>
        )}
      </div>

      {pageOnly && (
        <main className="nt-page-cover">
          <EditorPanel key={editing.meta.id} {...editor} toolsBelow />
        </main>
      )}

      <ConfirmModal
        open={!!confirmId}
        title={confirmIsDraft ? 'Discard draft?' : 'Delete note?'}
        message={confirmIsDraft
          ? 'This new note has not been saved.'
          : `“${confirmName}” will be removed. You can undo for a few seconds.`}
        confirmLabel={confirmIsDraft ? 'Discard' : 'Delete note'}
        danger
        onConfirm={() => doDelete(confirmId)}
        onCancel={() => setConfirmId(null)}
      />
      <ConfirmModal
        open={!!deletingFolderRecord}
        title="Delete folder?"
        message={`No notes are deleted. Everything in “${deletingFolderRecord?.name}” moves ${deletingInto ? `to “${deletingInto.name}”` : 'out of the folder'}.`}
        confirmLabel="Delete folder"
        danger
        onConfirm={() => deleteFolder(deletingFolder)}
        onCancel={() => setDeletingFolder(null)}
      />

      {recentlyDeleted && (
        <div
          className={`ma-toast nt-undo-toast${recentlyDeleted.error ? ' is-error' : ''}`}
          role={recentlyDeleted.error ? 'alert' : 'status'}
          aria-live={recentlyDeleted.error ? 'assertive' : 'polite'}
        >
          <span className="nt-undo-toast-copy">
            {recentlyDeleted.error || `Deleted “${recentlyDeleted.label}”.`}
          </span>
          <button
            type="button"
            className="nt-undo-toast-action"
            onClick={undoDelete}
            disabled={recentlyDeleted.restoring}
          >{recentlyDeleted.restoring ? 'Restoring…' : recentlyDeleted.error ? 'Try again' : 'Undo'}</button>
        </div>
      )}

      {/* Silent when healthy: the pill mounts ONLY when offline, and not over the
          editor overlay (which shows its own 'Offline' status). Plain copy, no
          counts/timestamps. */}
      {!online && !editing && !recentlyDeleted && (
        <div className="nt-sync-pill" role="status">Offline</div>
      )}
      </ErrorBoundary>
    </div>
  )
}
