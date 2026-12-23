// CodeMirror widget types for the live-preview editor: interactive task
// checkboxes, inline images (resolved from content-addressed attachment blobs),
// file chips, and KaTeX-rendered math. Each replaces its markdown source range
// when the cursor isn't on that line (see livePreview.js).
import { WidgetType } from '@codemirror/view'
import { renderMath } from '../lib/math-render.js'

export class BulletWidget extends WidgetType {
  eq() { return true }
  toDOM() {
    const dot = document.createElement('span')
    dot.className = 'nt-cm-bullet'
    dot.textContent = '•'
    return dot
  }
  ignoreEvent() { return false }
}

export class CheckboxWidget extends WidgetType {
  constructor(checked, pos) { super(); this.checked = checked; this.pos = pos }
  eq(o) { return o.checked === this.checked && o.pos === this.pos }
  toDOM(view) {
    const hit = document.createElement('span')
    hit.className = 'nt-cm-checkbox-hit'
    hit.setAttribute('role', 'presentation')
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = this.checked
    box.className = 'nt-cm-checkbox'
    box.setAttribute('aria-label', this.checked ? 'Mark task incomplete' : 'Mark task complete')
    let pointerHandled = false
    const toggle = () => {
      if (view.state.readOnly) return
      const insert = this.checked ? '[ ]' : '[x]'
      view.dispatch({ changes: { from: this.pos, to: this.pos + 3, insert } })
    }
    hit.addEventListener('mousedown', (e) => {
      e.preventDefault()
      pointerHandled = true
      toggle()
      setTimeout(() => { pointerHandled = false }, 0)
    })
    box.addEventListener('change', (e) => {
      box.checked = this.checked // the text decides; a locked note stays as it is
      if (pointerHandled) return
      toggle()
    })
    hit.appendChild(box)
    return hit
  }
  ignoreEvent() { return false }
}

export class ImageWidget extends WidgetType {
  constructor(src, alt, resolve) { super(); this.src = src; this.alt = alt || ''; this.resolve = resolve; this.url = null; this.destroyed = false }
  eq(o) { return o.src === this.src && o.alt === this.alt }
  toDOM() {
    const wrap = document.createElement('div')
    wrap.style.cssText = 'margin:8px 0; max-width:100%;'
    const img = document.createElement('img')
    img.alt = this.alt
    // dynamic-range-limit:standard constrains an already-stored Ultra HDR
    // (gain-map) image to SDR so painting it does not promote the display
    // surface to HDR and tone-shift the surrounding SDR shell+app on Android
    // (Chrome 136+; ignored elsewhere). New uploads are flattened to SDR at
    // attach time; this covers images stored before that fix.
    img.style.cssText = 'max-width:100%; max-height:360px; border-radius:10px; display:block; border:1px solid var(--border); dynamic-range-limit:standard;'
    wrap.appendChild(img)
    if (this.resolve && this.src.startsWith('attachments/')) {
      this.resolve(this.src).then((u) => {
        if (!u) return
        if (this.destroyed) { URL.revokeObjectURL(u); return }
        this.url = u
        img.src = u
      }).catch(() => {})
    } else {
      img.src = this.src
    }
    return wrap
  }
  destroy() { this.destroyed = true; if (this.url) URL.revokeObjectURL(this.url) }
  get estimatedHeight() { return 220 }
  ignoreEvent() { return true }
}

export class FileChipWidget extends WidgetType {
  constructor(name, src, resolve) { super(); this.name = name; this.src = src; this.resolve = resolve; this.url = null; this.destroyed = false }
  eq(o) { return o.src === this.src && o.name === this.name }
  toDOM() {
    const a = document.createElement('button')
    a.type = 'button'
    a.textContent = `📎 ${this.name}`
    a.title = this.name
    a.className = 'nt-cm-file-chip'
    // Open the blob in a new tab rather than synthesizing an <a download> click.
    // The app iframe sandbox grants allow-popups but NOT allow-downloads, so the
    // `download` attribute is blocked (silent no-op) and iOS Safari ignores it
    // regardless — window.open works on both. The handler must run on `click`
    // (a real user gesture so allow-popups applies) and the object URL has to
    // outlive the open, so it is revoked on widget destroy(), not immediately.
    a.addEventListener('click', async (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (this.url) {
        window.open(this.url, '_blank', 'noopener')
        return
      }
      if (this.resolve && this.src.startsWith('attachments/')) {
        // Open synchronously while the user activation is still live; waiting for
        // getBlob() first causes mobile browsers to treat the popup as unsolicited.
        const popup = window.open('about:blank', '_blank')
        if (!popup) return
        try { popup.opener = null } catch {}
        const u = await this.resolve(this.src).catch(() => null)
        if (u) {
          if (this.destroyed) {
            URL.revokeObjectURL(u)
            try { popup.close() } catch {}
            return
          }
          this.url = u
          try { popup.location.replace(u) } catch { try { popup.close() } catch {} }
        } else {
          try { popup.close() } catch {}
        }
      }
    })
    return a
  }
  destroy() { this.destroyed = true; if (this.url) URL.revokeObjectURL(this.url) }
  ignoreEvent() { return true }
}

// Draws a formula into `dom`. While the owner is still typing, a half-written
// command is an error on almost every keystroke, so the last good drawing stays up,
// dimmed, until the formula makes sense again.
//
// `live` drawings also outlast their element: a lone `\` before the closing `$`
// escapes it for one keystroke, which takes the formula, and its preview, away.
let lastLive = null
function sameFormula(a, b) {
  let head = 0
  while (head < a.length && a[head] === b[head]) head += 1
  let tail = 0
  while (tail < a.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1
  return head + tail >= a.length - 1
}

export function paintMath(dom, src, block, live = false) {
  const empty = !src
  const { html, error } = empty ? { html: '', error: '' } : renderMath(src, block)
  if (live && error && dom.dataset.drawn !== '1' && lastLive?.block === block && sameFormula(lastLive.src, src)) {
    dom.innerHTML = lastLive.html
    dom.dataset.drawn = '1'
  }
  if (live && html && !error) lastLive = { src, block, html }
  const keep = !!error && dom.dataset.drawn === '1'
  dom.classList.toggle('is-stale', keep)
  dom.classList.toggle('is-error', !!error && !keep)
  dom.title = error
  if (keep) return
  if (empty) dom.textContent = 'Your formula appears here'
  else dom.innerHTML = html
  dom.classList.toggle('is-empty', empty)
  dom.dataset.drawn = error || empty ? '' : '1'
}

export class MathWidget extends WidgetType {
  // `live` is the preview under a display formula that is being edited.
  constructor(src, block, live = false) { super(); this.src = src; this.block = !!block; this.live = live }
  eq(o) { return o.src === this.src && o.block === this.block && o.live === this.live }
  toDOM() {
    const el = document.createElement(this.block ? 'div' : 'span')
    el.className = `nt-math${this.block ? ' is-block' : ''}${this.live ? ' is-live' : ''}`
    paintMath(el, this.src, this.block, this.live)
    return el
  }
  updateDOM(dom, _view, from) {
    if (!this.live || from?.live !== true) return false
    paintMath(dom, this.src, this.block, true)
    return true
  }
  // A click goes to the editor, which puts the caret in the formula and opens it.
  ignoreEvent() { return false }
}

export class DividerWidget extends WidgetType {
  eq() { return true }
  toDOM() {
    const line = document.createElement('span')
    line.className = 'nt-cm-divider'
    return line
  }
  ignoreEvent() { return false }
}
