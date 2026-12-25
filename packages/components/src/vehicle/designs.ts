import { type BuiltPart, type MaterialLook, rng, sub } from '@runek/core'
import {
  archStations,
  bevelBox,
  box,
  cylinderX,
  loft,
  type MeshData,
  merge,
  mirrorX,
  openingStations,
  ribbon,
  slab,
  translate,
  wheelWell,
} from './geom'
import { lamp, seat, steeringWheel, wheel } from './parts'

export type VehicleKind = 'car' | 'taxi' | 'bus'

/** The looks a design draws its parts in; the component names them once for every kind. */
export interface Looks {
  /** The body. */
  paint: MaterialLook
  /** A second body colour: a cab's waist and roof, a bus's waist stripe. */
  livery: MaterialLook
  glass: MaterialLook
  /** Bumpers, bezels, seals, handles: moulded black parts. */
  trim: MaterialLook
  /** Tyres. */
  rubber: MaterialLook
  /** Rims and spokes. */
  rim: MaterialLook
  head: MaterialLook
  tail: MaterialLook
  indicator: MaterialLook
  /** The cabin behind the glass. */
  interior: MaterialLook
  /** A lit sign or destination board. */
  sign: MaterialLook
}

/** The numbers the far silhouette draws from. */
interface Far {
  sill: number
  /** The window band's bottom and top, where the glasshouse starts and the roof begins. */
  glass: [number, number]
  glassHalf: number
  radius: number
  tyre: number
  track: number
  axles: number[]
}

/** What a design hands back: its parts, and the box its collider takes. */
export interface Design {
  parts: BuiltPart[]
  /** The parked body as a box: half its width, its roof height, its nose and its tail. */
  body: { half: number; top: number; front: number; back: number }
  far: Far
}

/** The footprint and height a streamed world reserves for a vehicle, mirrors included. */
export const BOUNDS: Record<VehicleKind, [number, number, number]> = {
  car: [1.84, 1.44, 4.1],
  taxi: [1.72, 1.62, 3.66],
  bus: [2.66, 3.06, 10.75],
}

/** The box every part fills: what the collider covers, so a vehicle's collider can never end up
 *  narrower than the thing the viewer sees. */
function bodyOf(parts: BuiltPart[]): Design['body'] {
  let [minX, minY, minZ] = [Infinity, Infinity, Infinity]
  let [maxX, maxY, maxZ] = [-Infinity, -Infinity, -Infinity]
  for (const part of parts) {
    if (!('arrays' in part.shape)) continue
    const { position } = part.shape.arrays
    const at = part.position ?? [0, 0, 0]
    for (let i = 0; i < position.length; i += 3) {
      minX = Math.min(minX, position[i] + at[0])
      maxX = Math.max(maxX, position[i] + at[0])
      minY = Math.min(minY, position[i + 1] + at[1])
      maxY = Math.max(maxY, position[i + 1] + at[1])
      minZ = Math.min(minZ, position[i + 2] + at[2])
      maxZ = Math.max(maxZ, position[i + 2] + at[2])
    }
  }
  return { half: Math.max(maxX, -minX), top: maxY, front: maxZ, back: minZ }
}

/** A part from its vertices, in one look. */
function piece(meshes: MeshData | MeshData[], look: MaterialLook, shadow = false): BuiltPart {
  const mesh = Array.isArray(meshes) ? merge(...meshes) : meshes
  return {
    shape: { arrays: { position: mesh.position, normal: mesh.normal, index: mesh.index } },
    look,
    ...(shadow ? { castShadow: true, receiveShadow: true } : {}),
  }
}

interface Mount {
  x: number
  z: number
}

/** A wheel at each mount, tyres and rims each merged into one part: a parked vehicle never turns
 *  them, so all four cost two draws rather than eight. */
