// What the owner types and sees while writing: formulas, their suggestions, and the
// `/` menu's text changes.
import { test } from 'node:test'
import assert from 'node:assert'
import { clipBody, findMathSpans, unfinishedMath } from '../src/lib/math-scan.js'
import { matchCommands } from '../src/lib/latex-commands.js'
import { BLOCKS, blockChange, matchBlocks } from '../src/lib/blocks.js'
import { renderMath } from '../src/lib/math-render.js'
import { drawMath, holdMath, keepStandInsOutOfTags, neutralizePreviewMarkdown } from '../src/lib/preview.js'

const sources = (text) => findMathSpans(text).map((s) => s.src)
const block = (id) => BLOCKS.find((b) => b.id === id)
function pick(id, text) {
  const from = text.indexOf('/')
  const change = blockChange(text, from, text.length, block(id))
  const { from: at, to = at, insert = '' } = change.changes
  const out = text.slice(0, at) + insert + text.slice(to)
  return { out, before: out.slice(0, change.anchor) }
}

test('dollar signs in code and prices stay text', () => {
  assert.deepEqual(sources('`a $b$ c` and $x$'), ['x'])
  assert.deepEqual(sources('```sh\necho $a $b$\n```\n$y$'), ['y'])
  assert.deepEqual(sources('Books cost $5 and $10, so $15.'), [])
  assert.deepEqual(sources('an escaped \\$x\\$ too'), [])
})

test('both LaTeX and dollar delimiters are read', () => {
  assert.deepEqual(sources('\\(a+b\\) then \\[c\\]'), ['a+b', 'c'])
})

test('a formula being typed is recognised before it is closed', () => {
  const line = 'Area is $\\frac{a}{} and more'
  const typing = unfinishedMath(line, line.indexOf('a}') + 1)
  assert.equal(typing.src, '\\frac{a}{}', 'the open braces are finished, the prose after them is not taken')
  assert.equal(unfinishedMath('It costs $5', 11), null)
  assert.equal(unfinishedMath('set $HOME to a folder', 21), null)
  assert.equal(unfinishedMath('done $x$ here', 13), null)
})

test('cutting a long card never cuts a formula in half', () => {
  const text = `${'a'.repeat(20)} $x + y + z$ end`
  const cut = clipBody(text, 25)
  assert.ok(cut.length < text.length)
  assert.equal((cut.match(/\$/g) || []).length % 2, 0)
})

test('command suggestions put the likeliest first', () => {
  assert.equal(matchCommands('fra')[0].name, 'frac')
  assert.equal(matchCommands('al')[0].name, 'alpha')
  assert.equal(matchCommands('Del')[0].name, 'Delta')
  assert.deepEqual(matchCommands('nosuchthing'), [])
  for (const c of matchCommands('', 500)) assert.ok(c.insert.includes('|'), `${c.name} says where the caret goes`)
  for (const c of matchCommands('', 500)) assert.equal(renderMath(c.show).error, '', `${c.name} can be drawn`)
})

test('the slash menu finds blocks by what people call them', () => {
  assert.equal(matchBlocks('').length, BLOCKS.length)
  assert.equal(matchBlocks('todo')[0].id, 'todo')
  assert.deepEqual(matchBlocks('latex').map((b) => b.id), ['formula', 'display'])
})

test('choosing a block changes the line it was typed on', () => {
  assert.deepEqual(pick('heading', 'Plan /head'), { out: '## Plan ', before: '## Plan ' })
  assert.equal(pick('todo', '- milk /to').out, '- [ ] milk ', 'an existing list mark is replaced, not doubled')
  assert.equal(pick('display', '/sum').before, '$$\n')
  assert.equal(pick('divider', 'text\n\n/').out.trimEnd(), 'text\n\n---')
})

test('formulas survive the card preview, and broken ones show their source', () => {
  const { held, spans } = holdMath('a_b $x_1 * y_2 * z$ [site](https://example.com) $\\frac{1}{$')
  assert.ok(!held.includes('x_1'), 'markdown never sees the formula')
  const html = drawMath(neutralizePreviewMarkdown(held), spans)
  assert.match(html, /class="nt-math" data-math="0"><span class="katex/)
  assert.match(html, /nt-math is-error" data-math="1"><span class="nt-math-source">\\frac\{1\}\{</)
  assert.match(html, /<u>site<\/u>/)
  assert.ok(!html.includes('example.com'))
})

test('no stand-in survives the sanitizer inside a tag, where drawing it would break the tag open', () => {
  const { held } = holdMath('$x$')
  const value = { attrName: 'title', attrValue: `x>${held}<img src=x onerror=alert(1)>`, keepAttr: true }
  keepStandInsOutOfTags(null, value)
  assert.equal(value.attrValue, 'x><img src=x onerror=alert(1)>')
  assert.equal(value.keepAttr, true)
  const name = { attrName: `data-${held}`, attrValue: '', keepAttr: true }
  keepStandInsOutOfTags(null, name)
  assert.equal(name.keepAttr, false)
  const link = { attrName: 'title', attrValue: neutralizePreviewMarkdown('[a](https://example.com)'), keepAttr: true }
  keepStandInsOutOfTags(null, link)
  assert.equal(link.attrValue, 'a')
})

test('formula source cannot inject markup', () => {
  assert.ok(!renderMath('<img src=x onerror=alert(1)>').html.includes('<img'))
  assert.ok(!renderMath('\\href{javascript:alert(1)}{x}').html.includes('href="javascript'))
  assert.ok(!renderMath('\\frac{<b>').html.includes('<b>'))
})
