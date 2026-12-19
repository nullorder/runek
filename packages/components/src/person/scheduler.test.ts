import { DEFAULT_PALETTE } from '@runek/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type BuiltFigure, buildFigure, type Lod } from './build'
import type { FigureRequest } from './build.worker'
import { finish } from './sdf'
import { resolveFigure } from './spec'

const specOf = (seed: number) =>
  resolveFigure({ seed, style: 'stylized', kind: 'merchant', age: 'adult' }, DEFAULT_PALETTE, 1)
    .spec

/** A worker driven by hand: it takes a job and answers when told to. */
class FakeWorker extends EventTarget {
  static all: FakeWorker[] = []
  job: FigureRequest | null = null
  terminated = false
  constructor() {
    super()
    FakeWorker.all.push(this)
  }
  postMessage(job: FigureRequest) {
    if (this.job) throw new Error('sent a second job while busy')
    this.job = structuredClone(job)
  }
  answer() {
    const job = this.job
    this.job = null
    const data = { lod: job?.lod, seed: job?.spec.seed } as unknown as BuiltFigure
    this.dispatchEvent(new MessageEvent('message', { data }))
  }
  terminate() {
    this.terminated = true
  }
}

const settle = () => new Promise((r) => setTimeout(r, 5))
const busy = () => FakeWorker.all.filter((w) => w.job)
const seeds = () => busy().map((w) => w.job?.spec.seed)

/** A fresh queue, cache and pool, on a machine with `cores`. */
async function scheduler(cores = 8) {
  vi.resetModules()
  vi.stubGlobal('navigator', { hardwareConcurrency: cores })
  const { figureKey, requestFigure } = await import('./scheduler')
  return (seed: number, lod: Lod, distance: number, onReady: (b: BuiltFigure) => void = () => {}) =>
    requestFigure(specOf(seed), figureKey(specOf(seed)), lod, () => distance, onReady)
}

beforeEach(() => {
  FakeWorker.all = []
  vi.stubGlobal('Worker', FakeWorker)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('figure builds in workers', () => {
  it('sends coarse builds first, then the nearest, one to a worker', async () => {
    const request = await scheduler()
    request(1, 'near', 1)
    request(2, 'near', 9)
    request(3, 'far', 50)
    request(4, 'near', 4)
    await settle()
    expect(busy().map((w) => [w.job?.lod, w.job?.spec.seed])).toEqual([
      ['far', 3],
      ['near', 1],
      ['near', 4],
    ])
    busy()[0].answer()
    await settle()
    expect(seeds()).toContain(2)
    expect(FakeWorker.all).toHaveLength(3)
  })

  it.each([
    [2, 1],
    [4, 1],
    [6, 2],
    [8, 3],
    [24, 3],
  ])('on %i cores uses %i', async (cores, workers) => {
    const request = await scheduler(cores)
    for (let i = 0; i < 6; i++) request(i, 'far', i)
    await settle()
    expect(FakeWorker.all).toHaveLength(workers)
  })

  it('starts no more workers than it has figures', async () => {
    const request = await scheduler()
    request(1, 'far', 1)
    await settle()
    expect(FakeWorker.all).toHaveLength(1)
  })

  it('builds the same figure once for everyone waiting, and keeps it', async () => {
    const request = await scheduler()
    const first = vi.fn()
    const second = vi.fn()
    request(1, 'near', 1, first)
    request(1, 'near', 2, second)
    await settle()
    expect(busy()).toHaveLength(1)
    busy()[0].answer()
    expect(first).toHaveBeenCalledOnce()
    expect(second).toHaveBeenCalledOnce()
    const later = vi.fn()
    request(1, 'near', 1, later)
    expect(later).toHaveBeenCalledOnce()
  })

  it('drops a waiting build nobody wants, and keeps one already sent', async () => {
    const request = await scheduler(2)
    const sent = vi.fn()
    const cancelSent = request(1, 'near', 1, sent)
    const cancelWaiting = request(2, 'near', 2)
    await settle()
    cancelSent()
    cancelWaiting()
    busy()[0].answer()
    await settle()
    expect(sent).not.toHaveBeenCalled()
    expect(busy()).toHaveLength(0)
    const again = vi.fn()
    request(1, 'near', 1, again)
    expect(again).toHaveBeenCalledOnce()
  })

  describe('on a page already short of time', () => {
    /** Runs frames by hand, each taking `ms`. */
    const frames = () => {
      let now = 1000
      let due: FrameRequestCallback | null = null
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
        due = cb
        return 1
      })
      vi.stubGlobal(
        'cancelAnimationFrame',
        vi.fn(() => {
          due = null
        }),
      )
      return (count: number, ms: number) => {
        for (let i = 0; i < count; i++) {
          now += ms
          due?.(now)
        }
      }
    }

    /** Three detailed builds out, three waiting; then `ms` frames, and the three come back. */
    const after = async (ms: number) => {
      const run = frames()
      const request = await scheduler()
      for (let i = 0; i < 6; i++) request(i, 'near', i)
      await settle()
      run(30, ms)
      for (const w of busy()) w.answer()
      await settle()
      return request
    }

    it('sends one detailed build at a time', async () => {
      await after(33)
      expect(seeds()).toEqual([3])
      busy()[0].answer()
      await settle()
      expect(seeds()).toEqual([4])
    })

    it('still sends every coarse one', async () => {
      const request = await after(33)
      request(7, 'far', 1)
      request(8, 'far', 1)
      await settle()
      expect(seeds().sort()).toEqual([3, 7, 8])
    })

    it('stops watching frames once nothing is left to build', async () => {
      const run = frames()
      const cancel = vi.mocked(cancelAnimationFrame)
      const request = await scheduler(2)
      const done = request(1, 'near', 1)
      const waiting = request(2, 'near', 2)
      await settle()
      run(3, 16)
      waiting()
      done()
      busy()[0].answer()
      await settle()
      expect(cancel).toHaveBeenCalled()
    })

    it.each([
      ['frames are quick', 16.7],
      ['the tab was hidden', 1000],
    ])('carries on as usual when %s', async (_, ms) => {
      await after(ms)
      expect(busy()).toHaveLength(3)
    })
  })

  it('stops the workers after a while with nothing to build, and starts again', async () => {
    const request = await scheduler()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const real = () =>
      new Promise<void>((resolve) => {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = () => {
          port1.close()
          resolve()
        }
        port2.postMessage(null)
      })
    request(1, 'far', 1)
    await real()
    busy()[0].answer()
    vi.advanceTimersByTime(29_000)
    expect(FakeWorker.all[0].terminated).toBe(false)
    vi.advanceTimersByTime(2_000)
    expect(FakeWorker.all[0].terminated).toBe(true)
    request(2, 'far', 1)
    await real()
    expect(seeds()).toEqual([2])
  })
})

