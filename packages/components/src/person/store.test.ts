import { DEFAULT_PALETTE } from '@runek/core'
import { describe, expect, it } from 'vitest'
import { buildFigure } from './build'
import { pack, sizeOf, unpack } from './pack'
import { finish } from './sdf'
import { resolveFigure } from './spec'
import { codeKey, hash, overflow, storeIn } from './store'

const built = finish(
  buildFigure(
    // Lit seams are written far over 1, so the colors have a range to keep.
    resolveFigure(
      { seed: 7, style: 'punk', kind: 'villager', age: 'adult', outfit: 'street' },
      DEFAULT_PALETTE,
      1,
    ).spec,
    'far',
  ),
)

describe('a packed figure', () => {
  const packed = pack(built)
  const back = unpack(structuredClone(packed))
  const furthest = (a: Float32Array, b: Float32Array) => {
    let most = 0
    for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - b[i]))
    return most
  }

  it('comes back as it was, to the eye', () => {
    expect(back.parts.map((p) => p.name)).toEqual(built.parts.map((p) => p.name))
    built.parts.forEach((part, i) => {
      const p = back.parts[i]
      expect(furthest(p.positions, part.positions), part.name).toBeLessThan(0.00003)
      expect(furthest(p.normals, part.normals), part.name).toBeLessThan(0.0001)
      expect(furthest(p.colors, part.colors), part.name).toBeLessThan(0.0002)
      expect(furthest(p.skinWeight, part.skinWeight), part.name).toBeLessThan(0.0001)
      expect(p.indices).toEqual(part.indices)
      expect(p.skinIndex).toEqual(part.skinIndex)
    })
    expect({ ...back, parts: [] }).toEqual({ ...built, parts: [] })
  })

  it('takes half the room', () => {
    let bytes = 0
    for (const part of built.parts)
      for (const v of Object.values(part)) if (ArrayBuffer.isView(v)) bytes += v.byteLength
    expect(sizeOf(packed)).toBeLessThanOrEqual(bytes / 2)
  })
})

describe('what to drop', () => {
  const kept = [
    { key: 'new', bytes: 40, at: 3 },
    { key: 'old', bytes: 40, at: 1 },
    { key: 'mid', bytes: 40, at: 2 },
  ]
  it.each([
    [120, []],
    [100, ['old']],
    [80, ['old']],
    [79, ['old', 'mid']],
    [0, ['old', 'mid', 'new']],
  ])('to come under %i', (limit, dropped) => {
    expect(overflow(kept, limit)).toEqual(dropped)
  })
})

describe('the code a figure was built by', () => {
  const double = (n: number) => n * 2
  const half = (n: number) => n / 2
  const bundle = `var a=${double};var b=${half};run(a,b)`
  const read = (files: Record<string, string>) => async (url: string) => {
    if (!(url in files)) throw new Error(`404 ${url}`)
    return files[url]
  }
  const keyOf = (files: Record<string, string>) =>
    codeKey([double, half], Object.keys(files), read(files))

  it('is told apart by any change to it', async () => {
    const key = await keyOf({ '/w.js': bundle })
    expect(key).toBe(await keyOf({ '/w.js': bundle }))
    expect(key).not.toBe(await keyOf({ '/w.js': `${bundle};var thickness=0.005` }))
  })

  it('is read from every script a stub went on to load', async () => {
    const stub = 'importScripts(params.chunk)'
    const key = await keyOf({ '/stub.js': stub, '/chunk.js': bundle })
    expect(key).not.toBeNull()
    expect(key).not.toBe(await keyOf({ '/stub.js': stub, '/chunk.js': `${bundle};x=1` }))
  })

  it('is unknown when the scripts don’t hold it, as from a stub or a development server', async () => {
    expect(await keyOf({ '/stub.js': 'importScripts(params.chunk)' })).toBeNull()
    expect(await keyOf({ '/w.js': `import {half} from "/half.js";var a=${double}` })).toBeNull()
  })

  it('hashes to something short that spreads', () => {
    const hashes = new Set(Array.from({ length: 5000 }, (_, i) => hash(`figure ${i}`)))
    expect(hashes.size).toBe(5000)
    expect(hash('a'.repeat(50_000)).length).toBeLessThan(12)
  })
})

/** Just enough IndexedDB: requests answer in a microtask, transactions close when told to. */
function fakeDatabase() {
  const data: Record<string, Map<string, unknown>> = { figures: new Map(), uses: new Map() }
  const open: { oncomplete?: () => void }[] = []
  const answer = (value: unknown) => {
    const request: { result: unknown; onsuccess?: () => void } = { result: value }
    queueMicrotask(() => request.onsuccess?.())
    return request
  }
  const db = {
    transaction() {
      const tx: { oncomplete?: () => void; objectStore: (name: string) => unknown } = {
        objectStore: (name: string) => ({
          get: (key: string) => answer(data[name].get(key)),
          getAll: () => answer([...data[name].values()]),
          put: (value: { key: string }, key = value.key) => {
            data[name].set(key, structuredClone(value))
            return answer(key)
          },
          delete: (key: string) => answer(data[name].delete(key)),
        }),
      }
      open.push(tx)
      return tx
    },
  }
  const close = () => {
    for (const tx of open.splice(0)) tx.oncomplete?.()
  }
  return { db: db as unknown as IDBDatabase, data, close }
}

describe('the store', () => {
  const settle = () => new Promise((r) => setTimeout(r))

  it('gives back what it kept, only to the code that built it', async () => {
    const { db, close } = fakeDatabase()
    await storeIn(db, 'v1').remember('near:7', built)
    const ask = async (code: string) => {
      const asked = storeIn(db, code).recall('near:7')
      await settle()
      close()
      return asked
    }
    expect((await ask('v1'))?.parts.map((p) => p.name)).toEqual(built.parts.map((p) => p.name))
    expect(await ask('v2')).toBeNull()
  })

  it('answers only once its transaction has closed, so no build holds it open', async () => {
    const { db, close } = fakeDatabase()
    let answered = false
    const asked = storeIn(db, 'v1')
      .recall('near:7')
      .then(() => {
        answered = true
      })
    await settle()
    expect(answered).toBe(false)
    close()
    await asked
    expect(answered).toBe(true)
  })

  it('drops the figures unused longest when it is full', async () => {
    const { db, data } = fakeDatabase()
    const store = storeIn(db, 'v1', sizeOf(pack(built)) * 2.5)
    for (const key of ['a', 'b', 'c']) {
      await store.remember(key, built)
      await new Promise((r) => setTimeout(r, 3))
    }
    expect([...data.figures.keys()]).toEqual([`v1:${hash('b')}`, `v1:${hash('c')}`])
    expect([...data.uses.keys()]).toEqual([...data.figures.keys()])
  })
})
