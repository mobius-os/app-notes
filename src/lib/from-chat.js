// "Save to Notes" from a chat: the reply Möbius hands the component,
// untrusted, turned into a note. Pure, no IO.

import { sha256Hex } from './hash.js'

// Marks the create-only write of a saved note. A refusal means a note with this
// id already exists, which is exactly what the owner asked for, so the conflict
// listener settles it instead of copying it into a recovery note.
export const SAVE_FROM_CHAT = 'notes-save-from-chat'
export const isSaveFromChatConflict = (conflict) => conflict?.conflictContext?.kind === SAVE_FROM_CHAT

const MAX_BODY = 200000
const MAX_TITLE = 80
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '')

// The words to save, from `data.item`. A reply keeps its formatting (markdown).
// Returns null when there is nothing to save.
export function readItem(item) {
  if (!item || typeof item !== 'object') return null
  if (item.kind !== 'message') return null
  const raw = typeof item.markdown === 'string' && item.markdown.trim() ? item.markdown : item.text
  const full = typeof raw === 'string' ? raw.replace(/\r\n?/g, '\n').trim() : ''
  if (!full) return null
  return {
    kind: 'message',
    chatId: str(item.chatId, 128),
    messageId: str(item.messageId, 128),
    body: full.slice(0, MAX_BODY),
    clipped: full.length > MAX_BODY,
  }
}

// A title from the first line that has words: markdown markers dropped, clipped
// at a word.
export function suggestTitle(body) {
  for (const line of String(body || '').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) continue
    const words = line
      .replace(/^(\s*(#{1,6}\s+|>\s?|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+))+/, '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__|~~|`)/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (!/[\p{L}\p{N}]/u.test(words)) continue
    if (words.length <= MAX_TITLE) return words.replace(/[:.,;]$/, '')
    const cut = words.slice(0, MAX_TITLE)
    const space = cut.lastIndexOf(' ')
    return `${(space > 40 ? cut.slice(0, space) : cut).replace(/[\s:.,;]+$/, '')}…`
  }
  return ''
}

// The body to save under `title`: a leading heading that says the same as the
// title is dropped, so the note does not show it twice.
export function bodyUnder(title, body) {
  const m = /^#{1,6}[ \t]+(.+)\n*/.exec(body)
  if (!m || !title.trim() || suggestTitle(m[1]) !== suggestTitle(title)) return body
  return body.slice(m[0].length) || body
}

// How the body reads before it is saved: its words, without formatting marks.
export const previewText = (body) => body.replace(/^#{1,6}[ \t]+/gm, '').replace(/\*\*|~~|`/g, '')

// The same words from the same place always make the same note id, so a second
// Save (a double tap, the component starting over, another device) finds the
// note instead of making a copy. Shaped like the uuid newNote() gives.
export async function noteIdFor({ kind, chatId, messageId, body }) {
  const h = await sha256Hex(`save-from-chat\n${kind}\n${chatId}\n${messageId}\n${body}`)
  const variant = (8 | (parseInt(h[16], 16) & 3)).toString(16)
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`
}

// `note:<id>` opens that note in Notes.
export const noteIntent = (id) => `note:${id}`
export function noteIdFromIntent(intent) {
  const m = /^note:([A-Za-z0-9_-]{1,80})$/.exec(typeof intent === 'string' ? intent : '')
  return m ? m[1] : null
}
