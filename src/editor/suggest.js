// The suggestion menu: `/` starts a block (heading, list, formula…), and `\` inside
// a formula completes LaTeX commands with a drawing of each. One small list, driven
// by keyboard or tap; choosing never takes focus from the text, so a phone keyboard
// stays up.
import { StateEffect, StateField, Prec, EditorSelection } from '@codemirror/state'
import { keymap, showTooltip } from '@codemirror/view'
import { matchCommands } from '../lib/latex-commands.js'
import { matchBlocks, blockChange } from '../lib/blocks.js'
import { renderMath } from '../lib/math-render.js'
import { activeMath, isWriting, mathSpansField } from './livePreview.js'

export { undo } from '@codemirror/commands'

const move = StateEffect.define()
const dismiss = StateEffect.define()
const openBlocks = StateEffect.define()

function inFormula(state, pos) {
  const span = activeMath(state)
  return !!span && pos > span.from && (span.unfinished || pos < span.to)
}

function findQuery(state) {
  const sel = state.selection.main
  if (!sel.empty || !isWriting(state)) return null
  const pos = sel.head
  const line = state.doc.lineAt(pos)
  const before = state.sliceDoc(line.from, pos)
  const command = /\\([a-zA-Z]+)$/.exec(before)
  if (command && inFormula(state, pos)) {
    // Short above a display formula, so the list fits there and the drawing stays in view.
    const items = matchCommands(command[1], activeMath(state).block ? 5 : 8)
    return items.length ? { kind: 'math', from: pos - command[0].length, to: pos, items } : null
  }
  const slash = /(?:^|\s)\/([a-zA-Z ]{0,16})$/.exec(before)
  if (slash && !inFormula(state, pos)) {
    const items = matchBlocks(slash[1])
    return items.length ? { kind: 'block', from: pos - slash[1].length - 1, to: pos, items } : null
  }
  return null
}

// Below the caret, except in a display formula, whose drawing is there.
function menuTooltip(menu, state) {
  return { pos: menu.from, above: menu.kind === 'math' && !!activeMath(state)?.block, clip: false, create: createMenu }
}

const menuField = StateField.define({
  create: () => ({ menu: null, closedAt: null, tooltip: null }),
  update(value, tr) {
    let { menu, closedAt } = value
    for (const e of tr.effects) {
      if (e.is(dismiss)) return { menu: null, closedAt: menu?.from ?? null, tooltip: null }
      if (e.is(move) && menu) {
        const active = (menu.active + e.value + menu.items.length) % menu.items.length
        return { ...value, menu: { ...menu, active } }
      }
      if (e.is(openBlocks)) {
        const at = tr.state.selection.main.head
        const opened = { kind: 'block', from: at, to: at, items: matchBlocks(''), active: 0, pinned: true }
        return { menu: opened, closedAt: null, tooltip: menuTooltip(opened, tr.state) }
      }
    }
    if (!tr.docChanged && !tr.selection) {
      return menu && !isWriting(tr.state) ? { menu: null, closedAt: null, tooltip: null } : value
    }
    const found = findQuery(tr.state)
    // Typing opens the menu; merely moving the caret past old text does not.
    const typed = tr.isUserEvent('input') || tr.isUserEvent('delete')
    if (!found || (!menu && !typed)) return { menu: null, closedAt: found ? closedAt : null, tooltip: null }
    if (closedAt === found.from) return { menu: null, closedAt, tooltip: null }
    const same = menu && menu.from === found.from && menu.kind === found.kind
    menu = { ...found, active: 0 }
    return { menu, closedAt: null, tooltip: same ? { ...value.tooltip } : menuTooltip(menu, tr.state) }
  },
  provide: (f) => showTooltip.from(f, (v) => v.tooltip),
})

function choose(view, menu, index) {
  const item = menu.items[index]
  if (!item) return false
  if (menu.kind === 'math') {
    const at = item.insert.indexOf('|')
    const text = item.insert.replace('|', '')
    view.dispatch({
      changes: { from: menu.from, to: menu.to, insert: text },
      selection: { anchor: menu.from + at },
      effects: dismiss.of(null), userEvent: 'input.complete', scrollIntoView: true,
    })
    return true
  }
  const change = blockChange(view.state.doc.toString(), menu.from, menu.to, item)
  view.dispatch({
    changes: change.changes,
    selection: EditorSelection.range(change.anchor, change.head ?? change.anchor),
    effects: dismiss.of(null), userEvent: 'input.complete', scrollIntoView: true,
  })
  view.focus()
  return true
}

