import { test } from 'node:test'
import assert from 'node:assert'
import { WALL_GAP, columnCount, packColumns } from '../src/lib/masonry.js'
import { holdWall, wallSections } from '../src/lib/visible.js'
import { countTasks, toggleTask } from '../src/lib/tasks.js'
import { sourceOffset } from '../src/lib/caret.js'

const heights = (o) => new Map(Object.entries(o))
const PHONE = 390

test('a phone gets two columns, a wide window several', () => {
  assert.equal(columnCount(PHONE), 2)
  assert.equal(columnCount(1240), 5)
  assert.equal(columnCount(120), 1)
})

test('each card goes to the shortest column', () => {
  const { boxes, height } = packColumns({ ids: ['a', 'b', 'c'], heights: heights({ a: 100, b: 40, c: 50 }), width: PHONE })
  assert.equal(boxes.get('a').x, 0)
  assert.ok(boxes.get('b').x > 0)
  assert.deepEqual([boxes.get('c').x, boxes.get('c').y], [boxes.get('b').x, 40 + WALL_GAP])
  assert.equal(height, 40 + WALL_GAP + 50)
})

test('while one card grows, the others keep their columns', () => {
  const ids = ['a', 'b', 'c']
  const before = packColumns({ ids, heights: heights({ a: 100, b: 40, c: 50 }), width: PHONE })
  const grown = packColumns({ ids, heights: heights({ a: 100, b: 400, c: 50 }), width: PHONE, held: before.columns })
  assert.equal(grown.boxes.get('c').x, before.boxes.get('c').x)
  assert.equal(grown.boxes.get('c').y, 400 + WALL_GAP)
})

test('on a phone the edited card fills the width where it was tapped, covering nothing', () => {
  const ids = ['a', 'b', 'c', 'd', 'e']
  const h = heights({ a: 100, b: 60, c: 80, d: 90, e: 50 })
  const before = packColumns({ ids, heights: h, width: PHONE })
  const { boxes } = packColumns({ ids, heights: h, width: PHONE, held: before.columns, spanId: 'c' })
  assert.deepEqual(boxes.get('c'), { x: 0, y: before.boxes.get('c').y, width: PHONE })
  const all = ids.map((id) => ({ id, ...boxes.get(id), bottom: boxes.get(id).y + h.get(id) }))
  for (const p of all) for (const q of all) {
    if (p.id >= q.id) continue
    const apart = p.x + p.width <= q.x || q.x + q.width <= p.x || p.bottom <= q.y || q.bottom <= p.y
    assert.ok(apart, `${p.id} and ${q.id} overlap`)
  }
})

const n = (id, pinned = false) => ({ meta: { id, pinned }, body: '' })

test('pinned notes have their own section; the rest keep recency order', () => {
  const { pinned, others } = wallSections([n('p', true), n('a'), n('b')])
  assert.deepEqual([pinned, others].map((l) => l.map((x) => x.meta.id)), [['p'], ['a', 'b']])
})

test('saving, pinning or drafting during an edit never moves the edited card', () => {
  const hold = holdWall([n('p', true), n('a'), n('b')])
  const { pinned, others } = wallSections([n('new'), n('b', true), n('p', true), n('a')], hold)
  assert.deepEqual([pinned, others].map((l) => l.map((x) => x.meta.id)), [['p'], ['new', 'a', 'b']])
})

const LIST = '# Trip\n- [ ] Tickets\n  - [x] Passport\n```\n- [ ] not a task\n```\n1. [ ] Keys'

test('ticking a preview box changes only that task', () => {
  assert.equal(countTasks(LIST), 3)
  assert.equal(toggleTask(LIST, 1), LIST.replace('[x] Passport', '[ ] Passport'))
  assert.equal(toggleTask(LIST, 2), LIST.replace('[ ] Keys', '[x] Keys'))
  assert.equal(toggleTask(LIST, 3), null)
})

test('a click in the preview finds the same place in the text', () => {
  const body = '## Goals\nShip the **first version** and the first draft.'
  assert.equal(body.slice(sourceOffset(body, 'first version', 0, 6)), 'version** and the first draft.')
  assert.equal(body.slice(sourceOffset(body, ' and the first draft.', 0, 5)), 'the first draft.')
  assert.equal(sourceOffset('one two', 'missing', 0, 1), null)
  assert.equal(sourceOffset('go\n\ngo', 'go', 1, 0), 4)
})
