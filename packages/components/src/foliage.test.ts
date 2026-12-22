import { DEFAULT_PALETTE, isBatchable, rng, sharedMaterial } from '@runek/core'
import { type BufferAttribute, type BufferGeometry, Color, type Material, Mesh } from 'three'
import { describe, expect, it } from 'vitest'
import { bushBlobs, FOLIAGE_LOOK, foliageGeometry, hedgeTufts } from './foliage'

const foliage = () => new Color(DEFAULT_PALETTE.foliage)

/** Attribute names and sizes: only geometry with the same ones merges into a batch. */
const signature = (g: BufferGeometry) =>
  Object.keys(g.attributes)
    .sort()
    .map((name) => `${name}:${g.attributes[name].itemSize}`)
    .join(',')

const colorOf = (g: BufferGeometry) => g.getAttribute('color') as BufferAttribute

/** The distinct vertex colours in `g`, within a hair of float precision. */
function distinctColors(g: BufferGeometry) {
  const attr = colorOf(g)
  const seen: number[][] = []
  for (let i = 0; i < attr.count; i++) {
    const c = [attr.getX(i), attr.getY(i), attr.getZ(i)]
    if (!seen.some((s) => s.every((v, k) => Math.abs(v - c[k]) < 1e-6))) seen.push(c)
  }
  return seen
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-5

/** The shades the old per-blob materials took, replayed from the same rng calls: each blob's
 *  radius, angle and offset, then its shade, then its height jitter. */
function bushShades(seed: number, blobs = 7) {
  const next = rng(seed)
  return Array.from({ length: blobs }, () => {
    next()
    next()
    next()
    const shade = 0.8 + next() * 0.4
    next()
    return shade
  })
}

describe('foliage blobs', () => {
  it('grows the same bush from the same seed', () => {
    const props = { radius: 0.6, blobs: 7, unit: 1, seed: 4 }
    expect(bushBlobs(props)).toEqual(bushBlobs(props))
    expect(bushBlobs({ ...props, seed: 5 })).not.toEqual(bushBlobs(props))
  })

  it('paints every blob its old shade, in a float colour attribute', () => {
    const g = foliageGeometry(bushBlobs({ radius: 0.6, blobs: 7, unit: 1, seed: 5 }), foliage())
    const attr = colorOf(g)
    expect(attr.array).toBeInstanceOf(Float32Array)
    expect(attr.itemSize).toBe(3)

    const shades = bushShades(5)
    const painted = distinctColors(g)
    expect(painted).toHaveLength(shades.length)
    for (const shade of shades) {
      const want = foliage().multiplyScalar(shade)
      expect(
        painted.some((c) => near(c[0], want.r) && near(c[1], want.g) && near(c[2], want.b)),
      ).toBe(true)
    }
  })

  it('keeps one attribute layout whatever the seed, and for bush and hedge alike', () => {
    const bush = (seed: number) =>
      foliageGeometry(bushBlobs({ radius: 0.6, blobs: 7, unit: 1, seed }), foliage())
    const hedge = foliageGeometry(
      hedgeTufts({ length: 4, height: 1.2, depth: 0.6, unit: 1, seed: 2 }),
      foliage(),
    )
    expect(signature(bush(1))).toBe(signature(bush(2)))
    expect(signature(bush(1))).toBe(signature(hedge))
  })

  it('builds geometry the world batches on the look a bush and a hedge share', () => {
    const g = foliageGeometry(bushBlobs({ radius: 0.6, blobs: 7, unit: 1, seed: 1 }), foliage())
    for (const attr of Object.values(g.attributes)) {
      expect(attr.array).toBeInstanceOf(Float32Array)
      expect(attr.normalized).toBe(false)
    }
    const material = sharedMaterial(FOLIAGE_LOOK) as Material & {
      color: Color
      vertexColors: boolean
    }
    expect(material.vertexColors).toBe(true)
    expect(material.color.getHexString()).toBe('ffffff')
    expect(isBatchable(new Mesh(g, material))).toBe(true)
  })
})

// The placement code as it was when every blob and tuft was a mesh of its own, kept verbatim so a
// seed is pinned to the plant it always grew.
function oldBush(radius: number, blobs: number, unit: number, seed: number) {
  const R = radius * unit
  const next = rng(seed)
  return Array.from({ length: blobs }, () => {
    const br = R * (0.45 + next() * 0.4)
    const a = next() * Math.PI * 2
    const rad = next() * R * 0.5
    const shade = 0.8 + next() * 0.4
    return {
      pos: [Math.cos(a) * rad, br * 0.7 + next() * R * 0.3, Math.sin(a) * rad],
      r: br,
      shade,
    }
  })
}

function oldHedge(length: number, height: number, depth: number, unit: number, seed: number) {
  const [L, H, D] = [length * unit, height * unit, depth * unit]
  const next = rng(seed)
  const n = Math.max(10, Math.round(length * 5))
  return Array.from({ length: n }, () => {
    const shade = 0.78 + next() * 0.44
    const side = next() < 0.5 ? 1 : -1
    return {
      pos: [(next() - 0.5) * L, next() * H, (side * D) / 2],
      r: (0.12 + next() * 0.13) * unit,
      shade,
    }
  })
}

describe('a seed grows the plant it always grew', () => {
  it('places every bush blob where it was', () => {
    for (const seed of [0, 1, 7, 42]) {
      expect(bushBlobs({ radius: 0.6, blobs: 7, unit: 1, seed })).toEqual(oldBush(0.6, 7, 1, seed))
      expect(bushBlobs({ radius: 1.2, blobs: 11, unit: 2, seed })).toEqual(
        oldBush(1.2, 11, 2, seed),
      )
    }
  })

  it('places every hedge tuft where it was', () => {
    for (const seed of [0, 1, 7, 42]) {
      expect(hedgeTufts({ length: 4, height: 1.2, depth: 0.8, unit: 1, seed })).toEqual(
        oldHedge(4, 1.2, 0.8, 1, seed),
      )
      expect(hedgeTufts({ length: 2.5, height: 1, depth: 0.6, unit: 2, seed })).toEqual(
        oldHedge(2.5, 1, 0.6, 2, seed),
      )
    }
  })
})
