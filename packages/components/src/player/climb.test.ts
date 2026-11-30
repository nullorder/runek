import { createLadderSpan, type LadderSpan } from '@runek/core'
import { describe, expect, it } from 'vitest'
import {
  type ClimbBody,
  type ClimbSense,
  type ClimbShape,
  createClimbState,
  grabLadder,
  grabLedge,
  ladderClimb,
  ledgeLeft,
  stepClimb,
} from './climb'

const shape: ClimbShape = {
  feet: 0.85,
  radius: 0.3,
  height: 1.75,
  unit: 1,
  speed: 1.2,
  sprint: 1.8,
}
const DT = 1 / 60

/** A 3 m ladder at the origin facing +z, its head at a deck 3 m up behind it. */
function ladder(): LadderSpan {
  const span = createLadderSpan()
  span.bottom.set(0, 0, 0)
  span.top.set(0, 3, 0)
  span.out.set(0, 0, 1)
  return span
}

const body = (over: Partial<ClimbBody> = {}): ClimbBody => ({
  x: 0,
  y: shape.feet,
  z: 0.6,
  vx: 0,
  vy: 0,
  vz: 0,
  ...over,
})

const sense = (over: Partial<ClimbSense> = {}): ClimbSense => ({
  dt: DT,
  ladder: ladder(),
  landing: 3,
  floor: 0,
  pushX: 0,
  pushZ: -1,
  sprinting: false,
  jump: false,
  grounded: true,
  wet: false,
  ahead: Number.NEGATIVE_INFINITY,
  ...over,
})

/** Steps the climb, moving the body by the velocity it is given. */
function run(
  state: ReturnType<typeof createClimbState>,
  b: ClimbBody,
  seconds: number,
  over: Partial<ClimbSense> = {},
) {
  for (let t = 0; t < seconds; t += DT) {
    stepClimb(state, shape, b, sense(over))
    b.x += b.vx * DT
    b.y += b.vy * DT
    b.z += b.vz * DT
  }
}

describe('grabLadder', () => {
  it('takes hold of a ladder pushed at from in front', () => {
    const state = createClimbState()
    expect(grabLadder(state, shape, body(), ladder(), sense())).toBe(true)
    expect(state.phase).toBe('ladder')
    // Faces the ladder: -z.
    expect(Math.abs(state.yaw)).toBeCloseTo(Math.PI)
  })

  it('leaves it alone when pushed past it, from too far, or from beside it', () => {
    expect(grabLadder(createClimbState(), shape, body(), ladder(), sense({ pushZ: 1 }))).toBe(false)
    expect(
      grabLadder(createClimbState(), shape, body(), ladder(), sense({ pushX: 1, pushZ: 0 })),
    ).toBe(false)
    expect(grabLadder(createClimbState(), shape, body({ z: 1.5 }), ladder(), sense())).toBe(false)
    expect(grabLadder(createClimbState(), shape, body({ x: 0.8 }), ladder(), sense())).toBe(false)
  })

  it('steps down onto it from the landing at its head', () => {
    const state = createClimbState()
    const b = body({ y: 3 + shape.feet, z: -0.5 })
    expect(grabLadder(state, shape, b, ladder(), sense({ pushZ: 1 }))).toBe(true)
    expect(state.phase).toBe('over')
    expect(state.down).toBe(true)
    run(state, b, 1.2, { pushZ: 0 })
    expect(state.phase).toBe('ladder')
    expect(b.z).toBeGreaterThan(0.3)
    expect(b.y - shape.feet).toBeLessThan(3 - 0.4 * shape.height)
  })

  it('waits a moment after letting go', () => {
    const state = createClimbState()
    const b = body()
    grabLadder(state, shape, b, ladder(), sense())
    stepClimb(state, shape, b, sense({ jump: true }))
    expect(state.phase).toBeNull()
    expect(grabLadder(state, shape, body(), ladder(), sense())).toBe(false)
    // Steps with nothing held run the wait down.
    for (let t = 0; t < 0.6; t += DT) stepClimb(state, shape, b, sense())
    expect(grabLadder(state, shape, body(), ladder(), sense())).toBe(true)
  })
})

