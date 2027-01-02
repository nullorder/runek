import { boundsOf, type LodTier, lodOf, lodTier } from './build'
import type { GroundIndex } from './ground'
import type { StreamSetting } from './stream-setting'
import type { Vec3 } from './types'
import { type ComponentRegistry, isCompositeDef, type WorldNode } from './world-data'

export type { StreamSetting } from './stream-setting'

export interface StreamOptions {
  /** Mount a node once its footprint comes within this many world units of the viewer. */
  radius: number
  /** Side of the index's grid cells, in world units. */
  cell: number
  /** Mount components that have a `build` from it, without a React component per node. */
  build: boolean
  /** Scale on components' declared LOD distances (in units); 0 draws everything at full detail. */
  lod: number
  /** The most built nodes drawn at full detail, nearest first. */
  budget: number
  /** Draw identical built parts across nodes as instances of one mesh per cell. */
  instance: boolean
}

/** Mounted nodes stay until they are this much farther than `radius`, so a viewer standing on a
 *  boundary doesn't make them flicker in and out. */
export const STREAM_HYSTERESIS = 1.25

export const DEFAULT_STREAM: StreamOptions = {
  radius: 80,
  cell: 20,
  build: true,
  lod: 1,
  budget: Number.POSITIVE_INFINITY,
  instance: true,
}

let warnedLod = false

/**
 * The options a world's `stream` setting asks for, or null when it doesn't stream. Detail comes
 * from the world's own `lod` setting (`lod`); the older `stream.lod` and `stream.budget` still
 * win where given, with a warning.
 */
export function streamOptions(
  setting: StreamSetting | undefined,
  unit = 1,
  lod?: { scale: number; budget: number },
): StreamOptions | null {
  if (!setting) return null
  const given = setting === true ? {} : setting
  if ((given.lod !== undefined || given.budget !== undefined) && !warnedLod) {
    warnedLod = true
    console.warn('Runek: "stream.lod" and "stream.budget" moved to the world\'s own "lod" setting.')
  }
  return {
    radius: (given.radius ?? DEFAULT_STREAM.radius) * unit,
    cell: (given.cell ?? DEFAULT_STREAM.cell) * unit,
    build: given.build ?? DEFAULT_STREAM.build,
    lod: (given.lod ?? lod?.scale ?? DEFAULT_STREAM.lod) * unit,
    budget: given.budget ?? lod?.budget ?? DEFAULT_STREAM.budget,
    instance: given.instance ?? DEFAULT_STREAM.instance,
  }
}

/** Top-level nodes by grid cell, with each one's footprint on the ground plane. */
export interface StreamIndex {
  options: StreamOptions
  /** Nodes mounted wherever the viewer is: no position, a `Group`, or a component that opts out
   *  (`stream = false` on it: the avatar, the sky, an ocean that follows the camera). */
  always: number[]
  /** Cell key to the nodes whose footprint touches the cell. */
  cells: Map<string, number[]>
  /** Footprint per node as `[minX, minZ, maxX, maxZ]`, in world units (unset for `always`). */
  boxes: ([number, number, number, number] | undefined)[]
}

const asVec3 = (value: unknown): Vec3 | undefined =>
  Array.isArray(value) && value.length === 3 && value.every((n) => typeof n === 'number')
    ? (value as Vec3)
    : undefined

/** Half the footprint's side, in world units: a composite's `bounds`, a component's declared
 *  `bounds`, else a `size` prop (`[w, d]`, `[w, h, d]` or one edge), else `width` and `depth`
 *  props (a tower, a slab), else a point. Square and rotation-proof. */
export function halfExtent(node: WorldNode, registry: ComponentRegistry, unit = 1): number {
  const entry = registry[node.type]
  const props = node.props ?? {}
  const declared = isCompositeDef(entry) ? entry.bounds : boundsOf(entry, props)
  if (declared) {
    const [w, , d] = declared
    return (Math.hypot(w, d) / 2) * unit
  }
  const size = props.size
  if (typeof size === 'number' && size > 0) return (Math.SQRT2 / 2) * size * unit
  if (Array.isArray(size) && size.every((n) => typeof n === 'number')) {
    const [w, a, b] = size as number[]
    const d = size.length === 3 ? b : a
    return (Math.hypot(w, d ?? w) / 2) * unit
  }
  const { width, depth } = props
  if (typeof width === 'number' || typeof depth === 'number') {
    const w = typeof width === 'number' ? width : (depth as number)
    const d = typeof depth === 'number' ? depth : w
    return (Math.hypot(w, d) / 2) * unit
  }
  return 0
}

