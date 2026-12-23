// Obsidian-style "Live Preview": render markdown in place as you type. A
// ViewPlugin walks the syntax tree (plus a regex pass for math, which the base
// markdown grammar doesn't parse) and builds decorations that:
//   - hide emphasis/heading/strikethrough MARKERS on lines the cursor isn't on
//     (so text just looks bold/italic/big), revealing the raw source when you
//     move into the line to edit it;
//   - show list dashes as bullets;
//   - replace task `[ ]`/`[x]` with a real checkbox and hide the redundant
//     task-list `- ` marker, images with inline image widgets, file refs with a chip, and
//     formulas with KaTeX. The formula being edited shows its source with a live
//     drawing beside it;
//   - draw quotes, code, dividers and links as they will read.
//
// The whole build is wrapped in try/catch returning Decoration.none, so a
// decoration bug degrades to a plain (still excellent) CodeMirror markdown
// editor rather than crashing the view.
import { syntaxTree } from '@codemirror/language'
import { ViewPlugin, Decoration, EditorView, showTooltip } from '@codemirror/view'
import { StateEffect, StateField } from '@codemirror/state'
import { BulletWidget, CheckboxWidget, DividerWidget, ImageWidget, FileChipWidget, MathWidget, paintMath } from './widgets.js'
import { findMathSpans, unfinishedMath } from '../lib/math-scan.js'

const HIDE_MARKS = new Set(['HeaderMark', 'EmphasisMark', 'StrikethroughMark'])

// Parse math once per document revision. Both decoration providers below need
// the same ranges, and cursor movement should rebuild only the selection-aware
// decorations—not rescan the full note twice.
export const mathSpansField = StateField.define({
  create(state) {
    return findMathSpans(state.doc.toString())
  },
  update(value, tr) {
    if (!tr.docChanged) return value
    return findMathSpans(tr.state.doc.toString())
  },
})

// Whether the owner is writing here right now. Raw markers and formula sources only
// show while they are; an unfocused or locked note reads as finished text.
const setFocused = StateEffect.define()
const focusedField = StateField.define({
  create: () => false,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setFocused)) return e.value
    return value
  },
})
export const isWriting = (state) => !!state.field(focusedField, false) && !state.readOnly

// The formula the selection is in or touching, or null.
export function activeMath(state) {
  if (!isWriting(state)) return null
  const { from, to } = state.selection.main
  const finished = state.field(mathSpansField).find((s) => to >= s.from && from <= s.to)
  if (finished || from !== to) return finished || null
  const line = state.doc.lineAt(to)
  const typing = unfinishedMath(line.text, to - line.from)
  if (!typing || inCode(state, to)) return null
  return { ...typing, from: line.from + typing.from, to: line.from + typing.to }
}

function inCode(state, pos) {
  for (let node = syntaxTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (/Code/.test(node.name)) return true
  }
  return false
}

// The drawing that floats above an inline formula while its source is edited. One
// stable `create` lets CodeMirror keep the element and only redraw what's in it.
const inlinePreview = {
  above: true,
  // The scroll margins below are for the caret; the first and last lines still get one.
  clip: false,
  create(view) {
    const dom = document.createElement('div')
    dom.className = 'nt-math-tip nt-math'
    const draw = () => paintMath(dom, activeMath(view.state)?.src || '', false, true)
    draw()
    return { dom, update: (u) => { if (u.docChanged || u.selectionSet) draw() }, offset: { x: 0, y: 6 } }
  },
}

// Math decorations live in a StateField, not the ViewPlugin below. A display
// `$$…$$` block spans line breaks, and CodeMirror forbids plugin-provided
// decorations from replacing a line break ("Decorations that replace line
// breaks may not be specified via plugins") — so a multi-line block would throw
// and the whole live-preview would degrade to plain text. StateField-provided
// decorations are allowed to cross line breaks, which is what makes multi-line
// `$$` render at all.
function buildMath(state) {
  const active = activeMath(state)
  const ranges = []
  for (const sp of state.field(mathSpansField)) {
    if (sp !== active) {
      ranges.push(Decoration.replace({ widget: new MathWidget(sp.src, sp.block) }).range(sp.from, sp.to))
    } else if (sp.block) {
      const end = state.doc.lineAt(sp.to).to
      ranges.push(Decoration.widget({ widget: new MathWidget(sp.src, true, true), block: true, side: 1 }).range(end))
    }
  }
  const tooltip = active && !active.block ? { ...inlinePreview, pos: active.from } : null
  return { decorations: Decoration.set(ranges, true), tooltip }
}
const NO_MATH = { decorations: Decoration.none, tooltip: null }

