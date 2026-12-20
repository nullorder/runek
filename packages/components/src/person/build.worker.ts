// Builds figures off the main thread. `workers.ts` starts it and sends one job at a time. Keep npm
// packages out of everything it imports: the worker is its own download.
import { type BuiltFigure, buildFigure, type Lod } from './build'
import { finish } from './sdf'
import type { FigureSpec } from './spec'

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

scope.addEventListener('message', ({ data }) => {
  const built = finish(buildFigure(data.spec, data.lod))
  // Handed over rather than copied: a detailed figure is some 14 MB.
  const arrays = built.parts.flatMap((p) => [
    p.positions.buffer,
    p.normals.buffer,
    p.indices.buffer,
    p.colors.buffer,
    p.skinIndex.buffer,
    p.skinWeight.buffer,
  ])
  scope.postMessage(built, arrays as ArrayBuffer[])
})
