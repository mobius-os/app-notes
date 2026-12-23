// What the `/` menu can start, and the text change each one makes. Pure.
//
// `line` items turn the current line into that kind of block; `text` items are
// inserted, with `|` for the caret or `‹…›` around a sample to select.

export const BLOCKS = [
  { id: 'heading', label: 'Heading', hint: '#', mark: 'H', line: '## ', find: 'heading title h2' },
  { id: 'subheading', label: 'Small heading', hint: '###', mark: 'h', line: '### ', find: 'small heading subheading h3' },
  { id: 'todo', label: 'Checklist', hint: '[ ]', mark: '✓', line: '- [ ] ', find: 'checklist todo task' },
  { id: 'bullets', label: 'Bulleted list', hint: '-', mark: '•', line: '- ', find: 'bulleted list bullet' },
  { id: 'numbers', label: 'Numbered list', hint: '1.', mark: '1.', line: '1. ', find: 'numbered list ordered' },
  { id: 'formula', label: 'Formula', hint: '$ $', show: 'x^2', text: '$‹x›$', find: 'formula math latex inline equation' },
  { id: 'display', label: 'Formula on its own line', hint: '$$', show: '\\sum', block: '$$\n|\n$$', find: 'formula block display math latex equation' },
  { id: 'quote', label: 'Quote', hint: '>', mark: '”', line: '> ', find: 'quote blockquote' },
  { id: 'code', label: 'Code', hint: '```', mark: '<>', block: '```\n|\n```', find: 'code snippet' },
  { id: 'divider', label: 'Divider', hint: '---', mark: '—', block: '---\n|', find: 'divider line rule separator' },
]

export function matchBlocks(typed) {
  const q = typed.trim().toLowerCase()
  if (!q) return typed ? [] : BLOCKS
  return BLOCKS.filter((b) => b.find.split(' ').some((word) => word.startsWith(q)) || b.label.toLowerCase().startsWith(q))
}

const LINE_MARK = /^(\s*)(?:#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)?/

// `from`..`to` is the typed `/query`, removed by the change.
export function blockChange(doc, from, to, item) {
  const lineFrom = doc.lastIndexOf('\n', from - 1) + 1
  const lineTo = doc.indexOf('\n', to) < 0 ? doc.length : doc.indexOf('\n', to)
  const rest = doc.slice(lineFrom, from) + doc.slice(to, lineTo)

  if (item.line) {
    const [mark, indent] = LINE_MARK.exec(rest)
    const text = rest.slice(mark.length)
    const insert = indent + item.line + text
    const caret = Math.max(0, from - lineFrom - mark.length)
    return { changes: { from: lineFrom, to: lineTo, insert }, anchor: lineFrom + indent.length + item.line.length + Math.min(caret, text.length) }
  }
  if (item.text) {
    const start = item.text.indexOf('‹')
    const end = item.text.indexOf('›') - 1
    return { changes: { from, to, insert: item.text.replace(/[‹›]/g, '') }, anchor: from + start, head: from + end }
  }
  // A block needs its own lines; whatever was on this one stays above it.
  const lead = rest.trim() ? `${rest.trimEnd()}\n` : ''
  const at = item.block.indexOf('|')
  return {
    changes: { from: lineFrom, to: lineTo, insert: lead + item.block.replace('|', '') },
    anchor: lineFrom + lead.length + at,
  }
}