describe('stepClimb on a ladder', () => {
  it('climbs while pushed at it and goes down while pushed away', () => {
    const state = createClimbState()
    const b = body()
    grabLadder(state, shape, b, ladder(), sense())
    run(state, b, 1)
    expect(ladderClimb(state)).toBeCloseTo(1.2, 1)
    expect(b.y - shape.feet).toBeCloseTo(1.2, 1)
    // Held out from the rungs, not on them.
    expect(b.z).toBeCloseTo(shape.radius + 0.08, 1)
    run(state, b, 0.5, { pushZ: 1 })
    expect(ladderClimb(state)).toBeCloseTo(0.6, 1)
  })

  it('holds still with nothing pushed', () => {
    const state = createClimbState()
    const b = body()
    grabLadder(state, shape, b, ladder(), sense())
    run(state, b, 0.5)
    const at = ladderClimb(state)
    run(state, b, 1, { pushZ: 0 })
    expect(ladderClimb(state)).toBeCloseTo(at ?? 0, 5)
    expect(Math.abs(b.vy)).toBeLessThan(0.05)
  })

  it('steps off at the foot onto the ground', () => {
    const state = createClimbState()
    const b = body()
    grabLadder(state, shape, b, ladder(), sense())
    run(state, b, 0.4)
    run(state, b, 1, { pushZ: 1 })
    expect(state.phase).toBeNull()
    expect(ladderClimb(state)).toBeNull()
  })

  it('lets go into water past its last rung', () => {
    const state = createClimbState()
    const b = body({ y: shape.feet - 0.5 })
    grabLadder(state, shape, b, ladder(), sense({ floor: -6, grounded: false }))
    run(state, b, 2, { pushZ: 1, floor: -6, grounded: false })
    expect(state.phase).toBeNull()
    expect(b.y - shape.feet).toBeGreaterThan(-0.5 * shape.height - 0.1)
  })

  it('steps over the head onto the landing, counting the height down', () => {
    const state = createClimbState()
    const b = body()
    grabLadder(state, shape, b, ladder(), sense())
    let saw = false
    let last = Number.POSITIVE_INFINITY
    for (let t = 0; t < 5 && state.phase !== null; t += DT) {
      stepClimb(state, shape, b, sense())
      b.x += b.vx * DT
      b.y += b.vy * DT
      b.z += b.vz * DT
      const left = ledgeLeft(state)
      if (left !== null) {
        saw = true
        expect(left).toBeLessThanOrEqual(last + 0.02)
        last = left
      }
    }
    expect(saw).toBe(true)
    expect(state.phase).toBeNull()
    // On the deck, behind the head.
    expect(b.y - shape.feet).toBeCloseTo(3, 1)
    expect(b.z).toBeLessThan(-0.4)
  })

  it('stops at the head when there is nothing behind it', () => {
    const state = createClimbState()
    const b = body()
    grabLadder(state, shape, b, ladder(), sense())
    run(state, b, 5, { landing: Number.NEGATIVE_INFINITY })
    expect(state.phase).toBe('ladder')
    expect(ladderClimb(state)).toBeCloseTo(3 - 0.45 * shape.height, 2)
  })

  it('lets go when the jump control goes down, pushing off', () => {
    const state = createClimbState()
    const b = body()
    grabLadder(state, shape, b, ladder(), sense())
    run(state, b, 0.5)
    stepClimb(state, shape, b, sense({ jump: true }))
    expect(state.phase).toBeNull()
    expect(b.vz).toBeGreaterThan(1)
    expect(b.vy).toBeGreaterThan(1)
  })

  it('lets go when the ladder goes away', () => {
    const state = createClimbState()
    const b = body()
    grabLadder(state, shape, b, ladder(), sense())
    expect(stepClimb(state, shape, b, sense({ ladder: null }))).toBe(false)
    expect(state.phase).toBeNull()
  })
})

describe('hauling up onto a ledge', () => {
  const wall = { grounded: false, pushZ: -1, ahead: 1.6 }

  it('catches a ledge a jump brings within reach and climbs onto it', () => {
    const state = createClimbState()
    const b = body({ y: 0.5 + shape.feet, vy: 1 })
    expect(grabLedge(state, shape, b, sense(wall))).toBe(true)
    expect(ledgeLeft(state)).toBeCloseTo(1.1, 5)
    let last = Number.POSITIVE_INFINITY
    for (let t = 0; t < 3 && state.phase !== null; t += DT) {
      // The ground underfoot once the body is over the top and onto it.
      const over = b.y - shape.feet >= 1.55 && b.z < -0.1
      stepClimb(state, shape, b, sense({ ...wall, grounded: over }))
      b.x += b.vx * DT
      b.y += b.vy * DT
      b.z += b.vz * DT
      const left = ledgeLeft(state)
      if (left !== null) {
        expect(left).toBeLessThanOrEqual(last + 1e-9)
        last = left
      }
    }
    expect(state.phase).toBeNull()
    expect(b.y - shape.feet).toBeGreaterThan(1.55)
    expect(b.z).toBeLessThan(0)
  })

  it('leaves ledges too low or too high, and catches nothing on the ground or in water', () => {
    const at = body({ y: shape.feet })
    expect(grabLedge(createClimbState(), shape, at, sense({ ...wall, ahead: 0.3 }))).toBe(false)
    expect(grabLedge(createClimbState(), shape, at, sense({ ...wall, ahead: 2.4 }))).toBe(false)
    expect(grabLedge(createClimbState(), shape, at, sense({ ...wall, grounded: true }))).toBe(false)
    expect(grabLedge(createClimbState(), shape, at, sense({ ...wall, wet: true }))).toBe(false)
    expect(grabLedge(createClimbState(), shape, at, sense({ ...wall, pushZ: 0 }))).toBe(false)
  })

  it('gives up on a ledge it cannot get onto', () => {
    const state = createClimbState()
    const b = body({ y: 0.5 + shape.feet })
    grabLedge(state, shape, b, sense(wall))
    // Something holds the body down: it never rises.
    for (let t = 0; t < 3; t += DT) stepClimb(state, shape, b, sense(wall))
    expect(state.phase).toBeNull()
  })
})
