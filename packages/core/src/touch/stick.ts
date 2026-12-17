// The on-screen stick as numbers: where its base goes, how far the knob may travel, and what a
// push means (a direction, how hard, whether it runs). Pure, so it is tested without a screen.

/** The knob's travel from the base's centre, in CSS pixels. */
export const STICK_RADIUS = 56
/** Pushes under this share of the radius do nothing, so a resting thumb doesn't creep. */
export const DEAD_ZONE = 0.12
/** Past this share of the radius the avatar runs. */
export const RUN_AT = 0.9

/** What the stick says this frame. `x` is right, `y` forward, both -1..1; `amount` is how hard
 *  it is pushed past the dead zone, 0..1. Mutable: the overlay writes it, the avatar reads it in
 *  `useFrame`. */
export interface TouchStick {
  active: boolean
  x: number
  y: number
  amount: number
  run: boolean
}

export function createStick(): TouchStick {
  return { active: false, x: 0, y: 0, amount: 0, run: false }
}

/** Let go: no push. */
export function releaseStick(stick: TouchStick): TouchStick {
  stick.active = false
  stick.x = 0
  stick.y = 0
  stick.amount = 0
  stick.run = false
  return stick
}

/** The knob's offset from the base, held to the radius. `dx` right, `dy` down, in pixels. */
export function clampKnob(dx: number, dy: number, radius = STICK_RADIUS): [number, number] {
  const d = Math.hypot(dx, dy)
  if (d <= radius) return [dx, dy]
  return [(dx * radius) / d, (dy * radius) / d]
}

/** Where the base goes for a thumb landing at (`x`, `y`) in a zone `width` by `height`: under
 *  the thumb, pulled in from the edges so the knob can travel the whole way round. */
export function placeBase(
  x: number,
  y: number,
  width: number,
  height: number,
  radius = STICK_RADIUS,
): [number, number] {
  const margin = radius + 6
  const clamp = (v: number, size: number) =>
    size < margin * 2 ? size / 2 : Math.min(Math.max(v, margin), size - margin)
  return [clamp(x, width), clamp(y, height)]
}

/** Write a knob offset (`dx` right, `dy` down, in pixels) into `stick` as a push. */
export function pushStick(
  stick: TouchStick,
  dx: number,
  dy: number,
  radius = STICK_RADIUS,
): TouchStick {
  const [kx, ky] = clampKnob(dx, dy, radius)
  const reach = Math.hypot(kx, ky) / radius
  stick.active = true
  if (reach < DEAD_ZONE) {
    stick.x = 0
    stick.y = 0
    stick.amount = 0
    stick.run = false
    return stick
  }
  stick.x = kx / radius || 0
  stick.y = -ky / radius || 0
  stick.amount = Math.min((reach - DEAD_ZONE) / (1 - DEAD_ZONE), 1)
  stick.run = reach >= RUN_AT
  return stick
}

/** The push's direction as an angle from screen-right, counter-clockwise, 0 to 2π (forward is
 *  π/2): the convention ecctrl's stick store uses, whose walk animations read it in that range. */
export function stickAngle(stick: TouchStick): number {
  const a = Math.atan2(stick.y, stick.x)
  return a < 0 ? a + Math.PI * 2 : a
}

/** The share of walking speed a push asks for: at least `slowest`, so the lightest push past the
 *  dead zone still visibly walks. 1 while running. */
export function walkShare(stick: TouchStick, slowest = 0.3): number {
  if (stick.run) return 1
  return stick.amount > 0 ? Math.max(slowest, stick.amount) : 0
}
