import { describe, expect, it } from 'vitest'
import {
  dashOn,
  edgeLine,
  jointAt,
  laneLines,
  laneWidth,
  resolveStreet,
  STREET,
  STREET_ALBEDO,
  STREET_INCLUDES,
  wheelPaths,
} from './street'

const HALF = 3.5

describe('resolveStreet', () => {
  it('draws nothing at the defaults, and is deterministic in the seed', () => {
    const plain = resolveStreet()
    expect(plain.lanes).toBe(0)
    expect(plain.joints).toBe(0)
    expect(plain.wear).toBe(0)
    expect(plain).toEqual(resolveStreet({}))
    expect(resolveStreet({ seed: 7 })).toEqual(resolveStreet({ seed: 7 }))
    expect(resolveStreet({ seed: 7 }).seedOffsets).not.toEqual(
      resolveStreet({ seed: 8 }).seedOffsets,
    )
  })

  it('clamps its props into the ranges the shader can draw, never NaN', () => {
    const wild = resolveStreet({
      lanes: -3,
      joints: Number.NaN,
      wear: 7,
      seed: 2.9,
    })
    expect(wild.lanes).toBe(0)
    expect(wild.joints).toBe(0)
    expect(wild.wear).toBe(1)
    expect(wild.seed).toBe(2)
    for (const value of [wild.lanes, wild.joints, wild.wear, ...wild.seedOffsets]) {
      expect(Number.isFinite(value)).toBe(true)
    }
    expect(resolveStreet({ lanes: 2.4 }).lanes).toBe(2)
  })
})

describe('the lane markings', () => {
  it('splits the deck into equal lanes', () => {
    expect(laneWidth(7, 2)).toBe(3.5)
    expect(laneWidth(7, 4)).toBe(1.75)
    expect(laneWidth(7, 0)).toBe(0)
  })

  it('draws an interior lane line between each pair of lanes, never at a kerb', () => {
    for (const lanes of [1, 2, 3, 4]) {
      const lines = laneLines(HALF, lanes)
      expect(lines).toHaveLength(lanes - 1)
      const w = (2 * HALF) / lanes
      for (const [i, x] of lines.entries()) expect(x).toBeCloseTo(-HALF + (i + 1) * w, 9)
      for (const x of lines) expect(Math.abs(x)).toBeLessThan(HALF)
    }
    expect(laneLines(HALF, 1)).toEqual([])
  })

  it('keeps the solid edge line a line-width wide, inside the kerb', () => {
    const [inner, outer] = edgeLine(HALF)
    expect(outer - inner).toBeCloseTo(STREET.line, 9)
    expect(outer).toBeLessThan(HALF)
    expect(inner).toBeGreaterThan(0)
    expect(inner).toBeCloseTo(HALF - STREET.edgeInset - STREET.line / 2, 9)
  })

  it('dashes a lane line on for the first third of every period', () => {
    expect(dashOn(0)).toBe(true)
    expect(dashOn(STREET.dash - 0.01)).toBe(true)
    expect(dashOn(STREET.dash + 0.01)).toBe(false)
    expect(dashOn(STREET.dashPeriod + 1)).toBe(dashOn(1))
    expect(dashOn(-STREET.dashPeriod - 1)).toBe(dashOn(-1))
  })
})

describe('the joints', () => {
  it('wanders a panel end, but spaces the joints by the panel length', () => {
    const pattern = resolveStreet({ joints: 4.5, seed: 3 })
    let previous = jointAt(0, pattern)
    expect(previous).not.toBeNull()
    for (let panel = 1; panel <= 40; panel++) {
      const joint = jointAt(panel * pattern.joints, pattern)
      expect(joint).not.toBeNull()
      if (!joint || !previous) throw new Error('no joint on a jointed road')
      // The nearest joint is never more than the panel's wander from its end, and two
      // neighbouring joints are the panel length apart.
      expect(joint.distance).toBeLessThanOrEqual(pattern.joints * STREET.jointWander + 1e-9)
      expect(Math.abs(joint.at - previous.at - pattern.joints)).toBeLessThanOrEqual(
        pattern.joints * STREET.jointWander + 1e-9,
      )
      expect(joint.shade).toBeGreaterThanOrEqual(0)
      expect(joint.shade).toBeLessThan(1)
      previous = joint
    }
  })

  it('moves the joints and their shade with the seed', () => {
    const one = resolveStreet({ joints: 4.5, seed: 1 })
    const two = resolveStreet({ joints: 4.5, seed: 2 })
    let moved = 0
    for (let panel = 0; panel < 40; panel++) {
      const a = jointAt(panel * 4.5, one)
      const b = jointAt(panel * 4.5, two)
      if (!a || !b) throw new Error('no joint on a jointed road')
      if (Math.abs(a.at - b.at) > 0.001) moved++
    }
    // Not every panel: the hash need not move every one, but the seed has to reach them.
    expect(moved).toBeGreaterThan(20)
  })

  it('has no joints without a panel length', () => {
    expect(jointAt(3, resolveStreet())).toBeNull()
  })
})

describe('the wear', () => {
  it('polishes two wheel paths a lane, scaled to the lane', () => {
    const wide = wheelPaths(HALF, 2, 1)
    expect(wide).toHaveLength(4)
    const lw = (2 * HALF) / 2
    wide.forEach((x, i) => {
      const centre = -HALF + (Math.floor(i / 2) + 0.5) * lw
      expect(Math.abs(x - centre)).toBeCloseTo(STREET.wheelAt * lw, 9)
    })
    // The same lanes on a narrower deck move in with it.
    const narrow = wheelPaths(HALF / 2, 2, 1)
    expect(narrow[0]).toBeCloseTo(wide[0] / 2, 9)
  })

  it('treats an unmarked deck as one lane when it is worn, and draws none at wear 0', () => {
    expect(wheelPaths(HALF, 0, 0)).toEqual([])
    const one = wheelPaths(HALF, 0, 1)
    expect(one).toHaveLength(2)
    expect(one[0]).toBeCloseTo(-STREET.wheelAt * 2 * HALF, 9)
    expect(one[1]).toBeCloseTo(STREET.wheelAt * 2 * HALF, 9)
  })
})

describe('the patch', () => {
  it('says which three includes it replaces, so a moved one fails loudly', () => {
    expect(STREET_INCLUDES.vertex).toEqual(['common', 'begin_vertex'])
    expect(STREET_INCLUDES.fragment).toEqual([
      'common',
      'color_fragment',
      'roughnessmap_fragment',
      'normal_fragment_maps',
    ])
  })

  it('cuts the lane joint only on a jointed road, since the longitudinal joint belongs to joints', () => {
    const guard = /if \(([^)]*)\)\s*\{\s*laneCut =/.exec(STREET_ALBEDO)
    if (!guard?.[1]) throw new Error('no guarded lane joint in the patch')
    expect(guard[1]).toContain('uRoadJoints > 0.0')
    expect(guard[1]).toContain('uRoadLanes > 1.0')
  })
})
