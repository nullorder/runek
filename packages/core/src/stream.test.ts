import { describe, expect, it } from 'vitest'
import {
  createStreamIndex,
  DEFAULT_STREAM,
  halfExtent,
  nearNodes,
  STREAM_HYSTERESIS,
  streamOptions,
  streamTiers,
} from './stream'
import { isStreamSetting } from './stream-setting'
import type { Vec3 } from './types'
import type { ComponentRegistry, WorldNode } from './world-data'

const Lamp = () => null
const Sky = Object.assign(() => null, { stream: false })
const registry: ComponentRegistry = {
  Lamp,
  Sky,
  Block: { kind: 'composite', bounds: [40, 10, 40], nodes: [] },
}
const at = (x: number, z: number, type = 'Lamp', props: object = {}): WorldNode => ({
  type,
  props: { position: [x, 0, z], ...props },
})

describe('streamOptions (#64)', () => {
  it('is off unless asked for, and scales by unit', () => {
    expect(streamOptions(undefined)).toBeNull()
    expect(streamOptions(false)).toBeNull()
    expect(streamOptions(true)).toEqual(DEFAULT_STREAM)
    expect(streamOptions({ radius: 30, build: false, budget: 50, lod: 0.5 }, 2)).toEqual({
      ...DEFAULT_STREAM,
      radius: 60,
      cell: 40,
      build: false,
      lod: 1,
      budget: 50,
    })
  })
})

describe('createStreamIndex / nearNodes', () => {
  const options = { ...DEFAULT_STREAM, radius: 50, cell: 20 }

  it('mounts only what is near, and always what never streams', () => {
    const nodes = [
      at(0, 0),
      at(40, 0),
      at(200, 0),
      { type: 'Sky' },
      at(500, 500, 'Sky'),
      { type: 'Group', children: [at(900, 0)] },
      { type: 'Lamp' },
    ]
    const index = createStreamIndex(nodes, registry, options)
    expect(index.always).toEqual([3, 4, 5, 6])
    expect(nearNodes(index, 0, 0)).toEqual([0, 1, 3, 4, 5, 6])
    expect(nearNodes(index, 200, 0)).toEqual([2, 3, 4, 5, 6])
  })

  it('keeps a mounted node a little past the radius, so a boundary does not flicker', () => {
    const index = createStreamIndex([at(60, 0)], registry, options)
    expect(nearNodes(index, 0, 0)).toEqual([])
    expect(nearNodes(index, 12, 0)).toEqual([0])
    const mounted = new Set([0])
    expect(nearNodes(index, 0, 0, mounted)).toEqual([0])
    expect(nearNodes(index, 60 - 50 * STREAM_HYSTERESIS - 1, 0, mounted)).toEqual([])
  })

  it('measures to the footprint: composite bounds, or a size prop', () => {
    const nodes = [at(100, 0, 'Block'), at(0, 100, 'Lamp', { size: [80, 80] })]
    const index = createStreamIndex(nodes, registry, options)
    // the block's footprint reaches ~28 m from its center, the 80 m pad's ~57 m
    expect(nearNodes(index, 60, -30)).toEqual([0])
    expect(nearNodes(index, 0, 0)).toEqual([1])
    expect(nearNodes(index, 50, 30)).toEqual([0, 1])
    expect(nearNodes(index, -60, -30)).toEqual([])
    // a footprint spanning cells is found from any of them
    expect([...index.cells.values()].filter((list) => list.includes(1)).length).toBeGreaterThan(4)
  })

  it('measures a width and depth footprint, as a tower or slab gives', () => {
    const index = createStreamIndex(
      [at(0, 100, 'Lamp', { width: 80, depth: 80 })],
      registry,
      options,
    )
    expect(nearNodes(index, 0, 0)).toEqual([0])
    const narrow = createStreamIndex([at(0, 100, 'Lamp', { width: 2 })], registry, options)
    expect(nearNodes(narrow, 0, 0)).toEqual([])
  })

  it('reads an anchored node from the ground index', () => {
    const ground = { position: (path: string) => (path === '0' ? [300, 2, 0] : undefined) }
    const index = createStreamIndex(
      [{ type: 'Lamp', anchor: 'ground', props: { position: [0, 0, 0] } }],
      registry,
      options,
      1,
      ground as never,
    )
    expect(nearNodes(index, 0, 0)).toEqual([])
    expect(nearNodes(index, 300, 0)).toEqual([0])
  })

  it('handles thousands of nodes quickly', () => {
    const nodes = Array.from({ length: 10_000 }, (_, i) =>
      at((i % 100) * 10, Math.floor(i / 100) * 10),
    )
    const index = createStreamIndex(nodes, registry, options)
    const start = performance.now()
    const near = nearNodes(index, 500, 500)
    expect(performance.now() - start).toBeLessThan(20)
    expect(near.length).toBeGreaterThan(50)
    expect(near.length).toBeLessThan(150)
  })
})

