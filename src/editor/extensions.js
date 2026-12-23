// CodeMirror 6 extension stack for the Notes editor: markdown language, a
// theme-driven syntax highlight (headings grow, bold/italic styled), the live
// preview decorations (livePreview.js), formatting shortcuts, history, and
// line wrapping. Only the pieces we use are pulled from the vendored bundle.
import {
  EditorSelection,
  EditorState, Prec,
} from '@codemirror/state'
import {
  history, historyKeymap, defaultKeymap, indentWithTab,
} from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import {
  syntaxHighlighting, HighlightStyle, indentOnInput,
} from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { EditorView, keymap, placeholder, tooltips } from '@codemirror/view'
import { livePreview, mathPreview, mathSpansField } from './livePreview.js'
import { suggest } from './suggest.js'
import { links } from './links.js'

// Sizes are variables so a narrow card can use calmer headings than a full page.
const heading = (size, weight) => ({ fontSize: size, fontWeight: weight, lineHeight: '1.3' })

const highlightStyle = HighlightStyle.define([
  { tag: tags.heading1, ...heading('var(--nt-h1, 1.6em)', '700') },
  { tag: tags.heading2, ...heading('var(--nt-h2, 1.36em)', '700') },
  { tag: tags.heading3, ...heading('var(--nt-h3, 1.18em)', '650') },
  { tag: [tags.heading4, tags.heading5, tags.heading6], ...heading('1.06em', '650') },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.link, color: 'inherit', textDecoration: 'underline', textUnderlineOffset: '2px' },
  { tag: tags.url, color: 'var(--muted)' },
  { tag: [tags.monospace], fontFamily: 'var(--mono)', fontSize: '0.92em' },
  { tag: tags.quote, color: 'inherit' },
  { tag: tags.list, color: 'var(--text)' },
  { tag: tags.processingInstruction, color: 'var(--muted)', opacity: 0.6 },
  { tag: tags.contentSeparator, color: 'var(--border)' },
])

const theme = EditorView.theme({
  '&': { backgroundColor: 'transparent', color: 'var(--text)' },
  // overscrollBehavior:contain — without it, adding a tall image makes this
  // scroller overscroll-bouncy and Android's overscroll-stretch reveals the
  // (transparent) iframe <html> behind the transparent editor as a warm
  // color-scheme tint over the cards. Matches the .nt-scroll containment.
  // 16px (not 15px): a focusable text surface below 16px triggers iOS Safari
  // zoom-on-focus, which then leaves the whole app frame zoomed. Matches .nt-search.
  '.cm-scroller': { overflow: 'auto', overscrollBehavior: 'contain', fontFamily: 'var(--font)', lineHeight: '1.66', fontSize: '16px' },
  // Spacing and size belong to the surface the editor sits in (css.js).
  '.cm-content': { boxSizing: 'border-box', padding: '0', caretColor: 'var(--accent)', width: '100%' },
  '&.cm-focused': { outline: 'none' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '.cm-selectionBackground': { backgroundColor: 'color-mix(in srgb, var(--accent) 22%, transparent)' },
  '&.cm-focused .cm-selectionBackground': { backgroundColor: 'color-mix(in srgb, var(--accent) 30%, transparent)' },
  '.cm-line': { padding: '0', overflowWrap: 'anywhere', wordBreak: 'break-word' },
})

// Wrap the selection in `mark`…`markEnd` (bold, italic, code, strike). With no
// selection, inserts the pair and parks the cursor between the markers.
function wrap(mark, markEnd = mark) {
  return (view) => {
    const tr = view.state.changeByRange((range) => {
      const text = view.state.sliceDoc(range.from, range.to)
      return {
        changes: { from: range.from, to: range.to, insert: mark + text + markEnd },
        range: EditorSelection.range(range.from + mark.length, range.to + mark.length),
      }
    })
    view.dispatch(view.state.update(tr, { userEvent: 'input.format', scrollIntoView: true }))
    return true
  }
}

// Enter on an empty quote line leaves the quote, as it does for an empty list item.
function leaveQuote(view) {
  const { main } = view.state.selection
  const line = view.state.doc.lineAt(main.head)
  if (!main.empty || view.state.readOnly || !/^\s*>\s*$/.test(line.text)) return false
  // Markdown needs the blank line: text right under a quote still belongs to it.
  view.dispatch({ changes: { from: line.from, to: line.to, insert: '\n' }, selection: { anchor: line.from + 1 }, userEvent: 'input', scrollIntoView: true })
  return true
}

// Menus and previews stay inside the scrolling area, so the header never covers them.
function tooltipSpace(view) {
  const area = view.dom.closest('.nt-scroll, .nt-page-scroll')?.getBoundingClientRect()
  return { top: (area?.top ?? 0) + 4, bottom: window.innerHeight - 4, left: 8, right: window.innerWidth - 8 }
}

const mdKeymap = [
  { key: 'Mod-b', run: wrap('**') },
  { key: 'Mod-i', run: wrap('*') },
  { key: 'Mod-e', run: wrap('`') },
  { key: 'Mod-Shift-x', run: wrap('~~') },
]

export function buildExtensions({ onDocChange, resolveAttachment, editableCompartment, readOnlyCompartment, readOnly = false }) {
  return [
    editableCompartment.of(EditorView.editable.of(!readOnly)),
    readOnlyCompartment.of(EditorState.readOnly.of(!!readOnly)),
    history(),
    markdown({ base: markdownLanguage }),
    syntaxHighlighting(highlightStyle),
    indentOnInput(),
    EditorView.lineWrapping,
    mathSpansField,
    livePreview({ resolveAttachment }),
    mathPreview,
    tooltips({ tooltipSpace }),
    suggest,
    Prec.highest(keymap.of([{ key: 'Enter', run: leaveQuote }])),
    links,
    placeholder('Write, or type / for headings, lists and formulas'),
    keymap.of([...mdKeymap, indentWithTab, ...historyKeymap, ...defaultKeymap]),
    theme,
    // The page or wall scrolls, not the editor: keep the caret clear of the
    // toolbar that sticks to the bottom of an edited card.
    EditorView.scrollMargins.of(() => ({ top: 24, bottom: 96 })),
    EditorView.contentAttributes.of({ 'aria-label': 'Note body' }),
    EditorView.updateListener.of((u) => { if (u.docChanged) onDocChange(u.state.doc.toString()) }),
  ]
}
