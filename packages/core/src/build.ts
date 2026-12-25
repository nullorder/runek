import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
} from 'three'
import type { LightLook } from './light'
import { DEFAULT_LUMINANCE, type WorldLuminance } from './luminance'
import type { MaterialLook } from './material'
import type { WorldPalette } from './palette'
import type { Vec3 } from './types'

/** A piece of geometry, as data: a primitive three builds, or raw vertex arrays. */
export type BuiltShape =
  | { box: [number, number, number] }
  | { cylinder: [radiusTop: number, radiusBottom: number, height: number, segments?: number] }
  | { sphere: [radius: number, widthSegments?: number, heightSegments?: number] }
  | { plane: [width: number, height: number] }
  | {
      torus: [radius: number, tube: number, radialSegments?: number, tubularSegments?: number]
    }
  | {
      arrays: {
        position: Float32Array
        normal?: Float32Array
        uv?: Float32Array
        index?: Uint16Array | Uint32Array
      }
    }

/** One mesh of a build: a shape drawn in a look, placed in the node's own space. */
export interface BuiltPart {
  shape: BuiltShape
  look: MaterialLook
  position?: Vec3
  rotation?: Vec3
  castShadow?: boolean
  receiveShadow?: boolean
}

/** A fixed collider, in the node's own space: a box by its half extents, or an upright
 *  cylinder by its half height and radius. */
export type BuiltCollider = (
  | { cuboid: Vec3 }
  | { cylinder: [halfHeight: number, radius: number] }
) & {
  position?: Vec3
  rotation?: Vec3
}

/** A light the build gives off, registered with the world's light pool like `useLight`. */
export interface BuiltLight {
  look: LightLook
  position: Vec3
  /** Spot only: where the cone aims, in the node's own space. */
  target?: Vec3
}

/**
 * What a component's `build` returns: everything it draws, collides with and lights, as plain
 * data. No React, no three objects (raw arrays aside), so a world can mount it without a
 * component, cache it by props and share it between identical nodes.
 */
export interface Built {
  parts: BuiltPart[]
  colliders?: BuiltCollider[]
  lights?: BuiltLight[]
}

/** How much of a node a streamed world draws: everything, a cheaper stand-in, or nothing. */
export type LodTier = 'full' | 'simple' | 'none'

/** What a build reads from the world: the same values its React form reads from `useWorld()`. */
export interface BuildContext {
  unit: number
  palette: WorldPalette
  /** The world's luminance levels, so a surface drawn as light is as bright as the world says
   *  (`useLuminance` is what the React form reads). Unset is every level at face value. */
  luminance?: WorldLuminance
  /** The tier to build. Unset or `full` is the whole thing (what the React form draws); `simple`
   *  is asked for only by a component that declares it in `lod`. */
  lod?: Exclude<LodTier, 'none'>
}

/**
 * The detail tiers a component with a `build` offers a streamed world, as distances in units
 * from the viewer to the node's footprint: past `simple` it is built with `ctx.lod = 'simple'`,
 * past `none` it isn't drawn. A tier changes only what is drawn: colliders and lights stay the
 * full build's. `Component.lod = { simple: 25, none: 90 }`.
 */
export interface LodSpec {
  simple?: number
  none?: number
}

/** A node switches back to a finer tier only once it is this much nearer than the tier's
 *  distance, so a viewer standing on the line doesn't make it flicker. */
export const LOD_HYSTERESIS = 0.9

/** A registry component's declared tiers. */
export function lodOf(entry: unknown): LodSpec | undefined {
  const lod = (entry as { lod?: unknown } | undefined)?.lod
  return lod && typeof lod === 'object' ? (lod as LodSpec) : undefined
}

/**
 * The tier for a node `distance` units away, given the one it is drawn at now. `scale`
 * stretches every declared distance (a world's `stream.lod`); 0 keeps everything full.
 */
export function lodTier(
  spec: LodSpec | undefined,
  distance: number,
  current: LodTier = 'full',
  scale = 1,
): LodTier {
  if (!spec || !(scale > 0)) return 'full'
  const past = (at: number | undefined, tier: LodTier) => {
    if (at === undefined) return false
    const rank = { full: 0, simple: 1, none: 2 }
    // Already this coarse or coarser: stays until clearly nearer.
    const edge = rank[current] >= rank[tier] ? at * scale * LOD_HYSTERESIS : at * scale
    return distance > edge
  }
  if (past(spec.none, 'none')) return 'none'
  if (past(spec.simple, 'simple')) return 'simple'
  return 'full'
}

/** A footprint a component declares for streaming: a fixed `[w, h, d]` in units, or one from its
 *  props. */
export type BoundsSpec = Vec3 | ((props: Record<string, unknown>) => Vec3)

