// Line diffs and three-way merges for `runek diff` / `runek update`, kept on Node built-ins.
// A three-way merge takes the file as it was installed (base), as it is now (yours) and as the
// registry ships it now (theirs): changes on one side carry over, changes on both sides that
// touch the same lines become a conflict, marked the way git marks them.

/** A stretch where `b` differs from `a`: `a[aStart, aStart + aLen)` became `b[bStart, bStart + bLen)`. */
export type Hunk = { aStart: number; aLen: number; bStart: number; bLen: number }

/** Lines of a text, line endings normalised; a final newline leaves an empty last line. */
export function splitLines(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').split('\n')
}

export const usesCrlf = (text: string) => /\r\n/.test(text)

/** Back to text, with CRLF line endings if `crlf`. */
export function joinLines(lines: string[], crlf = false): string {
  return lines.join(crlf ? '\r\n' : '\n')
}

/** Where `b` differs from `a`, as hunks in order (Myers' O(ND) diff). */
export function diffLines(a: string[], b: string[]): Hunk[] {
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  const n = endA - start
  const m = endB - start
  if (n === 0 && m === 0) return []
  if (n === 0 || m === 0) return [{ aStart: start, aLen: n, bStart: start, bLen: m }]

  // Lines as numbers, so the inner loop compares integers.
  const ids = new Map<string, number>()
  const id = (line: string) => {
    let v = ids.get(line)
    if (v === undefined) {
      v = ids.size
      ids.set(line, v)
    }
    return v
  }
  const x = Int32Array.from({ length: n }, (_, i) => id(a[start + i]))
  const y = Int32Array.from({ length: m }, (_, i) => id(b[start + i]))

  const max = n + m
  const offset = max + 1
  const v = new Int32Array(2 * max + 3)
  const trace: Int32Array[] = []
  let found = false
  for (let d = 0; d <= max && !found; d++) {
    trace.push(v.slice())
    for (let k = -d; k <= d; k += 2) {
      let i =
        k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])
          ? v[offset + k + 1]
          : v[offset + k - 1] + 1
      let j = i - k
      while (i < n && j < m && x[i] === y[j]) {
        i++
        j++
      }
      v[offset + k] = i
      if (i >= n && j >= m) {
        found = true
        break
      }
    }
  }

  // Walk the trace back into a list of matched line pairs, then read the hunks between them.
  const matches: [number, number][] = []
  let i = n
  let j = m
  for (let d = trace.length - 1; d >= 0; d--) {
    const prev = trace[d]
    const k = i - j
    const pk = k === -d || (k !== d && prev[offset + k - 1] < prev[offset + k + 1]) ? k + 1 : k - 1
    const pi = prev[offset + pk]
    const pj = pi - pk
    while (i > pi && j > pj) {
      i--
      j--
      matches.push([i, j])
    }
    i = pi
    j = pj
  }
  matches.reverse()

  const hunks: Hunk[] = []
  let ai = 0
  let bi = 0
  for (const [mi, mj] of [...matches, [n, m] as [number, number]]) {
    if (mi > ai || mj > bi) {
      hunks.push({ aStart: start + ai, aLen: mi - ai, bStart: start + bi, bLen: mj - bi })
    }
    ai = mi + 1
    bi = mj + 1
  }
  return hunks
}

/** Lines added and removed going from `a` to `b`. */
export function changeCount(a: string[], b: string[]): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const h of diffLines(a, b)) {
    added += h.bLen
    removed += h.aLen
  }
  return { added, removed }
}

export type MergeLabels = { yours: string; theirs: string }

export type MergeResult = { lines: string[]; conflicts: number }

/**
 * Three-way merge. Changes from one side apply; changes from both sides to the same or
 * touching lines merge when they're identical and conflict otherwise.
 */
export function merge3(
  base: string[],
  yours: string[],
  theirs: string[],
  labels: MergeLabels = { yours: 'yours', theirs: 'registry' },
): MergeResult {
  type Side = 0 | 1
  const changes = [
    ...diffLines(base, yours).map((h) => ({ ...h, side: 0 as Side })),
    ...diffLines(base, theirs).map((h) => ({ ...h, side: 1 as Side })),
  ].sort((p, q) => p.aStart - q.aStart || p.side - q.side)

  const out: string[] = []
  let conflicts = 0
  let at = 0
  let c = 0
  while (c < changes.length) {
    // A region: every change that overlaps or touches the first one, transitively.
    const region = [changes[c]]
    let end = changes[c].aStart + changes[c].aLen
    c++
    while (c < changes.length && changes[c].aStart <= end) {
      end = Math.max(end, changes[c].aStart + changes[c].aLen)
      region.push(changes[c])
      c++
    }
    const from = region[0].aStart
    out.push(...base.slice(at, from))
    at = end

    const sideText = (side: Side, lines: string[]): string[] => {
      const own = region.filter((h) => h.side === side)
      if (own.length === 0) return base.slice(from, end)
      const first = own[0]
      const last = own[own.length - 1]
      const s = first.bStart - (first.aStart - from)
      const e = last.bStart + last.bLen + (end - (last.aStart + last.aLen))
      return lines.slice(s, e)
    }
    const mine = sideText(0, yours)
    const reg = sideText(1, theirs)
    const sides = new Set(region.map((h) => h.side))
    if (sides.size === 1) out.push(...(sides.has(0) ? mine : reg))
    else if (sameLines(mine, reg)) out.push(...mine)
    else {
      conflicts++
      out.push(`<<<<<<< ${labels.yours}`, ...mine, '=======', ...reg, `>>>>>>> ${labels.theirs}`)
    }
  }
  out.push(...base.slice(at))
  return { lines: out, conflicts }
}

function sameLines(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((line, i) => line === b[i])
}

/** A unified diff of `a` → `b` with `context` lines around each change; '' when equal. */
export function unifiedDiff(
  a: string[],
  b: string[],
  names: { from: string; to: string },
  context = 3,
): string {
  const hunks = diffLines(a, b)
  if (hunks.length === 0) return ''
  const out = [`--- ${names.from}`, `+++ ${names.to}`]
  let h = 0
  while (h < hunks.length) {
    // Join hunks whose context would overlap into one block.
    let last = h
    while (
      last + 1 < hunks.length &&
      hunks[last + 1].aStart - (hunks[last].aStart + hunks[last].aLen) <= 2 * context
    ) {
      last++
    }
    const first = hunks[h]
    const aFrom = Math.max(0, first.aStart - context)
    const bFrom = first.bStart - (first.aStart - aFrom)
    const tail = hunks[last]
    const aTo = Math.min(a.length, tail.aStart + tail.aLen + context)
    const bTo = tail.bStart + tail.bLen + (aTo - (tail.aStart + tail.aLen))
    out.push(`@@ -${aFrom + 1},${aTo - aFrom} +${bFrom + 1},${bTo - bFrom} @@`)
    let ai = aFrom
    for (let k = h; k <= last; k++) {
      const hunk = hunks[k]
      for (; ai < hunk.aStart; ai++) out.push(` ${a[ai]}`)
      for (let r = 0; r < hunk.aLen; r++) out.push(`-${a[hunk.aStart + r]}`)
      for (let r = 0; r < hunk.bLen; r++) out.push(`+${b[hunk.bStart + r]}`)
      ai = hunk.aStart + hunk.aLen
    }
    for (; ai < aTo; ai++) out.push(` ${a[ai]}`)
    h = last + 1
  }
  return `${out.join('\n')}\n`
}
