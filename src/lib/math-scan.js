// Pure math-delimiter scanning, shared by the editor's live preview and the wall
// cards. No IO, no CodeMirror, so it stays unit-testable (node --test); callers map
// the returned offsets onto their own text and render each span with KaTeX.
//
//   $x$   \(x\)     inline, on one line
//   $$x$$ \[x\]     display, may span lines but not a blank line
//
// Code is skipped: `$HOME` and fenced shell snippets are not formulas.

// A `$…$` run is math only if its delimiters look like math rather than money.
// This is pandoc's rule (no space just inside the delimiters, no digit right after
// the closing one) plus one of ours: a run that opens with a digit must also look
// like an expression, so "from $5 to AU$" stays prose while `$2x+1$` renders.
export function isInlineMathDelims(content) {
  if (!content || /^\s|\s$/.test(content)) return false
  if (!/^\d/.test(content)) return true
  return /[\\^_=+*<>{}]/.test(content) || /^\d+(?:[.,]\d+)?[a-z]?$/i.test(content)
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/

function lineEnd(text, at) {
  const end = text.indexOf('\n', at)
  return end < 0 ? text.length : end
}

// The offset after a fenced code block opening at `at`, or `at` when none does.
function skipFence(text, at) {
  const open = FENCE.exec(text.slice(at, lineEnd(text, at)))?.[1]
  if (!open) return at
  let line = lineEnd(text, at) + 1
  while (line < text.length) {
    const end = lineEnd(text, line)
    const close = FENCE.exec(text.slice(line, end))?.[1]
    if (close && close[0] === open[0] && close.length >= open.length) return end
    line = end + 1
  }
  return text.length
}

function findClose(text, from, close, limit) {
  for (let i = from; i < limit; i += 1) {
    if (text.startsWith(close, i)) return i
    if (text[i] === '\\') i += 1
  }
  return -1
}

// Display math ends at its paragraph, so a half-typed `$$` cannot swallow the
// formulas after it. Only-blank content is the empty template being filled in.
function findDisplayClose(text, from, close) {
  const at = findClose(text, from, close, text.length)
  if (at < 0) return -1
  const content = text.slice(from, at)
  return /\n[ \t]*\n/.test(content) && content.trim() ? -1 : at
}

// Absolute-offset spans, in order: { from, to, src, block, open } where `open` is
// the length of each delimiter.
export function findMathSpans(source) {
  const text = String(source || '')
  const spans = []
  const add = (from, close, open, block) => {
    spans.push({ from, to: close + open, src: text.slice(from + open, close).trim(), block, open })
    return close + open
  }
  let i = 0
  while (i < text.length) {
    if (i === 0 || text[i - 1] === '\n') {
      const after = skipFence(text, i)
      if (after > i) { i = after; continue }
    }
    const ch = text[i]
    if (ch === '`') {
      const run = /^`+/.exec(text.slice(i, i + 64))[0]
      let close = text.indexOf(run, i + run.length)
      while (close >= 0 && (text[close + run.length] === '`')) {
        const longer = /^`+/.exec(text.slice(close))[0].length
        close = text.indexOf(run, close + longer)
      }
      i = close >= 0 ? close + run.length : i + run.length
      continue
    }
    if (ch === '\\') {
      const inline = text[i + 1] === '('
      if (inline || text[i + 1] === '[') {
        const close = inline
          ? findClose(text, i + 2, '\\)', lineEnd(text, i))
          : findDisplayClose(text, i + 2, '\\]')
        if (close > i + 2 && text.slice(i + 2, close).trim()) { i = add(i, close, 2, !inline); continue }
      }
      i += 2
      continue
    }
    if (ch === '$') {
      if (text[i + 1] === '$') {
        const close = findDisplayClose(text, i + 2, '$$')
        i = close > i + 2 ? add(i, close, 2, true) : i + 2
        continue
      }
      const close = findClose(text, i + 1, '$', lineEnd(text, i))
      if (close > 0 && !/\d/.test(text[close + 1] || '') && isInlineMathDelims(text.slice(i + 1, close))) {
        i = add(i, close, 1, false)
        continue
      }
    }
    i += 1
  }
  return spans
}

// The formula being typed at `at` in `line` before its closing `$` exists, or null.
// Past the caret it takes only what the open braces still need, so the prose after
// a formula written mid-sentence stays out of it.
export function unfinishedMath(line, at) {
  const start = /(?:^|[\s(])(\${1,2})(?![\s\d$])([^$]*)$/.exec(line.slice(0, at))
  if (!start) return null
  const open = start[1].length
  const typed = start[2]
  // `$HOME and so on` is a word after a dollar sign, not a formula.
  if (typed.length > 12 && !/[\\^_=+{]/.test(typed)) return null
  let depth = 0
  for (let i = 0; i < typed.length; i += 1) {
    if (typed[i] === '\\') i += 1
    else if (typed[i] === '{') depth += 1
    else if (typed[i] === '}') depth -= 1
  }
  let to = at
  while (to < line.length && line[to] !== '$' && (depth > 0 || line[to] === '{')) {
    if (line[to] === '{') depth += 1
    else if (line[to] === '}') depth -= 1
    to += 1
  }
  const from = at - typed.length - open
  return { from, to, src: line.slice(from + open, to).trim(), block: false, open, unfinished: true }
}

// The start of a note for a card, never cut through the middle of a formula.
export function clipBody(body, length) {
  const text = String(body || '')
  if (text.length <= length) return text
  const cut = findMathSpans(text).find((s) => s.from < length && s.to > length)
  return text.slice(0, cut ? cut.from : length)
}
