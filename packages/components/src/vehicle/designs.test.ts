import type { BuiltPart, MaterialLook } from '@runek/core'
import { describe, expect, it } from 'vitest'
import { design, type Looks } from './designs'

/** A look per role, each its own object, so a part's look says which role drew it. */
const looks = Object.fromEntries(
  [
    'paint',
    'livery',
    'glass',
    'trim',
    'rubber',
    'rim',
    'head',
    'tail',
    'indicator',
    'interior',
    'sign',
  ].map((role) => [role, { slot: role }]),
) as unknown as Looks

/** Every vertex of the parts drawn in one look. */
function vertices(parts: BuiltPart[], look: MaterialLook) {
  const out: { x: number; y: number; z: number }[] = []
  for (const part of parts) {
    if (part.look !== look || !('arrays' in part.shape)) continue
    const { position } = part.shape.arrays
    const at = part.position ?? [0, 0, 0]
    for (let i = 0; i < position.length; i += 3) {
      out.push({ x: position[i] + at[0], y: position[i + 1] + at[1], z: position[i + 2] + at[2] })
    }
  }
  return out
}

describe('the bus', () => {
  const bus = design('bus', looks, 1, false)
  const paint = vertices(bus.parts, looks.paint)
  const trim = vertices(bus.parts, looks.trim)
  // The body's sections: the vertices of one share a z, and only the body rises above the windows
  // (the posts between them stop at the window band's top).
  const sections = new Map<string, { top: number; half: number }>()
  for (const v of paint) {
    const key = v.z.toFixed(4)
    const s = sections.get(key) ?? { top: -Infinity, half: 0 }
    sections.set(key, { top: Math.max(s.top, v.y), half: Math.max(s.half, Math.abs(v.x)) })
  }
  const body = [...sections.values()].filter((s) => s.top > 2.6)
  const half = Math.max(...body.map((s) => s.half))
  const length = Math.max(...paint.map((v) => Math.abs(v.z)))

  it('keeps its roof level and its flanks full width from end to end', () => {
    expect(body.length).toBeGreaterThan(2)
    for (const s of body) {
      expect(s.top).toBeCloseTo(bus.body.top, 3)
      expect(s.half).toBeCloseTo(half, 3)
    }
  })

  it('wraps its waist stripe proud of the body all the way round', () => {
    const stripe = vertices(bus.parts, looks.livery)
    expect(stripe.length).toBeGreaterThan(0)
    // Its whole height shows: it stands as far out at its top and bottom edges as anywhere.
    for (const edge of [Math.max(...stripe.map((v) => v.y)), Math.min(...stripe.map((v) => v.y))]) {
      const along = stripe.filter((v) => Math.abs(v.y - edge) < 1e-6)
      expect(Math.max(...along.map((v) => Math.abs(v.x)))).toBeGreaterThan(half + 0.003)
    }
    // And its ends stand out from the end faces.
    expect(Math.min(...stripe.map((v) => Math.abs(v.z)))).toBeGreaterThan(length + 0.003)
  })

  // The kerb side is -x: there, only the doors and their rubber edges stand out past the flank.
  const doors = trim.filter((v) => v.x < -(half + 0.002))

  it('hangs its doors clear of the wheels and inside the body’s length', () => {
    expect(doors.length).toBeGreaterThan(0)
    for (const axle of bus.far.axles) {
      expect(Math.min(...doors.map((v) => Math.abs(v.z - axle)))).toBeGreaterThan(bus.far.radius)
    }
    expect(Math.max(...doors.map((v) => Math.abs(v.z)))).toBeLessThan(length)
  })

  it('stands its doors proud of the window posts they cross, so the two never share a plane', () => {
    const posts = paint.filter((v) => v.x < -(half + 0.001))
    // A leaf runs up to 2.46 m; its rubber edges stop short of that.
    const leaves = doors.filter((v) => Math.abs(v.y - 2.46) < 1e-6)
    expect(posts.length).toBeGreaterThan(0)
    expect(leaves.length).toBeGreaterThan(0)
    const postFace = Math.max(...posts.map((v) => -v.x))
    const leafFace = Math.max(...leaves.map((v) => -v.x))
    expect(leafFace - postFace).toBeGreaterThan(0.003)
  })
})

describe.each(['car', 'taxi'] as const)('the %s', (kind) => {
  it('stands its aerial up off the roof, so it reads as a whip and not a speck', () => {
    for (const seed of [1, 2, 3]) {
      const built = design(kind, looks, seed, false)
      // The roof wears the paint, or on a cab the livery.
      const roof = Math.max(
        ...vertices(built.parts, looks.paint).map((v) => v.y),
        ...vertices(built.parts, looks.livery).map((v) => v.y),
      )
      // Above the cab's sign bands, which stand 6.5 cm proud, only the aerial rises.
      const aerial = vertices(built.parts, looks.trim).filter((v) => v.y > roof + 0.07)
      expect(aerial.length, `seed ${seed}`).toBeGreaterThan(0)
      expect(Math.max(...aerial.map((v) => v.y)), `seed ${seed}`).toBeGreaterThan(roof + 0.1)
      // And it is a thin mast.
      const across = (pick: (v: { x: number; z: number }) => number) =>
        Math.max(...aerial.map(pick)) - Math.min(...aerial.map(pick))
      expect(
        across((v) => v.x),
        `seed ${seed}`,
      ).toBeLessThan(0.03)
      expect(
        across((v) => v.z),
        `seed ${seed}`,
      ).toBeLessThan(0.03)
    }
  })

  it('keeps its far roof as high as its near one, so it holds still as the viewer nears', () => {
    for (const seed of [1, 2, 3]) {
      const near = design(kind, looks, seed, false).parts
      const far = design(kind, looks, seed, true).parts
      // Up close the roof is the highest paint or livery, or on a cab the top of its sign.
      const roof = Math.max(
        ...[looks.paint, looks.livery, looks.sign].flatMap((look) =>
          vertices(near, look).map((v) => v.y),
        ),
      )
      expect(Math.max(...vertices(far, looks.paint).map((v) => v.y)), `seed ${seed}`).toBeCloseTo(
        roof,
        6,
      )
    }
  })
})
