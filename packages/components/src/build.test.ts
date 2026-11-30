import { DEFAULT_PALETTE } from '@runek/core'
import { describe, expect, it } from 'vitest'
import { Barrel } from './Barrel'
import { Bench } from './Bench'
import { Crate } from './Crate'
import { Pillar } from './Pillar'
import { Stool } from './Stool'

const ctx = { unit: 1, palette: DEFAULT_PALETTE }

describe('component builds (#64)', () => {
  it('builds a crate as data: core, 12 planks, one collider', () => {
    const built = Crate.build({ size: 1, seed: 3 }, ctx)
    expect(built.parts).toHaveLength(13)
    expect(built.colliders).toEqual([{ cuboid: [0.5, 0.5, 0.5], position: [0, 0.5, 0] }])
    expect(JSON.parse(JSON.stringify(built))).toEqual(built)
  })

  it('is pure: same props, same build; the seed shades the planks', () => {
    expect(Crate.build({ seed: 3 }, ctx)).toEqual(Crate.build({ seed: 3 }, ctx))
    const colors = (seed: number) => Crate.build({ seed }, ctx).parts.map((p) => p.look.color)
    expect(colors(3)).not.toEqual(colors(4))
  })

  it('scales by unit and follows the palette', () => {
    const big = Crate.build({}, { ...ctx, unit: 2 })
    expect(big.colliders?.[0]).toMatchObject({ cuboid: [0.8, 0.8, 0.8] })
    const tinted = Bench.build({}, { ...ctx, palette: { ...DEFAULT_PALETTE, wood: '#123456' } })
    expect(tinted.parts.every((p) => p.look.color === '#123456')).toBe(true)
  })

  it('drops the backrest without one', () => {
    expect(Bench.build({}, ctx).parts).toHaveLength(11)
    expect(Bench.build({ back: false }, ctx).parts).toHaveLength(7)
  })

  const simple = { ...ctx, lod: 'simple' as const }
  const builds = { Barrel, Bench, Crate, Pillar, Stool }

  it('gives every built component a cheaper simple tier with the same colliders', () => {
    for (const [name, Component] of Object.entries(builds)) {
      const full = Component.build({}, ctx)
      const far = Component.build({}, simple)
      expect(far.parts.length, name).toBeLessThan(full.parts.length)
      expect(far.colliders, name).toEqual(full.colliders)
      expect(Component.lod?.simple, name).toBeGreaterThan(0)
      expect(JSON.parse(JSON.stringify(far)), name).toEqual(far)
    }
  })

  it('declares a footprint for streaming that grows with its props', () => {
    expect(Bench.bounds({ length: 3 })).toEqual([3, 1, 0.5])
    expect(Barrel.bounds({ radius: 0.5 })[0]).toBe(1)
    expect(Pillar.bounds({})[1]).toBe(3)
    expect(Stool.bounds({ radius: 0.3 })[2]).toBeCloseTo(0.6)
  })

  it('builds a barrel, a pillar and a stool as their React forms drew them', () => {
    const barrel = Barrel.build({}, ctx)
    expect(barrel.parts.filter((p) => 'torus' in p.shape)).toHaveLength(3)
    expect(barrel.colliders).toEqual([{ cylinder: [0.45, 0.35], position: [0, 0.45, 0] }])
    expect(Pillar.build({}, ctx).parts).toHaveLength(4)
    expect(Pillar.build({ flutes: 12 }, ctx).parts[1].look.flatShading).toBe(true)
    expect(Stool.build({}, ctx).parts).toHaveLength(4)
  })
})
