import {test} from 'node:test'
import assert from 'node:assert'
import { isExactSource, parseFrontmatter, serializeNote } from '../src/lib/frontmatter.js'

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

// What the old app would have written for these values, read back.
const reread = (meta) => {
  const text = serializeNote(meta, 'body')
  const note = parseFrontmatter(text)
  return { ...note, exact: isExactSource(text, note) }
}

test('quoted tags keep embedded commas and escapes alongside unquoted tags', () => {
  const meta = { tags: ['plain', 'north, south', 'say "hi", please', 'owner’s pick', 'other'] }
  assert.deepStrictEqual(reread(meta).meta, meta)
})

test('titles escaped by the legacy serializer are decoded exactly once', () => {
  const meta = { title: 'Review: "first"\tvs "second"' }
  assert.deepStrictEqual(reread(meta).meta, meta)
  assert.equal(reread(meta).exact, true)
})

test('a quote typed in one tag never swallows the tags around it', () => {
  for (const tags of [
    ['"draft', 'next', 'final'],
    ["'draft", 'next', 'final'],
    ["'draft", 'owner: qa', "final'"],
    ['"draft', 'owner: qa', 'final'],
  ]) assert.deepStrictEqual(reread({ tags }).meta.tags, tags)
})

test('typed text that merely looks like JSON is not decoded', () => {
  assert.equal(reread({ title: '"release\\u002dnotes"' }).meta.title, 'release\\u002dnotes')
})

test('a source is exact only when nothing else could have produced it', () => {
  const same = (a, b) => assert.equal(serializeNote(a, 'body'), serializeNote(b, 'body'))
  same({ title: '\t' }, { title: '"\\t"' })
  assert.equal(reread({ title: '\t' }).exact, false)
  same({ tags: ['north, south'] }, { tags: ['"north', 'south"'] })
  assert.equal(reread({ tags: ['north, south'] }).exact, false)
  assert.equal(reread({ title: '"quoted"' }).exact, false)
  assert.equal(reread({ title: 'two\nlines' }).exact, false, 'a line break in a title was never escaped')

  const ordinary = {
    id: 'a', title: 'Plan: day 1', pinned: false, color: null, tags: ['work', 'home'],
    created: '2026-06-03T10:00:00.000Z', mobius_rev: 3, attachments: ['attachments/abc.png'],
  }
  assert.deepStrictEqual(reread(ordinary).meta, ordinary)
  assert.equal(reread(ordinary).exact, true)
  assert.equal(reread({ ...ordinary, title: '' }).exact, true, 'an untitled note')
})