function wheels(mounts: Mount[], radius: number, width: number, looks: Looks): BuiltPart[] {
  const built = wheel(radius, width)
  const tyres: MeshData[] = []
  const rims: MeshData[] = []
  for (const mount of mounts) {
    const at = (mesh: MeshData) =>
      translate(mount.x > 0 ? mesh : mirrorX(mesh), [mount.x, radius, mount.z])
    tyres.push(at(built.tyre))
    rims.push(at(built.rim))
  }
  return [piece(tyres, looks.rubber, true), piece(rims, looks.rim)]
}

const mounts = (axles: number[], track: number): Mount[] =>
  axles.flatMap((z) => [
    { x: track, z },
    { x: -track, z },
  ])

// --- private cars ----------------------------------------------------------

/** A car's proportions, in metres. */
interface CarSpec {
  /** Nose and tail, along z. */
  front: number
  back: number
  /** Half the body's width at the waist, and the floor line's height. */
  half: number
  sill: number
  /** The waist (widest) height, and the roof's. */
  waist: number
  top: number
  /** Wheel centres along z, the tyre's radius and width, and the track. */
  axles: [number, number]
  radius: number
  tyre: number
  track: number
  /** The glasshouse: the screen's foot and head (z), the roof's rear edge, the tail glass's foot
   *  and its height. */
  screen: [number, number]
  roofBack: number
  tail: [number, number]
  glassHalf: number
  /** The roof cap's front and rear edges along z. */
  cap: [number, number]
  headY: [number, number]
  tailY: [number, number]
  mirror: [number, number]
  /** A cab: the waist and roof wear the livery, and a roof sign rides on top. */
  taxi: boolean
}

/** A hatchback, 4.04 m: a short nose and a cabin that runs back to a near-vertical tail. */
const CAR: CarSpec = {
  front: 2.02,
  back: -2.02,
  half: 0.86,
  sill: 0.3,
  waist: 0.9,
  top: 1.44,
  axles: [1.28, -1.26],
  radius: 0.31,
  tyre: 0.2,
  track: 0.75,
  screen: [1.02, 0.46],
  roofBack: -1.3,
  tail: [-1.56, 0.94],
  glassHalf: 0.8,
  cap: [0.5, -1.32],
  headY: [0.62, 0.78],
  tailY: [0.7, 0.92],
  mirror: [0.92, 1.02],
  taxi: false,
}

/** A tall, boxy cab, 3.6 m: a dark waist, a bright belt and roof, and a sign on top. */
const TAXI: CarSpec = {
  front: 1.8,
  back: -1.8,
  half: 0.8,
  sill: 0.34,
  waist: 0.98,
  top: 1.52,
  axles: [1.02, -1.08],
  radius: 0.3,
  tyre: 0.18,
  track: 0.7,
  screen: [1.06, 0.44],
  roofBack: -1.32,
  tail: [-1.56, 0.94],
  glassHalf: 0.755,
  cap: [0.5, -1.34],
  headY: [0.67, 0.79],
  tailY: [0.6, 0.94],
  mirror: [1.0, 1.1],
  taxi: true,
}

/** One private car or cab: a lofted body with its arches cut in, its glasshouse, trim, lamps and
 *  cabin. Our own shape: no make's grille, badge or body. */
