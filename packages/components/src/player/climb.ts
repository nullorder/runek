// Climbing for the avatar: holding to a ladder and going up and down it, stepping over its head
// onto the landing behind (and back down from there), and hauling up onto a ledge it jumps at.
// Plain numbers in and out, so it is tested without a physics world; `Player` feeds it the
// capsule before every physics step.
import { type LadderSpan, ladderReach } from '@runek/core'

/** The avatar's capsule, as climbing needs it. Lengths in world units. */
export interface ClimbShape {
  /** The feet below the capsule's centre. */
  feet: number
  radius: number
  /** Feet to crown. */
  height: number
  unit: number
  /** How fast it goes up and down a ladder, in world units a second, and with the `run` key. */
  speed: number
  sprint: number
}

/** The capsule this step. `stepClimb` sets its velocity. */
export interface ClimbBody {
  x: number
  /** Height of the capsule's centre. */
  y: number
  z: number
  vx: number
  vy: number
  vz: number
}

/** What the avatar finds around it this step. */
export interface ClimbSense {
  dt: number
  /** Where the ladder it holds is now; null when it holds none, or that one went away. */
  ladder: LadderSpan | null
  /** The ground behind the ladder's head, where it steps off: `-Infinity` when there is none. */
  landing: number
  /** The ground under the body, `-Infinity` when none is in reach. */
  floor: number
  /** The way it is pushed, as a level unit vector; both 0 when nothing is pushed. */
  pushX: number
  pushZ: number
  sprinting: boolean
  /** The jump control went down this step: let go. */
  jump: boolean
  /** Standing on something (the controller's ground test). */
  grounded: boolean
  /** In water deep enough to swim, or diving into it: the water's business, not a climb's. */
  wet: boolean
  /** The top of a ledge just ahead the way it is pushed, `-Infinity` when none is in reach. */
  ahead: number
}

/** `ladder`: holding to a ladder. `over`: stepping between a ladder's head and the landing
 *  behind it. `ledge`: hauling up onto a ledge it jumped at. */
export type ClimbPhase = 'ladder' | 'over' | 'ledge'

export interface ClimbState {
  phase: ClimbPhase | null
  /** On a ladder: the feet's height over its foot. */
  up: number
  /** Stepping over: how far through it is (0 to 1), and whether it goes down onto the ladder. */
  over: number
  down: boolean
  /** Where the step over runs between: the capsule on the ladder at its highest, and on the
   *  landing. */
  from: [number, number, number]
  to: [number, number, number]
  /** The top of the ledge being hauled up onto, the way it goes, and how long it has taken. */
  top: number
  dirX: number
  dirZ: number
  time: number
  /** How long until it can take hold again after letting go, in seconds. */
  wait: number
  /** The way the body faces while it climbs (0 faces +z). */
  yaw: number
  /** How far the feet still are under the top, stepping over or hauling up. */
  left: number
}

export const createClimbState = (): ClimbState => ({
  phase: null,
  up: 0,
  over: 0,
  down: false,
  from: [0, 0, 0],
  to: [0, 0, 0],
  top: 0,
  dirX: 0,
  dirZ: 0,
  time: 0,
  wait: 0,
  yaw: 0,
  left: 0,
})

/** How far up a ladder the body is (`PlayerMotion.climb`), or null off one. */
export const ladderClimb = (state: ClimbState) => (state.phase === 'ladder' ? state.up : null)

/** How far its feet are under the top it hauls up to (`PlayerMotion.ledge`), or null. */
export const ledgeLeft = (state: ClimbState) =>
  state.phase === 'over' || state.phase === 'ledge' ? state.left : null

// Where a climber hangs: this far out from the rungs past its own radius (meters).
const HOLD = 0.08
// How far out from the rungs, and to either side of the rails, a ladder can be taken hold of
// (meters past the radius, and past half the width).
const GRAB_OUT = 0.45
const GRAB_SIDE = 0.15
/** How square to the ladder a push must be to take hold, or to climb (cosine). */
const TOWARD = 0.6
const SIDEWAYS = 0.3
/** The lowest the feet hang under a ladder's foot (in water, under its last rung), in body
 *  heights. */
