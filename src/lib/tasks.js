// Tick a checklist item straight from a card preview.
//
// The preview shows the nth rendered checkbox; this finds the nth task in the
// markdown. Fenced code is skipped because the preview renders no checkbox there.

const TASK = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\]\s)/

function taskLines(lines) {
  const found = []
  let fence = null
  lines.forEach((line, i) => {
    const mark = /^\s*(```|~~~)/.exec(line)?.[1]
    if (mark) fence = fence === mark ? null : (fence || mark)
    else if (!fence && TASK.test(line)) found.push(i)
  })
  return found
}

export function countTasks(body) {
  return taskLines(String(body || '').split('\n')).length
}

// Returns the new body, or null when there is no such task.
export function toggleTask(body, index) {
  const lines = String(body || '').split('\n')
  const at = taskLines(lines)[index]
  if (at === undefined) return null
  lines[at] = lines[at].replace(TASK, (_m, before, mark, after) => `${before}${mark === ' ' ? 'x' : ' '}${after}`)
  return lines.join('\n')
}