/** A registry component's declared footprint, for its props. */
export function boundsOf(entry: unknown, props: Record<string, unknown> = {}): Vec3 | undefined {
  const bounds = (entry as { bounds?: unknown } | undefined)?.bounds
  if (typeof bounds === 'function') return (bounds as (p: Record<string, unknown>) => Vec3)(props)
  return Array.isArray(bounds) && bounds.length === 3 ? (bounds as Vec3) : undefined
}

/**
 * A component's geometry as a pure function of its props: `Component.build = (props, ctx) =>
 * Built`, beside its React form. The same props and context must give the same result (CONTRACT
 * §2). A streamed world mounts components that have one without React.
 */
// biome-ignore lint/suspicious/noExplicitAny: each component builds from its own props
export type BuildFunction<P = any> = (props: P, ctx: BuildContext) => Built

/** A registry component that can build without React. */
export function buildOf(entry: unknown): BuildFunction | undefined {
  const fn = (entry as { build?: unknown } | undefined)?.build
  return typeof fn === 'function' ? (fn as BuildFunction) : undefined
}

const geometries = new Map<string, BufferGeometry>()
const ids = new WeakMap<object, number>()
let nextId = 0

/** A stable key for a shape: primitives by their numbers, raw arrays by identity. */
export function shapeKey(shape: BuiltShape): string {
  if ('arrays' in shape) {
    let id = ids.get(shape.arrays)
    if (id === undefined) {
      id = nextId++
      ids.set(shape.arrays, id)
    }
    return `arrays:${id}`
  }
  const [kind, args] = Object.entries(shape)[0] as [string, number[]]
  return `${kind}:${args.map((n) => +n.toFixed(5)).join(',')}`
}

/**
 * The geometry for `shape`, shared by every part anywhere with the same shape: a thousand crates
 * hold one geometry per plank size, not a thousand. Shared geometry is read-only.
 */
export function shapeGeometry(shape: BuiltShape): BufferGeometry {
  const key = shapeKey(shape)
  let geometry = geometries.get(key)
  if (!geometry) {
    if ('box' in shape) geometry = new BoxGeometry(...shape.box)
    else if ('cylinder' in shape) {
      const [top, bottom, height, segments = 16] = shape.cylinder
      geometry = new CylinderGeometry(top, bottom, height, segments)
    } else if ('sphere' in shape) {
      const [radius, w = 16, h = 12] = shape.sphere
      geometry = new SphereGeometry(radius, w, h)
    } else if ('plane' in shape) geometry = new PlaneGeometry(...shape.plane)
    else if ('torus' in shape) {
      const [radius, tube, radial = 8, tubular = 24] = shape.torus
      geometry = new TorusGeometry(radius, tube, radial, tubular)
    } else {
      const { position, normal, uv, index } = shape.arrays
      geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(position, 3))
      if (normal) geometry.setAttribute('normal', new BufferAttribute(normal, 3))
      else geometry.computeVertexNormals()
      if (uv) geometry.setAttribute('uv', new BufferAttribute(uv, 2))
      if (index) geometry.setIndex(new BufferAttribute(index, 1))
    }
    geometry.name = `runek:shape:${key}`
    geometries.set(key, geometry)
  }
  return geometry
}

/** How many shared shape geometries exist (for tests and tooling). */
export function shapeGeometryCount() {
  return geometries.size
}

const builds = new Map<string, Built>()
const MAX_BUILDS = 4096

/** What a build is remembered by: the component, its props (placement aside) and the context. */
export function buildKey(type: string, props: Record<string, unknown>, ctx: BuildContext): string {
  const { position: _p, rotation: _r, children: _c, ...shape } = props
  const tier = ctx.lod && ctx.lod !== 'full' ? `|${ctx.lod}` : ''
  // Levels at face value draw the same as a context that leaves them out, so they key the same.
  const levels = ctx.luminance
  const luminance =
    levels &&
    Object.entries(levels).some(
      ([level, value]) => DEFAULT_LUMINANCE[level as keyof WorldLuminance] !== value,
    )
      ? `|${JSON.stringify(levels)}`
      : ''
  return `${type}|${ctx.unit}|${JSON.stringify(ctx.palette)}${luminance}${tier}|${JSON.stringify(shape)}`
}

/** A build made before under `key`, or undefined. */
export function recallBuild(key: string): Built | undefined {
  return builds.get(key)
}

/** Remember a build under `key` (a worker's result, say), dropping the oldest past the cap. */
export function rememberBuild(key: string, built: Built) {
  if (!builds.has(key) && builds.size >= MAX_BUILDS) {
    builds.delete(builds.keys().next().value as string)
  }
  builds.set(key, built)
}

/**
 * `build(props, ctx)`, remembered by its inputs: identical nodes (a street of the same crate)
 * build once. Keyed on the component, its props and the context.
 */
export function cachedBuild(
  type: string,
  build: BuildFunction,
  props: Record<string, unknown>,
  ctx: BuildContext,
): Built {
  const key = buildKey(type, props, ctx)
  let built = builds.get(key)
  if (!built) {
    built = build(props, ctx)
    rememberBuild(key, built)
  }
  return built
}
