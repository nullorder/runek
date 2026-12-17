import { describe, expect, it } from 'vitest'
import { validateWorld } from './validate'
import { checkZones } from './zone-check'

const room = (id: string, extra: Record<string, unknown> = {}) => ({
  type: 'Zone',
  props: {
    id,
    box: [
      [0, 0, 0],
      [4, 3, 4],
    ],
    ...extra,
  },
})

describe('checkZones', () => {
  it('passes zones with boxes and portals that lead somewhere', () => {
    const nodes = [
      room('hall', {
        portals: [{ to: 'kitchen', at: [4, 1, 2], size: [1, 2], facing: Math.PI / 2 }],
      }),
      room('kitchen', { portals: [{ to: 'outside', at: [8, 1, 2], size: [1, 2] }] }),
    ]
    expect(checkZones(nodes)).toEqual([])
  })

  it('flags a missing or repeated id, and the reserved one', () => {
    const issues = checkZones([room('a'), room('a'), room('outside'), { type: 'Zone', props: {} }])
    expect(issues.map((i) => i.message)).toEqual([
      'Duplicate zone id "a".',
      '"outside" is the zone of everything not in a Zone; pick another id.',
      'A Zone needs an "id": the name its portals use.',
      'This Zone has no box and nothing inside to measure one from.',
    ])
  })

  it('flags a box the wrong way round and a portal to nowhere', () => {
    const issues = checkZones([
      room('a', {
        box: [
          [4, 0, 0],
          [0, 3, 4],
        ],
        portals: [{ to: 'b', at: [0, 1, 0], size: [1, 2] }],
      }),
    ])
    expect(issues[0].message).toMatch(/minimum/)
    expect(issues[1].message).toMatch(/No zone "b"/)
    expect(issues[1].path).toEqual(['nodes', 0, 'props', 'portals', 0, 'to'])
  })

  it('finds zones nested in groups', () => {
    const issues = checkZones([{ type: 'Group', children: [room('a'), room('a')] }])
    expect(issues[0].path).toEqual(['nodes', 0, 'children', 1, 'props', 'id'])
  })
})

describe('validateWorld zones and lod', () => {
  it('knows Zone and lod, and points stream.lod at its new home', () => {
    const issues = validateWorld(
      { version: 1, lod: { scale: 2, budget: 10 }, stream: { lod: 2 }, nodes: [room('a')] },
      {},
    )
    expect(issues.map((i) => i.message)).toEqual([
      '"stream.lod" moved to the world\'s own "lod" setting.',
    ])
    expect(validateWorld({ version: 1, lod: -1, nodes: [] }, {})[0].path).toEqual(['lod'])
  })
})
