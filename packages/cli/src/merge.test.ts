import { describe, expect, it } from 'vitest'
import {
  changeCount,
  diffLines,
  type Hunk,
  joinLines,
  merge3,
  splitLines,
  unifiedDiff,
} from './merge.ts'

const L = (s: string) => (s === '' ? [] : s.split(''))

/** Rebuild `b` from `a` and the hunks, to check a diff is complete and ordered. */
function apply(a: string[], b: string[], hunks: Hunk[]): string[] {
  const out: string[] = []
  let at = 0
  for (const h of hunks) {
    out.push(...a.slice(at, h.aStart), ...b.slice(h.bStart, h.bStart + h.bLen))
    at = h.aStart + h.aLen
  }
  return [...out, ...a.slice(at)]
}

function seeded(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

describe('diffLines', () => {
  it('finds nothing in equal input', () => {
    expect(diffLines(L('abc'), L('abc'))).toEqual([])
  })

  it('reports insertions, deletions and replacements', () => {
    expect(diffLines(L('abc'), L('abxc'))).toEqual([{ aStart: 2, aLen: 0, bStart: 2, bLen: 1 }])
    expect(diffLines(L('abc'), L('ac'))).toEqual([{ aStart: 1, aLen: 1, bStart: 1, bLen: 0 }])
    expect(diffLines(L('abc'), L('aXc'))).toEqual([{ aStart: 1, aLen: 1, bStart: 1, bLen: 1 }])
    expect(diffLines([], L('ab'))).toEqual([{ aStart: 0, aLen: 0, bStart: 0, bLen: 2 }])
  })

  it('is minimal on a classic case', () => {
    const { added, removed } = changeCount(L('abcabba'), L('cbabac'))
    expect(added + removed).toBe(5)
  })

  it('always rebuilds the target', () => {
    const rand = seeded(7)
    for (let t = 0; t < 300; t++) {
      const a = Array.from(
        { length: Math.floor(rand() * 30) },
        () => 'abcde'[Math.floor(rand() * 5)],
      )
      const b = a.flatMap((line) => {
        const r = rand()
        if (r < 0.15) return []
        if (r < 0.3) return [line, 'xyz'[Math.floor(rand() * 3)]]
        if (r < 0.4) return ['q']
        return [line]
      })
      expect(apply(a, b, diffLines(a, b))).toEqual(b)
    }
  })
})

describe('merge3', () => {
  const base = ['import a', '', 'function f() {', '  return 1', '}', '', 'export default f', '']

  it('takes a change made on one side only', () => {
    const yours = base.map((l) => (l === '  return 1' ? '  return 2' : l))
    expect(merge3(base, yours, base)).toEqual({ lines: yours, conflicts: 0 })
    expect(merge3(base, base, yours)).toEqual({ lines: yours, conflicts: 0 })
  })

  it('combines changes to different lines', () => {
    const yours = ['import a', 'import b', ...base.slice(1)]
    const theirs = base.map((l) => (l === 'export default f' ? 'export { f }' : l))
    const { lines, conflicts } = merge3(base, yours, theirs)
    expect(conflicts).toBe(0)
    expect(lines).toEqual(['import a', 'import b', ...theirs.slice(1)])
  })

  it('takes the same change made on both sides once', () => {
    const both = base.map((l) => (l === '  return 1' ? '  return 3' : l))
    expect(merge3(base, both, both)).toEqual({ lines: both, conflicts: 0 })
  })

  it('marks different changes to the same lines', () => {
    const yours = base.map((l) => (l === '  return 1' ? '  return 2' : l))
    const theirs = base.map((l) => (l === '  return 1' ? '  return 3' : l))
    const { lines, conflicts } = merge3(base, yours, theirs, {
      yours: 'yours',
      theirs: 'registry 0.20.0',
    })
    expect(conflicts).toBe(1)
    expect(lines).toEqual([
      'import a',
      '',
      'function f() {',
      '<<<<<<< yours',
      '  return 2',
      '=======',
      '  return 3',
      '>>>>>>> registry 0.20.0',
      '}',
      '',
      'export default f',
      '',
    ])
  })

  it('treats insertions at the same place as a conflict unless equal', () => {
    const yours = [...base.slice(0, 2), '// mine', ...base.slice(2)]
    const theirs = [...base.slice(0, 2), '// theirs', ...base.slice(2)]
    expect(merge3(base, yours, theirs).conflicts).toBe(1)
    expect(merge3(base, yours, yours).conflicts).toBe(0)
  })

  it('handles additions at both ends', () => {
    const yours = ['// header', ...base]
    const theirs = [...base.slice(0, -1), '// footer', '']
    expect(merge3(base, yours, theirs)).toEqual({
      lines: ['// header', ...base.slice(0, -1), '// footer', ''],
      conflicts: 0,
    })
  })

  it('agrees with either side when the other is unchanged, at random', () => {
    const rand = seeded(11)
    for (let t = 0; t < 200; t++) {
      const b = Array.from({ length: 5 + Math.floor(rand() * 20) }, (_, i) => `l${i}`)
      const edited = b.flatMap((line) =>
        rand() < 0.2 ? [] : rand() < 0.2 ? [line, 'new'] : [line],
      )
      expect(merge3(b, edited, b).lines).toEqual(edited)
      expect(merge3(b, b, edited).lines).toEqual(edited)
    }
  })
})

describe('line endings', () => {
  it('splits CRLF and LF alike and joins back either way', () => {
    expect(splitLines('a\r\nb\n')).toEqual(['a', 'b', ''])
    expect(joinLines(['a', 'b', ''], true)).toBe('a\r\nb\r\n')
  })
})

describe('unifiedDiff', () => {
  it('prints hunks with context', () => {
    const a = splitLines('1\n2\n3\n4\n5\n6\n7\n8\n9\n')
    const b = splitLines('1\n2\n3\nfour\n5\n6\n7\n8\n9\n')
    expect(unifiedDiff(a, b, { from: 'a/x', to: 'b/x' })).toBe(
      '--- a/x\n+++ b/x\n@@ -1,7 +1,7 @@\n 1\n 2\n 3\n-4\n+four\n 5\n 6\n 7\n',
    )
  })

  it('is empty for equal input', () => {
    expect(unifiedDiff(['a'], ['a'], { from: 'a', to: 'b' })).toBe('')
  })
})
