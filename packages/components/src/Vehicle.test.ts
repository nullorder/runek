import {
  type Built,
  type BuiltPart,
  DEFAULT_LUMINANCE,
  DEFAULT_PALETTE,
  MATERIAL_SLOTS,
  shapeGeometry,
  type Vec3,
} from '@runek/core'
import { describe, expect, it } from 'vitest'
import { Vehicle } from './Vehicle'

const ctx = { unit: 1, palette: DEFAULT_PALETTE, luminance: DEFAULT_LUMINANCE }
const KINDS = ['car', 'taxi', 'bus'] as const

/** Triangles a build draws, counted off the shapes the renderer shares them by. */
function triangles(built: Built): number {
  return built.parts.reduce((sum, part) => {
    const geometry = shapeGeometry(part.shape)
    const count = geometry.getIndex()?.count ?? geometry.getAttribute('position').count
    return sum + count / 3
  }, 0)
}

/** The box a part's vertices fill, in the node's own space. */
function corners(part: BuiltPart) {
  const position = shapeGeometry(part.shape).getAttribute('position')
  const at = part.position ?? [0, 0, 0]
  const box = {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
    minZ: Infinity,
    maxZ: -Infinity,
  }
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) + at[0]
    const y = position.getY(i) + at[1]
    const z = position.getZ(i) + at[2]
    box.minX = Math.min(box.minX, x)
    box.maxX = Math.max(box.maxX, x)
    box.minY = Math.min(box.minY, y)
    box.maxY = Math.max(box.maxY, y)
    box.minZ = Math.min(box.minZ, z)
    box.maxZ = Math.max(box.maxZ, z)
  }
  return box
}

/** Every vertex a part draws, in the node's own space. */
function points(part: BuiltPart): Vec3[] {
  const position = shapeGeometry(part.shape).getAttribute('position')
  const at = part.position ?? [0, 0, 0]
  const out: Vec3[] = []
  for (let i = 0; i < position.count; i++) {
    out.push([position.getX(i) + at[0], position.getY(i) + at[1], position.getZ(i) + at[2]])
  }
  return out
}