const key = (x: number, z: number) => `${x},${z}`

/**
 * Index a world's top-level nodes by cell for streaming. A node's place is its `position`
 * (through the ground index when anchored) and its footprint its composite `bounds` or `size`.
 */
export function createStreamIndex(
  nodes: WorldNode[],
  registry: ComponentRegistry,
  options: StreamOptions,
  unit = 1,
  ground?: GroundIndex | null,
): StreamIndex {
  const always: number[] = []
  const cells = new Map<string, number[]>()
  const boxes: StreamIndex['boxes'] = []
  nodes.forEach((node, i) => {
    const entry = registry[node.type] as { stream?: boolean } | undefined
    const position = (node.anchor && ground?.position(`${i}`)) || asVec3(node.props?.position)
    if (node.type === 'Group' || node.type === 'Zone' || !position || entry?.stream === false) {
      always.push(i)
      return
    }
    const r = halfExtent(node, registry, unit)
    const box: [number, number, number, number] = [
      position[0] - r,
      position[2] - r,
      position[0] + r,
      position[2] + r,
    ]
    boxes[i] = box
    const { cell } = options
    for (let cx = Math.floor(box[0] / cell); cx <= Math.floor(box[2] / cell); cx++) {
      for (let cz = Math.floor(box[1] / cell); cz <= Math.floor(box[3] / cell); cz++) {
        const k = key(cx, cz)
        const list = cells.get(k)
        if (list) list.push(i)
        else cells.set(k, [i])
      }
    }
  })
  return { options, always, cells, boxes }
}

/** Distance on the ground plane from `(x, z)` to a footprint (0 inside it). */
export function distanceTo(box: [number, number, number, number], x: number, z: number) {
  const dx = Math.max(box[0] - x, 0, x - box[2])
  const dz = Math.max(box[1] - z, 0, z - box[3])
  return Math.hypot(dx, dz)
}

/**
 * The nodes to mount for a viewer at `(x, z)`: every node that never streams, those whose
 * footprint is within `radius`, and those in `mounted` still within `radius` times
 * `STREAM_HYSTERESIS`. Sorted by index.
 */
export function nearNodes(
  index: StreamIndex,
  x: number,
  z: number,
  mounted?: ReadonlySet<number>,
): number[] {
  const { radius, cell } = index.options
  const reach = radius * STREAM_HYSTERESIS
  const near = new Set(index.always)
  for (let cx = Math.floor((x - reach) / cell); cx <= Math.floor((x + reach) / cell); cx++) {
    for (let cz = Math.floor((z - reach) / cell); cz <= Math.floor((z + reach) / cell); cz++) {
      for (const i of index.cells.get(key(cx, cz)) ?? []) {
        if (near.has(i)) continue
        const box = index.boxes[i]
        if (!box) continue
        const d = distanceTo(box, x, z)
        if (d <= radius || (mounted?.has(i) && d <= reach)) near.add(i)
      }
    }
  }
  return [...near].sort((a, b) => a - b)
}

/**
 * The detail tier for each built node a viewer at `(x, z)` sees: by its component's declared
 * `lod` distances (scaled by `options.lod`), with each node's current tier for hysteresis, then
 * held to `options.budget` nodes at full detail, nearest first (the rest drop to `simple` where
 * offered). `nodes` are indices into the world's top-level nodes.
 */
export function streamTiers(
  index: StreamIndex,
  nodes: readonly number[],
  types: readonly string[],
  registry: ComponentRegistry,
  x: number,
  z: number,
  current?: ReadonlyMap<number, LodTier>,
): Map<number, LodTier> {
  const { lod, budget } = index.options
  const tiers = new Map<number, LodTier>()
  const full: { i: number; d: number }[] = []
  for (const i of nodes) {
    const box = index.boxes[i]
    const spec = lodOf(registry[types[i]])
    const d = box ? distanceTo(box, x, z) : 0
    const tier = lodTier(spec, d, current?.get(i), lod)
    tiers.set(i, tier)
    if (tier === 'full' && spec?.simple !== undefined) full.push({ i, d })
  }
  const fullBudget = Math.floor(budget)
  if (full.length > fullBudget) {
    full.sort((a, b) => a.d - b.d || a.i - b.i)
    for (let k = fullBudget; k < full.length; k++) tiers.set(full[k].i, 'simple')
  }
  return tiers
}
