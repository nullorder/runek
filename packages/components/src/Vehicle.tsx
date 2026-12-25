import {
  type BuildContext,
  type Built,
  type BuiltCollider,
  type BuiltLight,
  type BuiltShape,
  BuiltView,
  type MaterialLook,
  useBuilt,
  type Vec3,
  type WorldLuminance,
  type WorldPalette,
} from '@runek/core'
import { BOUNDS, design, type Looks, type VehicleKind } from './vehicle/designs'

export type { VehicleKind }

export interface VehicleProps {
  position?: Vec3
  rotation?: Vec3
  /** Which vehicle to park: a private car, a cab, or a city bus. */
  kind?: VehicleKind
  /** Body paint; defaults to the world palette's `metal` slot for a car or cab, and `fabric` for
   *  a bus. */
  paint?: string
  /** The second body colour; defaults to the world palette's `accent` slot for a cab's belt and
   *  roof, and `wall` for a bus's waist stripe. */
  livery?: string
  /** Lamps on: the lenses glow, a cab's sign and a bus's windows with them, and the world's light
   *  pool lends the vehicle one headlamp spot. */
  lit?: boolean
  /** Seed for the deterministic variation: same seed, same vehicle. */
  seed?: number
}

/** The palette slot each kind paints its body with, and the one its second colour comes from. */
const BODY: Record<VehicleKind, keyof WorldPalette> = { car: 'metal', taxi: 'metal', bus: 'fabric' }
const SECOND: Record<VehicleKind, keyof WorldPalette> = {
  car: 'metal',
  taxi: 'accent',
  bus: 'wall',
}

/** A lens: a glossy surface that glows when it is lit. It names no slot, so a world's window glass
 *  never lands on a lamp; brightness rides in the emissive intensity, where a world's luminance can
 *  lift it past white into bloom. */
function lens(color: string, glow: number): MaterialLook {
  return {
    color,
    roughness: 0.16,
    metalness: 0.1,
    emissive: color,
    emissiveIntensity: glow,
  }
}

/** Every look the designs draw in, from the props, the palette and the world's luminance. */
function looksFor(
  kind: VehicleKind,
  { paint, livery, lit }: VehicleProps,
  palette: WorldPalette,
  levels: WorldLuminance | undefined,
): Looks {
  const lamp = levels?.lamp ?? 1
  const sign = levels?.sign ?? 1
  return {
    paint: {
      slot: 'automotive.paint',
      color: paint ?? palette[BODY[kind]],
      roughness: 0.3,
      metalness: 0.35,
    },
    livery: {
      slot: 'automotive.paint',
      color: livery ?? palette[SECOND[kind]],
      roughness: 0.3,
      metalness: 0.35,
    },
    // A lit bus is a lit room behind its glass, so its panes glow warm at the world's lamp level.
    glass: {
      slot: 'glass',
      color: '#2c4150',
      roughness: 0.08,
      metalness: 0.25,
      transparent: true,
      opacity: 0.62,
      ...(lit && kind === 'bus' ? { emissive: '#ffcf94', emissiveIntensity: 0.55 * lamp } : {}),
    },
    trim: { slot: 'metal.painted', color: '#23262b', roughness: 0.6, metalness: 0.2 },
    rubber: { slot: 'plastic', color: '#1c1e21', roughness: 0.95, metalness: 0 },
    rim: { slot: 'metal.bare', color: '#b6bbc3', roughness: 0.32, metalness: 0.9 },
    head: lens('#f6f0d8', lit ? 1.6 * lamp : 0),
    tail: lens('#a8111b', lit ? 1.3 * lamp : 0),
    indicator: lens('#b06a12', 0),
    interior: { slot: 'fabric', color: '#26241f', roughness: 0.95 },
    sign: lens('#f2ecda', lit ? 1.1 * sign : 0),
  }
}

/** A part scaled by the world's unit. A uniform scale leaves the normals alone. */
function scaleShape(shape: BuiltShape, k: number): BuiltShape {
  if ('arrays' in shape) {
    const { position, normal, uv, index } = shape.arrays
    const scaled = Float32Array.from(position)
    for (let i = 0; i < scaled.length; i++) scaled[i] *= k
    return { arrays: { position: scaled, normal, uv, index } }
  }
  if ('box' in shape) return { box: shape.box.map((n) => n * k) as [number, number, number] }
  if ('cylinder' in shape) {
    const [top, bottom, height, segments] = shape.cylinder
    return { cylinder: [top * k, bottom * k, height * k, segments] }
  }
  if ('sphere' in shape) {
    const [radius, width, height] = shape.sphere
    return { sphere: [radius * k, width, height] }
  }
  if ('plane' in shape) return { plane: [shape.plane[0] * k, shape.plane[1] * k] }
  const [radius, tube, radial, tubular] = shape.torus
  return { torus: [radius * k, tube * k, radial, tubular] }
}

/** The vehicle as data: its parts, one cuboid collider round the body, and a headlamp spot when
 *  it is lit; a five-part silhouette at the `simple` tier. */
function buildVehicle(
  { kind = 'car', paint, livery, lit = false, seed = 1 }: VehicleProps,
  { unit, palette, luminance, lod }: BuildContext,
): Built {
  const built = design(
    kind,
    looksFor(kind, { paint, livery, lit }, palette, luminance),
    seed,
    lod === 'simple',
  )
  const parts =
    unit === 1
      ? built.parts
      : built.parts.map((part) => ({
          ...part,
          shape: scaleShape(part.shape, unit),
          ...(part.position && { position: part.position.map((n) => n * unit) as Vec3 }),
        }))
  const { body } = built
  const middle = ((body.front + body.back) / 2) * unit
  const collider: BuiltCollider = {
    cuboid: [body.half * unit, (body.top * unit) / 2, ((body.front - body.back) * unit) / 2],
    position: [0, (body.top * unit) / 2, middle],
  }
  const lights: BuiltLight[] = lit
    ? [
        {
          look: {
            kind: 'spot',
            color: '#fff2cf',
            intensity: 60,
            distance: 30 * unit,
            angle: 0.5,
            penumbra: 0.6,
          },
          position: [0, 0.8 * unit, body.front * unit],
          target: [0, 0, (body.front + 14) * unit],
        },
      ]
    : []
  return { parts, colliders: [collider], ...(lights.length ? { lights } : {}) }
}

/** A parked vehicle: a seeded car, cab or city bus, generated from its props with no asset and no
 *  state. Wheels sit in arch cut-outs, lamps are framed units, and one cuboid collider covers the
 *  body, so a street of them costs what a street of crates does. */
export function Vehicle(props: VehicleProps) {
  const built = useBuilt(buildVehicle, props)
  return <BuiltView built={built} position={props.position} rotation={props.rotation} />
}

Vehicle.build = buildVehicle
Vehicle.lod = { simple: 30, none: 120 }
Vehicle.bounds = ({ kind = 'car' }: VehicleProps): Vec3 => [...BOUNDS[kind]]
Vehicle.groundSitting = true