function extent(built: Built) {
  const boxes = built.parts.map(corners)
  return {
    minX: Math.min(...boxes.map((b) => b.minX)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    minY: Math.min(...boxes.map((b) => b.minY)),
    maxY: Math.max(...boxes.map((b) => b.maxY)),
    minZ: Math.min(...boxes.map((b) => b.minZ)),
    maxZ: Math.max(...boxes.map((b) => b.maxZ)),
  }
}

function cuboidOf(built: Built) {
  const collider = built.colliders?.[0]
  if (!collider || !('cuboid' in collider)) throw new Error('expected one cuboid collider')
  return { half: collider.cuboid, centre: collider.position ?? ([0, 0, 0] as Vec3) }
}

describe('Vehicle', { timeout: 20_000 }, () => {
  it('is a pure build: the same props give the same vehicle, and it survives a clone', () => {
    for (const kind of KINDS) {
      const built = Vehicle.build({ kind, seed: 7 }, ctx)
      expect(Vehicle.build({ kind, seed: 7 }, ctx), kind).toEqual(built)
      expect(structuredClone(built), kind).toEqual(built)
      // Placement is the node's, never the build's.
      expect(Vehicle.build({ kind, seed: 7, position: [9, 0, 9] }, ctx), kind).toEqual(built)
    }
  })

  it('is seeded: another seed gives another vehicle', () => {
    for (const kind of KINDS) {
      expect(Vehicle.build({ kind, seed: 2 }, ctx), kind).not.toEqual(
        Vehicle.build({ kind, seed: 3 }, ctx),
      )
    }
  })

  it('stands on its wheels, with nothing below the road', () => {
    for (const kind of KINDS) {
      const built = Vehicle.build({ kind }, ctx)
      const tyres = built.parts.filter((part) => part.look.slot === 'plastic')
      expect(tyres.length, kind).toBeGreaterThan(0)
      expect(Math.min(...tyres.map((part) => corners(part).minY)), kind).toBeCloseTo(0, 3)
      expect(extent(built).minY, kind).toBeGreaterThan(-0.001)
    }
  })

  it('registers one cuboid collider round the body, resting on the road', () => {
    for (const kind of KINDS) {
      const built = Vehicle.build({ kind }, ctx)
      expect(built.colliders, kind).toHaveLength(1)
      const { half, centre } = cuboidOf(built)
      const body = extent(built)
      expect(centre[1] - half[1], kind).toBeCloseTo(0, 6)
      // Only the aerial rises past the collider's top: a whip too thin to stand on, which the
      // bounds still make room for.
      const top = centre[1] + half[1]
      const above = built.parts.flatMap(points).filter((p) => p[1] > top + 1e-6)
      const across = (axis: 0 | 2) =>
        above.length
          ? Math.max(...above.map((p) => p[axis])) - Math.min(...above.map((p) => p[axis]))
          : 0
      expect(across(0), kind).toBeLessThan(0.03)
      expect(across(2), kind).toBeLessThan(0.03)
      expect(centre[0] - half[0], kind).toBeLessThanOrEqual(body.minX + 1e-6)
      expect(centre[0] + half[0], kind).toBeGreaterThanOrEqual(body.maxX - 1e-6)
      expect(centre[2] - half[2], kind).toBeLessThanOrEqual(body.minZ + 1e-6)
      expect(centre[2] + half[2], kind).toBeGreaterThanOrEqual(body.maxZ - 1e-6)
    }
  })

  it('gives off light only when lit, from the lamp pool', () => {
    for (const kind of KINDS) {
      expect(Vehicle.build({ kind }, ctx).lights ?? [], kind).toHaveLength(0)
      const lights = Vehicle.build({ kind, lit: true }, ctx).lights ?? []
      expect(lights, kind).toHaveLength(1)
      expect(lights[0].look.kind, kind).toBe('spot')
      // A headlamp aims ahead: the spot needs somewhere to point.
      expect(lights[0].target, kind).toBeDefined()
      expect(lights[0].target?.[2], kind).toBeGreaterThan(lights[0].position[2])
    }
  })

  it("takes its glow from the world's luminance levels", () => {
    const panes = (lamp: number) =>
      Vehicle.build(
        { kind: 'bus', lit: true },
        { ...ctx, luminance: { ...DEFAULT_LUMINANCE, lamp } },
      ).parts.find((part) => part.look.slot === 'glass' && part.look.emissive)
    const dim = panes(1)?.look.emissiveIntensity ?? 0
    expect(dim).toBeGreaterThan(0)
    expect(panes(4)?.look.emissiveIntensity ?? 0).toBeGreaterThan(dim * 3.5)
    // Unlit, nothing on any of them glows.
    for (const kind of KINDS) {
      const dark = Vehicle.build({ kind }, ctx)
      expect(
        dark.parts.filter((part) => (part.look.emissiveIntensity ?? 0) > 0),
        kind,
      ).toHaveLength(0)
    }
  })

  it('paints the body through the automotive paint slot, and glazes it through glass', () => {
    expect(MATERIAL_SLOTS['automotive.paint']).toMatch(/paint/i)
    for (const kind of KINDS) {
      const parts = Vehicle.build({ kind }, ctx).parts
      expect(
        parts.some((part) => part.look.slot === 'automotive.paint'),
        kind,
      ).toBe(true)
      expect(
        parts.some((part) => part.look.slot === 'glass'),
        kind,
      ).toBe(true)
    }
  })

  it('lets an explicit paint win, and defaults it to the palette', () => {
    const painted = (built: Built) =>
      built.parts.filter((part) => part.look.slot === 'automotive.paint').map((p) => p.look.color)
    expect(painted(Vehicle.build({ kind: 'car', paint: '#12ab34' }, ctx))).toEqual(['#12ab34'])
    const themed = { ...DEFAULT_PALETTE, fabric: '#102030' }
    expect(painted(Vehicle.build({ kind: 'bus' }, { ...ctx, palette: themed }))).toContain(
      '#102030',
    )
  })

  it('scales with the world unit', () => {
    for (const kind of KINDS) {
      const one = cuboidOf(Vehicle.build({ kind }, ctx))
      const two = cuboidOf(Vehicle.build({ kind }, { ...ctx, unit: 2 }))
      expect(two.half[0], kind).toBeCloseTo(one.half[0] * 2)
      expect(two.half[1], kind).toBeCloseTo(one.half[1] * 2)
      expect(two.half[2], kind).toBeCloseTo(one.half[2] * 2)
      expect(extent(Vehicle.build({ kind }, { ...ctx, unit: 2 })).maxY, kind).toBeCloseTo(
        extent(Vehicle.build({ kind }, ctx)).maxY * 2,
        4,
      )
    }
  })

  it('runs the car’s waist strip along its flank, not as a sliver at one point', () => {
    const built = Vehicle.build({ kind: 'car' }, ctx)
    const [, , halfLength] = cuboidOf(built).half
    // The car's flank is 0.86 m out (its spec in vehicle/designs.ts); the strip stands 6 mm proud of it.
    const flank = 0.86 + 0.006
    const along: number[] = []
    for (const part of built.parts) {
      const position = shapeGeometry(part.shape).getAttribute('position')
      const at = part.position ?? [0, 0, 0]
      for (let i = 0; i < position.count; i++) {
        if (Math.abs(Math.abs(position.getX(i) + at[0]) - flank) < 1e-4) {
          along.push(position.getZ(i) + at[2])
        }
      }
    }
    expect(along.length).toBeGreaterThan(0)
    expect(Math.max(...along) - Math.min(...along)).toBeGreaterThan(2 * halfLength * 0.4)
  })

  it('stays inside its triangle budget, a street of hundreds still cheap', () => {
    const budget = { car: 2700, taxi: 2800, bus: 3000 }
    for (const kind of KINDS) {
      expect(triangles(Vehicle.build({ kind }, ctx)), kind).toBeLessThan(budget[kind])
    }
  })

  it('draws a cheaper simple tier that keeps the full collider and the lights', () => {
    const simple = { ...ctx, lod: 'simple' as const }
    for (const kind of KINDS) {
      const full = Vehicle.build({ kind, lit: true }, ctx)
      const far = Vehicle.build({ kind, lit: true }, simple)
      expect(far.parts.length, kind).toBeLessThan(full.parts.length)
      expect(triangles(far), kind).toBeLessThan(triangles(full) / 2)
      expect(far.colliders, kind).toEqual(full.colliders)
      expect(far.lights, kind).toEqual(full.lights)
    }
  })

  it('declares what a streamed world needs: a footprint, tiers and a ground', () => {
    expect(Vehicle.lod?.simple).toBeGreaterThan(0)
    expect(Vehicle.groundSitting).toBe(true)
    const car = Vehicle.bounds({ kind: 'car' })
    const bus = Vehicle.bounds({ kind: 'bus' })
    expect(bus[2]).toBeGreaterThan(car[2])
    expect(bus[0]).toBeGreaterThan(car[0])
    expect(car.every((n) => n > 0)).toBe(true)
    for (const kind of KINDS) {
      const size = Vehicle.bounds({ kind })
      const body = extent(Vehicle.build({ kind }, ctx))
      expect(size[0], kind).toBeGreaterThanOrEqual(body.maxX - body.minX - 1e-6)
      expect(size[1], kind).toBeGreaterThanOrEqual(body.maxY - 1e-6)
      expect(size[2], kind).toBeGreaterThanOrEqual(body.maxZ - body.minZ - 1e-6)
    }
  })
})
