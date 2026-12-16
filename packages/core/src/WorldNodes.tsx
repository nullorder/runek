import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Vector3 } from 'three'
import { type BuiltNode, BuiltNodes } from './BuiltNodes'
import { useBuildContext } from './BuiltView'
import { type BuiltPart, buildOf, type LodTier } from './build'
import { BuildService, type BuildWorkerFactory } from './build-worker'
import type { GroundIndex } from './ground'
import {
  createStreamIndex,
  nearNodes,
  type StreamIndex,
  type StreamSetting,
  streamOptions,
  streamTiers,
} from './stream'
import type { Vec3 } from './types'
import { useWorld } from './useWorld'
import {
  type ComponentRegistry,
  isCompositeDef,
  seedCompositeNodes,
  type WorldNode,
} from './world-data'
import { Zone, type ZoneProps, ZoneScopeProvider } from './Zone'

export interface WorldNodesProps {
  nodes: WorldNode[]
  registry: ComponentRegistry
  /** The world's ground index. Anchored nodes resolve their Y through it; without one they
   *  render with their authored position, as if absolute. */
  ground?: GroundIndex | null
  /** Tree path of the parent node, matching the ground index's paths. Set by recursion. */
  path?: string
  /** Path prefix for this list's entries (`a` marks a composite's arrangement). */
  prefix?: string
  /** Mount only the top-level nodes near the viewer (the avatar, or the camera without one),
   *  by a cell index of their positions and footprints: `true`, or `{ radius, cell }` in units
   *  (default 80 and 20). Nodes with no position, `Group`s and components that opt out
   *  (`stream = false`: the avatar, the sky) are always mounted. */
  stream?: StreamSetting
  /** Where a streamed world runs components' `build`s: a factory for a worker whose module calls
   *  `serveBuilds` (from `@runek/core/worker`). Unset, they build on the main thread; types the
   *  worker can't build, and everything after the worker fails, build there too. */
  buildWorker?: BuildWorkerFactory
}

const asVec3 = (value: unknown): Vec3 | undefined =>
  Array.isArray(value) && value.length === 3 ? (value as Vec3) : undefined

/** Tree path of the `index`th node in a list, as `createGroundIndex` numbers it. */
export const nodePath = (parent: string | undefined, index: number, prefix = '') =>
  parent === undefined ? `${index}` : `${parent}/${prefix}${index}`

/**
 * Render a list of world nodes by looking each `type` up in the registry. Recurses
 * into children. Two node types resolve without a registry component: the built-in
 * `Group` (a plain transform container) and any registry entry that is a composite
 * (expanded eagerly into its arrangement inside a positioned group).
 */
export function WorldNodes(props: WorldNodesProps) {
  // Without streaming it stays hook-free: the list itself, nested lists as WorldNodes again.
  return props.stream ? <StreamedNodes {...props} /> : nodeList(props)
}

// How often, in seconds, the viewer's place is checked against the index; and how far, as a share
// of a cell, the viewer must move between checks for one to run sooner.
const RECHECK = 0.25
const MOVE = 0.25
const viewer = new Vector3()
/** Builds for streamed worlds without a worker of their own. */
const MAIN_THREAD = new BuildService()
const NOTHING: BuiltPart[] = []

interface Streamed {
  index: StreamIndex | null
  nodes: Set<number>
  tiers: Map<number, LodTier>
}

const sameTiers = (a: ReadonlyMap<number, LodTier>, b: ReadonlyMap<number, LodTier>) => {
  if (a.size !== b.size) return false
  for (const [i, tier] of a) if (b.get(i) !== tier) return false
  return true
}

