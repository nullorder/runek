import {
  bevelBox,
  box,
  latheX,
  type MeshData,
  merge,
  type P2,
  rotateX,
  rotateY,
  translate,
} from './geom'

/** Segments round a tyre: 12 reads round at a 0.3 m wheel, and the far tier draws a cylinder. */
const TYRE_SEGS = 12
const RIM_SEGS = 8
const SPOKES = 4

/**
 * A wheel centred at the origin, its axle along x and its face toward +x: a lathed tyre with a
 * sidewall bulge, a rim face folded in from its lip, and four tapered spokes over a pale hub. The
 * tyre's lowest vertex is at y = -radius, so a mount at y = radius stands it on the road.
 */
export function wheel(radius: number, width: number): { tyre: MeshData; rim: MeshData } {
  const [R, W] = [radius, width]
  const tyre = latheX(
    [
      // Closed at the back, or a far-side wheel seen under the body is a hollow ring.
      [-W / 2, 0],
      [-W / 2, R * 0.62],
      [-W / 2, R * 0.84],
      [-W * 0.32, R],
      [W * 0.32, R],
      [W / 2, R * 0.84],
      [W / 2, R * 0.62],
    ],
    TYRE_SEGS,
  )
  // The rim runs from its lip, tucked behind the sidewall so no ring of daylight shows between
  // them, in to the axle: a face set back a shade, then a hub proud of it, so the wheel reads as a
  // wheel from the side rather than a disc.
  const rim = merge(
    latheX(
      [
        [W * 0.48, R * 0.68],
        [W * 0.4, R * 0.56],
        [W * 0.34, R * 0.46],
        [W * 0.28, R * 0.22],
        [W * 0.32, R * 0.18],
        [W * 0.42, R * 0.12],
        [W * 0.46, 0],
      ],
      RIM_SEGS,
    ),
    ...Array.from({ length: SPOKES }, (_, k) => {
      const a = (k / SPOKES) * Math.PI * 2 + Math.PI / SPOKES
      const spoke = box(0.04 * (W / 0.2), -R * 0.045, R * 0.045, R * 0.38)
      return translate(rotateX(spoke, -a), [
        W * 0.39,
        Math.sin(a) * R * 0.33,
        Math.cos(a) * R * 0.33,
      ])
    }),
  )
  return { tyre, rim }
}

/** A seat: a cushion and a back, in the cabin. `y` is the floor of the cushion. */
export function seat(x: number, z: number, y: number, width = 0.44): MeshData {
  return merge(
    box(width, y, y + 0.13, 0.42, x, z),
    box(width, y + 0.11, y + 0.56, 0.11, x, z - 0.18),
  )
}

/** A steering wheel: a lathed ring round the z axis, raked back, at (x, y, z). */
export function steeringWheel(
  x: number,
  y: number,
  z: number,
  radius = 0.16,
  rake = 0.4,
): MeshData {
  const tube = 0.02
  const ring: P2[] = Array.from({ length: 6 }, (_, k) => {
    const a = (k / 5) * Math.PI * 2
    return [Math.cos(a) * tube, radius + Math.sin(a) * tube]
  })
  const turned = translate(rotateX(rotateY(latheX(ring, 8), Math.PI / 2), -rake), [x, y, z])
  return merge(
    turned,
    translate(rotateX(rotateY(box(0.04, -0.02, 0.02, radius * 1.9), Math.PI / 2), -rake), [
      x,
      y,
      z,
    ]),
  )
}

/**
 * A lamp unit at `zFace`, its face toward `dir` (+1 at the nose, -1 at the tail): a dark housing
 * proud of the body with the lens set in its face, so the lamp reads as a framed unit.
 */
export function lamp(
  x: number,
  y0: number,
  y1: number,
  w: number,
  zFace: number,
  dir: number,
): { housing: MeshData; lens: MeshData } {
  const depth = 0.06
  return {
    housing: bevelBox(w + 0.07, y0 - 0.035, y1 + 0.035, depth, 0.02, x, zFace + (dir * depth) / 2),
    lens: box(w, y0, y1, 0.02, x, zFace + dir * 0.055),
  }
}
