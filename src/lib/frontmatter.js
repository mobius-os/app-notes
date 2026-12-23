// Tiny YAML-subset frontmatter parser/serializer for note files.
//
// A note file is `---\n<yaml>\n---\n<body>`. The YAML we support is the strict
// subset notes actually use: one `key: value` per line, scalar values that are
// booleans / null / numbers / strings, and `[a, b]` flow arrays. No nesting, no
// block sequences, no anchors. Anything richer is out of scope by design — a
// note's frontmatter is a flat record, and hand-rolling this keeps the app
// dependency-free (DESIGN §4, plan Phase C / Task C1).

const FENCE = '---'

// Parse a single scalar token (the part after `key:`, or an array element).
// Order matters: a bare `true`/`false`/`null` is the keyword, not a string;
// a fully-numeric token is a number; ISO date strings stay strings so they
// round-trip byte-for-byte (notes store timestamps as ISO text, not Date).
function parseScalar(raw) {
  const s = raw.trim()
  if (s === '') return ''
  if (s === 'true') return true
  if (s === 'false') return false
  if (s === 'null' || s === '~') return null
  if (s.length > 1 && (s[0] === '"' || s[0] === "'") && s[s.length - 1] === s[0]) {
    // The writer quotes with JSON.stringify. Decode only text it would really have
    // quoted that way; any other quoted text just loses its outer quotes.
    try {
      const decoded = JSON.parse(s)
      if (serializeScalar(decoded) === s) return decoded
    } catch {}
    return s.slice(1, -1)
  }
  // Number: only when the whole token is numeric (so `2026-06-03…` stays a string).
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s)
  return s
}

// Split a flow array at its commas. Only a complete double-quoted element protects
// the commas inside it, because that is the only quoting the writer ever adds.
function splitFlowArray(inner) {
  const tokens = []
  for (let rest = inner; ;) {
    const [token] = /^\s*"(?:[^"\\]|\\.)*"\s*(?=,|$)/.exec(rest) || /^[^,]*/.exec(rest)
    tokens.push(token)
    if (token.length === rest.length) return tokens
    rest = rest.slice(token.length + 1)
  }
}

function parseValue(raw) {
  const s = raw.trim()
  if (s[0] === '[' && s[s.length - 1] === ']') {
    const inner = s.slice(1, -1).trim()
    if (inner === '') return []
    return splitFlowArray(inner).map(parseScalar)
  }
  return parseScalar(s)
}

// Split a document into its frontmatter block (if any) and the body. The body
// keeps its own `---` lines intact — only a `---` fence in the first line opens
// frontmatter, and the first subsequent lone `---` closes it.
export function parseFrontmatter(md) {
  const text = String(md)
  if (!text.startsWith('---\n') && !text.startsWith('---\r\n')) {
    return {meta: {}, body: text}
  }
  const lines = text.split('\n')
  // lines[0] is the opening fence. Find the closing fence.
  let close = -1
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === FENCE || lines[i] === FENCE + '\r') {
      close = i
      break
    }
  }
  if (close === -1) {
    // No closing fence → treat the whole thing as body (malformed frontmatter).
    return {meta: {}, body: text}
  }
  const meta = {}
  for (let i = 1; i < close; i++) {
    const line = lines[i]
    if (line.trim() === '') continue
    const colon = line.indexOf(':')
    if (colon === -1) continue
    const key = line.slice(0, colon).trim()
    const value = line.slice(colon + 1)
    meta[key] = parseValue(value)
  }
  const body = lines.slice(close + 1).join('\n')
  return {meta, body}
}

// Serialize a scalar back to YAML text. Strings that could be misread on parse
// (look like a keyword/number, or contain a comma/colon/brackets) are quoted so
// the round-trip is lossless.
function serializeScalar(v) {
  if (v === null) return 'null'
  if (v === true) return 'true'
  if (v === false) return 'false'
  if (typeof v === 'number') return String(v)
  const s = String(v)
  const ambiguous =
    s === '' ||
    s === 'true' || s === 'false' || s === 'null' || s === '~' ||
    /^-?\d+(\.\d+)?$/.test(s) ||
    /[:,#\[\]]/.test(s) ||
    s.trim() !== s
  return ambiguous ? JSON.stringify(s) : s
}

function serializeValue(v) {
  if (Array.isArray(v)) {
    return '[' + v.map((el) => serializeScalar(el)).join(', ') + ']'
  }
  return serializeScalar(v)
}

// Stable key order so two metas with the same content serialize identically
// (content-hash and snapshot diffs both depend on this). Known note fields come
// first in their logical order; any extra keys follow, sorted, so unknown
// fields are still deterministic.
const KEY_ORDER = [
  'id', 'title', 'pinned', 'color', 'tags', 'type', 'archived',
  'created', 'updated', 'mobius_rev', 'parent_rev', 'parent_revs',
  'content_hash', 'attachments',
]

function orderedKeys(meta) {
  const known = KEY_ORDER.filter((k) => k in meta)
  const extra = Object.keys(meta).filter((k) => !KEY_ORDER.includes(k)).sort()
  return [...known, ...extra]
}

export function serializeNote(meta, body) {
  const keys = orderedKeys(meta)
  const yaml = keys.map((k) => `${k}: ${serializeValue(meta[k])}`).join('\n')
  return `${FENCE}\n${yaml}\n${FENCE}\n${String(body)}`
}

// Is `text` certain to mean exactly these values? Writing them back must give the
// same bytes, and no quote may be open to a second reading: the writer never escaped
// a title typed as `"a"`, so it looks just like one it quoted itself. An empty value is
// taken at face value: `""` is every untitled note, not a title of two quote marks.
export function isExactSource(text, {meta, body}) {
  return serializeNote(meta, body) === text && Object.values(meta).every((value) => {
    const token = serializeValue(value)
    if (Array.isArray(value)) return !/["']/.test(token)
    return value === '' || token === String(value) || serializeScalar(token) !== token
  })
}
