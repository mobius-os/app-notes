// Module-level CSS for the Notes app. Injected once as <style>{CSS}</style>
// at the nt-root level. Uses shell theme tokens (var(--bg), var(--text), …)
// so the app follows light/dark switches without a page reload.
//
// Class prefix: nt-  (Notes)
// Per-note color tones are CSS classes (nt-card--<tone> etc.) generated below
// from the NOTE_COLORS palette, blended into theme tokens with color-mix so the
// tones track light/dark switches. No per-note inline color styles remain.

import { NOTE_COLORS } from './colors.js'

// One block per tone: card, note page, tree icon and picker swatch. The tone hex is
// mixed INTO the theme tokens rather than painted raw, so a color stays readable
// behind text and follows light/dark switches.
const TONE_CSS = NOTE_COLORS.filter((c) => c.name).map((c) => `
.nt-card--${c.name}, .nt-page--${c.name}, .nt-ink--${c.name} { --nt-note-tone: ${c.hex}; }
.nt-card--${c.name} {
  --nt-card-bg: color-mix(in srgb, var(--nt-note-tone) 30%, var(--surface));
  border-color: color-mix(in srgb, var(--nt-note-tone) 46%, var(--border));
}
.nt-page--${c.name} { background: color-mix(in srgb, var(--nt-note-tone) 11%, var(--bg)); }
.nt-ink--${c.name} { color: color-mix(in srgb, var(--nt-note-tone) 84%, var(--text)); }
.nt-swatch--${c.name} { background-color: ${c.hex}; }`).join('\n')

