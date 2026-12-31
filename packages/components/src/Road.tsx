import {
  lazyModule,
  type MaterialLook,
  type MirrorSurface,
  useMaterial,
  useMirrorMaterial,
  useNodeRenderer,
  useWorld,
  type WorldComponentProps,
} from '@runek/core'
import { useEffect, useMemo } from 'react'
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Vector2,
  type WebGLProgramParametersWithUniforms,
} from 'three'
import type { RoadUniforms } from './nodes/street'
import {
  resolveStreet,
  STREET_ALBEDO,
  STREET_FRAGMENT_DECL,
  STREET_RELIEF,
  STREET_ROUGHNESS,
  STREET_STRENGTH,
  STREET_VERTEX_DECL,
  STREET_VERTEX_MAIN,
  type StreetPattern,
} from './surfaces/street'

const streetNodes = lazyModule(() => import('./nodes/street'))
type StreetNodes = typeof import('./nodes/street')

export interface RoadProps extends WorldComponentProps {
  /** Length along local Z, in units. */
  length?: number
  /** Width along local X, in units. */
  width?: number
  /** Deck color; defaults to the palette's `stone`. */
  color?: string
  /** Kerb color; defaults to the palette's `woodDark`. */
  kerbColor?: string
  /** How wet the deck is, 0 (dry, the default) to 1 (standing water): it darkens and reflects
   *  the street, through the world's shared mirror for its height. */
  wet?: number
  /** Lanes marked on the deck, 0 (none, the default) or more: a solid edge line inside each kerb
   *  and a dashed line between lanes, a lane's width being the deck's width over this. */
  lanes?: number
  /** The lane and edge paint; defaults to a worn off-white. */
  paint?: string
  /** A concrete panel's length in units, 0 (none, the default): transverse joints across the
   *  deck, a shade and a slight wander a panel, and a longitudinal joint along each lane line. */
  joints?: number
  /** How worn the deck is, 0 (as laid, the default) to 1 (neglected): tyre-polished wheel paths
   *  in each lane, oil between them, and chipped, faded markings, all moved by `seed`. */
  wear?: number
}

/**
 * A paved street: a flat stone deck with low kerbs along both edges, laid in the XZ plane and
 * draped just above the ground. Straight along local Z. Decorative, like `Path` — it owns no
 * collider; you walk the terrain beneath it. For a meandering dirt trail, use `Path`.
 *
 * Its surface can be marked and weathered in place: `lanes` paints edge and lane lines, `joints`
 * cuts concrete panels and their joints, and `wear` polishes wheel paths into the deck and
 * chips the paint. The paint is drawn in the deck's own shader rather than as meshes or a
 * separate material slot, because it is the same surface: it wears with the asphalt under it,
 * catches the same light, and needs no extra draw.
 */