const BELOW = 0.5
/** The highest the feet climb: this many body heights under the head, the hands over it. */
const UNDER_HEAD = 0.45
/** Seconds to step over a ladder's head onto the landing, or back. */
const OVER_TIME = 0.9
/** The landing must stand within this far under and over the ladder's head (meters). */
const LANDING_UNDER = 0.35
const LANDING_OVER = 0.6
/** How far behind the head the feet come down on the landing, past the radius (meters). */
const STEP_IN = 0.35
// A ledge jumped at is hauled up onto when its top stands this high over the feet, in body
// heights: lower, the jump takes it; higher, the hands don't reach.
const LEDGE_LOW = 0.3
const LEDGE_HIGH = 1.15
/** Falling faster than this (meters a second), nothing is caught. */
const CATCH = 6
// Hauling up: the rise toward the top (1/s), no faster than `HAUL` (meters a second); then
// forward onto it at `ONTO` for `ONTO_TIME` seconds. Given up after `GIVE_UP`.
const RISE = 8
const HAUL = 1.6
const ONTO = 1.2
const ONTO_TIME = 0.45
const GIVE_UP = 2.5
// Following the hold point: how hard (1/s), and no faster than this (meters a second).
const FOLLOW = 12
const FASTEST = 4
/** Seconds after letting go before anything is taken hold of again. */
const WAIT = 0.5
// Letting go with a jump: out from the ladder and up (meters a second).
const PUSH_OFF = 2.5
const HOP = 2

const smooth = (v: number) => {
  const c = Math.min(Math.max(v, 0), 1)
  return c * c * (3 - 2 * c)
}

const reach = { up: 0, away: 0, across: 0 }

/** The capsule's centre on `span` with its feet `up` over the foot, written to `out`. */
function holdPoint(shape: ClimbShape, span: LadderSpan, up: number, out: [number, number, number]) {
  const { bottom, top } = span
  const rise = top.y - bottom.y
  // The rungs where the hands and chest are, not under the feet.
  const k = rise > 1e-6 ? Math.min((up + 0.5 * shape.height) / rise, 1) : 0
  const off = shape.radius + HOLD * shape.unit
  out[0] = bottom.x + (top.x - bottom.x) * k + span.out.x * off
  out[1] = bottom.y + up + shape.feet
  out[2] = bottom.z + (top.z - bottom.z) * k + span.out.z * off
  return out
}

/** The highest the feet go on `span`. */
const highest = (shape: ClimbShape, span: LadderSpan) =>
  span.top.y - span.bottom.y - UNDER_HEAD * shape.height

/** The capsule's centre on the landing behind `span`'s head, standing at `landing`. */
function landingPoint(
  shape: ClimbShape,
  span: LadderSpan,
  landing: number,
  out: [number, number, number],
) {
  const back = shape.radius + STEP_IN * shape.unit
  out[0] = span.top.x - span.out.x * back
  out[1] = landing + shape.feet
  out[2] = span.top.z - span.out.z * back
  return out
}

const faceOf = (span: LadderSpan) => Math.atan2(-span.out.x, -span.out.z)

/**
 * Take hold of `span` if the body is placed and pushed to: from in front of it (on the ground,
 * in the air, or swimming up to one that reaches into the water) by pushing at it, or from the
 * landing at its head by pushing out over the edge, which steps down onto it. Returns true when
 * it took hold.
 */