describe('without workers', () => {
  const ready = (request: Awaited<ReturnType<typeof scheduler>>, seed: number) =>
    new Promise<BuiltFigure>((resolve) => request(seed, 'far', 1, resolve))
  const expected = finish(buildFigure(specOf(7), 'far'))

  it('builds on the main thread where there are none', async () => {
    vi.stubGlobal('Worker', undefined)
    expect(await ready(await scheduler(), 7)).toEqual(expected)
  })

  it('builds on the main thread when one can’t be made', async () => {
    vi.stubGlobal(
      'Worker',
      class {
        constructor() {
          throw new Error('refused by policy')
        }
      },
    )
    expect(await ready(await scheduler(), 7)).toEqual(expected)
  })

  it('takes back what was out when a worker fails, and stays on the main thread', async () => {
    const request = await scheduler()
    const built = ready(request, 7)
    const other = ready(request, 8)
    await settle()
    expect(busy()).toHaveLength(2)
    FakeWorker.all[0].dispatchEvent(new Event('error', { cancelable: true }))
    expect(FakeWorker.all.every((w) => w.terminated)).toBe(true)
    expect(await built).toEqual(expected)
    expect((await other).parts.length).toBeGreaterThan(0)
    await ready(request, 9)
    expect(FakeWorker.all).toHaveLength(2)
  })
})

describe('build.worker', () => {
  /** The worker's module, run here, over a store that has `kept`. */
  async function worker(kept: BuiltFigure | null = null) {
    vi.resetModules()
    const remember = vi.fn(async () => {})
    const recall = vi.fn(async () => kept)
    vi.doMock('./store', () => ({ openStore: async () => ({ recall, remember }) }))
    let listen: (event: { data: FigureRequest }) => void = () => {}
    vi.stubGlobal('addEventListener', (_: string, l: typeof listen) => {
      listen = l
    })
    const post = vi.fn()
    vi.stubGlobal('postMessage', post)
    await import('./build.worker')
    const ask = async (data: FigureRequest) => {
      listen({ data: structuredClone(data) })
      await vi.waitFor(() => expect(post).toHaveBeenCalled())
      return post.mock.calls[0] as [BuiltFigure, Transferable[]]
    }
    return { ask, recall, remember }
  }
  afterEach(() => {
    vi.doUnmock('./store')
  })
  const expected = finish(buildFigure(specOf(7), 'far'))

  it('answers with what the main thread would build, handing its arrays over', async () => {
    const { ask, remember } = await worker()
    const [built, transfer] = await ask({ spec: specOf(7), lod: 'far' })
    expect(built).toEqual(expected)
    expect(remember).toHaveBeenCalledWith(`far:${JSON.stringify(specOf(7))}`, built)
    expect(new Set(transfer).size).toBe(built.parts.length * 6)
    const bytes = structuredClone(built, { transfer })
    expect(bytes.parts[0].positions.length).toBeGreaterThan(0)
    expect(built.parts[0].positions.length).toBe(0)
  })

  it('answers with a figure kept from before, and keeps nothing twice', async () => {
    const kept = { ...expected, height: 99 }
    const { ask, remember } = await worker(kept)
    const [built] = await ask({ spec: specOf(7), lod: 'far' })
    expect(built.height).toBe(99)
    expect(remember).not.toHaveBeenCalled()
  })

  it('imports no npm package, so it stays a small download', () => {
    // @ts-expect-error Vite's, which vitest runs on
    const sources: Record<string, string> = import.meta.glob('./*.ts', {
      query: '?raw',
      import: 'default',
      eager: true,
    })
    const seen = new Set<string>()
    const packages: string[] = []
    const walk = (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      const source = sources[file].replace(/import type [^;]*? from '[^']+'/g, '')
      for (const [, from] of source.matchAll(/\b(?:from|import)\s+'([^']+)'/g)) {
        if (from.startsWith('./')) walk(`${from}.ts`)
        else packages.push(`${file}: ${from}`)
      }
    }
    walk('./build.worker.ts')
    expect(packages).toEqual([])
    expect([...seen].sort()).toEqual([
      './build.ts',
      './build.worker.ts',
      './lit.ts',
      './pack.ts',
      './sdf.ts',
      './shape.ts',
      './store.ts',
    ])
  })
})
