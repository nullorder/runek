import { type MaterialLook, rng, type Vec3 } from '@runek/core'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** The look every bush and hedge tuft draws with: white, so the shades in the geometry come through,
 *  and shared, so the world's batcher can merge neighbouring plants into one draw. */
export const FOLIAGE_LOOK: MaterialLook = {
  slot: 'foliage',
  vertexColors: true,
  flatShading: true,
  roughness: 0.95,
}

/** One clump of leaves: a flat-shaded icosahedron at `pos`, sized `r` (both in units), painted
 *  `shade` times the plant's colour. */
export interface FoliageBlob {
  pos: Vec3
  r: number
  shade: number
}

/** A bush's seeded blobs, from the same rng calls in the same order as when each blob was a
 *  mesh of its own, so a seed still grows the same shrub. */
export function bushBlobs({
  radius,
  blobs,
  unit,
  seed,
}: {
  radius: number
  blobs: number
  unit: number
  seed: number
}): FoliageBlob[] {
  const R = radius * unit
  const next = rng(seed)
  return Array.from({ length: Math.max(0, Math.floor(blobs)) }, () => {
    const r = R * (0.45 + next() * 0.4)
    const a = next() * Math.PI * 2
    const offset = next() * R * 0.5
    const shade = 0.8 + next() * 0.4
    return {
      pos: [Math.cos(a) * offset, r * 0.7 + next() * R * 0.3, Math.sin(a) * offset],
      r,
      shade,
    }
  })
}

/** A hedge's seeded surface tufts, from the same rng calls in the same order as when each tuft
 *  was a mesh of its own. The tuft count follows the `length` prop; the rest scales by `unit`. */
export function hedgeTufts({
  length,
  height,
  depth,
  unit,
  seed,
}: {
  length: number
  height: number
  depth: number
  unit: number
  seed: number
}): FoliageBlob[] {
  const L = length * unit
  const H = height * unit
  const D = depth * unit
  const next = rng(seed)
  const count = Math.max(10, Math.round(length * 5))
  return Array.from({ length: count }, () => {
    const shade = 0.78 + next() * 0.44
    const side = next() < 0.5 ? 1 : -1
    return {
      pos: [(next() - 0.5) * L, next() * H, (side * D) / 2],
      r: (0.12 + next() * 0.13) * unit,
      shade,
    }
  })
}

/**
 * All `blobs` as one flat-shaded geometry, every vertex of a blob painted that blob's shade of
 * `color` in a `color` attribute, so a whole plant draws in one call.
 *
 * The shades are linear-sRGB, which is what three reads a vertex-colour attribute in, and the
 * look that draws this geometry is white, so a shade reaches the screen as it did when it was a
 * material colour. Sharing one white look is also what lets the world's static batcher merge
 * neighbouring plants into one draw.
 */
export function foliageGeometry(
  blobs: FoliageBlob[],
  color: THREE.ColorRepresentation,
): THREE.BufferGeometry {
  if (!blobs.length) return new THREE.BufferGeometry() // mergeGeometries chokes on an empty list
  const base = new THREE.Color(color)
  const shade = new THREE.Color()
  const parts = blobs.map((blob) => {
    const g = new THREE.IcosahedronGeometry(blob.r, 0)
    g.deleteAttribute('uv')
    g.translate(blob.pos[0], blob.pos[1], blob.pos[2])
    const colors = new Float32Array(g.attributes.position.count * 3)
    shade.copy(base).multiplyScalar(blob.shade)
    for (let i = 0; i < colors.length; i += 3) {
      colors[i] = shade.r
      colors[i + 1] = shade.g
      colors[i + 2] = shade.b
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    return g
  })
  const merged = mergeGeometries(parts)
  for (const part of parts) part.dispose()
  return merged
}
