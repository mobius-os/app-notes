import {test} from 'node:test'
import assert from 'node:assert'
import {parseFrontmatter, serializeNote} from '../src/lib/frontmatter.js'

test('round-trips frontmatter + body', () => {
  const md = '---\nid: abc\ntitle: Hi\npinned: true\ntags: [a, b]\n---\n# Body\ntext'
  const {meta, body} = parseFrontmatter(md)
  assert.equal(meta.id, 'abc')
  assert.equal(meta.title, 'Hi')
  assert.equal(meta.pinned, true)
  assert.deepEqual(meta.tags, ['a', 'b'])
  assert.equal(body, '# Body\ntext')
  const out = serializeNote(meta, body)
  assert.deepEqual(parseFrontmatter(out).meta, meta)
})

test('no frontmatter → empty meta, body intact', () => {
  const {meta, body} = parseFrontmatter('just text')
  assert.deepEqual(meta, {})
  assert.equal(body, 'just text')
})

test('parses booleans, null, numbers, and ISO date strings', () => {
  const md = [
    '---',
    'pinned: false',
    'color: null',
    'mobius_rev: 7',
    'parent_rev: 0',
    'created: 2026-06-03T09:00:00Z',
    '---',
    'body',
  ].join('\n')
  const {meta} = parseFrontmatter(md)
  assert.equal(meta.pinned, false)
  assert.equal(meta.color, null)
  assert.equal(meta.mobius_rev, 7)
  assert.equal(meta.parent_rev, 0)
  // ISO date strings stay strings (not Date objects)
  assert.equal(meta.created, '2026-06-03T09:00:00Z')
})

test('empty flow array parses to []', () => {
  const {meta} = parseFrontmatter('---\ntags: []\n---\nbody')
  assert.deepEqual(meta.tags, [])
})

test('serialize emits keys in a stable order regardless of insertion order', () => {
  const a = serializeNote({id: 'x', title: 'T', pinned: true, tags: ['z']}, 'body')
  const b = serializeNote({tags: ['z'], pinned: true, title: 'T', id: 'x'}, 'body')
  assert.equal(a, b)
})

test('serialize → parse preserves value types', () => {
  const meta = {
    id: 'abc',
    title: 'Quoted: value, with commas',
    pinned: false,
    color: null,
    tags: ['home', 'shopping'],
    mobius_rev: 3,
    created: '2026-06-03T09:00:00Z',
  }
  const out = serializeNote(meta, 'line1\nline2')
  const round = parseFrontmatter(out)
  assert.deepEqual(round.meta, meta)
  assert.equal(round.body, 'line1\nline2')
})

test('body with a leading --- is not mistaken for frontmatter close', () => {
  const md = '---\nid: a\n---\nintro\n\n---\n\noutro'
  const {meta, body} = parseFrontmatter(md)
  assert.equal(meta.id, 'a')
  assert.equal(body, 'intro\n\n---\n\noutro')
})

test('quoted tags keep embedded commas and escapes alongside unquoted tags', () => {
  const meta = { tags: ['plain', 'north, south', 'say "hi", please', "owner’s pick", 'other'] }
  assert.deepStrictEqual(parseFrontmatter(serializeNote(meta, '')).meta, meta)
  assert.deepStrictEqual(parseFrontmatter("---\ntags: ['a, b', c]\n---\n").meta.tags, ['a, b', 'c'])
})

test('titles escaped by the legacy serializer are decoded exactly once', () => {
  const meta = { title: 'Review: "first" vs "second"' }
  assert.deepStrictEqual(parseFrontmatter(serializeNote(meta, '')).meta, meta)
})

test('a literal leading quote in a bare tag keeps the tags after it', () => {
  for (const quote of ['"', "'"]) {
    const meta = { tags: [`${quote}draft`, 'next', 'final'] }
    const parsed = parseFrontmatter(serializeNote(meta, ''))
    assert.deepStrictEqual(parsed.meta, meta)
    assert.equal(parsed.ambiguous, false)
  }
})

test('JSON escapes are decoded only where the legacy writer produced them', () => {
  // Typed text that merely looks like JSON was written verbatim.
  const literal = parseFrontmatter(serializeNote({ title: '"release\\u002dnotes"' }, ''))
  assert.equal(literal.meta.title, 'release\\u002dnotes')
  assert.equal(literal.ambiguous, true, 'the quotes may have been typed, so the reading is a guess')

  const escaped = parseFrontmatter(serializeNote({ title: 'Plan: "a"\tb' }, ''))
  assert.equal(escaped.meta.title, 'Plan: "a"\tb')
  assert.equal(escaped.ambiguous, false)
})

test('a header the legacy writer could produce from different values is ambiguous', () => {
  const tab = serializeNote({ title: '\t' }, '')
  assert.equal(serializeNote({ title: '"\\t"' }, ''), tab)
  assert.equal(parseFrontmatter(tab).ambiguous, true)

  const quotedTag = serializeNote({ tags: ['north, south'] }, '')
  assert.equal(serializeNote({ tags: ['"north', 'south"'] }, ''), quotedTag)
  assert.equal(parseFrontmatter(quotedTag).ambiguous, true)

  assert.equal(parseFrontmatter(serializeNote({ title: 'Plain', tags: ['a: b, c'] }, '')).ambiguous, false)
})
