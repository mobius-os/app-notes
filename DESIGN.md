# Notes for Möbius — current design

## 1. Goal

Notes is a fast, local-feeling writing surface for one Möbius owner. It supports
live Markdown, checklists, math, attachments, pinning, color, locking, folders,
and search without inventing a persistence system beside the platform's own.

The durable design is intentionally small:

1. one JSON document per note;
2. platform conditional synchronization with app-owned recovery;
3. explicit, visible handling of rejected writes;
4. derived caches that can always be rebuilt.

### Non-goals

- collaborative cursors or multi-user editing;
- a CRDT or application-level three-way merge engine;
- a CRDT, interactive conflict resolver, or agent resolver;
- a second offline queue;
- arbitrary external network content in previews.

## 2. Platform contract

The app runs in a sandboxed Möbius frame and persists only through
`window.mobius.storage` and `window.mobius.createUseDocument(React)`.

- The open note always owns one stable `useDocument` hook position.
- Grid actions and draft creation use the imperative collection because the note
  set is dynamic and unbounded.
- Both paths use the platform's serialized writer and offline outbox.
- A result with durability `synced` or `queued` is durable success.
- A fatal write refusal rejects and must never be rendered as saved.
- `storage.get()` provides the queued-write overlay. `listWithStatus()` keeps a
  partial device cache distinct from a complete server/last-known snapshot.

## 3. Document model

Canonical notes live at `notes/<id>.json`:

```json
{
  "meta": {
    "id": "uuid",
    "title": "Weekend list",
    "created": "ISO timestamp",
    "updated": "ISO timestamp",
    "pinned": false,
    "locked": false,
    "color": null,
    "folder": "folder id, absent at the top level",
    "type": "note",
    "attachments": [],
    "mobius_rev": 1,
    "parent_rev": 0,
    "content_hash": "sha256"
  },
  "body": "# Markdown body"
}
```

`content_hash` covers semantic content and suppresses no-op writes. Revision
fields remain for format compatibility and ordinary local history; they do not
encode merge ancestry.

The JSON envelope is required by the document primitive. The body remains plain
Markdown so it is readable by people, git, search, and authorized Möbius agents.

## 4. Same-note conflict behavior

The open note calls `useDocument(path, { initial, identity, mode: 'cas' })` with
no app-supplied text merge callback. The collection uses the same conditional
write contract for closed notes after serializing updates per path.

When two offline devices write the same note, the platform reports the refused
conditional write and restores the server value. Notes preserves the refused
full document under a new id with a “recovered offline edit” title. This avoids
silent loss and unsafe character-level guesses while keeping the platform free
of note semantics.

The editor mirrors a newer platform value into CodeMirror immediately. Local
optimistic writes are marked only long enough to recognize their echo. If the
owner continues typing before an older echo arrives, that echo cannot rewind the
buffer or cursor. Any genuinely external value is adopted verbatim and does not
trigger a stale autosave back over itself.

### Folders

Each folder is its own document at `folders/<id>.json`, so two devices creating or
renaming different folders never conflict. A note names its folder; a folder does
not list its notes. A note with no folder, or with one that no longer exists, sits
at the top level, which is never shown as a folder. `usedAt` is stamped when a note
is moved in, and "recent folders" is a sort over it rather than a second list.
Deleting a folder moves its contents up one level and never deletes a note.

### What counts as an edit

`updated` orders the wall, so only writing (title, body, type, attachments) stamps
it. Pinning, coloring, locking and moving are saved without moving the note.

## 5. Save and close invariants

- The CodeMirror document is the source of truth for the live body.
- Autosave is debounced, but Back, shell Back, visibility changes, attachment
  actions, and note switches flush through the same save path.
- Closing waits for every in-flight save.
- A rejected save keeps the editor open, retains the optimistic buffer, shows
  **Save failed**, and marks the note for an exact-content retry.
- A queued offline write is durable success, not an error.
- Success clears both the visible error and the forced-retry marker.
- A change made on a card (pin, color, lock, move, a ticked item) is applied to the
  note as stored at save time, never to the card's older copy. If it is refused, the
  card goes back to what is stored and says so.
- Drafts become real notes only after their first durable nonblank save.

## 6. Attachments and garbage collection

Attachments live at `attachments/<sha256>.<ext>` and deduplicate by content.
Every note save unions existing metadata with attachment references found in the
live Markdown body.

Unused blobs are deleted once per start, after the notes load (`gcAttachments`).
Running before anything has changed keeps it clear of this window's unsaved text,
half-finished attaches and undoable deletes: the first write of the session aborts it.