function privateCar(spec: CarSpec, looks: Looks, seed: number): Design {
  const { front, back, half, sill, waist, top } = spec
  const [frontAxle, rearAxle] = spec.axles
  const random = rng(sub(seed, 23))
  const nose = 0.28
  const cap = 0.05
  // A cab paints its waist, roof and pillars in the livery; a car is one colour throughout.
  const bodywork: MeshData[] = []
  const belts: MeshData[] = []
  const trimmed: MeshData[] = []
  const glass: MeshData[] = []
  const interior: MeshData[] = []
  const head: MeshData[] = []
  const tail: MeshData[] = []
  const indicators: MeshData[] = []
  const sign: MeshData[] = []

  bodywork.push(
    loft(
      archStations(
        [
          {
            z: front - cap,
            y0: sill,
            yT: sill + nose,
            half: half - 0.04,
            yW: sill + nose / 2,
            shoulder: 2,
          },
          { z: front - 0.12, y0: sill, yT: waist - 0.1, half, yW: waist - 0.24, shoulder: 2 },
          { z: front - 0.22, y0: sill, yT: waist, half, yW: waist - 0.06, shoulder: 2 },
          {
            z: spec.roofBack + 0.2,
            y0: sill,
            yT: waist + 0.02,
            half,
            yW: waist - 0.04,
            shoulder: 2,
          },
          { z: back + 0.12, y0: sill, yT: waist - 0.04, half, yW: waist - 0.08, shoulder: 2 },
          {
            z: back + cap,
            y0: sill + 0.02,
            yT: sill + nose * 1.1,
            half: half - 0.05,
            yW: sill + nose * 0.6,
            shoulder: 2,
          },
        ],
        [
          { z: frontAxle, cy: spec.radius, r: spec.radius + 0.05 },
          { z: rearAxle, cy: spec.radius, r: spec.radius + 0.05 },
        ],
      ),
    ),
  )
  // The roof: a shade narrower than the body and a shade wider than the glass, its edges turned
  // over a rounded shoulder, so the panes meet it rather than standing proud of it.
  const roof = loft([
    {
      z: spec.cap[0],
      y0: top - 0.1,
      yT: top,
      half: spec.glassHalf + 0.01,
      yW: top - 0.05,
      roof: 0.93,
      shoulder: 2,
    },
    {
      z: spec.cap[1],
      y0: top - 0.1,
      yT: top,
      half: spec.glassHalf + 0.01,
      yW: top - 0.05,
      roof: 0.93,
      shoulder: 2,
    },
  ])
  const pillars: MeshData[] = []
  for (const z of [spec.screen[1], (spec.screen[1] + spec.roofBack) / 2, spec.roofBack]) {
    for (const x of [spec.glassHalf + 0.005, -(spec.glassHalf + 0.005)]) {
      pillars.push(box(0.07, waist - 0.01, top - 0.07, 0.07, x, z))
    }
  }
  if (spec.taxi) {
    belts.push(roof, ...pillars)
    // A belt that wraps the cab under the glass.
    belts.push(
      loft([
        { z: 1.1, y0: waist - 0.04, yT: waist + 0.04, half: half + 0.004, yW: waist, shoulder: 1 },
        {
          z: -1.62,
          y0: waist - 0.04,
          yT: waist + 0.04,
          half: half + 0.004,
          yW: waist,
          shoulder: 1,
        },
      ]),
    )
  } else {
    bodywork.push(roof, ...pillars)
    for (const x of [half - 0.004, -(half - 0.004)]) {
      bodywork.push(box(0.02, waist - 0.1, waist - 0.02, (front - back) * 0.42, x, 0.1))
    }
  }

  glass.push(
    slab(
      0,
      [
        [spec.screen[0], waist - 0.02],
        [spec.screen[1], top - 0.06],
        [spec.screen[1], top - 0.1],
        [spec.screen[0] - 0.03, waist - 0.06],
      ],
      spec.glassHalf * 2,
    ),
    slab(
      0,
      [
        [spec.roofBack - 0.02, top - 0.08],
        [spec.tail[0], spec.tail[1]],
        [spec.tail[0], spec.tail[1] - 0.05],
        [spec.roofBack + 0.02, top - 0.12],
      ],
      (spec.glassHalf - 0.02) * 2,
    ),
  )
  for (const side of [1, -1]) {
    glass.push(
      slab(
        side * (spec.glassHalf - 0.01),
        [
          [spec.screen[1] - 0.04, waist - 0.01],
          [spec.screen[1] - 0.01, top - 0.08],
          [spec.roofBack, top - 0.08],
          [spec.roofBack + 0.02, waist - 0.01],
        ],
        0.02,
      ),
    )
    trimmed.push(
      box(
        0.026,
        waist - 0.03,
        waist + 0.015,
        Math.abs(spec.screen[1] - spec.roofBack) + 0.06,
        side * (spec.glassHalf + 0.002),
        (spec.screen[1] + spec.roofBack) / 2,
      ),
    )
    trimmed.push(
      box(0.1, spec.mirror[0], spec.mirror[1], 0.13, side * (half + 0.005), spec.screen[0] - 0.3),
    )
    // The wheel wells: a dark pocket behind each tyre, so a wheel sits in an arch, not in front
    // of a slab.
    for (const z of [frontAxle, rearAxle]) {
      trimmed.push(
        wheelWell(
          side * (spec.track - 0.26),
          side * (spec.track + spec.tyre / 2 - 0.01),
          z,
          spec.radius,
          spec.radius + 0.05,
        ),
      )
    }
  }

  trimmed.push(
    // Bumpers, proud of the body's faces and chamfered at their corners, with a rub strip.
    bevelBox(half * 2 - 0.03, sill, sill + 0.24, 0.1, 0.07, 0, front - 0.05),
    bevelBox(half * 2 - 0.03, sill, sill + 0.26, 0.1, 0.07, 0, back + 0.05),
    box(half * 2 - 0.16, sill + 0.09, sill + 0.13, 0.02, 0, front),
    // A dark intake under the nose: no grille of any make's shape.
    box(0.56, sill + 0.15, sill + 0.26, 0.03, 0, front - 0.02),
  )
  for (const z of [-0.3, 0.4]) {
    for (const x of [half + 0.006, -(half + 0.006)]) {
      trimmed.push(
        ribbon(
          [
            [x, sill + 0.14, z + 0.1],
            [x, waist - 0.03, z + 0.08],
          ],
          0.012,
          [Math.sign(x), 0, 0],
        ),
      )
    }
  }
  for (const z of [-0.24, 0.46]) {
    for (const x of [half + 0.006, -(half + 0.006)]) {
      trimmed.push(box(0.03, waist - 0.16, waist - 0.12, 0.14, x, z))
    }
  }
  for (const side of [0.58, -0.58]) {
    const x = side * half
    // The lamp units sit back over the sloping nose and tail, not floating off their faces.
    const frontUnit = lamp(x, spec.headY[0], spec.headY[1], half * 0.5, front - 0.07, 1)
    const rearUnit = lamp(x, spec.tailY[0], spec.tailY[1], half * 0.46, back + 0.07, -1)
    trimmed.push(frontUnit.housing, rearUnit.housing)
    head.push(frontUnit.lens)
    tail.push(rearUnit.lens)
    indicators.push(
      box(0.1, spec.headY[0], spec.headY[0] + 0.06, 0.03, side * (half * 0.95), front - 0.075),
      box(0.1, spec.tailY[0], spec.tailY[0] + 0.06, 0.03, side * (half * 0.95), back + 0.075),
    )
  }
  if (spec.taxi) {
    // The roof sign: a pale box seated on the roof, with a dark band on each face, lit when the
    // cab is.
    sign.push(box(0.46, top - 0.01, top + 0.095, 0.28, 0, -0.1))
    for (const z of [-0.246, 0.046]) trimmed.push(box(0.34, top + 0.03, top + 0.065, 0.012, 0, z))
  }
  // A whip aerial laid along the roof's edge, inside its top: where it sits is drawn from the seed.
  trimmed.push(
    box(0.016, top - 0.05, top, 0.02, 0.2 + random() * 0.08, spec.cap[1] + 0.25 + random() * 0.3),
  )

  interior.push(
    box(
      half * 1.6,
      sill + 0.14,
      sill + 0.2,
      Math.abs(spec.screen[1] - spec.tail[0]),
      0,
      (spec.screen[1] + spec.tail[0]) / 2,
    ),
    box(half * 1.58, sill + 0.2, waist - 0.08, 0.28, 0, spec.screen[1] - 0.16),
    seat(-0.38, spec.screen[1] - 0.62, waist - 0.34, 0.42),
    seat(0.38, spec.screen[1] - 0.62, waist - 0.34, 0.42),
    seat(0, spec.tail[0] + 0.36, waist - 0.36, 1.1),
    steeringWheel(-0.38, waist - 0.12, spec.screen[1] - 0.36, 0.16, 0.4),
  )

  const parts: BuiltPart[] = [
    piece(bodywork, looks.paint, true),
    ...(belts.length ? [piece(belts, looks.livery, true)] : []),
    piece(glass, looks.glass),
    piece(trimmed, looks.trim, true),
    piece(interior, looks.interior),
    piece(head, looks.head),
    piece(tail, looks.tail),
    piece(indicators, looks.indicator),
    ...(sign.length ? [piece(sign, looks.sign)] : []),
    ...wheels(mounts(spec.axles, spec.track), spec.radius, spec.tyre, looks),
  ]
  return {
    parts,
    body: bodyOf(parts),
    far: {
      sill,
      glass: [waist, top - 0.08],
      glassHalf: spec.glassHalf,
      radius: spec.radius,
      tyre: spec.tyre,
      track: spec.track,
      axles: spec.axles,
    },
  }
}

