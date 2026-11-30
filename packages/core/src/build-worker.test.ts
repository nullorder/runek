import { describe, expect, it, vi } from 'vitest'
import { type Built, buildKey, recallBuild } from './build'
import {
  type BuildReply,
  type BuildRequest,
  BuildService,
  type BuildWorker,
  serveBuilds,
} from './build-worker'
import { DEFAULT_PALETTE } from './palette'

const ctx = { unit: 1, palette: DEFAULT_PALETTE }
let n = 0
const fresh = () => ({ size: ++n })

/** A worker that keeps what it is sent until told to answer. */
function fakeWorker() {
  const sent: BuildRequest[] = []
  const listeners: Record<string, ((event: never) => void)[]> = { message: [], error: [] }
  const worker: BuildWorker = {
    postMessage: (message) => sent.push(message),
    addEventListener: (type: string, listener: (event: never) => void) =>
      listeners[type].push(listener),
    terminate: vi.fn(),
  }
  const reply = (data: BuildReply) => {
    for (const l of listeners.message) l({ data } as never)
  }
  const crash = () => {
    for (const l of listeners.error) l({} as never)
  }
  return { worker, sent, reply, crash }
}

describe('serveBuilds (#64)', () => {
  it('answers with the build, or why there is none', () => {
    const posted: BuildReply[] = []
    let onMessage: (event: MessageEvent<BuildRequest>) => void = () => {}
    const Thing = Object.assign(() => null, {
      build: (p: { size: number }): Built => ({
        parts: [],
        colliders: [{ cuboid: [p.size, 1, 1] }],
      }),
    })
    const Bad = Object.assign(() => null, {
      build: () => {
        throw new Error('nope')
      },
    })
    serveBuilds(
      { Thing, Bad, Plain: () => null },
      {
        addEventListener: (_type, listener) => {
          onMessage = listener
        },
        postMessage: (message) => posted.push(message),
      },
    )
    const ask = (id: number, type: string) =>
      onMessage({
        data: { id, type, props: { size: 2 }, ctx },
      } as unknown as MessageEvent<BuildRequest>)
    ask(1, 'Thing')
    ask(2, 'Plain')
    ask(3, 'Bad')
    expect(posted[0]).toEqual({ id: 1, built: { parts: [], colliders: [{ cuboid: [2, 1, 1] }] } })
    expect(posted[1]).toMatchObject({ id: 2, error: expect.stringContaining('Plain') })
    expect(posted[2]).toMatchObject({ id: 3, error: expect.stringContaining('nope') })
  })
})

describe('BuildService (#64)', () => {
  const build = vi.fn(
    (p: { size: number }): Built => ({ parts: [], lights: [] as never[], size: p.size }) as never,
  )

  it('builds on the main thread without a worker, or when making one throws', () => {
    const props = fresh()
    expect(new BuildService().get('A', build, props, ctx)).toMatchObject({ size: props.size })
    const broken = new BuildService(() => {
      throw new Error('no workers here')
    })
    expect(broken.threaded).toBe(false)
    expect(broken.get('A', build, fresh(), ctx)).toBeDefined()
  })

  it('asks the worker once per build, and keeps what comes back', () => {
    const { worker, sent, reply } = fakeWorker()
    const service = new BuildService(() => worker)
    const heard = vi.fn()
    service.subscribe(heard)
    const props = fresh()
    expect(service.get('A', build, props, ctx)).toBeUndefined()
    expect(service.get('A', build, { ...props, position: [5, 0, 5] }, ctx)).toBeUndefined()
    expect(sent).toHaveLength(1)
    const built = { parts: [] }
    reply({ id: sent[0].id, built })
    expect(heard).toHaveBeenCalledOnce()
    expect(service.get('A', build, props, ctx)).toBe(built)
    expect(recallBuild(buildKey('A', props, ctx))).toBe(built)
  })

  it('builds here what the worker cannot, and that type from then on', () => {
    const { worker, sent, reply } = fakeWorker()
    const service = new BuildService(() => worker)
    const props = fresh()
    service.get('Local', build, props, ctx)
    reply({ id: sent[0].id, error: 'no build for "Local"' })
    expect(recallBuild(buildKey('Local', props, ctx))).toMatchObject({ size: props.size })
    expect(service.get('Local', build, fresh(), ctx)).toBeDefined()
    expect(sent).toHaveLength(1)
  })

  it('falls back to the main thread when the worker dies', () => {
    const { worker, sent, crash } = fakeWorker()
    const service = new BuildService(() => worker)
    const heard = vi.fn()
    service.subscribe(heard)
    const props = fresh()
    service.get('A', build, props, ctx)
    crash()
    expect(worker.terminate).toHaveBeenCalled()
    expect(service.threaded).toBe(false)
    expect(heard).toHaveBeenCalled()
    expect(recallBuild(buildKey('A', props, ctx))).toBeDefined()
    expect(service.get('A', build, fresh(), ctx)).toBeDefined()
    expect(sent).toHaveLength(1)
  })
})
