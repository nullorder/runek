import { Group, Object3D } from 'three'
import { describe, expect, it } from 'vitest'
import { createLadderSpan, ladderReach, planeLadder } from './ladder'

const placed = (position: [number, number, number], yaw = 0) => {
  const o = new Object3D()
  o.position.set(...position)
  o.rotation.y = yaw
  return o
}

describe('planeLadder', () => {
  it('stands upright from the object and faces its +z', () => {
    const o = placed([2, 1, -3])
    const span = planeLadder(() => o, { height: 3 }).span(createLadderSpan())
    expect(span?.bottom.toArray()).toEqual([2, 1, -3])
    expect(span?.top.x).toBeCloseTo(2)
    expect(span?.top.y).toBeCloseTo(4)
    expect(span?.top.z).toBeCloseTo(-3)
    expect(span?.out.z).toBeCloseTo(1)
  })

  it('turns with the object and leans its head back', () => {
    const o = placed([0, 0, 0], Math.PI / 2)
    const span = planeLadder(() => o, { height: 2, lean: 0.3 }).span(createLadderSpan())
    // Facing +x, so the head leans back toward -x.
    expect(span?.out.x).toBeCloseTo(1)
    expect(span?.top.x).toBeCloseTo(-2 * Math.sin(0.3))
    expect(span?.top.y).toBeCloseTo(2 * Math.cos(0.3))
  })

  it('scales its rungs and width with a scaled parent', () => {
    const parent = new Group()
    parent.scale.setScalar(2)
    const o = placed([0, 0, 0])
    parent.add(o)
    const span = planeLadder(() => o, { height: 1, width: 0.5, rung: 0.3 }).span(createLadderSpan())
    expect(span?.width).toBeCloseTo(1)
    expect(span?.rung).toBeCloseTo(0.6)
    expect(span?.top.y).toBeCloseTo(2)
  })

  it('says nothing without its object', () => {
    expect(planeLadder(() => null, { height: 2 }).span(createLadderSpan())).toBeNull()
  })
})

describe('ladderReach', () => {
  it('measures up, out and across from the rungs', () => {
    const span = planeLadder(() => placed([0, 0, 0]), { height: 4 }).span(createLadderSpan())
    if (!span) throw new Error('no span')
    const r = ladderReach(span, 0.2, 1.5, 0.4)
    expect(r.up).toBeCloseTo(1.5)
    expect(r.away).toBeCloseTo(0.4)
    expect(r.across).toBeCloseTo(0.2)
  })

  it('follows a leaning ladder back as it rises', () => {
    const span = planeLadder(() => placed([0, 0, 0]), { height: 4, lean: 0.25 }).span(
      createLadderSpan(),
    )
    if (!span) throw new Error('no span')
    const high = ladderReach(span, 0, span.top.y, span.top.z + 0.3)
    expect(high.away).toBeCloseTo(0.3)
  })
})