// --- city bus --------------------------------------------------------------

const BUS = {
  half: 1.28,
  length: 5.3,
  top: 3.05,
  sill: 0.3,
  /** The height the flank is widest at: the top of the window band, so the bays sit flat. */
  waist: 2.5,
  radius: 0.48,
  tyre: 0.3,
  track: 1.06,
  axles: [3.55, -3.3],
}

/** A single-decker, 10.6 m: squared wheel openings, seven window bays down each side, a wrapping
 *  waist stripe, a destination board at each end and a kerb-side door front and centre. */
function cityBus(looks: Looks, seed: number): Design {
  const { half, length, top, sill, waist, radius, tyre, track, axles } = BUS
  const random = rng(sub(seed, 3))
  const gap = 0.12
  const bayHi = length - 0.45
  const bayLo = -length + 0.7
  const bayWidth = (bayHi - bayLo - gap * 6) / 7
  const bays = Array.from({ length: 7 }, (_, k): [number, number] => {
    const from = bayHi - k * (bayWidth + gap)
    return [from, from - bayWidth]
  })
  const painted: MeshData[] = []
  const livery: MeshData[] = []
  const glass: MeshData[] = []
  const trimmed: MeshData[] = []
  const head: MeshData[] = []
  const tail: MeshData[] = []
  const indicators: MeshData[] = []
  const sign: MeshData[] = []

  painted.push(
    loft(
      openingStations(
        [
          {
            z: length - 0.12,
            y0: sill,
            yT: top - 0.22,
            half: half - 0.05,
            yW: waist,
            roof: 0.92,
            shoulder: 2,
          },
          { z: length, y0: sill, yT: top, half, yW: waist, roof: 0.92, shoulder: 2 },
          { z: -length, y0: sill, yT: top, half, yW: waist, roof: 0.92, shoulder: 2 },
          {
            z: -length + 0.12,
            y0: sill,
            yT: top - 0.22,
            half: half - 0.05,
            yW: waist,
            roof: 0.92,
            shoulder: 2,
          },
        ],
        axles.map((z) => ({ z, cy: radius, r: radius + 0.07 })),
      ),
    ),
  )
  // The waist stripe, wrapping the body front to back, its ends as proud of the end faces as its
  // sides are of the flanks, or they would share a plane with the paint and flicker.
  livery.push(
    loft([
      { z: length + 0.006, y0: 1.08, yT: 1.44, half: half + 0.006, yW: 1.26, shoulder: 1 },
      { z: -length - 0.006, y0: 1.08, yT: 1.44, half: half + 0.006, yW: 1.26, shoulder: 1 },
    ]),
  )
  for (const side of [1, -1]) {
    const x = side * (half + 0.002)
    for (const [za, zb] of bays) {
      glass.push(
        slab(
          x,
          [
            [zb, 1.55],
            [zb, 2.42],
            [za, 2.42],
            [za, 1.55],
          ],
          0.02,
        ),
      )
    }
    // A body-colour mullion in each gap, and a post at each end of the bay run.
    for (let k = 0; k + 1 < bays.length; k++) {
      painted.push(bevelBox(0.05, 1.48, 2.48, 0.16, 0.012, x, (bays[k][1] + bays[k + 1][0]) / 2))
    }
    painted.push(bevelBox(0.05, 1.48, 2.48, 0.16, 0.012, x, bays[0][0] + 0.06))
    painted.push(bevelBox(0.05, 1.48, 2.48, 0.16, 0.012, x, bays[bays.length - 1][1] - 0.06))
  }
  glass.push(
    slab(
      0,
      [
        [length + 0.006, 1.58],
        [length + 0.002, 2.46],
        [length - 0.1, 2.46],
        [length - 0.08, 1.6],
      ],
      2.42,
    ),
    slab(
      0,
      [
        [-length - 0.006, 1.56],
        [-length + 0.002, 2.44],
        [-length + 0.09, 2.44],
        [-length + 0.07, 1.58],
      ],
      2.38,
    ),
  )
  trimmed.push(
    // The frame under each screen, and the lower panel at the tail. The frames stand proud of the
    // end faces, or their outer faces would share a plane with the paint and flicker.
    box(2.44, 1.5, 1.58, 0.06, 0, length - 0.024),
    box(2.4, 1.5, 1.56, 0.06, 0, -length + 0.024),
    bevelBox(1.9, 0.34, 0.92, 0.06, 0.05, 0, -length + 0.02),
  )
  // The skirt in the lengths between the arches, so it never buries a tyre.
  {
    const clearance = radius + 0.08
    const cuts = axles
      .map((z): [number, number] => [z + clearance, z - clearance])
      .sort((a, b) => b[0] - a[0])
    let from = length - 0.1
    for (const [hi, lo] of cuts) {
      if (from - hi > 0.05)
        trimmed.push(box(half * 2 - 0.02, sill, sill + 0.28, from - hi, 0, (from + hi) / 2))
      from = lo
    }
    if (from + length - 0.1 > 0.05) {
      trimmed.push(
        box(half * 2 - 0.02, sill, sill + 0.28, from + length - 0.1, 0, (from - length + 0.1) / 2),
      )
    }
  }
  for (const [z, width] of [
    [4.25, 0.95],
    [-1.15, 1.3],
  ] as [number, number][]) {
    // The kerb-side doors: a dark leaf proud of the flank with the glass behind it, and a rubber
    // edge each side.
    trimmed.push(box(0.03, 0.56, 2.46, width, -(half + 0.012), z))
    for (const edge of [-0.5, 0.5]) {
      trimmed.push(box(0.025, 0.6, 2.44, 0.08, -(half + 0.028), z + edge * width))
    }
  }
  for (const side of [1, -1]) {
    const x = side * 0.86
    const frontUnit = lamp(x, 0.96, 1.16, 0.32, length + 0.01, 1)
    const rearUnit = lamp(x, 0.94, 1.28, 0.3, -length - 0.01, -1)
    trimmed.push(frontUnit.housing, rearUnit.housing)
    head.push(frontUnit.lens)
    tail.push(rearUnit.lens)
    indicators.push(
      box(0.24, 1.2, 1.28, 0.03, x, length + 0.01),
      box(0.24, 1.3, 1.38, 0.03, x, -length - 0.01),
    )
    // The wheel wells, so each tyre sits in a dark pocket.
    for (const z of axles) {
      trimmed.push(
        wheelWell(
          side * (track - 0.42),
          side * (track + tyre / 2 - 0.01),
          z,
          radius,
          radius + 0.07,
        ),
      )
    }
  }
  // The destination board at each end: a dark surround, an amber panel, and abstract route bars
  // (no operator's mark and no words).
  for (const [z, dir] of [
    [length + 0.03, 1],
    [-length - 0.03, -1],
  ] as [number, number][]) {
    trimmed.push(box(1.8, 2.56, 2.9, 0.04, 0, z - dir * 0.02))
    sign.push(box(1.7, 2.62, 2.84, 0.03, 0, z))
    for (let k = 1; k < 4; k++) {
      const bar = -0.62 + k * 0.42 + (random() - 0.5) * 0.12
      trimmed.push(box(0.05, 2.68, 2.76, 0.012, bar, z + dir * 0.018))
    }
  }
  const parts: BuiltPart[] = [
    piece(painted, looks.paint, true),
    piece(livery, looks.livery, true),
    piece(glass, looks.glass),
    piece(trimmed, looks.trim, true),
    piece(head, looks.head),
    piece(tail, looks.tail),
    piece(indicators, looks.indicator),
    piece(sign, looks.sign),
    ...wheels(mounts(axles, track), radius, tyre, looks),
  ]
  return {
    parts,
    body: bodyOf(parts),
    far: { sill, glass: [1.55, 2.46], glassHalf: half - 0.06, radius, tyre, track, axles },
  }
}