- Only blobs stored at least a day ago are considered, because a blob is stored
  before the note that shows it, possibly on another device.
- A blob is kept if its path appears anywhere in any file in `notes/`, including an
  old Markdown original that was kept.
- It deletes nothing while a write is waiting to sync, when a listing did not come
  from the server, or when any note cannot be read.

It cannot see other windows or devices. If one of them brings back a picture that
the server's notes no longer mention (an open Undo, or an edit made offline), that
picture may already be gone. A delete that fails briefly stays in the runtime's queue
and is sent later.

Ultra-HDR images are flattened to SDR before storage when needed. Object URLs
are revoked when previews change or unmount.

## 7. Derived index and offline loading

`index.json` contains lightweight card projections and is never authoritative.
Startup may paint its records as placeholders while canonical notes are listed.
A placeholder cannot be edited or deleted until its full note document is loaded.

If listing is unavailable offline, the cache remains visible. On reconnection the
app re-lists canonical notes and replaces placeholders. A confirmed empty list is
the only state that renders “No notes yet.”

## 8. Legacy migration and path compatibility

Startup migrates legacy `notes/<id>.md` records to JSON with a create-only
write, so an existing note always wins. The Markdown file is removed only after
the JSON write is server-confirmed; queued or refused writes leave it intact for
retry, and a refused import is not turned into a recovered-edit copy. The old
format never escaped quotes a person typed, so some headers have two readings
(`title: "a"` is either the title `a` or the title `"a"`). Such a note is imported
with the likelier reading and its Markdown file is kept as the exact source.

The collection remembers actual storage paths and tolerates historical records
whose filename and `meta.id` disagree. Deletion removes the remembered JSON path,
the canonical path, and dormant legacy Markdown variants so deleted notes cannot
resurrect on the next migration.

## 9. Rendering and security

- Markdown card previews are sanitized and cannot load arbitrary remote media.
- Attachment resolution stays inside app-scoped storage.
- KaTeX styling comes from the platform's unversioned local asset
  (`/vendor/katex/`). The platform bundles its own KaTeX into the app, so a pinned
  stylesheet version drifts from it and disappears on a platform update.
- One scanner (`math-scan.js`) decides what is a formula for the card, the editor and
  the suggestions. Prices, code and escaped dollars stay text.
- Cards hold formulas out of Markdown and the sanitizer as single private-use
  characters, then draw them; KaTeX runs without trusted commands.
- The formula at the caret shows its source plus a live drawing: floating above for
  inline, underneath for display. While it doesn't parse, the last good drawing stays,
  dimmed. This also works before the closing `$` exists.
- `/` and LaTeX suggestions share one small menu (`suggest.js`), because CodeMirror's
  autocomplete is not among the modules the platform supports for apps.
- No native dialogs are used; confirmations are in-app and accessible.
- Touch targets meet the 44px floor and text inputs avoid iOS zoom.
- The frame, header, buttons, dialogs, empty and loading states, and toasts come from
  `@mobius/ui`. Notes styles only the wall, cards, folder tree, pickers and writing page.
- There is one editor. On the wall it replaces the card inside the same tile; in
  the folder view, and on "Open as page", it is a page. Neither is a modal.
- Tiles are measured and placed by `top`/`left`, not transforms, because the
  sticky card toolbar ignores transforms. DOM order stays recency order.
- While a card is edited the wall is frozen: saves, pins and search changes cannot
  move it, and other cards only slide down in their own column. On a phone the
  edited card takes the full width at the height where it was tapped.
- Back goes through `window.mobius.nav`, which owns history for the frame, and
  waits for the save like Done does.
- A lock prevents editing and deleting. It is not encryption or a password.
- Signals contain only primitive operational metadata, never note text, search
  terms, or filenames.

## 10. Verification

The test suite covers:

- conditional writes, serialized write order, and card changes applied to the stored note;
- queued offline writes, fatal refusals, exact retries, and save-aware closing;
- external editor repaint and stale local-echo protection;
- legacy migration and delete-without-resurrection;
- attachment reference preservation and conservative cleanup;
- offline placeholder loading and reconnect replacement;
- index, hashing, search, preview sanitizing, checklist, folder, wall, and layout contracts;
- the real platform document primitive when a platform checkout is supplied;
- the complete manifest-declared source graph via the platform validator.

A release is complete only when the source tests and manifest validation pass,
the live app can save/reload online and offline, migration fixtures survive, an
attachment round-trip succeeds, and no unsaved source changes remain.
