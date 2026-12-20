// A few workers that build figures, one figure at a time each. They start when the first figure is
// wanted and stop once nobody has wanted one for a while. Where a page can't have workers (no
// support, a content policy, server rendering), `open` is false and the scheduler builds on the main
// thread as it would without them.
import type { BuiltFigure, Lod } from './build'
import type { FigureSpec } from './spec'

/** Stop idle workers after this long, in milliseconds. */
const IDLE_MS = 30_000

/** Half the cores less one, so physics, text layout and the browser keep theirs; past three, another
 *  worker adds little. */
function most() {
  const cores = globalThis.navigator?.hardwareConcurrency ?? 2
  return Math.min(3, Math.max(1, Math.floor(cores / 2) - 1))
}

// Bundlers find the worker by this exact expression, so it can't be taken apart.
const start = () => new Worker(new URL('./build.worker.ts', import.meta.url), { type: 'module' })

export class FigureWorkers {
  private readonly idle: Worker[] = []
  private readonly busy = new Map<Worker, (built: BuiltFigure) => void>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private failed = false
  private readonly size = most()

  /** `onFail` runs once, when workers turn out not to work here; whatever was out is lost. */
  constructor(private readonly onFail: () => void) {}

  get open() {
    return !this.failed && typeof Worker === 'function'
  }

  /** Whether `build` would start at once. */
  get free() {
    return this.open && (this.idle.length > 0 || this.busy.size < this.size)
  }

  build(spec: FigureSpec, lod: Lod, done: (built: BuiltFigure) => void) {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    try {
      const worker = this.idle.pop() ?? this.start()
      this.busy.set(worker, done)
      worker.postMessage({ spec, lod })
    } catch {
      this.fail()
    }
  }

  private start() {
    const worker = start()
    worker.addEventListener('message', (event: MessageEvent<BuiltFigure>) => {
      const done = this.busy.get(worker)
      this.busy.delete(worker)
      if (this.failed) return
      this.idle.push(worker)
      if (this.busy.size === 0) this.timer = setTimeout(() => this.stop(), IDLE_MS)
      done?.(event.data)
    })
    const fail = (event: Event) => {
      event.preventDefault()
      this.fail()
    }
    worker.addEventListener('error', fail)
    worker.addEventListener('messageerror', fail)
    return worker
  }

  private stop() {
    for (const worker of this.idle.splice(0)) worker.terminate()
    this.timer = null
  }

  private fail() {
    if (this.failed) return
    this.failed = true
    for (const worker of this.busy.keys()) worker.terminate()
    this.busy.clear()
    if (this.timer !== null) clearTimeout(this.timer)
    this.stop()
    this.onFail()
  }
}