export const CSS = `
*, *::before, *::after { box-sizing: border-box; }

/* mobius-ui:Root v1 — keep in sync; library candidate. Diverge below the marker only. */
.nt-root {
  --nt-measure: 704px;
  --nt-safe-top: var(--mobius-safe-top, env(safe-area-inset-top, 0px));
  --nt-safe-right: var(--mobius-safe-right, env(safe-area-inset-right, 0px));
  --nt-safe-bottom: var(--mobius-safe-bottom, env(safe-area-inset-bottom, 0px));
  --nt-safe-left: var(--mobius-safe-left, env(safe-area-inset-left, 0px));
  --nt-quiet: color-mix(in srgb, var(--text) 62%, var(--muted));
  --nt-code: color-mix(in srgb, var(--text) 8%, transparent);
  --nt-hover: color-mix(in srgb, var(--text) 9%, transparent);
  --nt-rail: 1240px;
  --nt-danger-ink: color-mix(in srgb, var(--danger) 68%, var(--text));
  position: relative;
  display: flex; flex-direction: column;
  height: 100%; width: 100%; max-width: 100%;
  overflow: hidden;
  background: var(--bg); color: var(--text); font-family: var(--font);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
.nt-home {
  display: flex; flex-direction: column;
  flex: 1; min-width: 0; min-height: 0;
}
.nt-scroll {
  flex: 1; min-height: 0;
  overflow-y: auto; overflow-x: hidden;
  overscroll-behavior: contain;
  word-break: break-word; overflow-wrap: anywhere;
}
/* /mobius-ui:Root */

/* mobius-ui:Scrollskin v2 — keep in sync; library candidate. */
.nt-scroll,
.nt-attach-strip {
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.nt-scroll::-webkit-scrollbar,
.nt-attach-strip::-webkit-scrollbar {
  display: none;
  width: 0; height: 0;
}
/* /mobius-ui:Scrollskin */

/* mobius-ui:Focus v1 — shared keyboard focus ring (WCAG 2.4.7); never bare outline:none */
:where(button,a,input,textarea,select,summary,[role="button"],[tabindex]:not([tabindex="-1"])):focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
/* /mobius-ui:Focus */

/* ── TopBar ─────────────────────────────────────────────────────────────── */
/* mobius-ui:Header v1 — keep in sync; library candidate. Diverge below the marker only. */
.nt-topbar {
  /* top-pinned bar: pad past the notch/status bar on notched phones */
  padding: max(12px, var(--nt-safe-top)) max(18px, var(--nt-safe-right)) 0 max(18px, var(--nt-safe-left));
  background: var(--bg); z-index: 5;
  flex: 0 0 auto;
}
.nt-topbar-inner {
  width: 100%; max-width: var(--nt-rail); margin: 0 auto;
  padding-bottom: 12px;
  display: flex; align-items: center; gap: 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--border) 72%, transparent);
}
/* Brand mark — the app's real icon, rounded and sized to the search row */
.nt-brand-icon {
  width: 32px; height: 32px; flex-shrink: 0;
  border-radius: 8px; object-fit: cover; display: block;
}
/* Accent-dot fallback when the install has no custom icon (route 404s) */
.nt-brand-fallback {
  width: 32px; height: 32px; flex-shrink: 0;
  display: inline-flex;
  align-items: center; justify-content: center;
  font-size: 32px; font-weight: 700; line-height: 1;
  color: var(--accent); user-select: none;
}
.nt-app-title {
  margin: 0; min-width: 0;
  color: var(--text);
  font-size: 20px; line-height: 1; font-weight: 700; letter-spacing: 0;
}
/* Search field — quiet inset, centered in the free header space */
.nt-search-wrap {
  flex: 1 1 0; min-width: 0; max-width: 460px; min-height: 44px; margin: 0 auto;
  display: flex; align-items: center; gap: 9px;
  padding: 0 12px; border-radius: 11px;
  border: 1px solid transparent;
  background: var(--surface-2, var(--surface)); color: var(--muted);
  transition: border-color 0.15s ease, background 0.15s ease;
}
.nt-search {
  flex: 1; min-width: 0;
  min-height: 44px;
  padding: 0; border: 0; border-radius: 0;
  background: transparent; color: var(--text);
  /* 16px stops iOS Safari zoom-on-focus (don't drop below on a focusable field) */
  font-size: 16px; font-family: var(--font); line-height: 1;
}
.nt-search:focus, .nt-search:focus-visible { outline: none; }
.nt-search-wrap:focus-within {
  border-color: var(--focus-edge, color-mix(in srgb, var(--text) 40%, var(--border)));
  background: var(--surface);
}
.nt-search::placeholder { color: color-mix(in srgb, var(--text) 14%, var(--muted)); }
.nt-search-clear {
  min-width: 44px; min-height: 44px; margin: 0 -8px 0 0; padding: 0 8px;
  border: 0; border-radius: 8px; background: transparent;
  color: var(--text); font: 650 12.5px/1 var(--font); cursor: pointer;
  -webkit-tap-highlight-color: transparent; touch-action: manipulation;
  transition: background 0.12s ease;
}
@media (hover: hover) {
  .nt-search-clear:hover { background: var(--nt-hover); }
}
/* Notes | Folders switch */
.nt-views {
  position: relative; display: grid; grid-template-columns: 1fr 1fr; flex: 0 0 auto; padding: 3px;
  border-radius: 11px; background: var(--surface-2, var(--surface));
}
/* One highlight that slides between the two, instead of two that blink. */
.nt-views::before {
  content: ''; position: absolute; top: 3px; bottom: 3px; left: 3px; width: calc(50% - 3px);
  border-radius: 8px; background: var(--bg);
  transition: transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.nt-views:has(> :last-child.is-active)::before { transform: translateX(100%); }
.nt-view-btn {
  position: relative; min-height: 38px; padding: 0 12px;
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  border: 0; border-radius: 8px; background: transparent; color: var(--nt-quiet);
  font: 550 13.5px/1 var(--font); cursor: pointer;
  -webkit-tap-highlight-color: transparent; touch-action: manipulation;
  transition: color 0.14s ease;
}
.nt-view-btn.is-active { color: var(--text); }
@media (hover: hover) { .nt-view-btn:hover { color: var(--text); } }
.nt-new-note-btn {
  width: 44px; height: 44px; flex: 0 0 auto;
  border-radius: 11px;
  border: none; background: var(--strong-fill, var(--text)); color: var(--strong-fg, var(--bg));
  display: inline-flex; align-items: center; justify-content: center;
  cursor: pointer; font-family: var(--font);
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation; user-select: none;
  transition: opacity 0.14s ease, transform 0.12s ease;
}
@media (hover: hover) { .nt-new-note-btn:hover { opacity: 0.86; } }
.nt-new-note-btn:active { transform: scale(0.94); }
@media (max-width: 720px) {
  /* One row: the icon already says which app this is. While you search, the field
     takes the space of the view switch. */
  .nt-topbar { padding-top: max(8px, var(--nt-safe-top)); padding-left: max(12px, var(--nt-safe-left)); padding-right: max(12px, var(--nt-safe-right)); }
  .nt-topbar-inner { gap: 8px; padding-bottom: 8px; }
  .nt-app-title { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .nt-search-wrap { max-width: none; }
  .nt-views { width: 94px; overflow: hidden; transition: width 0.18s ease, margin 0.18s ease, opacity 0.12s ease; }
  .nt-view-btn { padding: 0; }
  .nt-view-btn span { display: none; }
  .nt-search-wrap:focus-within + .nt-views { width: 0; padding-left: 0; padding-right: 0; margin-left: -8px; opacity: 0; pointer-events: none; }
}
/* /mobius-ui:Header */

/* ── Loading / Empty ────────────────────────────────────────────────────── */
.nt-spinner {
  width: 22px; height: 22px; border-radius: 50%;
  border: 2px solid color-mix(in srgb, var(--accent) 22%, transparent);
  border-top-color: var(--accent);
  animation: nt-spin 0.7s linear infinite;
}
@keyframes nt-spin { to { transform: rotate(360deg); } }
.nt-loading-grid {
  box-sizing: border-box;
  padding: 18px max(18px, var(--nt-safe-right)) max(72px, calc(52px + var(--nt-safe-bottom))) max(18px, var(--nt-safe-left));
  max-width: calc(var(--nt-rail) + 36px); margin: 0 auto;
}
.nt-loading-label {
  display: inline-flex; align-items: center; gap: 9px;
  margin: 4px 4px 12px;
  color: var(--muted); font-size: 13px; font-weight: 600;
}
.nt-skeleton-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 228px), 1fr));
  gap: 12px; align-items: start;
}
.nt-skeleton-card {
  min-height: 128px; border-radius: 16px;
  border: 1px solid var(--border);
  background: var(--surface);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--text) 5%, transparent),
              0 4px 8px color-mix(in srgb, var(--text) 6%, transparent);
  padding: 16px;
}
.nt-skeleton-line {
  display: block; height: 10px; border-radius: 999px;
  background: color-mix(in srgb, var(--muted) 18%, transparent);
  margin-bottom: 10px;
}
.nt-skeleton-line.is-title {
  width: 72%; height: 13px;
  background: color-mix(in srgb, var(--text) 18%, transparent);
}
.nt-skeleton-line.is-short { width: 44%; }
/* mobius-ui:Empty v1 — keep in sync; library candidate. Diverge below the marker only. */
.nt-empty {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  min-height: 100%;
  gap: 0; padding: clamp(40px, 12vh, 120px) 24px; text-align: center; color: var(--muted);
}
.nt-empty-icon {
  width: 56px; height: 56px; border-radius: 16px;
  display: grid; place-items: center;
  margin-bottom: 16px;
  background: var(--surface-2, var(--surface));
  color: color-mix(in srgb, var(--muted) 74%, transparent);
}
.nt-empty-msg {
  margin: 0 0 6px;
  font-size: 17px; line-height: 1.2; font-weight: 650; color: var(--text);
}
.nt-empty-hint {
  max-width: 270px;
  font-size: 13.5px; line-height: 1.5; color: var(--muted);
}
.nt-empty-action {
  position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  width: fit-content; min-height: var(--card-action-height, 36px); padding: 0 var(--card-action-pad, 16px);
  border-radius: var(--card-action-radius, 9px);
  font: 600 var(--card-action-font, 14px)/1.2 var(--font); white-space: nowrap; cursor: pointer;
  margin-top: 18px; min-width: var(--card-action-min-width, 104px);
  border: 1px solid var(--btn-edge, color-mix(in srgb, var(--text) 12%, transparent));
  background: var(--btn-fill, var(--surface-2)); color: var(--text);
  -webkit-tap-highlight-color: transparent; touch-action: manipulation;
  transition: background 0.14s ease, transform 0.12s ease;
}
@media (hover: hover) { .nt-empty-action:hover { background: var(--btn-fill-hover, color-mix(in srgb, var(--text) 12%, var(--surface-2))); } }
.nt-empty-action:active { transform: scale(0.97); }
.nt-empty-action--secondary {
  border-color: var(--border); background: transparent;
}
@media (hover: hover) { .nt-empty-action--secondary:hover { background: var(--nt-hover, var(--hover-wash, color-mix(in srgb, var(--text) 6%, transparent))); } }
/* /mobius-ui:Empty */

/* ── Wall ───────────────────────────────────────────────────────────────── */
.nt-grid-wrap {
  padding: 18px max(18px, var(--nt-safe-right)) max(72px, calc(52px + var(--nt-safe-bottom))) max(18px, var(--nt-safe-left));
  max-width: calc(var(--nt-rail) + 36px); margin: 0 auto;
}
@media (max-width: 560px) {
  .nt-grid-wrap { padding-left: max(12px, var(--nt-safe-left)); padding-right: max(12px, var(--nt-safe-right)); }
}
.nt-section { margin-bottom: 26px; }
/* mobius-ui:SectionHead v1 — keep in sync; library candidate. */
.nt-section-head {
  font-size: 13px; line-height: 1; font-weight: 650; letter-spacing: 0;
  color: var(--nt-quiet);
  margin: 4px 4px 12px; user-select: none;
}
/* /mobius-ui:SectionHead */
/* Tiles are measured and placed by Masonry.jsx. They glide only once the reader
   has acted (.is-live), and never on their own first paint (.is-settled). */
.nt-masonry { position: relative; }
.nt-masonry.is-live { transition: height 0.2s ease; }
.nt-tile { position: absolute; top: 0; left: 0; }
.nt-masonry.is-live .nt-tile.is-settled { transition: top 0.22s cubic-bezier(0.2, 0.8, 0.2, 1), left 0.22s cubic-bezier(0.2, 0.8, 0.2, 1); }
.nt-tile:has(.is-editing) { z-index: 2; }

/* ── Card ───────────────────────────────────────────────────────────────── */
/* mobius-ui:Card v1 — keep in sync; library candidate. Diverge below the marker only. */
.nt-card {
  --nt-card-bg: var(--surface);
  position: relative;
  border-radius: 14px;
  background: var(--nt-card-bg); border: 1px solid var(--border);
  transition: border-color 0.16s ease, background-color 0.16s ease;
}
@media (hover: hover) {
  .nt-card:not(.is-editing):hover { border-color: color-mix(in srgb, var(--text) 34%, var(--nt-card-bg)); }
}
.nt-card-body {
  cursor: text; padding: 14px 14px 4px; border-radius: 13px 13px 0 0;
  display: flex; flex-direction: column; gap: 10px;
  -webkit-tap-highlight-color: transparent; touch-action: manipulation;
}
.nt-card-body:focus-visible { outline: none; }
.nt-card:has(> .nt-card-body:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
.nt-card.is-locked .nt-card-body { cursor: default; }
.nt-card-main { min-width: 0; display: flex; flex-direction: column; gap: 6px; }
/* Title and text share their size and line height with the in-card editor, so
   nothing shifts when a card turns editable. */
.nt-card-title, .nt-card .nt-title-input {
  font-size: 15px; line-height: 1.35; font-weight: 650; color: var(--text);
  overflow-wrap: anywhere;
}
.nt-card-preview, .nt-card .nt-cm-host .cm-scroller {
  font-size: 14px; line-height: 1.5; font-weight: 400;
}
.nt-card-preview {
  color: color-mix(in srgb, var(--text) 90%, var(--muted));
  display: -webkit-box; -webkit-line-clamp: 12; -webkit-box-orient: vertical;
  overflow: hidden;
}
.nt-card-empty {
  font-size: 14px; line-height: 1.5; color: var(--nt-quiet);
}
.nt-card-thumbs {
  display: grid; gap: 4px;
  margin: -14px -14px 0; border-radius: 13px 13px 0 0; overflow: hidden;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.nt-card-thumbs--1 { grid-template-columns: minmax(0, 1fr); }
.nt-card-thumb {
  aspect-ratio: 1 / 1; min-width: 0;
  background: color-mix(in srgb, var(--text) 8%, transparent);
}
.nt-card-thumb img {
  width: 100%; height: 100%; object-fit: cover; display: block;
  /* Render an already-stored Ultra HDR image (gain-map JPEG) as SDR. Without
     this, Chrome on Android promotes the display surface to HDR while the image
     is painted and tone-shifts the whole shell+app background — visible to the
     eye, invisible to screenshots. Supported Chrome 136+/Android; ignored
     elsewhere. New uploads are already flattened to SDR at attach time; this
     covers images stored before that fix. */
  dynamic-range-limit: standard;
}
.nt-card-thumbs--1 .nt-card-thumb { aspect-ratio: 4 / 3; }
.nt-card-thumb.is-wide { grid-column: span 2; aspect-ratio: 2 / 1; }
/* /mobius-ui:Card */

/* The bottom line: quiet facts at rest, the card's tools when it is pointed at. */
.nt-card-bar { display: grid; padding: 0 6px 5px; }
.nt-card-bar > * { grid-area: 1 / 1; min-width: 0; min-height: 32px; transition: opacity 0.12s ease; }
.nt-card-meta {
  display: flex; align-items: center; gap: 8px; padding: 0 8px;
  color: var(--nt-quiet); font: 450 12px/1 var(--font);
  /* A faded-out line still paints above the tools and would take their clicks. */
  pointer-events: none;
}
.nt-card-folder { display: inline-flex; align-items: center; gap: 4px; min-width: 0; }
.nt-card-folder span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.3; }
.nt-card-meta svg { flex: 0 0 auto; }
.nt-card-date { margin-left: auto; flex: 0 0 auto; }
.nt-card-tools { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); align-items: center; opacity: 0; pointer-events: none; }
.nt-tool-anchor { display: flex; }
.nt-card--tools .nt-card-tools, .nt-card:has(.nt-card-tools :focus-visible) .nt-card-tools { opacity: 1; pointer-events: auto; }
.nt-card--tools .nt-card-meta, .nt-card:has(.nt-card-tools :focus-visible) .nt-card-meta { opacity: 0; }
@media (hover: hover) {
  .nt-card:hover .nt-card-tools { opacity: 1; pointer-events: auto; }
  .nt-card:hover .nt-card-meta { opacity: 0; }
}

/* ── Editing inside a card ──────────────────────────────────────────────── */
.nt-card.is-editing {
  border-color: color-mix(in srgb, var(--text) 52%, var(--nt-card-bg));
  box-shadow: 0 6px 20px color-mix(in srgb, #000 34%, transparent);
  outline: none;
}
.nt-card-edit { padding: 14px 14px 6px; display: flex; flex-direction: column; gap: 6px; }
.nt-card { --nt-h1: 1.14em; --nt-h2: 1.07em; --nt-h3: 1em; }
.nt-card .nt-cm-host .cm-editor { height: auto; }
.nt-card .nt-cm-host .cm-content { padding: 0; min-height: 42px; }
.nt-card .nt-cm-host .cm-scroller { overscroll-behavior: auto; }
/* Sticks to the bottom of the screen while a long card is being written in. */
.nt-card-dock {
  position: sticky; bottom: 0; z-index: 1;
  padding: 2px 6px 6px; border-radius: 0 0 13px 13px;
  background: var(--nt-card-bg);
}
.nt-card-dock-foot { display: flex; align-items: center; gap: 4px; min-height: 36px; }
.nt-card.is-locked .nt-card-dock-foot { padding-left: 8px; }
.nt-writing-tools { display: flex; align-items: center; flex: 0 1 auto; min-width: 0; }
.nt-card .nt-writing-tools { flex: 0 1 180px; }
.nt-card .nt-writing-tools .nt-icon-btn { flex: 1 1 0; min-width: 0; }
.nt-touch-only { display: none; }
@media (pointer: coarse) { .nt-touch-only { display: flex; } }
.nt-card-dock-note {
  flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: 5px;
  color: var(--nt-quiet); font: 450 12px/1.3 var(--font);
}
.nt-card-dock-note span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nt-card-dock-foot .nt-status { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; padding: 0; text-align: right; }
.nt-done-btn {
  min-height: 44px; padding: 0 12px; flex: 0 0 auto;
  border: 0; border-radius: 8px; background: transparent; color: var(--text);
  font: 650 13.5px/1 var(--font); cursor: pointer;
  -webkit-tap-highlight-color: transparent; touch-action: manipulation;
}
.nt-done-btn:disabled { color: var(--nt-quiet); cursor: default; }
@media (hover: hover) { .nt-done-btn:not(:disabled):hover { background: var(--nt-hover); } }

/* note-preview: prose styles for rendered markdown in card previews */
.note-preview p { margin: 0 0 6px; }
.nt-card .note-preview > :last-child, .note-preview p:last-child { margin-bottom: 0; }
.note-preview u { text-underline-offset: 2px; }
.note-preview blockquote { margin: 0 0 6px; padding-left: 10px; border-left: 2px solid color-mix(in srgb, var(--text) 26%, transparent); }
.note-preview h1, .note-preview h2, .note-preview h3 { font-size: var(--nt-h3, 1em); line-height: 1.3; font-weight: 700; margin: 0 0 4px; }
.note-preview h1 { font-size: var(--nt-h1, 1em); }
.note-preview h2 { font-size: var(--nt-h2, 1em); }
.note-preview code { font-family: var(--mono); font-size: 12px; background: var(--nt-code); border-radius: 4px; padding: 1px 4px; }
.note-preview pre { margin: 0 0 6px; padding: 8px 10px; border-radius: 8px; background: var(--nt-code); overflow: hidden; }
.note-preview pre code { padding: 0; background: none; font-size: 12.5px; }
.note-preview hr { height: 1px; margin: 10px 0; border: 0; background: color-mix(in srgb, var(--text) 18%, transparent); }
.note-preview ul, .note-preview ol { margin: 0 0 6px; padding-left: 18px; }
.note-preview li { margin-bottom: 2px; }
.note-preview li:has(> input[type="checkbox"]) {
  list-style: none;
  margin-left: -18px;
  display: flex;
  align-items: flex-start;
  gap: 8px;
}
.note-preview li:has(> input[type="checkbox"]:checked) { color: var(--nt-quiet); text-decoration: line-through; }
.note-preview li:has(> input[type="checkbox"])::marker { content: ""; }
.note-preview input[type="checkbox"] {
  flex: 0 0 auto; margin: 2.5px 0 0;
  /* The rendered box is disabled markup; the card handles its clicks. */
  pointer-events: none;
}
/* One checkbox for the card and the editor, so opening a list changes nothing. */
.note-preview input[type="checkbox"], .nt-cm-checkbox {
  appearance: none; box-sizing: border-box; width: 16px; height: 16px; opacity: 1;
  display: inline-grid; place-content: center;
  border: 1.5px solid color-mix(in srgb, var(--text) 52%, transparent); border-radius: 4px;
  background: transparent; color: var(--bg);
}
.note-preview input[type="checkbox"]:checked, .nt-cm-checkbox:checked {
  border-color: transparent; background: color-mix(in srgb, var(--text) 62%, transparent);
}
.note-preview input[type="checkbox"]:checked::before, .nt-cm-checkbox:checked::before {
  content: ''; width: 4px; height: 8px; margin-top: -2px;
  border: solid currentColor; border-width: 0 2px 2px 0; transform: rotate(45deg);
}
.nt-card:not(.is-locked) .note-preview li:has(> input[type="checkbox"]) { cursor: pointer; }

/* ── Icon buttons ─────────────────────────────────────────────── */
/* mobius-ui:Button v1 — keep in sync; library candidate. Diverge below the marker only. */
.nt-icon-btn {
  width: 44px; height: 44px;
  display: inline-flex; align-items: center; justify-content: center;
  border: none; border-radius: 8px;
  background: transparent; color: color-mix(in srgb, var(--text) 78%, var(--muted));
  cursor: pointer; font-size: 14px;
  opacity: 1; font-family: var(--font);
  -webkit-tap-highlight-color: transparent; touch-action: manipulation;
  transition: background 0.12s ease, transform 0.1s ease;
}
.nt-icon-btn.is-active { background: color-mix(in srgb, var(--text) 14%, transparent); color: var(--text); }
.nt-icon-btn.is-danger { color: var(--nt-danger-ink); }
.nt-icon-btn:disabled,
.nt-icon-btn:disabled:hover {
  background: transparent;
  cursor: default;
  color: color-mix(in srgb, var(--text) 40%, var(--muted));
  opacity: 0.68;
  transform: none;
}
@media (hover: hover) {
  .nt-icon-btn:hover { background: var(--nt-hover); }
}
/* A mouse needs less room than a finger; touch keeps the full 44px. */
@media (hover: hover) and (pointer: fine) {
  .nt-icon-btn { width: 34px; height: 34px; }
  .nt-card .nt-icon-btn, .nt-row .nt-icon-btn { width: 30px; height: 30px; }
  .nt-card-dock-foot .nt-done-btn { min-height: 32px; }
}
.nt-card-tools .nt-icon-btn { width: 100%; min-width: 0; }
.nt-tool-anchor .nt-icon-btn { flex: 1 1 0; }
.nt-card .nt-editor-actions .nt-icon-btn { flex: 1 1 0; min-width: 0; }
.nt-icon-btn:active { transform: scale(0.93); }
.nt-icon-btn:disabled:active { transform: none; }
/* keyboard focus ring comes from the shared mobius-ui:Focus block above */
/* /mobius-ui:Button */

/* ── ColorPicker ────────────────────────────────────────────────────────── */
.nt-color-picker {
  position: fixed; z-index: 60;
  display: grid; grid-template-columns: repeat(4, 44px); gap: 4px;
  max-width: calc(100vw - 24px); padding: 8px;
  background: var(--surface-2, var(--surface));
  border: 1px solid var(--border); border-radius: 14px;
  box-shadow: 0 8px 24px color-mix(in srgb, #000 36%, transparent);
}
/* A 44px target drawn as a 32px dot. */
.nt-swatch {
  position: relative; width: 44px; height: 44px; border-radius: 50%;
  display: grid; place-items: center;
  cursor: pointer; padding: 0; color: #101010;
  border: 6px solid transparent; background-clip: padding-box;
  -webkit-tap-highlight-color: transparent; touch-action: manipulation;
  transition: transform 0.1s ease;
}
.nt-swatch::after {
  content: ""; position: absolute; inset: 0; border-radius: 50%;
  border: 1px solid color-mix(in srgb, var(--text) 30%, transparent);
}
.nt-swatch.is-current::after { inset: -4px; border: 2px solid var(--text); }
.nt-swatch--default { background-color: var(--surface); color: var(--text); }
.nt-swatch:active { transform: scale(0.92); }

/* ── FolderPicker ───────────────────────────────────────────────────────── */
.nt-folder-picker {
  position: fixed; z-index: 60;
  display: flex; flex-direction: column;
  background: var(--surface-2, var(--surface)); color: var(--text);
  border: 1px solid var(--border); border-radius: 14px; overflow: hidden;
  box-shadow: 0 8px 24px color-mix(in srgb, #000 36%, transparent);
  font-family: var(--font); outline: none;
}
.nt-folder-query {
  flex: 0 0 auto; width: 100%; min-height: 46px; padding: 0 14px;
  border: 0; border-bottom: 1px solid var(--border); background: transparent;
  color: var(--text); font: 400 16px/1 var(--font);
}
.nt-folder-query:focus, .nt-folder-query:focus-visible { outline: none; }
.nt-folder-query::placeholder { color: var(--muted); }
.nt-folder-options { overflow-y: auto; overscroll-behavior: contain; padding: 6px; scrollbar-width: none; }
.nt-folder-options:empty { display: none; }
.nt-folder-options::-webkit-scrollbar { display: none; }
.nt-folder-heading { padding: 8px 8px 5px; color: var(--nt-quiet, var(--muted)); font-size: 12px; line-height: 1.2; font-weight: 600; }
.nt-folder-option {
  display: flex; align-items: center; gap: 9px; min-height: 36px; padding: 0 8px;
  border-radius: 8px; font-size: 14px; line-height: 1.3; cursor: pointer;
}
.nt-folder-option svg { flex: 0 0 auto; }
.nt-folder-option span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nt-folder-option.is-active { background: color-mix(in srgb, var(--text) 10%, transparent); }
@media (pointer: coarse) { .nt-folder-option { min-height: 46px; font-size: 15px; } }
.nt-folder-layer.is-sheet { position: fixed; inset: 0; z-index: 60; background: color-mix(in srgb, #000 46%, transparent); }
.is-sheet .nt-folder-picker {
  left: 0; right: 0; bottom: 0; max-height: 72vh; border-width: 1px 0 0; border-radius: 18px 18px 0 0;
  padding-bottom: var(--mobius-safe-bottom, env(safe-area-inset-bottom, 0px));
  animation: nt-toast-in 0.2s cubic-bezier(0.16, 1, 0.3, 1) both;
}
.nt-color-picker, .nt-folder-picker { animation: nt-fade-in 0.12s ease-out; }

/* ── Folder view ────────────────────────────────────────────────────────── */
.nt-folders { flex: 1; min-height: 0; display: flex; width: 100%; max-width: calc(var(--nt-rail) + 36px); margin: 0 auto; }
.nt-tree { flex: 1; min-width: 0; padding: 12px max(10px, var(--nt-safe-right)) max(40px, var(--nt-safe-bottom)) max(10px, var(--nt-safe-left)); }
.nt-root.is-wide .nt-tree { flex: 0 0 312px; border-right: 1px solid color-mix(in srgb, var(--border) 72%, transparent); }
.nt-tree.is-drop { background: color-mix(in srgb, var(--text) 4%, transparent); }
.nt-rows { list-style: none; margin: 0; padding: 0; }
.nt-row { position: relative; display: flex; align-items: center; border-radius: 9px; --nt-depth: 0; }
.nt-depth-1 { --nt-depth: 1; } .nt-depth-2 { --nt-depth: 2; } .nt-depth-3 { --nt-depth: 3; }
.nt-depth-4 { --nt-depth: 4; } .nt-depth-5 { --nt-depth: 5; } .nt-depth-6 { --nt-depth: 6; }
.nt-row-main {
  flex: 1; min-width: 0; min-height: 44px;
  display: flex; align-items: center; gap: 8px;
  padding: 0 10px 0 calc(8px + var(--nt-depth) * 20px);
  border: 0; border-radius: 9px; background: transparent; color: var(--text);
  font: 450 14.5px/1.3 var(--font); text-align: left; cursor: pointer;
  -webkit-tap-highlight-color: transparent; touch-action: manipulation;
}
.nt-row:not(.is-folder) .nt-row-main { padding-left: calc(30px + var(--nt-depth) * 20px); }
div.nt-row-main { cursor: default; }
.nt-row-chevron { flex: 0 0 14px; height: 14px; color: var(--nt-quiet); transition: transform 0.14s ease; }
.nt-row-chevron svg, .nt-row-icon svg { display: block; }
.nt-row-chevron.is-open { transform: rotate(90deg); }
.nt-row-icon { flex: 0 0 auto; color: var(--nt-quiet); }
.nt-row-icon[class*="nt-ink--"] { color: color-mix(in srgb, var(--nt-note-tone) 84%, var(--text)); }
.nt-row-main > svg { flex: 0 0 auto; color: var(--nt-quiet); }
.nt-row-name { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nt-row:not(.is-folder) .nt-row-name { flex: 1 1 auto; }
.is-folder .nt-row-name { font-weight: 600; }
.nt-row-count, .nt-row-trail { color: var(--nt-quiet); font-size: 12px; font-weight: 450; }
.nt-row-trail { flex: 0 1 auto; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nt-row-empty { min-height: 34px; padding-left: calc(30px + var(--nt-depth) * 20px); color: var(--nt-quiet); font-size: 13px; }
.nt-row.is-current { background: var(--sel-fill, var(--surface-2)); }
.nt-row.is-current .nt-row-name { font-weight: 600; }
.nt-row.is-drop { box-shadow: inset 0 0 0 1.5px var(--accent); }
/* A folder's actions show on hover, on keyboard focus, and on the folder last tapped. */
.nt-row-tools { display: none; flex: 0 0 auto; padding-right: 3px; }
.nt-row.is-selected .nt-row-tools, .nt-row:focus-within .nt-row-tools { display: flex; }
@media (hover: hover) {
  .nt-row:hover { background: var(--nt-hover); }
  .nt-row:hover .nt-row-tools { display: flex; }
  .nt-row.is-selected:not(:hover):not(:focus-within) .nt-row-tools { display: none; }
}
@media (hover: hover) and (pointer: fine) { .nt-row-main { min-height: 34px; font-size: 14px; } }
@media (hover: none) {
  .nt-row .nt-icon-btn { width: 40px; }
  /* Room for a nested folder's name beside its finger-sized buttons. */
  .nt-root.is-wide .nt-tree { flex-basis: 360px; }
}
.nt-name-field {
  flex: 1; min-width: 0; height: 30px; padding: 0 7px; margin-left: -8px;
  border: 1px solid var(--focus-edge, color-mix(in srgb, var(--text) 40%, var(--border))); border-radius: 7px;
  background: var(--bg); color: var(--text); font: 450 16px/1 var(--font);
}
.nt-name-field:focus-visible { outline: none; }
@media (hover: hover) and (pointer: fine) { .nt-name-field { font-size: 14px; } }
.nt-new-folder {
  display: flex; align-items: center; gap: 8px; min-height: 44px; margin-top: 4px; padding: 0 10px 0 30px; width: 100%;
  border: 0; border-radius: 9px; background: transparent; color: var(--nt-quiet);
  font: 450 14px/1 var(--font); text-align: left; cursor: pointer;
  -webkit-tap-highlight-color: transparent; touch-action: manipulation;
}
@media (hover: hover) { .nt-new-folder:hover { background: var(--nt-hover); color: var(--text); } }
.nt-tree-hint, .nt-page-hint { margin: 0; color: var(--nt-quiet); font-size: 14px; line-height: 1.5; }
.nt-tree-hint { padding: 12px; }
.nt-page-pane { flex: 1; min-width: 0; display: flex; }
.nt-page-hint { margin: auto; padding: 24px; }
.nt-page-cover { position: absolute; inset: 0; z-index: 20; display: flex; background: var(--bg); padding-top: var(--nt-safe-top); animation: nt-page-in 0.2s cubic-bezier(0.2, 0.8, 0.2, 1); }
@keyframes nt-page-in { from { opacity: 0; transform: translateX(18px); } }
@keyframes nt-fade-in { from { opacity: 0; } }

/* ── ConfirmModal ───────────────────────────────────────────────────────── */
/* mobius-ui:Sheet v1 — keep in sync; library candidate. Diverge below the marker only. */
.nt-modal-scrim {
  position: fixed; inset: 0; z-index: 50;
  display: flex; align-items: center; justify-content: center; padding: 20px;
  overscroll-behavior: contain;
  background: color-mix(in srgb, #000 46%, transparent);
}
.nt-modal {
  width: 100%; max-width: 360px;
  max-height: calc(100% - 40px); overflow-y: auto;
  background: var(--surface);
  border: 1px solid var(--border); border-radius: 16px; padding: 20px;
  box-shadow: 0 4px 8px color-mix(in srgb, var(--text) 22%, transparent);
}
.nt-modal-title {
  font-size: 16px; font-weight: 650; color: var(--text);
  margin: 0 0 8px; user-select: none;
}
.nt-modal-msg {
  font-size: 14px; color: var(--muted); line-height: 1.5; margin: 0 0 18px;
}
.nt-modal-actions { display: flex; flex-wrap: wrap; gap: 10px; justify-content: flex-end; }
.nt-modal-btn {
  position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  width: fit-content; min-height: var(--card-action-height, 36px); padding: 0 var(--card-action-pad, 16px);
  border-radius: var(--card-action-radius, 9px);
  font: 600 var(--card-action-font, 14px)/1.2 var(--font); white-space: nowrap; cursor: pointer;
  -webkit-tap-highlight-color: transparent; touch-action: manipulation;
  transition: transform 0.1s ease;
}
.nt-modal-btn:active { transform: scale(0.97); }
.nt-modal-cancel {
  border: 1px solid var(--border); background: transparent; color: var(--text);
}
.nt-modal-confirm {
  border: 1px solid var(--btn-edge, color-mix(in srgb, var(--text) 12%, transparent)); background: var(--btn-fill, var(--surface-2)); color: var(--text);
}
.nt-modal-confirm.is-danger {
  border-color: transparent; background: var(--danger-fill, var(--danger)); color: var(--accent-fg);
}
/* /mobius-ui:Sheet */

/* ── Note page ──────────────────────────────────────────────────────────── */
.nt-page { flex: 1; min-width: 0; display: flex; flex-direction: column; background: var(--bg); outline: none; }
/* Beside the tree, the page's color runs on to the edge of the window. */
.nt-page-pane .nt-page { position: relative; }
.nt-page-pane .nt-page::after {
  content: ''; position: absolute; top: 0; bottom: 0; left: 100%; width: 50vw; background: inherit;
}
.nt-page-bar {
  flex: 0 0 auto; min-height: 52px; padding: 4px 10px;
  display: flex; align-items: center; gap: 4px;
}
.nt-page-trail {
  min-width: 0; padding-left: 8px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--nt-quiet); font-size: 13px;
}
.nt-page-bar .nt-editor-actions { margin-left: auto; }
.nt-editor-actions { display: flex; align-items: center; gap: 2px; min-width: 0; }
.nt-card .nt-editor-actions { gap: 0; }
@media (max-width: 560px) {
  .nt-page-bar { padding: 4px; gap: 0; }
  .nt-page-bar .nt-editor-actions { flex: 1; gap: 0; justify-content: flex-end; }
  .nt-page-bar .nt-icon-btn { flex: 0 1 44px; min-width: 0; }
  .nt-page-trail { display: none; }
}
.nt-page-bar .nt-writing-tools { margin-left: auto; }
.nt-page-bar .nt-writing-tools + .nt-editor-actions {
  position: relative; margin-left: 6px; padding-left: 8px;
}
.nt-page-bar .nt-writing-tools + .nt-editor-actions::before {
  content: ''; position: absolute; left: 0; top: calc(50% - 9px); width: 1px; height: 18px;
  background: color-mix(in srgb, var(--text) 18%, transparent);
}
/* On a phone the writing tools rest at the bottom, just above the keyboard. */
.nt-page-tools {
  flex: 0 0 auto; padding: 2px max(8px, var(--nt-safe-right)) max(2px, var(--nt-safe-bottom)) max(8px, var(--nt-safe-left));
  border-top: 1px solid color-mix(in srgb, var(--text) 11%, transparent);
}
.nt-page-tools .nt-writing-tools { max-width: 420px; margin: 0 auto; justify-content: space-between; }
.nt-page-tools .nt-icon-btn { width: 52px; height: 46px; }
.nt-page-scroll { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none; }
.nt-page-scroll::-webkit-scrollbar { display: none; }
.nt-page-column { max-width: calc(var(--nt-measure) + 48px); margin: 0 auto; padding: 22px 24px 0; }
.nt-page-meta {
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; margin: 10px 0 20px;
  color: var(--nt-quiet); font: 450 12.5px/1.4 var(--font);
}
.nt-locked-tag { display: inline-flex; align-items: center; gap: 5px; color: var(--text); font-weight: 600; }
.nt-page .nt-cm-host .cm-editor { height: auto; }
.nt-page .nt-cm-host .cm-content { padding: 0 0 34vh; max-width: none; }
.nt-title-input {
  display: block; width: 100%; margin: 0; padding: 0; border: 0; resize: none; overflow: hidden;
  field-sizing: content;
  background: transparent; color: var(--text);
  font-family: var(--font); letter-spacing: 0;
}
/* A locked note can't be given a title, so it doesn't ask for one. */
.is-locked .nt-title-input:placeholder-shown { display: none; }
.nt-page .nt-title-input { font-size: clamp(25px, 4vw, 32px); line-height: 1.2; font-weight: 700; }
/* The caret marks the focused title and body, as in any text page. */
.nt-title-input:focus, .nt-title-input:focus-visible { outline: none; }
.nt-title-input::placeholder { color: color-mix(in srgb, var(--muted) 82%, transparent); }
.nt-title-input[readonly] { cursor: default; }
/* Touch fields stay at 16px so iOS never zooms the app on focus. */
@media (pointer: coarse) {
  .nt-card .nt-title-input, .nt-card .nt-cm-host .cm-scroller { font-size: 16px; }
}
.nt-cm-host { min-width: 0; }
.nt-cm-host .cm-scroller {
  overflow-x: hidden;
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.nt-cm-host .cm-scroller::-webkit-scrollbar { display: none; width: 0; height: 0; }
.nt-cm-bullet { display: inline-block; min-width: .36em; }
.nt-cm-host .cm-line {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.nt-cm-checkbox-hit {
  position: relative; width: 44px; height: 44px; margin-right: 2px;
  display: inline-flex; align-items: center; justify-content: center;
  vertical-align: middle; cursor: pointer;
  -webkit-tap-highlight-color: transparent; touch-action: manipulation;
}
.nt-cm-checkbox { margin: 0; cursor: pointer; }
.nt-page .nt-cm-checkbox { width: 18px; height: 18px; }
/* In a card, and with a mouse, rows keep the preview's height; a finger still gets
   a wider target around the box. */
.nt-card .nt-cm-checkbox-hit { width: 24px; height: 1lh; margin: 0; justify-content: flex-start; vertical-align: top; }
.nt-card .nt-cm-checkbox-hit::before { content: ''; position: absolute; inset: -2px -4px -2px -14px; }
@media (hover: hover) and (pointer: fine) {
  .nt-page .nt-cm-checkbox-hit { width: 27px; height: 1lh; margin: 0; justify-content: flex-start; vertical-align: top; }
}
/* ── Formulas ───────────────────────────────────────────────────────────── */
.nt-math .katex { font-size: 1.1em; }
.nt-math.is-block {
  display: block; margin: 6px 0; padding: 2px 0; text-align: center; text-indent: 0;
  overflow-x: auto; overflow-y: hidden; scrollbar-width: none;
}
.nt-math.is-block::-webkit-scrollbar { display: none; }
.nt-cm-host .cm-line .nt-math.is-block { display: inline-block; width: 100%; vertical-align: top; margin: 0; }
/* A formula wider than its card scrolls sideways, fading at the end that continues.
   Without overflow the timeline is idle and nothing is masked. */
@supports (animation-timeline: scroll(self inline)) {
  .nt-math.is-block:not(.is-live) { animation: nt-math-fade linear; animation-timeline: scroll(self inline); }
}
@keyframes nt-math-fade {
  from { mask-image: linear-gradient(to left, transparent, #000 28px); }
  to { mask-image: linear-gradient(to right, transparent, #000 28px); }
}
.nt-math .katex-display { margin: 0; }
.nt-math.is-error { color: var(--nt-danger-ink); font-family: var(--mono); font-size: 0.9em; white-space: pre-wrap; }
/* A command half typed has nothing to show yet. */
.nt-math-tip.is-error { display: none; }
.nt-math.is-stale { opacity: 0.45; }
.nt-math.is-empty { color: var(--nt-quiet); font: 450 13px/1.4 var(--font); }
.nt-cm-host .cm-content .nt-math { cursor: text; }
.nt-math.is-live { margin: 2px 0 10px; padding: 10px; border-radius: 10px; background: var(--nt-code); }
.nt-cm-host .cm-tooltip.nt-math-tip {
  max-width: min(420px, calc(100vw - 24px)); padding: 7px 12px; overflow: hidden;
  border: 1px solid var(--border); border-radius: 10px;
  background: var(--surface-2, var(--surface)); color: var(--text); font-size: 16px; line-height: 1.4;
  box-shadow: 0 6px 18px color-mix(in srgb, #000 28%, transparent); pointer-events: none;
}

/* ── Suggestions while writing ──────────────────────────────────────────── */
.nt-cm-host .cm-tooltip.nt-suggest {
  width: min(256px, calc(100vw - 24px)); max-height: min(292px, 42vh); padding: 6px;
  overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none;
  border: 1px solid var(--border); border-radius: 12px;
  background: var(--surface-2, var(--surface)); color: var(--text); font: 450 14px/1.3 var(--font);
  box-shadow: 0 8px 24px color-mix(in srgb, #000 36%, transparent); animation: nt-fade-in 0.1s ease-out;
}
.nt-suggest::-webkit-scrollbar { display: none; }
.nt-suggest-row {
  display: flex; align-items: center; gap: 10px; min-height: 36px; padding: 0 8px 0 4px; border-radius: 8px;
  cursor: pointer; -webkit-tap-highlight-color: transparent; touch-action: manipulation;
}
@media (pointer: coarse) { .nt-suggest-row { min-height: 44px; } }
.nt-suggest-row.is-active { background: color-mix(in srgb, var(--text) 11%, transparent); }
@media (hover: hover) { .nt-suggest-row:not(.is-active):hover { background: color-mix(in srgb, var(--text) 5%, transparent); } }
.nt-suggest-mark { flex: 0 0 44px; text-align: center; color: var(--nt-quiet); font-weight: 600; overflow: hidden; white-space: nowrap; }
.nt-suggest-row.is-active .nt-suggest-mark { color: var(--text); }
.nt-suggest-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nt-suggest-hint { flex: 0 0 auto; color: var(--nt-quiet); font: 450 12px/1 var(--mono); }
.nt-cm-host .cm-tooltip.nt-link-tip {
  max-width: min(320px, calc(100vw - 24px)); min-height: 34px; padding: 0 12px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  border: 1px solid var(--border); border-radius: 9px;
  background: var(--surface-2, var(--surface)); color: var(--text); font: 550 13px/1 var(--font); cursor: pointer;
  box-shadow: 0 6px 18px color-mix(in srgb, #000 28%, transparent); animation: nt-fade-in 0.1s ease-out;
}
@media (pointer: coarse) { .nt-cm-host .cm-tooltip.nt-link-tip { min-height: 44px; } }

/* ── Quotes, code and dividers in the text ──────────────────────────────── */
.nt-cm-host .cm-line.nt-cm-quote { padding-left: 12px; box-shadow: inset 2px 0 0 color-mix(in srgb, var(--text) 26%, transparent); }
.nt-cm-host .cm-line.nt-cm-code { padding: 0 10px; background: var(--nt-code); font-family: var(--mono); font-size: 0.9em; }
.nt-cm-host .cm-line.nt-cm-code.is-first { padding-top: 6px; border-radius: 8px 8px 0 0; }
.nt-cm-host .cm-line.nt-cm-code.is-last { padding-bottom: 6px; border-radius: 0 0 8px 8px; }
.nt-cm-host .cm-line.nt-cm-code.is-first.is-last { border-radius: 8px; }
.nt-cm-host .cm-line.nt-cm-code.is-fence { height: 9px; padding: 0; font-size: 0; line-height: 0; overflow: hidden; }
.nt-cm-inline-code { padding: 1px 4px; border-radius: 4px; background: var(--nt-code); }
.nt-cm-divider { display: inline-block; width: 100%; height: 1px; vertical-align: middle; background: color-mix(in srgb, var(--text) 18%, transparent); }
.nt-cm-host .cm-placeholder { color: color-mix(in srgb, var(--muted) 82%, transparent); }
.nt-cm-done { color: var(--nt-quiet); text-decoration: line-through; }
.nt-cm-file-chip {
  min-height: 44px; max-width: min(100%, 320px);
  display: inline-flex; align-items: center; gap: 5px;
  margin: 2px; padding: 6px 10px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  border-radius: 8px; border: 1px solid var(--border);
  background: var(--surface-2, var(--surface)); color: var(--text);
  font: 500 13px/1.25 var(--font); cursor: pointer;
  -webkit-tap-highlight-color: transparent; touch-action: manipulation;
  transition: background 0.12s ease, transform 0.1s ease;
}
.nt-cm-file-chip:active { transform: scale(0.98); }
.is-locked .nt-cm-host .cm-content { cursor: default; }
/* mobius-ui:SyncPill v1 (editor variant) — keep in sync; library candidate. */
.nt-status { font-size: 12px; white-space: nowrap; padding-left: 8px; flex-shrink: 0; }
/* Online+idle: nothing shown (standard); exceptional states stay muted here. */
.nt-status.is-default { color: var(--nt-quiet); }
/* /mobius-ui:SyncPill */
.nt-file-input { display: none; }
.nt-attach-err {
  padding: 8px 16px;
  background: color-mix(in srgb, var(--danger) 14%, transparent);
  color: var(--nt-danger-ink); font-size: 13px; flex: 0 0 auto;
}
/* Grid-level save-failure banner — surfaces a refused (dead-lettered) write that
   happened with no editor open (a closed-note pin/color, or a back-out after a
   refused save). Never silent: a failed save the user can't see is data loss. */
.nt-save-err {
  display: flex; align-items: center; gap: 10px;
  padding: 9px 16px;
  background: color-mix(in srgb, var(--danger) 14%, transparent);
  color: var(--nt-danger-ink); font-size: 13px; flex: 0 0 auto;
}
.nt-save-err-msg { flex: 1; }
.nt-save-err-btn {
  position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  width: fit-content; min-height: var(--card-action-height, 36px); padding: 0 var(--card-action-pad, 16px);
  border-radius: var(--card-action-radius, 9px);
  font: 600 var(--card-action-font, 14px)/1.2 var(--font); white-space: nowrap; cursor: pointer;
  border: 1px solid var(--nt-danger-ink); background: transparent; color: var(--nt-danger-ink);
  flex-shrink: 0;
  -webkit-tap-highlight-color: transparent; touch-action: manipulation;
}
/* 36px text buttons keep a 44px touch target without growing. */
@media (any-pointer: coarse) {
  .nt-empty-action::after, .nt-modal-btn::after, .nt-save-err-btn::after { content: ''; position: absolute; inset: -5px 0; }
}
/* ── Grid offline pill (mobius-ui:SyncPill v2) ──────────────────────────── */
/* SILENT WHEN HEALTHY: mounted ONLY while offline (never "Saving"/pending
   counts), plain "Offline" copy. Absolute to .nt-root (which is
   position:relative), never fixed — a fixed overlay could paint over shell chrome. */
.nt-sync-pill {
  position: absolute; left: 50%; bottom: max(22px, var(--nt-safe-bottom));
  transform: translateX(-50%);
  z-index: 15;
  display: inline-flex; align-items: center; padding: 9px 14px; border-radius: 999px;
  background: var(--text); border: 1px solid transparent; color: var(--bg);
  font-size: 12.5px; line-height: 1; font-weight: 650; font-family: var(--font);
  box-shadow: 0 4px 8px color-mix(in srgb, var(--text) 20%, transparent);
}
.nt-sync-pill.is-error { border-color: var(--danger); color: var(--danger); }

/* mobius-ui:Toast v1 — keep in sync; library candidate. */
.ma-toast {
  position: absolute; left: 16px; right: 16px; bottom: 16px; z-index: 200;
  display: flex; align-items: center; gap: 12px; padding: 12px 16px;
  background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
  font-size: 14px; line-height: 1.5; box-shadow: 0 8px 24px rgba(0,0,0,0.4);
}
.ma-toast.is-success { border-color: var(--green); }
.ma-toast.is-error { border-color: var(--danger); }
/* /mobius-ui:Toast */
.nt-undo-toast {
  left: max(16px, var(--nt-safe-left)); right: max(16px, var(--nt-safe-right));
  bottom: max(16px, var(--nt-safe-bottom)); margin: 0 auto; max-width: 520px;
  animation: nt-toast-in 0.2s cubic-bezier(0.16, 1, 0.3, 1) both;
}
.nt-undo-toast-copy { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.nt-undo-toast-action {
  min-height: 44px; padding: 0 10px; flex: 0 0 auto;
  border: 0; border-radius: 8px; background: transparent; color: var(--text);
  font: 700 13px/1 var(--font); cursor: pointer;
  -webkit-tap-highlight-color: transparent; touch-action: manipulation;
}
.nt-undo-toast-action:disabled { color: var(--muted); cursor: default; }
@media (hover: hover) { .nt-undo-toast-action:not(:disabled):hover { background: var(--nt-hover); } }
@keyframes nt-toast-in { from { opacity: 0.7; transform: translateY(12px); } to { opacity: 1; transform: translateY(0); } }

/* ── Stranded-attachment strip (editor) ─────────────────────────────────── */
/* Images attached to the note (meta.attachments) whose markdown ref is no
   longer in the body. Without this strip they'd be invisible inside the note
   while still showing on the card — stranded data. */
.nt-attach-strip {
  display: flex; gap: 8px; align-items: flex-start;
  padding: 8px 16px 10px;
  border-top: 1px solid var(--border);
  background: var(--surface-2, var(--surface));
  overflow-x: auto; flex: 0 0 auto;
  overscroll-behavior: contain;
}
.nt-attach-thumb {
  height: 72px; max-width: 140px; object-fit: cover;
  border-radius: 8px; border: 1px solid var(--border);
  background: var(--surface); flex-shrink: 0;
  /* Constrain pre-existing Ultra HDR thumbnails to SDR (see .nt-card-thumb). */
  dynamic-range-limit: standard;
}

/* ── Per-note color tones (generated from NOTE_COLORS) ──────────────────── */
${TONE_CSS}

/* ── Save to Notes (a component under a chat reply) ─────────────────────── */
/* It sits on the chat's own background: no card, no page padding. The 4px
   keeps the focus ring inside the frame. */
.nt-saver {
  --nt-quiet: color-mix(in srgb, var(--text) 62%, var(--muted));
  display: flex; flex-direction: column; gap: 8px;
  padding: 4px;
  color: var(--text); font-family: var(--font);
  -webkit-font-smoothing: antialiased;
}
.nt-saver-form { display: flex; flex-direction: column; gap: 8px; }
.nt-saver-label { font-size: 12px; font-weight: 600; color: var(--muted); }
.nt-saver-title {
  width: 100%; min-height: 44px; padding: 0 12px;
  border: 1px solid var(--border); border-radius: 10px;
  background: var(--surface); color: var(--text);
  /* 16px stops iOS Safari zoom-on-focus */
  font: 600 16px/1.2 var(--font);
}
.nt-saver-title:focus-visible { outline: none; border-color: var(--focus-edge, var(--accent)); }
.nt-saver-preview {
  max-height: 7.6em; overflow: hidden;
  padding: 8px 12px; border-left: 2px solid var(--border);
  white-space: pre-wrap; overflow-wrap: anywhere;
  font-size: 13px; line-height: 1.45; color: var(--nt-quiet);
  -webkit-mask-image: linear-gradient(to bottom, #000 70%, transparent);
  mask-image: linear-gradient(to bottom, #000 70%, transparent);
}
.nt-saver-preview.is-short { -webkit-mask-image: none; mask-image: none; }
.nt-saver-note { margin: 0; font-size: 13px; line-height: 1.45; color: var(--muted); }
.nt-saver-note.is-error { color: var(--danger-text, var(--text)); }
.nt-saver-done { margin: 0; font-size: 14px; line-height: 1.4; font-weight: 600; }
.nt-saver-done:empty { margin-bottom: -8px; }
.nt-saver-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
.nt-saver-row .nt-saver-note { flex: 1 1 140px; }
.nt-saver-btn {
  min-height: 44px; padding: 0 16px;
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  border: 1px solid var(--border); border-radius: 10px;
  background: transparent; color: var(--text);
  font: 600 14px/1 var(--font); cursor: pointer;
  -webkit-tap-highlight-color: transparent; touch-action: manipulation;
  transition: transform 0.1s ease;
}
.nt-saver-btn:active { transform: scale(0.97); }
.nt-saver-btn.is-primary {
  border-color: transparent;
  background: var(--strong-fill, var(--text)); color: var(--strong-fg, var(--bg));
}
.nt-saver-btn:disabled { cursor: default; opacity: 0.6; transform: none; }

/* Reduced motion keeps state changes legible without movement. */
@media (prefers-reduced-motion: reduce) {
  .nt-spinner {
    animation: none;
    border-color: color-mix(in srgb, var(--accent) 32%, var(--border));
    box-shadow: inset 0 0 0 3px color-mix(in srgb, var(--accent) 9%, transparent);
  }
  .nt-undo-toast, .is-sheet .nt-folder-picker, .nt-page-cover { animation: none; }
  .nt-views, .nt-views::before,
  .nt-masonry.is-live,
  .nt-masonry.is-live .nt-tile.is-settled,
  .nt-card,
  .nt-card-bar > *,
  .nt-new-note-btn,
  .nt-view-btn,
  .nt-row-chevron,
  .nt-empty-action,
  .nt-search-wrap,
  .nt-search-clear,
  .nt-icon-btn,
  .nt-swatch,
  .nt-modal-btn,
  .nt-saver-btn,
  .nt-cm-file-chip { transition: none; }
  .nt-new-note-btn:active,
  .nt-empty-action:active,
  .nt-icon-btn:active,
  .nt-swatch:active,
  .nt-modal-btn:active,
  .nt-saver-btn:active,
  .nt-cm-file-chip:active { transform: none; }
}
`
