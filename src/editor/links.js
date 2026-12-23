// Opening links from the text. With the caret in a link, its address floats above it
// as something to tap; Ctrl/Cmd-click opens directly, and in a locked note, where a
// click can't mean "edit", a plain click does too.
import { syntaxTree } from '@codemirror/language'
import { StateField } from '@codemirror/state'
import { EditorView, showTooltip } from '@codemirror/view'
import { isWriting, safeLink } from './livePreview.js'

function linkAt(state, pos) {
  for (const side of [-1, 1]) {
    for (let node = syntaxTree(state).resolveInner(pos, side); node; node = node.parent) {
      const url = node.name === 'URL' && node.parent?.name !== 'Link' && node.parent?.name !== 'Image'
        ? node : node.name === 'Link' ? node.getChild('URL') : null
      if (!url) continue
      const href = safeLink(state.sliceDoc(url.from, url.to))
      return href ? { from: node.from, href } : null
    }
  }
  return null
}

const openLink = (href) => window.open(href, '_blank', 'noopener,noreferrer')

function linkTooltip(state) {
  const sel = state.selection.main
  const link = sel.empty && isWriting(state) ? linkAt(state, sel.head) : null
  if (!link) return null
  return {
    pos: link.from,
    above: true,
    clip: false,
    href: link.href,
    create() {
      const dom = document.createElement('button')
      dom.type = 'button'
      dom.className = 'nt-link-tip'
      dom.textContent = `Open ${link.href.replace(/^(https?:\/\/(www\.)?|mailto:)/i, '').replace(/\/$/, '')}`
      dom.addEventListener('mousedown', (e) => e.preventDefault())
      dom.addEventListener('click', (e) => { e.stopPropagation(); openLink(link.href) })
      return { dom, offset: { x: 0, y: 6 } }
    },
  }
}

const linkField = StateField.define({
  create: linkTooltip,
  update(value, tr) {
    if (!tr.docChanged && !tr.selection && !tr.effects.length) return value
    const next = linkTooltip(tr.state)
    return next && value && next.pos === value.pos && next.href === value.href ? value : next
  },
  provide: (f) => showTooltip.from(f),
})

export const links = [
  linkField,
  EditorView.domEventHandlers({
    click(event, view) {
      if (!(event.metaKey || event.ctrlKey || view.state.readOnly)) return false
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
      const link = pos == null ? null : linkAt(view.state, pos)
      if (!link || !event.target.closest?.('.cm-line')) return false
      openLink(link.href)
      return true
    },
  }),
]
