// Locks the mechanical P1 + medium CSS fixes so a future edit can't silently
// regress them: --accent-fg on accent/danger fills (no hardcoded white), the 44px
// touch floor on the small icon/alert/modal buttons, the 16px focusable-field font
// (iOS zoom), the editor overlay safe-area inset, and the grid Offline pill.

import { test } from 'node:test'
import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CSS } from '../src/ui/css.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const EXT = readFileSync(resolve(HERE, '..', 'src', 'editor', 'extensions.js'), 'utf8')
const APP = readFileSync(resolve(HERE, '..', 'src', 'app.jsx'), 'utf8')
const TOP_BAR = readFileSync(resolve(HERE, '..', 'src', 'ui', 'TopBar.jsx'), 'utf8')
const CARD = readFileSync(resolve(HERE, '..', 'src', 'ui', 'Card.jsx'), 'utf8')
const EDITOR = readFileSync(resolve(HERE, '..', 'src', 'editor', 'Editor.jsx'), 'utf8')
const LIVE_PREVIEW = readFileSync(resolve(HERE, '..', 'src', 'editor', 'livePreview.js'), 'utf8')
const EDITOR_PANEL = readFileSync(resolve(HERE, '..', 'src', 'ui', 'EditorPanel.jsx'), 'utf8')
const WIDGETS = readFileSync(resolve(HERE, '..', 'src', 'editor', 'widgets.js'), 'utf8')
const FOLDER_PICKER = readFileSync(resolve(HERE, '..', 'src', 'ui', 'FolderPicker.jsx'), 'utf8')
const FOLDER_VIEW = readFileSync(resolve(HERE, '..', 'src', 'ui', 'FolderView.jsx'), 'utf8')
const GRID = readFileSync(resolve(HERE, '..', 'src', 'ui', 'Grid.jsx'), 'utf8')
const COLOR_PICKER = readFileSync(resolve(HERE, '..', 'src', 'ui', 'ColorPicker.jsx'), 'utf8')
const CONFIRM_MODAL = readFileSync(resolve(HERE, '..', 'src', 'ui', 'ConfirmModal.jsx'), 'utf8')

// Match the declarations WITHIN one rule block (up to the next `}`), so an assertion
// about `.nt-new-note-btn` can't be satisfied by an unrelated rule elsewhere.
const inBlock = (selector) => new RegExp(`\\${selector}\\s*\\{[^}]*`)

