import { test } from 'node:test'
import assert from 'node:assert'
import { readFileSync } from 'node:fs'

const source = readFileSync('src/app.jsx', 'utf8')

test('KaTeX styling uses the platform asset without a CDN or proxy hop', () => {
  // Unversioned: the platform bundles its own KaTeX into apps, and drops a pinned
  // stylesheet when it updates.
  assert.match(source, /'\/vendor\/katex\/katex\.min\.css'/)
  assert.doesNotMatch(source, /cdn\.jsdelivr\.net/)
  assert.doesNotMatch(source, /\/api\/proxy\?url/)
})