export function grabLadder(
  state: ClimbState,
  shape: ClimbShape,
  body: ClimbBody,
  span: LadderSpan,
  sense: ClimbSense,
): boolean {
  if (state.phase !== null || state.wait > 0) return false
  if (sense.pushX === 0 && sense.pushZ === 0) return false
  const { unit, height } = shape
  const feet = body.y - shape.feet
  const toward = -(sense.pushX * span.out.x + sense.pushZ * span.out.z)
  const side = span.width / 2 + GRAB_SIDE * unit
  // From the landing: standing level with the head, behind it, walking out over the edge.
  const atHead = feet - span.top.y
  if (sense.grounded && atHead > -LANDING_UNDER * unit && atHead < LANDING_OVER * unit) {
    const dx = body.x - span.top.x
    const dz = body.z - span.top.z
    const away = dx * span.out.x + dz * span.out.z
    const across = dx * span.out.z - dz * span.out.x
    if (
      -toward > TOWARD &&
      away < 0.15 * unit &&
      away > -(shape.radius + 0.9 * unit) &&
      Math.abs(across) < side
    ) {
      state.phase = 'over'
      state.down = true
      state.over = 0
      state.up = highest(shape, span)
      state.from = [body.x, body.y, body.z]
      holdPoint(shape, span, state.up, state.to)
      state.yaw = faceOf(span)
      state.left = Math.max(span.top.y - feet, 0)
      return true
    }
  }
  // From in front, at any height it can hang from.
  ladderReach(span, body.x, feet + 0.5 * height, body.z, reach)
  const up = feet - span.bottom.y
  const rise = span.top.y - span.bottom.y
  if (
    toward > TOWARD &&
    reach.away > 0 &&
    reach.away < shape.radius + GRAB_OUT * unit &&
    Math.abs(reach.across) < side &&
    up > -BELOW * height &&
    up < rise - 0.5 * height
  ) {
    state.phase = 'ladder'
    state.up = Math.min(up, highest(shape, span))
    state.yaw = faceOf(span)
    return true
  }
  return false
}

/** Take hold of a ledge ahead that a jump has brought within reach. Returns true when it did. */
export function grabLedge(
  state: ClimbState,
  shape: ClimbShape,
  body: ClimbBody,
  sense: ClimbSense,
) {
  if (state.phase !== null || state.wait > 0 || sense.grounded || sense.wet) return false
  if ((sense.pushX === 0 && sense.pushZ === 0) || body.vy < -CATCH * shape.unit) return false
  const rise = sense.ahead - (body.y - shape.feet)
  if (rise < LEDGE_LOW * shape.height || rise > LEDGE_HIGH * shape.height) return false
  state.phase = 'ledge'
  state.top = sense.ahead
  state.dirX = sense.pushX
  state.dirZ = sense.pushZ
  state.time = 0
  state.yaw = Math.atan2(sense.pushX, sense.pushZ)
  state.left = rise
  return true
}

function letGo(state: ClimbState) {
  state.phase = null
  state.wait = WAIT
  state.left = 0
}

const point: [number, number, number] = [0, 0, 0]

/** Velocity that takes the body toward `to` this step, no faster than `FASTEST`. */
function follow(shape: ClimbShape, body: ClimbBody, to: [number, number, number]) {
  let vx = (to[0] - body.x) * FOLLOW
  let vy = (to[1] - body.y) * FOLLOW
  let vz = (to[2] - body.z) * FOLLOW
  const most = FASTEST * shape.unit
  const speed = Math.hypot(vx, vy, vz)
  if (speed > most) {
    vx *= most / speed
    vy *= most / speed
    vz *= most / speed
  }
  body.vx = vx
  body.vy = vy
  body.vz = vz
}

/**
 * One step of the avatar climbing. Updates `state` and sets `body`'s velocity, and returns true
 * while it climbs, so gravity and the water should be left out of it.
 *
 * On a ladder, a push at it climbs and a push away goes down; at the foot a push away steps off
 * onto the ground (in water, lets go into it), and at the head, with a landing behind it, a push
 * at it steps over onto the landing. The jump control lets go, pushing off. Hauling up onto a
 * ledge, the body rises against the wall until its feet clear the top, then goes on onto it.
 */