function StreamedNodes({ stream, buildWorker, ...props }: WorldNodesProps) {
  const { nodes, registry, ground } = props
  const { unit, player, lod } = useWorld()
  const camera = useThree((s) => s.camera)
  const lodScale = lod?.options.scale
  const lodBudget = lod?.options.budget
  const index = useMemo(() => {
    const world =
      lodScale === undefined ? undefined : { scale: lodScale, budget: lodBudget ?? Infinity }
    const options = streamOptions(stream, unit, world)
    return options && createStreamIndex(nodes, registry, options, unit, ground)
  }, [nodes, registry, ground, stream, unit, lodScale, lodBudget])
  const types = useMemo(() => nodes.map((node) => node.type), [nodes])
  const look = (at: { x: number; z: number }, current?: Streamed): Streamed => {
    if (!index) return { index, nodes: new Set(), tiers: new Map() }
    const same = current?.index === index ? current : undefined
    const near = nearNodes(index, at.x, at.z, same?.nodes)
    const tiers = streamTiers(index, near, types, registry, at.x, at.z, same?.tiers)
    return { index, nodes: new Set(near), tiers }
  }
  const [mounted, setMounted] = useState<Streamed>(() => look(camera.position))
  const check = useRef({ x: Number.NaN, z: Number.NaN, wait: 0 })

  // Builds go to the app's worker once it is up, else to the main thread. A build that arrives
  // later re-renders the nodes waiting for it.
  const [threaded, setThreaded] = useState<BuildService | null>(null)
  useEffect(() => {
    if (!buildWorker) return
    const service = new BuildService(buildWorker)
    setThreaded(service)
    return () => {
      service.dispose()
      setThreaded(null)
    }
  }, [buildWorker])
  const builds = buildWorker ? threaded : MAIN_THREAD
  const [arrived, setArrived] = useState(0)
  useEffect(() => builds?.subscribe(() => setArrived((n) => n + 1)), [builds])

  useFrame(({ camera }, dt) => {
    if (!index) return
    const at = player?.current ? player.current.getWorldPosition(viewer) : camera.position
    const last = check.current
    last.wait -= dt
    const moved = Math.hypot(at.x - last.x, at.z - last.z)
    if (mounted.index === index && last.wait > 0 && !(moved > index.options.cell * MOVE)) return
    last.x = at.x
    last.z = at.z
    last.wait = RECHECK
    const next = look(at, mounted)
    const current = mounted.index === index ? mounted.nodes : undefined
    if (
      current &&
      next.nodes.size === current.size &&
      [...next.nodes].every((i) => current.has(i)) &&
      sameTiers(next.tiers, mounted.tiers)
    )
      return
    setMounted(next)
  })

  const visible = index
    ? mounted.index === index
      ? mounted.nodes
      : new Set(index.always)
    : undefined

  // Components with a `build` mount from it, without a component per node; the rest as React.
  const ctx = useBuildContext()
  const simpleCtx = useMemo(() => ({ ...ctx, lod: 'simple' as const }), [ctx])
  const split = useMemo(() => {
    if (!index || !visible || !index.options.build) return null
    const react = new Set<number>()
    const built: BuiltNode[] = []
    for (const i of visible) {
      const node = nodes[i]
      const build = buildOf(registry[node.type])
      if (!build || node.children?.length) {
        react.add(i)
        continue
      }
      if (!builds) continue
      const anchored = node.anchor ? ground?.position(nodePath(undefined, i)) : undefined
      const props = anchored ? { ...node.props, position: anchored } : (node.props ?? {})
      const full = builds.get(node.type, build, props, ctx)
      if (!full) continue
      const tier = mounted.index === index ? (mounted.tiers.get(i) ?? 'full') : 'full'
      const parts =
        tier === 'none'
          ? NOTHING
          : tier === 'simple'
            ? builds.get(node.type, build, props, simpleCtx)?.parts
            : undefined
      built.push({
        key: node.id ?? nodePath(undefined, i),
        built: full,
        parts,
        position: asVec3(props.position) ?? [0, 0, 0],
        rotation: asVec3(props.rotation) ?? [0, 0, 0],
      })
    }
    return { react, built }
  }, [index, visible, mounted, nodes, registry, ground, ctx, simpleCtx, builds, arrived])

  return (
    <>
      {nodeList(props, split?.react ?? visible)}
      {split && (
        <BuiltNodes
          items={split.built}
          instance={index?.options.instance}
          cell={index?.options.cell}
        />
      )}
    </>
  )
}

function nodeList(
  { nodes, registry, ground, path: parent, prefix }: WorldNodesProps,
  visible?: ReadonlySet<number>,
) {
  return (
    <>
      {nodes.map((node, index) => {
        if (visible && !visible.has(index)) return null
        const key = node.id ?? index
        const path = nodePath(parent, index, prefix)
        const anchored = node.anchor ? ground?.position(path) : undefined
        const props = anchored ? { ...node.props, position: anchored } : (node.props ?? {})
        const children = node.children?.length ? (
          <WorldNodes nodes={node.children} registry={registry} ground={ground} path={path} />
        ) : null

        if (node.type === 'Group') {
          return (
            <group key={key} position={asVec3(props.position)} rotation={asVec3(props.rotation)}>
              {children}
            </group>
          )
        }

        if (node.type === 'Zone') {
          return (
            <Zone key={key} {...(props as unknown as ZoneProps)}>
              {children}
            </Zone>
          )
        }

        const entry = registry[node.type]
        if (!entry) {
          console.warn(`[runek] Unknown component "${node.type}" — skipped.`)
          return null
        }

        if (isCompositeDef(entry)) {
          const arrangement = seedCompositeNodes(entry.nodes, props.seed as number | undefined)
          return (
            <group key={key} position={asVec3(props.position)} rotation={asVec3(props.rotation)}>
              {/* Zones in the arrangement get ids of this instance's own. */}
              <ZoneScopeProvider prefix={node.id ?? path}>
                <WorldNodes
                  nodes={arrangement}
                  registry={registry}
                  ground={ground}
                  path={path}
                  prefix="a"
                />
              </ZoneScopeProvider>
              {children}
            </group>
          )
        }

        const Component = entry
        // Pass nested child nodes as children only when present; otherwise render with no
        // children expression so `props.children` (e.g. a `Sign`'s text authored in JSON)
        // flows through instead of being clobbered by a null child.
        return children ? (
          <Component key={key} {...props}>
            {children}
          </Component>
        ) : (
          <Component key={key} {...props} />
        )
      })}
    </>
  )
}
