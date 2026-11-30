import { type BuildContext, type Built, BuiltView, useBuilt, type Vec3 } from '@runek/core'

export interface BarrelProps {
  position?: Vec3
  rotation?: Vec3
  /** Accepted for the component contract; this component has no seeded variation yet. */
  seed?: number
  radius?: number
  height?: number
  /** Stave color; defaults to the world palette's `wood` slot. */
  color?: string
  /** Hoop color; defaults to the world palette's `metal` slot. */
  hoopColor?: string
}

const SEGMENTS = 14

/** The barrel as data: two frustums bellied at the middle, three hoops, and one cylinder
 *  collider round the belly; one plain cylinder at the `simple` tier. */
function buildBarrel(
  { radius = 0.35, height = 0.9, color, hoopColor }: BarrelProps,
  { unit, palette, lod }: BuildContext,
): Built {
  const wood = { slot: 'wood', color: color ?? palette.wood, roughness: 0.85, flatShading: true }
  const hoop = {
    slot: 'metal.painted',
    color: hoopColor ?? palette.metal,
    metalness: 0.5,
    roughness: 0.5,
  }
  const r = radius * unit
  const h = height * unit
  const rEnd = r * 0.82
  const colliders: Built['colliders'] = [{ cylinder: [h / 2, r], position: [0, h / 2, 0] }]
  const solid = { castShadow: true, receiveShadow: true }
  if (lod === 'simple') {
    return {
      parts: [
        { shape: { cylinder: [rEnd, rEnd, h, 8] }, look: wood, position: [0, h / 2, 0], ...solid },
      ],
      colliders,
    }
  }
  const parts: Built['parts'] = [
    {
      shape: { cylinder: [r, rEnd, h / 2, SEGMENTS] },
      look: wood,
      position: [0, h / 4, 0],
      ...solid,
    },
    {
      shape: { cylinder: [rEnd, r, h / 2, SEGMENTS] },
      look: wood,
      position: [0, (3 * h) / 4, 0],
      ...solid,
    },
  ]
  for (const f of [0.12, 0.5, 0.88]) {
    parts.push({
      shape: { torus: [f === 0.5 ? r * 1.03 : rEnd * 1.06, 0.02 * h, 6, SEGMENTS] },
      look: hoop,
      position: [0, h * f, 0],
      rotation: [Math.PI / 2, 0, 0],
      castShadow: true,
    })
  }
  return { parts, colliders }
}

/** A staved barrel: two frustums bellied at the middle, banded by metal hoops. A
 *  cylinder collider round the bulge. Crate's round sibling. */
export function Barrel(props: BarrelProps) {
  const built = useBuilt(buildBarrel, props)
  return <BuiltView built={built} position={props.position} rotation={props.rotation} />
}

Barrel.build = buildBarrel
Barrel.lod = { simple: 20, none: 70 }
Barrel.bounds = ({ radius = 0.35, height = 0.9 }: BarrelProps): Vec3 => [
  radius * 2,
  height,
  radius * 2,
]
Barrel.groundSitting = true