const mathPreviewField = StateField.define({
  create(state) {
    try { return buildMath(state) } catch { return NO_MATH }
  },
  update(value, tr) {
    if (!tr.docChanged && !tr.selection && !tr.effects.length) return value
    try { return buildMath(tr.state) } catch { return NO_MATH }
  },
  provide: (f) => [
    EditorView.decorations.from(f, (v) => v.decorations),
    showTooltip.from(f, (v) => v.tooltip),
  ],
})

export const mathPreview = [
  focusedField,
  EditorView.focusChangeEffect.of((_state, focusing) => setFocused.of(focusing)),
  mathPreviewField,
  // Pressing a drawn formula opens it with the caret at its end, as on a card.
  EditorView.domEventHandlers({
    mousedown(event, view) {
      const drawn = event.button === 0 && !event.shiftKey && !view.state.readOnly
        && event.target.closest?.('.nt-math:not(.is-live, .nt-math-tip)')
      if (!drawn) return false
      const at = view.posAtDOM(drawn)
      const span = view.state.field(mathSpansField).find((s) => at >= s.from && at <= s.to)
      if (!span) return false
      event.preventDefault()
      view.focus()
      view.dispatch({ selection: { anchor: span.from + view.state.sliceDoc(span.from, span.to - span.open).trimEnd().length } })
      return true
    },
  }),
]

// Only addresses a browser may safely open from a note.
export const safeLink = (url) => (/^(https?:|mailto:)/i.test(url || '') ? url : null)

