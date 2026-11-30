import { type BuildContext, type Built, BuiltView, useBuilt, type Vec3 } from '@runek/core'

export interface PillarProps {
  position?: Vec3
  rotation?: Vec3
  /** Accepted for the component contract; this component has no seeded variation yet. */
  seed?: number
  height?: number
  /** Shaft radius at the base, in units. */
  radius?: number
  /** Vertical flutes around the shaft; 0 = smooth. */
  flutes?: number
  /** Defaults to the world palette's `stone` slot. */
  color?: string
}

/** The column as data: plinth, tapered shaft, capital, and one cuboid collider; a plinth, an
 *  eight-sided shaft and an abacus at the `simple` tier. */
function buildPillar(
  { height = 3, radius = 0.28, flutes = 0, color }: PillarProps,
  { unit, palette, lod }: BuildContext,
): Built {
  const tone = color ?? palette.stone
  const stone = { slot: 'stone', color: tone, roughness: 0.92 }
  const shaft = { slot: 'stone', color: tone, roughness: 0.92, flatShading: flutes > 0 }
  const r = radius * unit
  const h = height * unit
  const plinthH = 0.08 * h
  const capH = 0.1 * h
  const shaftH = h - plinthH - capH
  const simple = lod === 'simple'
  const seg = simple ? 8 : flutes > 0 ? flutes : 24
  const solid = { castShadow: true, receiveShadow: true }
  const parts: Built['parts'] = [
    {
      shape: { box: [r * 2.4, plinthH, r * 2.4] },
      look: stone,
      position: [0, plinthH / 2, 0],
      ...solid,
    },
    {
      shape: { cylinder: [r * 0.85, r, shaftH, seg] },
      look: simple ? stone : shaft,
      position: [0, plinthH + shaftH / 2, 0],
      ...solid,
    },
  ]
  if (!simple) {
    parts.push({
      shape: { cylinder: [r * 1.05, r * 0.85, capH * 0.5, 24] },
      look: stone,
      position: [0, h - capH, 0],
      ...solid,
    })
  }
  parts.push({
    shape: { box: [r * 2.3, capH * 0.5, r * 2.3] },
    look: stone,
    position: [0, h - capH * 0.25, 0],
    ...solid,
  })
  return { parts, colliders: [{ cuboid: [r, h / 2, r], position: [0, h / 2, 0] }] }
}

/** A column: square plinth, tapered shaft, square capital. `flutes` facets the
 *  shaft (a fluted look) when set; 0 leaves it smooth. Builds porches, colonnades,
 *  and ruins. */
export function Pillar(props: PillarProps) {
  const built = useBuilt(buildPillar, props)
  return <BuiltView built={built} position={props.position} rotation={props.rotation} />
}

Pillar.build = buildPillar
Pillar.lod = { simple: 35 }
Pillar.bounds = ({ radius = 0.28, height = 3 }: PillarProps): Vec3 => [
  radius * 2.4,
  height,
  radius * 2.4,
]
Pillar.groundSitting = true
