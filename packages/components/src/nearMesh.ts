// The ocean's near mesh: the same quads a uniform `planeGeometry` would have, but warped so they
// are dense under the camera and coarse out at the rim where the fog has taken the water. A
// uniform 400-unit grid in 160 steps puts a vertex every 2.5 m, which cannot carry a 5 m chop and
// wastes most of them on water 100 m away; the warp gives the centre ~0.13 m steps, ~5.7 m ones
// 100 m out and ~11 m at the rim, for the same vertex count. The swell's LOD window
// (`surfaces/gerstner.ts`) is read against the spacing this grid really has.
import { BufferAttribute, BufferGeometry } from 'three'

/** How hard the grid is pulled toward its centre: the exponent its axes are warped with. */
export const WARP = 4.5

/** One axis of the warp: `t` in -1..1 to a position within ±`half`, exponential so steps grow
 *  with distance. */
export function warp(t: number, half: number, k = WARP): number {
  const sign = t < 0 ? -1 : 1
  return sign * ((half * Math.expm1(k * Math.abs(t))) / (Math.exp(k) - 1))
}

/** The step between two neighbouring vertices at `t` (a warp coordinate in -1..1). */
export function stepAt(t: number, half: number, segments: number, k = WARP): number {
  return ((half * k * Math.exp(k * Math.abs(t))) / (Math.exp(k) - 1)) * (2 / segments)
}

/** The distance from the centre at which a step reaches `spacing`: `stepAt` inverted, so a wave's
 *  fade can be read against the spacing that can carry it. */
export function distanceOfStep(spacing: number, half: number, segments: number, k = WARP): number {
  const t = Math.log((spacing * segments * (Math.exp(k) - 1)) / (2 * half * k)) / k
  return warp(Math.min(1, Math.max(0, t)), half, k)
}

/**
 * A `size` patch of `segments` × `segments` quads, its vertices warped toward its centre, in the
 * plane's own XY frame (the mesh is turned -90° about x, so local y runs along the world's -z and
 * local z is up).
 */
export function warpedPlane([w, d]: [number, number], segments: number, k = WARP): BufferGeometry {
  const halfW = w / 2
  const halfD = d / 2
  const count = segments + 1
  const positions = new Float32Array(count * count * 3)
  for (let j = 0; j < count; j++) {
    const y = warp(-1 + (2 * j) / segments, halfD, k)
    for (let i = 0; i < count; i++) {
      const at = (j * count + i) * 3
      positions[at] = warp(-1 + (2 * i) / segments, halfW, k)
      positions[at + 1] = y
      positions[at + 2] = 0
    }
  }
  const index = new Uint32Array(segments * segments * 6)
  let n = 0
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * count + i
      const b = a + 1
      const c = a + count
      const next = c + 1
      // Counter-clockwise seen from the plane's own +z, which the mesh's -90° turn about x makes
      // the world's up: the same winding three's own plane has, so the sea faces up.
      index[n++] = a
      index[n++] = b
      index[n++] = c
      index[n++] = b
      index[n++] = next
      index[n++] = c
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setIndex(new BufferAttribute(index, 1))
  geometry.computeBoundingSphere()
  return geometry
}