test('filled buttons pair a theme fill with its own foreground and no hardcoded white', () => {
  assert.match(CSS, new RegExp(inBlock('.nt-new-note-btn').source + 'background:\\s*var\\(--strong-fill[^;]*;\\s*color:\\s*var\\(--strong-fg'), '.nt-new-note-btn uses the strong pair')
  assert.match(CSS, new RegExp(inBlock('.nt-modal-confirm').source + 'background:\\s*var\\(--btn-fill[^;]*;\\s*color:\\s*var\\(--text\\)'), '.nt-modal-confirm pairs the button fill with --text')
  assert.doesNotMatch(CSS, /color:\s*#f/i, 'no `color: #fff/#ffffff` hardcoded fill foreground remains')
})

test('small icon/alert/modal buttons meet the 44px touch floor', () => {
  assert.match(CSS, new RegExp(inBlock('.nt-icon-btn').source + 'width:\\s*44px'), '.nt-icon-btn is a 44px hit target')
  // Text buttons are 36px to the eye; on touch screens a ::after reaches 5px past each edge.
  for (const selector of ['.nt-modal-btn', '.nt-save-err-btn', '.nt-empty-action']) {
    assert.match(CSS, new RegExp(inBlock(selector).source + 'min-height:\\s*var\\(--card-action-height, 36px\\)'), `${selector} is a 36px button`)
    assert.match(CSS, new RegExp(inBlock(selector).source + 'position:\\s*relative'), `${selector} anchors its touch area`)
  }
  assert.match(CSS, /@media \(any-pointer: coarse\) \{\s*\.nt-empty-action::after, \.nt-modal-btn::after, \.nt-save-err-btn::after \{ content: ''; position: absolute; inset: -5px 0; \}/, 'touch screens reach 44px around the 36px text buttons')
  assert.match(CSS, new RegExp(inBlock('.nt-new-note-btn').source + 'height:\\s*44px'), '.nt-new-note-btn is 44px')
  assert.match(CSS, new RegExp(inBlock('.nt-cm-checkbox-hit').source + 'height:\\s*44px'), 'editor checkbox hit target is 44px')
  assert.match(CSS, new RegExp(inBlock('.nt-cm-file-chip').source + 'min-height:\\s*44px'), 'editor file chip is >= 44px')
  assert.match(WIDGETS, /className = 'nt-cm-checkbox-hit'/, 'checkbox widget uses the 44px hit-target class')
  assert.match(WIDGETS, /hit\.setAttribute\('role', 'presentation'\)/, 'checkbox hit-area wrapper stays out of the accessibility tree')
  assert.match(WIDGETS, /className = 'nt-cm-file-chip'/, 'file widget uses the 44px chip class')
})

test('focusable text fields are 16px (no iOS zoom-on-focus)', () => {
  assert.match(CSS, new RegExp(inBlock('.nt-search').source + 'font-size:\\s*16px'), '.nt-search is 16px')
  assert.match(EXT, /'\.cm-scroller':\s*\{[^}]*fontSize:\s*'16px'/, 'CodeMirror .cm-scroller is 16px')
})

test('editor markdown lines wrap on narrow screens', () => {
  assert.match(EXT, /EditorView\.lineWrapping/, 'CodeMirror lineWrapping extension is installed')
  assert.match(CSS, new RegExp(inBlock('.nt-cm-host .cm-scroller').source + 'overflow-x:\\s*hidden'), 'editor scroller does not expose horizontal scroll')
  assert.match(CSS, new RegExp(inBlock('.nt-cm-host .cm-line').source + 'white-space:\\s*pre-wrap'), 'editor lines preserve markdown whitespace while wrapping')
  assert.match(CSS, new RegExp(inBlock('.nt-cm-host .cm-line').source + 'overflow-wrap:\\s*anywhere'), 'long markdown fragments can wrap')
})

test('scrollable Notes surfaces keep scrollbars hidden', () => {
  assert.match(CSS, new RegExp(inBlock('.nt-scroll,\\n.nt-attach-strip').source + 'scrollbar-width:\\s*none'), 'main scroll and attachment strip hide Firefox scrollbars')
  assert.match(CSS, /\.nt-scroll::-webkit-scrollbar,\s*\.nt-attach-strip::-webkit-scrollbar\s*\{[^}]*display:\s*none/, 'main scroll and attachment strip hide WebKit scrollbars')
  assert.match(CSS, new RegExp(inBlock('.nt-page-scroll').source + 'scrollbar-width:\\s*none'), 'note page hides Firefox scrollbar')
  assert.match(CSS, /\.nt-page-scroll::-webkit-scrollbar\s*\{\s*display:\s*none/, 'note page hides WebKit scrollbar')
  assert.match(CSS, new RegExp(inBlock('.nt-cm-host .cm-scroller').source + 'scrollbar-width:\\s*none'), 'CodeMirror scroller hides Firefox scrollbar')
  assert.match(CSS, /\.nt-cm-host \.cm-scroller::-webkit-scrollbar\s*\{\s*display:\s*none/, 'CodeMirror scroller hides WebKit scrollbar')
})

test('a full-screen note insets for safe areas', () => {
  assert.match(CSS, /--nt-safe-top:\s*var\(--mobius-safe-top,\s*env\(safe-area-inset-top,\s*0px\)\)/, 'shell safe-area token falls back to env()')
  assert.match(CSS, new RegExp(inBlock('.nt-page-cover').source + 'var\\(--nt-safe-top\\)'), 'a covering page pads for the notch')
})

test('editing happens inside the card tile, not in an overlay', () => {
  assert.match(GRID, /id === editingId\s*\? <EditorPanel variant="card"/, 'the edited card is swapped for the editor in the same tile')
  assert.match(EDITOR_PANEL, /document\.addEventListener\('click', onClick\)/, 'a click elsewhere finishes editing')
  assert.match(CSS, new RegExp(inBlock('.nt-card-dock').source + 'position:\\s*sticky'), 'the card tools stay on screen while writing a long note')
  assert.doesNotMatch(CSS, /\.nt-tile[^{]*\{[^}]*transform:/, 'tiles are placed without transforms, which sticky positioning ignores')
  assert.doesNotMatch(EDITOR_PANEL, /nt-editor-root/, 'the overlay editor stays removed')
})

test('shell Back is wired through the editor save-aware close handler', () => {
  assert.match(APP, /closeRequestRef: editorCloseRef/, 'App gives EditorPanel the shell close ref')
  assert.match(APP, /const closeEditor = editorCloseRef\.current[\s\S]*closeEditor\(true\)/, 'shell Back invokes the editor close path with shell ownership')
  assert.match(APP, /mobius\??\.nav/, 'Back entries come from the shell, which owns history for the sandboxed frame')
  assert.match(EDITOR_PANEL, /closeRequestRef\.current = closeEditor/, 'EditorPanel registers its flush-before-close handler')
})

test('the grid Offline pill exists (SyncPill shape)', () => {
  assert.match(CSS, /\.nt-sync-pill\s*\{/, '.nt-sync-pill is defined')
})

test('the wall is measured columns that keep reading order in the DOM', () => {
  const masonry = readFileSync(resolve(HERE, '..', 'src', 'ui', 'Masonry.jsx'), 'utf8')
  assert.match(masonry, /ids\.map\(\(id\) => \(\s*<Tile key=\{id\}/, 'tiles render in recency order, whatever column they land in')
  assert.match(masonry, /new ResizeObserver/, 'a growing card repacks its column')
  assert.match(CSS, /\.nt-masonry\.is-live \.nt-tile\.is-settled \{ transition: top/, 'cards glide only after the reader has acted, not while the wall loads')
  assert.doesNotMatch(CSS, /\n\.nt-tile[^{]*\{[^}]*transition/, 'no other rule moves tiles')
})

test('large notebooks defer offscreen card work and non-urgent search rendering', () => {
  assert.match(CARD, /nearCardObserver = new window\.IntersectionObserver/, 'all cards share one near-viewport observer')
  assert.match(CARD, /show\?\.\(entry\.isIntersecting\)/, 'cards release offscreen DOM when they leave the observer margin')
  assert.match(CARD, /if \(!nearViewport\) return undefined[\s\S]*renderPreviewHTML/, 'markdown parsing waits until a card is near the viewport')
  assert.match(CARD, /export default memo\(Card\)/, 'unchanged cards skip unrelated parent renders')
  assert.match(APP, /const handleOpen = useCallback[\s\S]*onOpen=\{handleOpen\}/, 'the memoized grid receives a stable open callback')
  assert.match(APP, /const deferredQuery = useDeferredValue\(query\)[\s\S]*visibleNotes\(notes, deferredQuery\)/, 'grid filtering follows a deferred query')
})

test('card visual previews do not leak headings or controls into the accessibility tree', () => {
  assert.match(CARD, /className="nt-card-main" aria-hidden="true"/, 'card markdown and title visuals are hidden behind the card accessible name')
  assert.match(CARD, /className="nt-card-meta" aria-hidden="true"/, 'visual card metadata is not announced twice')
})

test('new-note actions stay visible without a footer-obscuring floating overlay', () => {
  assert.match(TOP_BAR, /className="nt-new-note-btn"[\s\S]*aria-label="New note"/, 'sticky header exposes New note')
  assert.match(APP, /className="nt-empty-action"[\s\S]*New note/, 'empty state exposes a direct New note action')
  assert.doesNotMatch(APP, /nt-fab/, 'the overlapping floating action button is removed')
  assert.doesNotMatch(CSS, /\.nt-fab\b/, 'floating action button CSS is removed')
})

test('search and deletion recovery expose direct reversible actions', () => {
  assert.match(TOP_BAR, /aria-label="Clear search"[\s\S]*>Clear<\/button>/, 'search field exposes a one-tap clear control')
  assert.match(APP, /filtered && \([\s\S]*Clear search/, 'no-results state exposes the same recovery action')
  assert.match(APP, /const undoDelete = useCallback[\s\S]*collection\.update\(meta\.id[\s\S]*item_restored/, 'Undo restores the exact removed note through the collection writer')
  assert.match(APP, /You can undo for a few seconds/, 'delete confirmation names the reversible recovery window')
  assert.match(CSS, /\.ma-toast\s*\{[\s\S]*\.nt-undo-toast/, 'delete recovery uses the canonical in-app toast shape')
})

test('every note action stays directly visible, without a More menu', () => {
  for (const label of ["'Unpin' : 'Pin'", "'Color'", "'Lock'", 'Move', 'Attach image or file', 'Insert formula', 'Insert heading, list or quote', 'Open as page', "'Delete'"]) {
    assert.ok(EDITOR_PANEL.includes(label), `${label} is in the editor toolbar`)
  }
  for (const label of ["'Unpin' : 'Pin'", 'title="Color"', 'title="Move to folder"', "'Unlock' : 'Lock'", "'Delete'"]) {
    assert.ok(CARD.includes(label), `${label} is on the card`)
  }
  assert.match(EDITOR_PANEL, /<input ref=\{attachmentRef\} type="file" name="note-attachment"/, 'one file input accepts both image and file attachments')
  assert.doesNotMatch(EDITOR_PANEL + CARD, /More note options|NoteOptionsSheet|nt-more-/, 'note actions add no disclosure click')
})

test('the faded-out card line never takes clicks meant for the tools', () => {
  assert.match(CSS, new RegExp(inBlock('.nt-card-meta').source + 'pointer-events:\\s*none'), 'its opacity gives it a stacking order above the tools')
  assert.doesNotMatch(CSS, /content-visibility:\s*auto\s*;/, 'card wrappers do not impose paint containment')
})

test('the loading state is a shaped skeleton, not a bare text screen', () => {
  assert.match(APP, /function LoadingGrid\(\)/, 'LoadingGrid component exists')
  assert.match(CSS, /\.nt-skeleton-grid\s*\{/, 'skeleton grid CSS exists')
  assert.match(CSS, /\.nt-skeleton-card\s*\{/, 'skeleton card CSS exists')
})

test('card titles stay text-only and task previews avoid duplicate bullets', () => {
  assert.doesNotMatch(CARD, /<div className="nt-card-title">\s*\{[^}]*<Icon/, 'card titles do not show checklist/lock icons')
  assert.match(CSS, new RegExp(inBlock('.nt-card-preview').source + 'color:\\s*color-mix\\(in srgb, var\\(--text\\)'), 'card preview text uses sharper text-weighted color')
  assert.match(CSS, /\.note-preview li:has\(> input\[type="checkbox"\]\)\s*\{[^}]*list-style:\s*none/, 'task list preview items hide list markers')
  assert.match(CSS, /\.note-preview li:has\(> input\[type="checkbox"\]\)::marker\s*\{\s*content:\s*""/, 'task list preview markers are suppressed')
  assert.match(LIVE_PREVIEW, /name === 'ListItem'[\s\S]*getChild\('Task'\)\?\.getChild\('TaskMarker'\)[\s\S]*Decoration\.replace\(\{\}\)/, 'editor live preview hides the redundant task list marker')
})

test('static layout has moved out of inline style props', () => {
  const source = [APP, CARD, EDITOR, EDITOR_PANEL].join('\n')
  assert.doesNotMatch(source, /style=\{\{[^}]*\b(?:height|display|position|gridTemplateColumns|aspectRatio|gridColumn)\b/, 'static layout styles stay in css.js')
  assert.match(COLOR_PICKER, /style=\{\{\s*top:\s*pos\.top,\s*left:\s*pos\.left\s*\}\}/, 'measured popover coordinates remain the one intentional inline style')
})

test('popover and dialog advertise implemented ARIA semantics only', () => {
  assert.doesNotMatch(COLOR_PICKER, /role="listbox"|role="option"|aria-selected/, 'color picker avoids listbox semantics without roving keyboard behavior')
  assert.match(COLOR_PICKER, /role="radiogroup"/, 'color picker is a labelled radio group')
  assert.match(COLOR_PICKER, /role="radio"[\s\S]*aria-checked=\{normalizedCurrent === c\.name\}/, 'current color is exposed as checked')
  assert.match(COLOR_PICKER, /e\.key === 'ArrowRight'[\s\S]*buttons\[nextIndex\]\.focus\(\)/, 'color picker implements roving arrow-key focus')
  assert.match(CONFIRM_MODAL, /role="dialog"[\s\S]*aria-modal="true"[\s\S]*aria-describedby/, 'dialog semantics live on the modal panel')
  assert.match(CSS, new RegExp(inBlock('.nt-modal-scrim').source + 'overscroll-behavior:\\s*contain'), 'modal scrim contains overscroll')
})

test('visible text inputs carry stable names and autocomplete policy', () => {
  assert.match(TOP_BAR, /name="notes-search"[\s\S]*autoComplete="off"/, 'search input has a stable name and autocomplete policy')
  assert.match(EDITOR_PANEL, /name="note-title"[\s\S]*autoComplete="off"/, 'title input has a stable name and autocomplete policy')
})

test('locked notes expose a locked editor and protected delete controls', () => {
  assert.match(CARD, /title=\{locked \? 'Unlock before deleting' : 'Delete'\}[\s\S]*disabled=\{locked\}/, 'locked cards disable delete with precise recovery copy')
  assert.match(EDITOR_PANEL, /readOnly=\{locked \|\| closing\}/, 'locked or closing editor title is read-only')
  assert.match(EDITOR_PANEL, /<Editor[\s\S]*readOnly=\{locked \|\| closing\}/, 'locked or closing editor body is read-only')
  assert.match(EDITOR, /EditorView\.editable\.of\(!readOnly\)/, 'CodeMirror editable facet follows lock state')
})

test('primary writing and untitled-card controls have descriptive accessible names', () => {
  assert.match(EXT, /EditorView\.contentAttributes\.of\(\{ 'aria-label': 'Note body' \}\)/, 'CodeMirror exposes the note body name')
  assert.match(CARD, /noteOpenLabel\(meta, body, cardDate\)/, 'untitled card names derive from distinguishing note content')
  assert.match(EDITOR_PANEL, /alt=\{`Attached image \$\{index \+ 1\}`\}/, 'stranded attachment thumbnails remain present nonvisually')
})

test('math scanning is cached per document revision and theme ownership stays token-driven', () => {
  assert.match(LIVE_PREVIEW, /export const mathSpansField = StateField\.define/, 'one state field owns parsed math ranges')
  assert.equal((LIVE_PREVIEW.match(/findMathSpans\(/g) || []).length, 2, 'math is scanned only in the cache create/update path')
  assert.match(EXT, /mathSpansField,[\s\S]*livePreview\(\{ resolveAttachment \}\),[\s\S]*mathPreview/, 'shared math cache loads before both decoration consumers')
  assert.doesNotMatch(EXT, /\}, \{ dark: true \}\)/, 'CodeMirror is not permanently declared dark')
})

test('reduced motion preserves static state feedback instead of globally killing motion', () => {
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.nt-spinner[\s\S]*animation:\s*none/, 'spinner has a deliberate static reduced-motion state')
  assert.doesNotMatch(CSS, /prefers-reduced-motion: reduce\)[\s\S]*\*, \*::before, \*::after/, 'reduced motion is not a global 0.01ms kill')
})

test('folder controls are named and keyboard reachable', () => {
  assert.match(FOLDER_PICKER, /role="combobox"[\s\S]*aria-activedescendant/, 'the move picker announces the highlighted folder while typing')
  assert.match(FOLDER_PICKER, /e\.key === 'ArrowDown'/, 'arrow keys walk the folders')
  assert.match(FOLDER_VIEW, /aria-expanded=\{open\}/, 'folders announce whether they are open')
  assert.match(TOP_BAR, /aria-label=\{v\.label\}/, 'the view switch keeps its names when a phone hides the text')
  assert.match(CSS, new RegExp(inBlock('.nt-folder-query').source + '16px'), 'the picker field is 16px (no iOS zoom-on-focus)')
})
