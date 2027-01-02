import { Object3D, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import type { LodTier } from './build'
import { LOD_EVERY, type LodSubject, LodTracker } from './lod'
import { isLodSetting } from './lod-setting'

function subject(x: number, spec = { simple: 10, none: 40 }) {
  const object = new Object3D()
  object.position.set(x, 0, 0)
  object.updateMatrixWorld()
  const heard: LodTier[] = []
  const s: LodSubject = {
    ref: { current: object },
    spec,
    zone: 'outside',
    tier: 'full',
    distance: 0,
    set: (t) => heard.push(t),
  }
  return { s, heard }
}

describe('LodTracker', () => {
  it('tiers by ground distance, on its rhythm, telling only changes', () => {
    const tracker = new LodTracker()
    const near = subject(5)
    const mid = subject(20)
    const far = subject(60)
    for (const { s } of [near, mid, far]) tracker.add(s)
    const viewer = new Vector3(0, 50, 0)
    tracker.update(viewer, LOD_EVERY)
    expect([near.s.tier, mid.s.tier, far.s.tier]).toEqual(['full', 'simple', 'none'])
    expect(near.heard).toEqual([])
    tracker.update(viewer, LOD_EVERY / 2)
    tracker.update(viewer, LOD_EVERY)
    expect(mid.heard).toEqual(['simple'])
  })

  it('scales distances by the world setting and unit', () => {
    const tracker = new LodTracker()
    tracker.options = { scale: 2, budget: Infinity }
    const mid = subject(15)
    tracker.add(mid.s)
    tracker.update(new Vector3(), LOD_EVERY)
    expect(mid.s.tier).toBe('full')
    tracker.options = { scale: 0, budget: Infinity }
    const far = subject(500)
    tracker.add(far.s)
    tracker.update(new Vector3(), LOD_EVERY)
    expect(far.s.tier).toBe('full')
  })

  it('holds the full-detail budget, nearest first', () => {
    const tracker = new LodTracker()
    tracker.options = { scale: 1, budget: 2 }
    const all = [3, 1, 2, 4].map((x) => subject(x))
    for (const { s } of all) tracker.add(s)
    tracker.update(new Vector3(), LOD_EVERY)
    expect(all.map(({ s }) => s.tier)).toEqual(['simple', 'full', 'full', 'simple'])
  })

  it('rounds a fractional full-detail budget down', () => {
    const tracker = new LodTracker()
    tracker.options = { scale: 1, budget: 1.5 }
    const all = [1, 2, 3].map((x) => subject(x))
    for (const { s } of all) tracker.add(s)
    tracker.update(new Vector3(), LOD_EVERY)
    expect(all.map(({ s }) => s.tier)).toEqual(['full', 'simple', 'simple'])
  })

  it('leaves subjects in a hidden zone alone', () => {
    const tracker = new LodTracker()
    const far = subject(100)
    far.s = { ...far.s, zone: 'vault' }
    tracker.add(far.s)
    const zones = { active: true, sees: (id: string) => id !== 'vault' }
    tracker.update(new Vector3(), LOD_EVERY, zones as never)
    expect(far.s.tier).toBe('full')
  })
})

describe('isLodSetting', () => {
  it('accepts whole-number budgets only', () => {
    expect(isLodSetting({ budget: 2 })).toBe(true)
    expect(isLodSetting({ budget: 1.5 })).toBe(false)
    expect(isLodSetting({ budget: 0.5 })).toBe(false)
  })
})
