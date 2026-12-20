// One shared queue for figure builds, coarse ones before detailed ones, nearest first. They're built
// in workers where the page can have them, and otherwise in short tasks between frames (never more
// than a few milliseconds at once, so input and rendering stay smooth). Finished builds are cached
// by spec, so identical figures (and a figure that walks out of detail range and back) never build
// twice.
import { type BuiltFigure, buildFigure, type Lod } from './build'
import { FramePace } from './pace'
import type { FigureSpec } from './spec'
import { FigureWorkers } from './workers'

/** On the main thread: longest stretch of build work before yielding back to the page, in milliseconds: at 6, a frame
 *  with a build in it ran half as long again as one without. */
const BUDGET = 3
/** Finished builds kept for reuse (a full-detail one is ~10 MB of arrays). A street holds more
 *  than four people near the camera, and walking back past one would build them again. */
const KEEP: Record<Lod, number> = { near: 8, far: 48 }

type Listener = (built: BuiltFigure) => void

interface Job {
  key: string
  lod: Lod
  spec: FigureSpec
  /** The build under way on the main thread. */
  gen?: Generator<void, BuiltFigure>
  /** In a worker, where it can't be called off: it finishes and is cached even if nobody waits. */
  away?: boolean
  listeners: Map<Listener, () => number>
}

const cache: Record<Lod, Map<string, BuiltFigure>> = { near: new Map(), far: new Map() }
const jobs = new Map<string, Job>()
let ticking = false
const pace = new FramePace()
const workers = new FigureWorkers(() => {
  pace.rest()
  for (const [id, job] of jobs) {
    job.away = false
    if (job.listeners.size === 0) jobs.delete(id)
  }
  schedule()
})

export function figureKey(spec: FigureSpec) {
  return JSON.stringify(spec)
}

/** A finished build, if there is one (refreshing its place in the cache). */
export function peekFigure(key: string, lod: Lod): BuiltFigure | null {
  const hit = cache[lod].get(key)
  if (!hit) return null
  cache[lod].delete(key)
  cache[lod].set(key, hit)
  return hit
}

/**
 * Ask for a build. `onReady` fires once it's done (synchronously when cached); `distance` is read
 * whenever the queue picks its next job. Returns a cancel: a build nobody waits for is dropped.
 */
export function requestFigure(
  spec: FigureSpec,
  key: string,
  lod: Lod,
  distance: () => number,
  onReady: Listener,
): () => void {
  const hit = peekFigure(key, lod)
  if (hit) {
    onReady(hit)
    return () => {}
  }
  const id = `${lod}:${key}`
  let job = jobs.get(id)
  if (!job) {
    job = { key, lod, spec, listeners: new Map() }
    jobs.set(id, job)
  }
  job.listeners.set(onReady, distance)
  schedule()
  const mine = job
  return () => {
    mine.listeners.delete(onReady)
    if (mine.listeners.size === 0 && !mine.away && jobs.get(id) === mine) jobs.delete(id)
    if (jobs.size === 0) pace.rest()
  }
}

function priority(job: Job) {
  let d = Number.POSITIVE_INFINITY
  for (const read of job.listeners.values()) d = Math.min(d, read())
  return (job.lod === 'far' ? 0 : 1e6) + d
}

// A message-channel task runs as soon as the page is idle, without setTimeout's clamping.
let channel: MessageChannel | null = null
function schedule() {
  if (jobs.size === 0) pace.rest()
  if (ticking || jobs.size === 0) return
  ticking = true
  if (typeof MessageChannel === 'function') {
    if (!channel) {
      channel = new MessageChannel()
      channel.port1.onmessage = tick
    }
    channel.port2.postMessage(null)
  } else setTimeout(tick, 0)
}

/** The job to do next: the first coarse build, or else the detailed one nearest the viewer. */
function next(): [string, Job] | null {
  let best: [string, Job] | null = null
  let bestP = Number.POSITIVE_INFINITY
  for (const entry of jobs) {
    if (entry[1].away) continue
    const p = priority(entry[1])
    if (!best || p < bestP) {
      bestP = p
      best = entry
    }
  }
  return best
}

function complete(id: string, job: Job, built: BuiltFigure) {
  jobs.delete(id)
  const store = cache[job.lod]
  store.set(job.key, built)
  while (store.size > KEEP[job.lod]) {
    const oldest = store.keys().next().value
    if (oldest === undefined) break
    store.delete(oldest)
  }
  for (const listener of job.listeners.keys()) listener(built)
}

function tick() {
  ticking = false
  if (workers.open) sendOut()
  else {
    buildHere()
    schedule()
  }
}

/**
 * Give every free worker a job. Each one finished asks for the next. Workers share the machine with
 * the page, and one already short of time loses frames to several at once, so there only one
 * detailed build goes out at a time. Coarse ones always do: a missing figure is worse.
 */
function sendOut() {
  pace.watch()
  while (workers.free) {
    const best = next()
    if (!best) return
    const [id, job] = best
    if (job.lod === 'near' && pace.slow && detailedOut()) return
    job.away = true
    workers.build(job.spec, job.lod, (built) => {
      complete(id, job, built)
      schedule()
    })
  }
}

function detailedOut() {
  for (const job of jobs.values()) if (job.away && job.lod === 'near') return true
  return false
}

function buildHere() {
  const deadline = performance.now() + BUDGET
  while (performance.now() < deadline) {
    const best = next()
    if (!best) return
    const [id, job] = best
    job.gen ??= buildFigure(job.spec, job.lod)
    while (performance.now() < deadline) {
      const r = job.gen.next()
      if (r.done) {
        complete(id, job, r.value)
        break
      }
    }
  }
}