describe('footprints, tiers and budget (#64)', () => {
  const Crate = Object.assign(() => null, { lod: { simple: 20, none: 60 } })
  const Bench = Object.assign(() => null, {
    bounds: (p: Record<string, unknown>) => [Number(p.length ?? 1.6), 1, 0.5] as Vec3,
  })
  const reg: ComponentRegistry = { ...registry, Crate, Bench }

  it('takes a footprint from declared bounds, or a single size', () => {
    expect(halfExtent(at(0, 0, 'Bench', { length: 4 }), reg)).toBeCloseTo(Math.hypot(4, 0.5) / 2)
    expect(halfExtent(at(0, 0, 'Crate', { size: 2 }), reg, 2)).toBeCloseTo(2 * Math.SQRT2)
    expect(halfExtent(at(0, 0, 'Block'), reg)).toBeCloseTo(Math.hypot(40, 40) / 2)
    expect(halfExtent(at(0, 0), reg)).toBe(0)
  })

  it('picks each built node a tier by distance, and holds full detail to the budget', () => {
    const nodes = [at(0, 0, 'Crate'), at(10, 0, 'Crate'), at(30, 0, 'Crate'), at(70, 0, 'Crate')]
    const types = nodes.map((node) => node.type)
    const index = createStreamIndex(nodes, reg, { ...DEFAULT_STREAM, radius: 100 })
    const all = [0, 1, 2, 3]
    const tiers = streamTiers(index, all, types, reg, 0, 0)
    expect([...tiers.values()]).toEqual(['full', 'full', 'simple', 'none'])
    const tight = createStreamIndex(nodes, reg, { ...DEFAULT_STREAM, radius: 100, budget: 1 })
    expect([...streamTiers(tight, all, types, reg, 0, 0).values()]).toEqual([
      'full',
      'simple',
      'simple',
      'none',
    ])
    const off = createStreamIndex(nodes, reg, { ...DEFAULT_STREAM, radius: 100, lod: 0 })
    expect(new Set(streamTiers(off, all, types, reg, 0, 0).values())).toEqual(new Set(['full']))
    const fractional = createStreamIndex(nodes, reg, {
      ...DEFAULT_STREAM,
      radius: 100,
      budget: 1.5,
    })
    expect([...streamTiers(fractional, all, types, reg, 0, 0).values()]).toEqual([
      'full',
      'simple',
      'simple',
      'none',
    ])
    // Nodes without declared tiers are always full and don't count against the budget.
    const lamps = createStreamIndex([at(90, 0)], reg, { ...DEFAULT_STREAM, budget: 1 })
    expect(streamTiers(lamps, [0], ['Lamp'], reg, 0, 0).get(0)).toBe('full')
  })

  it('keeps a node coarse just inside its line, from the tier it had', () => {
    const nodes = [at(19, 0, 'Crate')]
    const index = createStreamIndex(nodes, reg, DEFAULT_STREAM)
    expect(streamTiers(index, [0], ['Crate'], reg, 0, 0).get(0)).toBe('full')
    const was = new Map([[0, 'simple' as const]])
    expect(streamTiers(index, [0], ['Crate'], reg, 0, 0, was).get(0)).toBe('simple')
  })
})

describe('isStreamSetting (#64)', () => {
  it('takes booleans and the known keys, and nothing else', () => {
    expect(isStreamSetting(true)).toBe(true)
    expect(isStreamSetting({ radius: 60, cell: 20, build: false, lod: 0, budget: 200 })).toBe(true)
    expect(isStreamSetting({ instance: false })).toBe(true)
    expect(isStreamSetting({ lod: -1 })).toBe(false)
    expect(isStreamSetting({ budget: 0 })).toBe(false)
    expect(isStreamSetting({ instance: 'yes' })).toBe(false)
    expect(isStreamSetting({ radius: 60, speed: 2 })).toBe(false)
    expect(isStreamSetting([])).toBe(false)
    expect(isStreamSetting(null)).toBe(false)
  })
})