export function livePreview({ resolveAttachment } = {}) {
  return ViewPlugin.fromClass(
    class {
      constructor(view) { this.decorations = this.build(view) }
      update(u) {
        if (u.docChanged || u.viewportChanged || u.selectionSet
          || isWriting(u.state) !== isWriting(u.startState) || syntaxTree(u.state) !== syntaxTree(u.startState)) this.decorations = this.build(u.view)
      }
      build(view) {
        try {
          const { state } = view
          const sel = state.selection.main
          const aFrom = state.doc.lineAt(sel.from).from
          const aTo = state.doc.lineAt(sel.to).to
          const writing = isWriting(state)
          const onActive = (from, to) => writing && to >= aFrom && from <= aTo
          // Math is decorated by the mathPreview StateField. Skip any tree-mark
          // decoration that falls inside a math span (e.g. `*` inside `$a*b$`)
          // so the two providers never emit overlapping replace decorations,
          // which CodeMirror rejects.
          const mathSpans = state.field(mathSpansField)
          const inMath = (from, to) => mathSpans.some((s) => from < s.to && to > s.from && !(from <= s.from && to >= s.to))
          const out = []
          const tree = syntaxTree(state)
          for (const { from, to } of view.visibleRanges) {
            tree.iterate({
              from, to,
              enter: (node) => {
                if (inMath(node.from, node.to)) return
                const name = node.name
                if (name === 'ListItem') {
                  const taskMarker = node.node.getChild('Task')?.getChild('TaskMarker')
                  if (taskMarker) {
                    out.push({
                      from: node.from,
                      to: taskMarker.from,
                      deco: Decoration.replace({}),
                    })
                  }
                } else if (name === 'TaskMarker') {
                  // Show the raw `[ ]` only while the caret is in it, so typing it
                  // isn't corrupted by an atomic replace-widget. Writing the
                  // item's text keeps the checkbox.
                  const text = state.sliceDoc(node.from, node.to)
                  const checked = /x/i.test(text)
                  if (checked) {
                    const line = state.doc.lineAt(node.from).from
                    out.push({ from: line, to: line, deco: Decoration.line({ class: 'nt-cm-done' }) })
                  }
                  if (!(writing && sel.to >= node.from && sel.from <= node.to)) {
                    // The space after the box is part of it, so a done item's line
                    // starts at its text.
                    const spaced = state.sliceDoc(node.to, node.to + 1) === ' '
                    out.push({ from: node.from, to: node.to + (spaced ? 1 : 0), deco: Decoration.replace({ widget: new CheckboxWidget(checked, node.from) }) })
                  }
                } else if (name === 'Image') {
                  if (!onActive(node.from, node.to)) {
                    // Use the URL child node directly so alt text with `]` characters
                    // (e.g. filenames like "photo[1].jpg") doesn't break the match.
                    // The regex /!\[([^\]]*)\]\(/ fails for those because [^\]]* stops
                    // at the first ] in the alt, leaving the rest unmatched.
                    const urlChild = node.node.getChild('URL')
                    if (urlChild) {
                      const src = state.sliceDoc(urlChild.from, urlChild.to)
                      // Alt text occupies node.from+2 ("![" prefix) .. urlChild.from-2 ("](" before URL)
                      const alt = state.sliceDoc(node.from + 2, urlChild.from - 2)
                      out.push({ from: node.from, to: node.to, deco: Decoration.replace({ widget: new ImageWidget(src, alt, resolveAttachment) }) })
                    }
                  }
                } else if (name === 'Link') {
                  if (!onActive(node.from, node.to)) {
                    const md = state.sliceDoc(node.from, node.to)
                    const mm = /^\[([^\]]*)\]\(([^)\s]+)/.exec(md)
                    if (mm && mm[2].startsWith('attachments/')) {
                      out.push({ from: node.from, to: node.to, deco: Decoration.replace({ widget: new FileChipWidget(mm[1] || 'file', mm[2], resolveAttachment) }) })
                    } else if (mm && mm[1]) {
                      // Show the words, not the address.
                      out.push({ from: node.from, to: node.from + 1, deco: Decoration.replace({}) })
                      out.push({ from: node.from + 1 + mm[1].length, to: node.to, deco: Decoration.replace({}) })
                    }
                  }
                } else if (name === 'Blockquote' || name === 'FencedCode') {
                  const cls = name === 'Blockquote' ? 'nt-cm-quote' : 'nt-cm-code'
                  const last = state.doc.lineAt(node.to).number
                  const first = state.doc.lineAt(node.from).number
                  // Away from the caret a code block is just its code, without the ``` lines.
                  const fences = name === 'FencedCode' && !onActive(node.from, node.to)
                    ? node.node.getChildren('CodeMark').map((mark) => state.doc.lineAt(mark.from).number) : []
                  for (let n = first; n <= last; n += 1) {
                    const line = state.doc.line(n)
                    const edge = `${n === first ? ' is-first' : ''}${n === last ? ' is-last' : ''}`
                    const fence = fences.includes(n)
                    out.push({ from: line.from, to: line.from, deco: Decoration.line({ class: cls + edge + (fence ? ' is-fence' : '') }) })
                    if (fence && line.length) out.push({ from: line.from, to: line.to, deco: Decoration.replace({}) })
                  }
                } else if (name === 'QuoteMark') {
                  if (onActive(node.from, node.to)) return
                  const spaced = state.sliceDoc(node.to, node.to + 1) === ' '
                  out.push({ from: node.from, to: node.to + (spaced ? 1 : 0), deco: Decoration.replace({}) })
                } else if (name === 'InlineCode') {
                  out.push({ from: node.from, to: node.to, deco: Decoration.mark({ class: 'nt-cm-inline-code' }), styling: true })
                } else if (name === 'CodeMark' && node.node.parent?.name === 'InlineCode') {
                  if (!onActive(node.from, node.to)) out.push({ from: node.from, to: node.to, deco: Decoration.replace({}) })
                } else if (name === 'HorizontalRule') {
                  if (!onActive(node.from, node.to)) out.push({ from: node.from, to: node.to, deco: Decoration.replace({ widget: new DividerWidget() }) })
                } else if (HIDE_MARKS.has(name)) {
                  if (onActive(node.from, node.to)) return
                  // The space after `##` belongs to the marker; leaving it
                  // would indent the rendered heading.
                  const spaced = name === 'HeaderMark' && state.sliceDoc(node.to, node.to + 1) === ' '
                  out.push({ from: node.from, to: node.to + (spaced ? 1 : 0), deco: Decoration.replace({}) })
                } else if (name === 'ListMark') {
                  // Task items already hide their marker; numbers stay as typed.
                  const item = node.node.parent
                  const bullet = /^[-*+]$/.test(state.sliceDoc(node.from, node.to))
                  if (bullet && !item?.getChild('Task') && !onActive(node.from, node.to)) {
                    out.push({ from: node.from, to: node.to, deco: Decoration.replace({ widget: new BulletWidget() }) })
                  }
                }
              },
            })
          }
          // Math decorations come from the mathPreview StateField (block math
          // may cross line breaks, which plugins are forbidden to do).
          out.sort((a, b) => a.from - b.from || a.to - b.to)
          // Drop overlaps (a later decoration starting before the previous ends)
          // — CM requires non-overlapping replace decorations. Styling may overlap.
          const ranges = []
          let lastTo = -1
          for (const w of out) {
            if (w.styling) { ranges.push(w.deco.range(w.from, w.to)); continue }
            if (w.from < lastTo) continue
            ranges.push(w.deco.range(w.from, w.to))
            lastTo = w.to
          }
          return Decoration.set(ranges, true)
        } catch (e) {
          return Decoration.none
        }
      }
    },
    { decorations: (v) => v.decorations },
  )
}
