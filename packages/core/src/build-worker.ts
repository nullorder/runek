// Builds off the main thread. A streamed world hands `build(props, ctx)` calls to a worker the app
// creates (only the app's bundler knows where its components are), keeps every result in the
// shared build cache, and builds on the main thread whenever no worker can.
import {
  type BuildContext,
  type BuildFunction,
  type Built,
  buildKey,
  buildOf,
  recallBuild,
  rememberBuild,
} from './build'

/** A build request, main thread to worker. */
export interface BuildRequest {
  id: number
  type: string
  props: Record<string, unknown>
  ctx: BuildContext
}

/** A build result, worker to main thread: the build, or why there isn't one. */
export type BuildReply = { id: number; built: Built } | { id: number; error: string }

/** What `serveBuilds` needs of the worker's global scope. */
interface WorkerScope {
  addEventListener(type: 'message', listener: (event: MessageEvent<BuildRequest>) => void): void
  postMessage(message: BuildReply): void
}

/**
 * Answer build requests inside a worker, from the components given (a registry, or only the ones
 * with a `build`). The app's worker module is two lines:
 *
 * ```ts
 * import { serveBuilds } from '@runek/core/worker'
 * import { Bench, Crate } from './runek'
 * serveBuilds({ Bench, Crate })
 * ```
 *
 * Results are copied back, not transferred, so a build may return arrays it keeps.
 */
export function serveBuilds(
  components: Record<string, unknown>,
  scope: WorkerScope = globalThis as unknown as WorkerScope,
) {
  scope.addEventListener('message', ({ data }) => {
    const { id, type, props, ctx } = data
    const build = buildOf(components[type])
    if (!build) {
      scope.postMessage({ id, error: `no build for "${type}"` })
      return
    }
    try {
      scope.postMessage({ id, built: build(props, ctx) })
    } catch (error) {
      scope.postMessage({ id, error: String(error) })
    }
  })
}

/** What `BuildService` needs of a worker. */
export interface BuildWorker {
  postMessage(message: BuildRequest): void
  addEventListener(type: 'message', listener: (event: MessageEvent<BuildReply>) => void): void
  addEventListener(type: 'error', listener: (event: Event) => void): void
  terminate(): void
}

/** Makes the worker a world builds in: `() => new Worker(new URL('./builds.ts', import.meta.url),
 *  { type: 'module' })`. */
export type BuildWorkerFactory = () => BuildWorker

interface Pending {
  type: string
  build: BuildFunction
  props: Record<string, unknown>
  ctx: BuildContext
  key: string
}

/**
 * Builds for a streamed world, in a worker when there is one. `get` answers from the shared cache
 * at once; otherwise it asks the worker and returns undefined, and listeners hear when the build
 * arrives. Without a worker, or once one fails, or for a type the worker can't build, it builds on
 * the main thread instead, so a world never waits on something that won't come.
 */
export class BuildService {
  private worker: BuildWorker | null = null
  private next = 0
  private readonly pending = new Map<number, Pending>()
  private readonly asked = new Set<string>()
  private readonly local = new Set<string>()
  private readonly listeners = new Set<() => void>()

  constructor(factory?: BuildWorkerFactory | null) {
    if (!factory) return
    try {
      const worker = factory()
      worker.addEventListener('message', (event) => this.receive(event.data))
      worker.addEventListener('error', () => this.fail())
      this.worker = worker
    } catch {
      this.worker = null
    }
  }

  /** True while builds go to a worker. */
  get threaded() {
    return this.worker !== null
  }

  /** The build, if it is ready; else undefined, and the service lets listeners know when it is. */
  get(
    type: string,
    build: BuildFunction,
    props: Record<string, unknown>,
    ctx: BuildContext,
  ): Built | undefined {
    const key = buildKey(type, props, ctx)
    const known = recallBuild(key)
    if (known) return known
    if (!this.worker || this.local.has(type)) return this.buildHere(key, build, props, ctx)
    if (this.asked.has(key)) return undefined
    this.asked.add(key)
    const id = this.next++
    this.pending.set(id, { type, build, props, ctx, key })
    this.worker.postMessage({ id, type, props, ctx })
    return undefined
  }

  /** Hear when builds asked for arrive. Returns the unsubscribe. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  dispose() {
    this.worker?.terminate()
    this.worker = null
    this.pending.clear()
    this.asked.clear()
    this.listeners.clear()
  }

  private buildHere(
    key: string,
    build: BuildFunction,
    props: Record<string, unknown>,
    ctx: BuildContext,
  ) {
    const built = build(props, ctx)
    rememberBuild(key, built)
    return built
  }

  private receive(reply: BuildReply) {
    const asked = this.pending.get(reply.id)
    if (!asked) return
    this.pending.delete(reply.id)
    this.asked.delete(asked.key)
    if ('built' in reply) rememberBuild(asked.key, reply.built)
    else {
      // The worker can't build this type (not served, or it threw there): build it here from now on.
      this.local.add(asked.type)
      this.buildHere(asked.key, asked.build, asked.props, asked.ctx)
    }
    this.notify()
  }

  /** The worker is gone: build everything still waiting here, and everything after. */
  private fail() {
    this.worker?.terminate()
    this.worker = null
    for (const asked of this.pending.values()) {
      if (!recallBuild(asked.key)) this.buildHere(asked.key, asked.build, asked.props, asked.ctx)
    }
    this.pending.clear()
    this.asked.clear()
    this.notify()
  }

  private notify() {
    for (const listener of this.listeners) listener()
  }
}
