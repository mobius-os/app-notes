// KaTeX rendering with one cache, shared by cards, the editor and suggestions.
//
// KaTeX escapes its input and never passes HTML through, so its output is safe to
// insert directly. `trust` stays off: \href and \includegraphics do nothing.
import katex from 'katex'

const cache = new Map()
const MAX = 400

const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

// { html, error }. On an error `html` is the source as written, never a crash.
export function renderMath(src, block = false) {
  const key = `${block ? 'b' : 'i'}${src}`
  const hit = cache.get(key)
  if (hit) return hit
  let result
  try {
    result = { html: katex.renderToString(src, { displayMode: block, throwOnError: true, strict: 'ignore' }), error: '' }
  } catch (e) {
    const message = String(e?.message || 'This formula has an error')
      .replace(/^KaTeX parse error:\s*/, '').replace(/\s+at (?:position \d+|end of input):[\s\S]*$/, '')
    result = { html: `<span class="nt-math-source">${escapeHtml(src)}</span>`, error: message }
  }
  cache.set(key, result)
  if (cache.size > MAX) cache.delete(cache.keys().next().value)
  return result
}