function createMenu(view) {
  const dom = document.createElement('div')
  dom.className = 'nt-suggest'
  dom.setAttribute('role', 'listbox')
  let drawn = null
  const draw = () => {
    const { menu } = view.state.field(menuField)
    if (!menu) return
    if (drawn !== menu.items) {
      drawn = menu.items
      dom.setAttribute('aria-label', menu.kind === 'math' ? 'Formula commands' : 'Insert')
      dom.replaceChildren(...menu.items.map((item, i) => {
        const row = document.createElement('div')
        row.className = 'nt-suggest-row'
        row.setAttribute('role', 'option')
        const mark = document.createElement('span')
        mark.className = 'nt-suggest-mark'
        if (item.show) mark.innerHTML = renderMath(item.show).html
        else mark.textContent = item.mark
        const name = document.createElement('span')
        name.className = 'nt-suggest-name'
        name.textContent = item.label || `\\${item.name}`
        row.append(mark, name)
        if (item.hint) {
          const hint = document.createElement('span')
          hint.className = 'nt-suggest-hint'
          hint.textContent = item.hint
          row.append(hint)
        }
        row.addEventListener('mousedown', (e) => e.preventDefault())
        row.addEventListener('click', (e) => {
          e.stopPropagation()
          const now = view.state.field(menuField).menu
          if (now) choose(view, now, i)
        })
        return row
      }))
    }
    ;[...dom.children].forEach((row, i) => {
      const on = i === menu.active
      row.classList.toggle('is-active', on)
      row.setAttribute('aria-selected', String(on))
      if (on && dom.isConnected) {
        if (row.offsetTop < dom.scrollTop) dom.scrollTop = row.offsetTop - 6
        else if (row.offsetTop + row.offsetHeight > dom.scrollTop + dom.clientHeight) dom.scrollTop = row.offsetTop + row.offsetHeight - dom.clientHeight + 6
      }
    })
  }
  draw()
  return { dom, update: draw, offset: { x: 0, y: 6 } }
}

const withMenu = (fn) => (view) => {
  const { menu } = view.state.field(menuField)
  return menu ? fn(view, menu) : false
}
const step = (by) => withMenu((view) => { view.dispatch({ effects: move.of(by) }); return true })
const accept = withMenu((view, menu) => choose(view, menu, menu.active))

// Tab walks a formula's empty places, then steps out past its end, closing it if
// it isn't yet.
function nextStop(view) {
  const span = activeMath(view.state)
  const pos = view.state.selection.main.head
  const end = span ? span.to - (span.unfinished ? 0 : span.open) : 0
  if (!span || pos < span.from + span.open || pos > end) return false
  const rest = view.state.sliceDoc(pos, end)
  const hole = rest.indexOf('{}')
  const close = rest.indexOf('}')
  if (hole < 0 && close < 0 && span.unfinished) {
    const mark = '$'.repeat(span.open)
    view.dispatch({ changes: { from: end, insert: mark }, selection: { anchor: end + mark.length }, userEvent: 'input', scrollIntoView: true })
    return true
  }
  const at = hole >= 0 ? pos + hole + 1 : close >= 0 ? pos + close + 1 : span.to
  view.dispatch({ selection: { anchor: at }, scrollIntoView: true })
  return true
}

// Enter after a lone `$$` opens a display formula with its end already in place.
function openDisplay(view) {
  const { state } = view
  const sel = state.selection.main
  const line = state.doc.lineAt(sel.head)
  if (!sel.empty || sel.head !== line.to || line.text.trim() !== '$$') return false
  if (state.field(mathSpansField).some((s) => s.to === line.to || (s.from >= line.from && s.from < line.to))) return false
  view.dispatch({ changes: { from: line.to, insert: '\n\n$$' }, selection: { anchor: line.to + 1 }, userEvent: 'input', scrollIntoView: true })
  return true
}

// Opens the block menu from a toolbar button, at the caret.
export function openInsertMenu(view) {
  view.focus()
  view.dispatch({ effects: openBlocks.of(null) })
}

// Puts a formula at the caret: the selected text becomes one, otherwise a sample
// letter is selected so typing replaces it.
export function insertFormula(view) {
  const { from, to } = view.state.selection.main
  const picked = view.state.sliceDoc(from, to).replace(/\n/g, ' ').trim() || 'x'
  view.dispatch({
    changes: { from, to, insert: `$${picked}$` },
    selection: EditorSelection.range(from + 1, from + 1 + picked.length),
    userEvent: 'input', scrollIntoView: true,
  })
  view.focus()
}

export const suggest = [
  menuField,
  Prec.highest(keymap.of([
    { key: 'ArrowDown', run: step(1) },
    { key: 'ArrowUp', run: step(-1) },
    { key: 'Enter', run: (v) => accept(v) || openDisplay(v) },
    { key: 'Tab', run: (v) => accept(v) || nextStop(v) },
    { key: 'Escape', stopPropagation: true, run: withMenu((view) => { view.dispatch({ effects: dismiss.of(null) }); return true }) },
  ])),
]
