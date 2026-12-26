# Notes

A clean notes app for [Möbius](https://github.com/mobius-os). Markdown renders
live as you type, with checklists, images and file attachments, LaTeX math,
pinning, per-note color, locking, folders, and instant search.

Two views share the same notes. **Notes** is a wall of cards in columns, newest
first, edited in place. **Folders** is a tree beside a full note page. Notes work offline and
save through the platform's storage system.

**Save to Notes** in the "…" menu under a chat reply keeps that reply as a note,
without leaving the chat.

While writing, `$…$` and `$$…$$` draw live, `\` inside a formula suggests commands
(Tab moves through the blanks), and `/` inserts headings, lists, quotes, code and
formulas. On a keyboard, `N` starts a note and `/` searches.

## Development

Möbius compiles the source tree directly. `index.jsx` is only the stable entry;
the maintainable implementation lives under `src/`:

```sh
npm install
npm test             # unit and render-harness regressions
npm run verify:mobius
```

There is no generated application bundle in the repository. Edit
`src/app.jsx` or `src/{lib,ui,editor}/*`; Möbius resolves those declared source
files when the app is applied or installed.

### Source map

- `src/lib/` — note model and hashing, storage paths, the serialized collection
  for closed notes, content-addressed attachments and their cleanup, derived
  index cache, legacy Markdown migration, preview sanitizing, search, math
  parsing, the folder model, and column packing.
- `src/ui/` — wall, cards, folder tree, move picker, editor panel, colors, confirmation modal, icons, and
  the app's single stylesheet.
- `src/editor/` — CodeMirror extensions, live-preview decorations, widgets, the
  suggestion menu, links, and the React wrapper.

## Data layout

Runtime data lives under `/data/apps/<numeric-app-id>/`:

```text
notes/<noteId>.json          canonical { meta, body } document
folders/<folderId>.json      { id, name, parent, created, usedAt }
layout.json                  last view and which folders are open
attachments/<sha256>.<ext>   content-addressed image/file blobs
index.json                   derived grid cache; never authoritative
notes-meta.json              self-describing data contract
signals.jsonl                text-free app activity signals
```

The `body` field is plain Markdown. A startup migration safely converts legacy
`notes/<id>.md` files and removes each legacy file only after its JSON replacement
is server-confirmed and the old header can only be read one way.

## Persistence and offline behavior

The open note uses the platform's conditional `useDocument(..., { mode: 'cas' })`
primitive. Closed-note updates use the same versioned-write contract through a
small per-path serialized collection. Notes deliberately adds no CRDT, merge
engine, or agent resolver.

A write resolves only when it is either server-synced or durably queued in the
platform's offline outbox. Fatal refusals remain visible as **Save failed**, keep
the editor open, and are retried rather than reported as saved. Queued writes
are available immediately through the runtime's read-your-writes overlay and
drain after reconnection.

When two devices edit the same note offline, the first accepted version remains
canonical and the refused full document is saved as a separate “recovered
offline edit” note. This makes the conflict visible and lossless without
pretending Markdown can always be merged safely. A small local-echo guard still
prevents an older optimistic response from moving the cursor backward.

A cold offline load paints `index.json` placeholders. Because enumeration may be
unavailable offline, the app keeps those placeholders until reconnection instead
of replacing them with a misleading empty state.

## Attachments

Attachments are immutable and content-addressed. Every save carries both the
existing attachment records and references found in the live editor body.
An attachment that no note mentions any more is deleted the next time Notes
opens, if it was added at least a day ago. That cleanup runs before you change
anything and stops at the first change, and it deletes nothing unless every note
could be read from the server.

## Signals

Notes emits text-free activity signals for Reflection: `app_ready`, item
created/updated/opened/deleted, `attachment_added`, `search_no_results`, and
`error`. Note text, search terms, and attachment filenames are never included.

See `DESIGN.md` for the current architecture and invariants.

## License

MIT
