import {
  type BuildContext,
  type Built,
  BuiltView,
  useBuilt,
  type Vec3,
  type WorldComponentProps,
} from '@runek/core'

export interface StoolProps extends WorldComponentProps {
  /** Seat height above the ground, in units. */
  height?: number
  /** Seat radius, in units. */
  radius?: number
  /** Color; defaults to the palette's `wood`. */
  color?: string
}

const LEGS = [0, 1, 2].map((i) => (i / 3) * Math.PI * 2)

/** The stool as data: a disc seat on three legs, and one thin cylinder collider; the seat on a
 *  single post at the `simple` tier. */
function buildStool(
  { height = 0.95, radius = 0.24, color }: StoolProps,
  { unit, palette, lod }: BuildContext,
): Built {
  const wood = color ?? palette.wood
  const seat = { slot: 'wood', color: wood, roughness: 0.7 }
  const leg = { slot: 'wood', color: wood, roughness: 0.8 }
  const H = height * unit
  const R = radius * unit
  const seatT = 0.07 * unit
  const legR = 0.035 * unit
  const spread = R * 0.78
  const simple = lod === 'simple'
  const parts: Built['parts'] = [
    {
      shape: { cylinder: [R, R, seatT, simple ? 8 : 16] },
      look: seat,
      position: [0, H - seatT / 2, 0],
      castShadow: true,
      receiveShadow: true,
    },
  ]
  if (simple) {
    parts.push({
      shape: { cylinder: [legR * 2, legR * 2, H - seatT, 6] },
      look: leg,
      position: [0, (H - seatT) / 2, 0],
      castShadow: true,
    })
  } else {
    for (const a of LEGS) {
      parts.push({
        shape: { cylinder: [legR, legR, H - seatT, 6] },
        look: leg,
        position: [Math.cos(a) * spread, (H - seatT) / 2, Math.sin(a) * spread],
        castShadow: true,
      })
    }
  }
  return { parts, colliders: [{ cylinder: [H / 2, R * 0.6], position: [0, H / 2, 0] }] }
}

/** A round bar stool: a disc seat on three splayed legs. A thin cylinder collider. */
export function Stool(props: StoolProps) {
  const built = useBuilt(buildStool, props)
  return <BuiltView built={built} position={props.position} rotation={props.rotation} />
}

Stool.build = buildStool
Stool.lod = { simple: 15, none: 50 }
Stool.bounds = ({ radius = 0.24, height = 0.95 }: StoolProps): Vec3 => [
  radius * 2,
  height,
  radius * 2,
]
Stool.groundSitting = true