export function Road({
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  seed = 0,
  length = 12,
  width = 3,
  color,
  kerbColor,
  wet = 0,
  lanes = 0,
  paint = '#ece6da',
  joints = 0,
  wear = 0,
}: RoadProps) {
  const { unit, palette } = useWorld()
  const node = useNodeRenderer()
  const deckColor = color ?? palette.stone
  const kerb = useMaterial({
    slot: 'concrete',
    color: kerbColor ?? palette.woodDark,
    roughness: 1,
  })
  const W = width * unit
  const L = length * unit
  const { pattern, active } = useMemo(
    () => roadPattern({ lanes, joints, wear, seed }, unit),
    [lanes, joints, wear, seed, unit],
  )
  const uniforms = useMemo<RoadUniforms | null>(
    () =>
      active
        ? {
            uRoadLanes: { value: pattern.lanes },
            uRoadHalf: { value: W / 2 },
            uRoadJoints: { value: pattern.joints },
            uRoadWear: { value: pattern.wear },
            uRoadSeed: {
              value: new Vector2(pattern.seedOffsets[0], pattern.seedOffsets[1]),
            },
            uRoadPaint: { value: new Color(paint) },
          }
        : null,
    [active, pattern, W, paint],
  )
  const nodes = node ? streetNodes() : null
  const surface = useMemo(
    () => (active && uniforms ? roadSurface(uniforms, nodes) : undefined),
    [active, uniforms, nodes],
  )
  const mirror = useMirrorMaterial(deckLook(deckColor, wet), wet * 0.8, surface)
  // A dry deck has no mirror to carry a node material, so on WebGPU it makes its own.
  const dryNodes = useMemo(
    () =>
      nodes && active && wet === 0 && uniforms ? nodes.roadMaterial(deckColor, uniforms) : null,
    [nodes, active, wet, deckColor, uniforms],
  )
  const deckMaterial = dryNodes ?? mirror
  useEffect(() => () => dryNodes?.dispose(), [dryNodes])
  const deckGeometry = useMemo(() => roadDeck(W, L, active), [W, L, active])
  useEffect(() => () => deckGeometry?.dispose(), [deckGeometry])
  const kerbW = 0.18 * unit
  const kerbH = 0.12 * unit
  const edge = W / 2 - kerbW / 2

  return (
    <group position={[position[0], position[1] + 0.03 * unit, position[2]]} rotation={rotation}>
      {deckGeometry ? (
        <mesh geometry={deckGeometry} material={deckMaterial} receiveShadow />
      ) : (
        <mesh material={deckMaterial} receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[W, L]} />
        </mesh>
      )}
      <mesh material={kerb} receiveShadow castShadow position={[edge, kerbH / 2, 0]}>
        <boxGeometry args={[kerbW, kerbH, L]} />
      </mesh>
      <mesh material={kerb} receiveShadow castShadow position={[-edge, kerbH / 2, 0]}>
        <boxGeometry args={[kerbW, kerbH, L]} />
      </mesh>
    </group>
  )
}

/** The deck's look: dry asphalt, or darkened and glossier as water fills it. */
export function deckLook(color: string, wet: number): MaterialLook {
  return wet > 0
    ? { slot: 'asphalt', color: wetColor(color, wet), roughness: 1 - 0.7 * wet }
    : { slot: 'asphalt', color, roughness: 1 }
}

/** The pattern a road's props resolve to, and whether it draws anything: at the defaults a road
 *  is today's plain slab. `joints` is in units, as `Road` documents it; the pattern holds metres,
 *  the street coordinates' scale, so it is scaled by the world's `unit` here. */
export function roadPattern({ lanes, joints, wear, seed }: RoadProps, unit = 1) {
  const pattern: StreetPattern = resolveStreet({
    lanes,
    joints: joints === undefined ? undefined : joints * unit,
    wear,
    seed,
  })
  return {
    pattern,
    active: pattern.lanes > 0 || pattern.joints > 0 || pattern.wear > 0,
  }
}

/** The deck with street coordinates (across, along) in metres, or null for the plain deck. */
export function roadDeck(width: number, length: number, active: boolean) {
  if (!active) return null
  const g = new BufferGeometry()
  const x = width / 2
  const z = length / 2
  g.setAttribute(
    'position',
    new Float32BufferAttribute([-x, 0, z, x, 0, z, x, 0, -z, -x, 0, -z], 3),
  )
  g.setAttribute('normal', new Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3))
  g.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
  g.setAttribute('aStreet', new Float32BufferAttribute([-x, z, x, z, x, -z, -x, -z], 2))
  g.setIndex([0, 1, 2, 0, 2, 3])
  return g
}

/** The deck's own shader edits and how strongly it reflects per pixel: one program for every
 *  patterned road, its values in uniforms. */
export function roadSurface(uniforms: RoadUniforms, nodes: StreetNodes | null): MirrorSurface {
  return {
    key: 'road',
    strength: STREET_STRENGTH,
    compile(shader: WebGLProgramParametersWithUniforms) {
      Object.assign(shader.uniforms, uniforms)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>${STREET_VERTEX_DECL}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>${STREET_VERTEX_MAIN}`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>${STREET_FRAGMENT_DECL}`)
        .replace('#include <color_fragment>', `#include <color_fragment>${STREET_ALBEDO}`)
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>${STREET_ROUGHNESS}`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>${STREET_RELIEF}`,
        )
    },
    node: nodes
      ? (material) => nodes.roadNodes(material as Parameters<StreetNodes['roadNodes']>[0], uniforms)
      : undefined,
  }
}

/** A surface darkens as water fills its pores. */
function wetColor(color: string, wet: number) {
  return `#${new Color(color).multiplyScalar(1 - 0.45 * wet).getHexString()}`
}
