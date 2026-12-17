import { describe, expect, it } from 'vitest'
import {
  clampKnob,
  createStick,
  DEAD_ZONE,
  placeBase,
  pushStick,
  releaseStick,
  STICK_RADIUS,
  stickAngle,
  walkShare,
} from './stick'

const R = STICK_RADIUS

describe('pushStick', () => {
  it('ignores a push inside the dead zone, but counts the stick as held', () => {
    const s = pushStick(createStick(), R * DEAD_ZONE * 0.9, 0)
    expect(s).toMatchObject({ active: true, x: 0, y: 0, amount: 0, run: false })
  })

  it('reads up the screen as forward and grows the amount past the dead zone', () => {
    const half = pushStick(createStick(), 0, -R / 2)
    expect(half.y).toBeCloseTo(0.5)
    expect(half.x).toBeCloseTo(0)
    expect(half.amount).toBeCloseTo((0.5 - DEAD_ZONE) / (1 - DEAD_ZONE))
    expect(half.run).toBe(false)
  })

  it('runs at the rim and holds a push past it to the radius', () => {
    const s = pushStick(createStick(), R * 3, 0)
    expect(s).toMatchObject({ x: 1, y: 0, amount: 1, run: true })
  })

  it('lets go', () => {
    const s = releaseStick(pushStick(createStick(), R, 0))
    expect(s).toEqual(createStick())
  })
})

describe('stick geometry', () => {
  it('clamps the knob to the radius, keeping its direction', () => {
    expect(clampKnob(3, 4, 5)).toEqual([3, 4])
    const [x, y] = clampKnob(30, 40, 5)
    expect([x, y]).toEqual([3, 4])
  })

  it('puts the base under the thumb, pulled in from the edges', () => {
    expect(placeBase(150, 100, 380, 234)).toEqual([150, 100])
    expect(placeBase(4, 230, 380, 234)).toEqual([R + 6, 234 - R - 6])
    expect(placeBase(10, 10, 60, 60)).toEqual([30, 30])
  })

  it('gives ecctrl its angle: forward is a quarter turn from screen right', () => {
    expect(stickAngle(pushStick(createStick(), 0, -R))).toBeCloseTo(Math.PI / 2)
    expect(stickAngle(pushStick(createStick(), -R, 0))).toBeCloseTo(Math.PI)
    expect(stickAngle(pushStick(createStick(), 0, R))).toBeCloseTo((Math.PI * 3) / 2)
  })

  it('walks at least a little for the lightest push, and at full pace running', () => {
    expect(walkShare(createStick())).toBe(0)
    expect(walkShare(pushStick(createStick(), 0, -R * 0.2))).toBe(0.3)
    expect(walkShare(pushStick(createStick(), 0, -R * 0.7))).toBeCloseTo(
      (0.7 - DEAD_ZONE) / (1 - DEAD_ZONE),
    )
    expect(walkShare(pushStick(createStick(), 0, -R))).toBe(1)
  })
})