// --- the simple tier -------------------------------------------------------

/** Far off, a vehicle is its silhouette: one box for the body, its glasshouse and its roof, one
 *  for the glass band, four cylinders for the wheels and a lamp at each end. The tier draws less;
 *  its collider and lights are the full vehicle's, so nothing the viewer bumps into or sees lit
 *  depends on where they stand. */
function simpleVehicle(body: Design['body'], far: Far, looks: Looks): Design {
  const middle = (body.front + body.back) / 2
  const length = body.front - body.back
  const [glassLo, glassHi] = far.glass
  const inset = (glassHi - glassLo) * 0.14
  const paint = merge(
    box(body.half * 2, far.sill, glassLo, length, 0, middle),
    box(far.glassHalf * 2, glassLo, glassHi, length * 0.85, 0, middle),
    box(far.glassHalf * 1.9, glassHi, body.top, length * 0.7, 0, middle),
  )
  const glass = box(
    far.glassHalf * 2 + 0.02,
    glassLo + inset,
    glassHi - inset,
    length * 0.55,
    0,
    middle,
  )
  const tyres = merge(
    ...mounts(far.axles, far.track).map((mount) =>
      translate(cylinderX(far.radius, far.tyre), [mount.x, far.radius, mount.z]),
    ),
  )
  const parts: BuiltPart[] = [
    piece(paint, looks.paint, true),
    piece(glass, looks.glass),
    piece(tyres, looks.rubber, true),
    {
      shape: { box: [body.half * 1.1, 0.14, 0.04] },
      look: looks.head,
      position: [0, far.sill + 0.3, body.front],
    },
    {
      shape: { box: [body.half * 1.1, 0.12, 0.04] },
      look: looks.tail,
      position: [0, far.sill + 0.35, body.back],
    },
  ]
  return { parts, body, far }
}

/** A parked vehicle of `kind`, as parts and the box its collider takes. The simple tier draws
 *  from the full design's box, so a viewer switching tiers bumps into the same vehicle. */
export function design(kind: VehicleKind, looks: Looks, seed: number, simple: boolean): Design {
  const full =
    kind === 'bus' ? cityBus(looks, seed) : privateCar(kind === 'taxi' ? TAXI : CAR, looks, seed)
  return simple ? simpleVehicle(full.body, full.far, looks) : full
}