export function stepClimb(
  state: ClimbState,
  shape: ClimbShape,
  body: ClimbBody,
  sense: ClimbSense,
) {
  const { dt } = sense
  const { unit, height } = shape
  state.wait = Math.max(state.wait - dt, 0)
  const feet = body.y - shape.feet
  switch (state.phase) {
    case 'ladder': {
      const span = sense.ladder
      if (!span) {
        letGo(state)
        return false
      }
      if (sense.jump) {
        letGo(state)
        body.vx = span.out.x * PUSH_OFF * unit
        body.vy = HOP * unit
        body.vz = span.out.z * PUSH_OFF * unit
        return false
      }
      const toward = -(sense.pushX * span.out.x + sense.pushZ * span.out.z)
      const along = Math.abs(toward) < SIDEWAYS ? 0 : Math.sign(toward)
      const top = highest(shape, span)
      // Never down into the ground under it.
      const lowest = Math.max(-BELOW * height, sense.floor - span.bottom.y)
      if (along < 0 && state.up <= lowest + 0.02 * unit) {
        letGo(state)
        body.vx = span.out.x * 0.5 * unit
        body.vy = 0
        body.vz = span.out.z * 0.5 * unit
        return false
      }
      if (along > 0 && state.up >= top - 0.02 * unit) {
        const landing = sense.landing - span.top.y
        if (landing > -LANDING_UNDER * unit && landing < LANDING_OVER * unit) {
          state.phase = 'over'
          state.down = false
          state.over = 0
          holdPoint(shape, span, top, state.from)
          landingPoint(shape, span, sense.landing, state.to)
          state.left = Math.max(sense.landing - feet, 0)
          follow(shape, body, state.from)
          return true
        }
      }
      const speed = sense.sprinting ? shape.sprint : shape.speed
      state.up = Math.min(Math.max(state.up + along * speed * dt, lowest), top)
      state.yaw = faceOf(span)
      follow(shape, body, holdPoint(shape, span, state.up, point))
      // Keep up with the climb rather than trail it.
      body.vy += along * speed * (state.up < top && state.up > lowest ? 1 : 0)
      return true
    }
    case 'over': {
      state.over = Math.min(state.over + dt / OVER_TIME, 1)
      // Up: rise first, then forward onto the landing. Down: back out over the edge first, then
      // down onto the ladder.
      const u = state.down ? 1 - state.over : state.over
      const lift = smooth(u / 0.6)
      const ahead = smooth((u - 0.35) / 0.65)
      const [rungs, land] = state.down ? [state.to, state.from] : [state.from, state.to]
      point[0] = rungs[0] + (land[0] - rungs[0]) * ahead
      point[1] = rungs[1] + (land[1] - rungs[1]) * lift
      point[2] = rungs[2] + (land[2] - rungs[2]) * ahead
      follow(shape, body, point)
      const landing = (state.down ? state.from[1] : state.to[1]) - shape.feet
      state.left = Math.max(landing - feet, 0)
      if (state.over >= 1) {
        if (state.down) {
          state.phase = sense.ladder ? 'ladder' : null
          if (!sense.ladder) letGo(state)
        } else {
          letGo(state)
          body.vy = 0
        }
        return state.phase !== null
      }
      return true
    }
    case 'ledge': {
      state.time += dt
      const left = state.top - feet
      state.left = Math.max(left, 0)
      if (state.time > GIVE_UP || (sense.grounded && left < 0.1 * unit && state.time > ONTO_TIME)) {
        letGo(state)
        return false
      }
      if (left > 0.05 * unit) {
        // Up against the wall, rising.
        body.vy = Math.min(RISE * (left + 0.03 * unit), HAUL * unit)
        body.vx = state.dirX * 0.2 * unit
        body.vz = state.dirZ * 0.2 * unit
      } else {
        body.vy = Math.max(Math.min(RISE * left, 0.5 * unit), 0)
        body.vx = state.dirX * ONTO * unit
        body.vz = state.dirZ * ONTO * unit
      }
      return true
    }
    default:
      return false
  }
}
