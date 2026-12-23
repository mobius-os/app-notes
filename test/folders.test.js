import { test } from 'node:test'
import assert from 'node:assert'
import {
  cleanFolderName, folderLabel, folderTrail, newFolder, pickerFolders, recentFolders, treeRows,
} from '../src/lib/folders.js'

const folder = (id, name, parent = null, usedAt = null) => ({ id, name, parent, usedAt })
const note = (id, home) => ({ meta: { id, ...(home ? { folder: home } : {}) }, body: '' })
const FOLDERS = [
  folder('work', 'Work', null, '2026-01-03T00:00:00.000Z'),
  folder('launch', 'Launch', 'work', '2026-01-05T00:00:00.000Z'),
  folder('home', 'Home'),
  folder('arts', 'arts'),
]
const shape = (rows) => rows.map((r) => `${'  '.repeat(r.depth)}${r.kind}:${r.kind === 'folder' ? r.folder.name : r.id}`)

test('moving a note offers recently used folders first, most recent on top', () => {
  assert.deepEqual(recentFolders(FOLDERS).map((f) => f.id), ['launch', 'work'])
  const { recent, rest } = pickerFolders(FOLDERS)
  assert.deepEqual(recent.map((f) => f.label), ['Work / Launch', 'Work'])
  assert.deepEqual(rest.map((f) => f.label), ['arts', 'Home'], 'the rest is alphabetical, without repeats')
})

test('recent folders are capped so the list stays short', () => {
  const many = Array.from({ length: 9 }, (_, i) => folder(`f${i}`, `F${i}`, null, `2026-01-0${i + 1}T00:00:00.000Z`))
  assert.equal(pickerFolders(many).recent.length, 4)
  assert.equal(pickerFolders(many).rest.length, 5)
})

test('typing searches the whole folder path in one list', () => {
  const { recent, rest } = pickerFolders(FOLDERS, ' WORK ')
  assert.deepEqual(recent, [])
  assert.deepEqual(rest.map((f) => f.id), ['work', 'launch'])
})

test('notes without a folder sit at the top level, with no folder shown for them', () => {
  const rows = treeRows(FOLDERS, [note('loose'), note('plan', 'launch')], new Set())
  assert.deepEqual(shape(rows), ['folder:arts', 'folder:Home', 'folder:Work', 'note:loose'])
})

test('opening folders nests their folders, then their notes', () => {
  const rows = treeRows(FOLDERS, [note('plan', 'launch'), note('memo', 'work')], new Set(['work', 'launch', 'home']))
  assert.deepEqual(shape(rows), [
    'folder:arts', 'folder:Home', '  empty:empty:home',
    'folder:Work', '  folder:Launch', '    note:plan', '  note:memo',
  ])
})

test('a note whose folder was deleted elsewhere is never lost', () => {
  assert.deepEqual(shape(treeRows([], [note('orphan', 'gone')], new Set())), ['note:orphan'])
  assert.deepEqual(shape(treeRows([folder('kid', 'Kid', 'gone')], [], new Set())), ['folder:Kid'])
})

test('folders that point at each other still show, and still end', () => {
  const loop = [folder('a', 'A', 'b'), folder('b', 'B', 'a')]
  assert.equal(folderTrail(loop, 'a').length, 2)
  const shown = treeRows(loop, [note('n', 'a')], new Set(['a', 'b'])).filter((r) => r.kind === 'folder')
  assert.deepEqual(shown.map((r) => r.id).sort(), ['a', 'b'])
})

test('folder names are trimmed, single-line and bounded', () => {
  assert.equal(cleanFolderName('  a \n b  '), 'a b')
  assert.equal(cleanFolderName('x'.repeat(200)).length, 80)
  assert.equal(newFolder(' Work ', '').parent, null)
  assert.equal(folderLabel(FOLDERS, 'launch'), 'Work / Launch')
})
