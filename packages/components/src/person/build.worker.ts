// Builds figures off the main thread, or finds them kept from an earlier visit. `workers.ts` starts
// it and sends one job at a time. Keep npm packages out of everything it imports: the worker is its
// own download.
import { type BuiltFigure, buildFigure, type Lod } from './build'
import { finish, surfaceNets } from './sdf'
import { shapeFigure } from './shape'
import type { FigureSpec } from './spec'
import { openStore } from './store'

export interface FigureRequest {
  spec: FigureSpec
  lod: Lod
}

/** What this module needs of a worker's global scope (the app's types are the page's). */
interface Scope {
  addEventListener(type: 'message', listener: (event: MessageEvent<FigureRequest>) => void): void
  postMessage(message: BuiltFigure, transfer: Transferable[]): void
}

const scope = globalThis as unknown as Scope
// One function from each module that decides what a figure looks like.
const opening = openStore([buildFigure, shapeFigure, surfaceNets])

scope.addEventListener('message', ({ data }) => {
  answer(data).catch((error) => {
    // Out of the promise, so the page hears of it and builds on its own thread.
    setTimeout(() => {
      throw error
    })
  })
})

async function answer({ spec, lod }: FigureRequest) {
  const store = await opening
  const key = `${lod}:${JSON.stringify(spec)}`
  const kept = await store?.recall(key)
  if (kept) return send(kept)
  const built = finish(buildFigure(spec, lod))
  // Packed before it is sent, which gives its arrays away.
  const keep = store?.remember(key, built)
  send(built)
  await keep
}

/** Handed over rather than copied: a detailed figure is some 10 MB. */
function send(built: BuiltFigure) {
  const arrays = built.parts.flatMap((p) => [
    p.positions.buffer,
    p.normals.buffer,
    p.indices.buffer,
    p.colors.buffer,
    p.skinIndex.buffer,
    p.skinWeight.buffer,
  ])
  scope.postMessage(built, arrays as ArrayBuffer[])
}
