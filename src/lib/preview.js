// Read-only markdown render for note CARDS (the editor itself uses CodeMirror).
// Lazy-loads marked + DOMPurify as bare imports. The platform compiler embeds
// both dependency graphs in Notes' self-contained module, so previews render
// offline-deterministically. All rendered HTML is sanitized before it reaches
// the DOM.

import { findMathSpans } from './math-scan.js'
import { renderMath } from './math-render.js'

let _libs
async function libs() {
  if (!_libs) {
    const [m, d] = await Promise.all([
      import('marked'),
      import('dompurify'),
    ])
    const purify = d.default || d
    purify.addHook('uponSanitizeAttribute', keepStandInsOutOfTags)
    _libs = { marked: m.marked, purify }
  }
  return _libs
}

export const PREVIEW_SANITIZE_OPTIONS = {
  USE_PROFILES: { html: true },
  FORBID_TAGS: ['style', 'img', 'picture', 'source', 'video', 'audio', 'iframe'],
  FORBID_ATTR: ['href', 'src', 'srcset', 'xlink:href', 'formaction'],
}

// drawMath swaps stand-ins for markup in the sanitized string, which is only safe
// between tags. Raw HTML can carry one into an attribute, so the sanitizer drops it
// there, where it still knows what is an attribute.
export function keepStandInsOutOfTags(_node, attr) {
  if (/[\ue000-\uf8ff]/.test(attr.attrName)) attr.keepAttr = false
  attr.attrValue = attr.attrValue.replace(/[\ue000-\uf8ff]/g, '')
}

// Stand-ins for the underline of a link, swapped for tags after sanitizing (drawMath).
const LINK_ON = '\uf8fe'
const LINK_OFF = '\uf8ff'

// Card previews are read-only summaries, not a browser surface. Attachment
// paths cannot render without a blob resolver, and external URLs would create
// tracking/network surprises in a masonry grid. Keep the human-visible label
// and remove the URL before marked sees it; DOMPurify below also strips any
// URL-bearing attrs that arrive through raw HTML or autolinks.
export function neutralizePreviewMarkdown(md) {
  return (md || '')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt, url) => (
      // The card already shows attached images as thumbnails, so a file name in
      // the text would only repeat them.
      String(url).startsWith('attachments/') ? '' : ` ${alt || 'image'} `
    ))
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, `${LINK_ON}$1${LINK_OFF}`)
}

export function localImageRefs(meta = {}, body = '', limit = 4) {
  const seen = new Set()
  const out = []
  const add = (path) => {
    if (out.length >= limit || seen.has(path) || !isLocalImagePath(path)) return
    seen.add(path)
    out.push(path)
  }

  ;[...String(body || '').matchAll(/!\[[^\]]*\]\((attachments\/[^)\s]+)\)/g)]
    .map((m) => m[1])
    .forEach(add)

  if (Array.isArray(meta.attachments)) meta.attachments.forEach(add)
  return out
}

export function firstLocalImageRef(meta = {}, body = '') {
  return localImageRefs(meta, body, 1)[0] || null
}

function isLocalImagePath(path) {
  return /^attachments\/[^/]+\.(png|jpe?g|gif|webp|avif)$/i.test(String(path || ''))
}

// Markdown would mangle `_` and `*` inside a formula, and the sanitizer would strip
// KaTeX's layout styles. So each formula travels through both as one private-use
// character and is drawn afterwards. The source can't contain that character itself.
const MATH_SLOT = 0xe000
const MAX_SLOTS = 0x1800

export function holdMath(md) {
  const text = String(md || '').replace(/[\ue000-\uf8ff]/g, '')
  const spans = findMathSpans(text).slice(0, MAX_SLOTS)
  let held = ''
  let at = 0
  spans.forEach((span, i) => {
    held += text.slice(at, span.from) + String.fromCharCode(MATH_SLOT + i)
    at = span.to
  })
  return { held: held + text.slice(at), spans }
}

export function drawMath(html, spans) {
  return html.replace(/[\ue000-\uf8ff]/g, (ch) => {
    if (ch === LINK_ON) return '<u>'
    if (ch === LINK_OFF) return '</u>'
    const index = ch.charCodeAt(0) - MATH_SLOT
    const span = spans[index]
    if (!span) return ''
    const { html: formula, error } = renderMath(span.src, span.block)
    return `<span class="nt-math${span.block ? ' is-block' : ''}${error ? ' is-error' : ''}" data-math="${index}">${formula}</span>`
  })
}

export async function renderPreviewHTML(md) {
  const { marked, purify } = await libs()
  const { held, spans } = holdMath(md)
  const html = marked(neutralizePreviewMarkdown(held), { breaks: true, gfm: true })
  return drawMath(purify.sanitize(html, PREVIEW_SANITIZE_OPTIONS), spans)
}
