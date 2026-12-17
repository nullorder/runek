import type { RefObject } from 'react'
import type { Object3D } from 'three'
import type { DialogueHub } from './dialogue/store'
import type { WorldFonts } from './font'
import type { WorldControls } from './keyboard'
import type { LadderBody } from './ladder'
import type { Lens } from './lens'
import type { LodTracker } from './lod'
import type { WorldLuminance } from './luminance'
import type { MaterialSlots } from './material'
import type { WorldPalette } from './palette'
import type { WorldTime } from './time'
import type { TouchInput } from './touch/store'
import type { WaterBody } from './water'
import type { ZoneSystem } from './zone-system'

export type Vec3 = [number, number, number]

/** How the player camera frames the avatar: through its eyes, from behind it, or from high
 *  above (a map-like view that still follows it). A world default `Player` reads when its own
 *  `view` is unset; an explicit component `view` still wins. */
export type AvatarView = 'first' | 'third' | 'overhead'

/** The contract every Runek component implements. */
export interface WorldComponentProps {
  position?: Vec3
  rotation?: Vec3
  seed?: number
}

/** Linear distance fog over the whole world. */
export interface WorldFog {
  color: string
  /** Distance where the fog starts, in units. */
  near: number
  /** Distance where the fog fully obscures, in units. */
  far: number
}

/** A figure walking a route, published so other walkers can step around it. Its world X and Z
 *  are written in place every frame (the route's base position, before any detour). */
export interface Walker {
  x: number
  z: number
  /** Body radius, in world units. */
  radius: number
}

/** Something offering the player actions (`useInteraction`): its distance to the avatar, or
 *  `Infinity` out of range. Written in place every frame. */
export interface Interactor {
  distance: number
}

/** The avatar's live motion, published by `Player` to the body it carries and to app code
 *  (`useWorld().playerMotion`), in every view. Written in place after every physics step, so a
 *  body posed in the same frame strides with that frame's distance. Plain numbers, so net code
 *  can send it as it is and feed a remote copy through `PlayerMotionContext`. */
export interface PlayerMotion {
  /** Horizontal speed, in world units per second. */
  speed: number
  /** Horizontal distance covered since the avatar spawned, in world units: what a stride's phase
   *  follows, so feet stay planted at any speed. */
  distance: number
  /** Vertical speed, in world units per second, positive rising. */
  vertical: number
  /** Standing on something (the controller's ground test). False from take-off to landing. */
  grounded: boolean
  /** Which way the body faces, in radians (0 faces +z, as `Player`'s `yaw`). It turns toward the
   *  direction of travel and holds when the avatar stops; in first person at rest it turns to
   *  the camera. */
  heading: number
  /** Where the camera looks relative to the body: yaw in radians, positive toward the body's
   *  left (+x when it faces +z). */
  lookYaw: number
  /** The camera's pitch in radians, positive looking up. */
  lookPitch: number
  /** Which way the body travels, as a turn from `heading` (0 ahead, π straight back, a quarter
   *  turn toward its left). In first person, below a jog, an avatar that backs up or steps aside
   *  keeps facing where it looks and its legs carry it the other way. Unset or 0: ahead. */
  course?: number
  /** A pose the body takes while it is held (`PlayerControl.pin` with a `pose`). It wins over the
   *  body's own authored pose while set. */
  pose?: 'sit' | null
  /** How far up a ladder the body has climbed, in world units: on one the `Player` found
   *  (`useLadderBody`), or held on one by an app (`PlayerControl.pin`). Null when it isn't on a
   *  ladder. */
  climb?: number | null
  /** While the body hauls itself up over an edge (out of the water onto a pool's rim or a dock,
   *  onto a wall it jumped at, over the head of a ladder): how far its feet still are under the
   *  top, in world units. Null otherwise. */
  ledge?: number | null
  /** How far the capsule has settled under the height its float spring aims for, in world units:
   *  the same at 60 frames a second and under, less above. The feet stand this much higher than the capsule alone
   *  says, so whoever needs the height of the feet (a save point, the place sent to other
   *  players) adds it. */
  sag?: number
  /** What the body is doing in water, or null out of it and while it wades. `dive`: in the air,
   *  head first, on its way into water deep enough to take it. `glide`: under the surface after a
   *  dive, on its way back up. `swim`: afloat, in water over half its height. `under`: swimming
   *  down or along under the surface while the `dive` control is held, and on its way back up
   *  after. Hauling out over a wall is told by `ledge`. Unset on a `Player` vendored before
   *  swimming. */
  swim?: PlayerSwim | null
  /** How much of the body is under the still water, feet to crown: 0 dry, 1 covered. */
  immersion?: number
  /** How far a swimming body is under the height it rests at (afloat, or standing where the
   *  water is too shallow to float), in world units: 0 at rest, more after a dive, a drop into
   *  the water or a swim down, less than 0 while it is over it (dropping in). */
  submerged?: number
}

/** What a body is doing in water (`PlayerMotion.swim`). */
export type PlayerSwim = 'dive' | 'glide' | 'swim' | 'under'

/** Where a held avatar is (`PlayerControl.pin`). Whoever holds it may change `feet` and `climb`
 *  from frame to frame. */
export interface PlayerPin {
  /** Where the feet go, in world coordinates. */
  feet: Vec3
  /** The way the body faces, in radians (0 faces +z). */
  yaw: number
  /** Height climbed up a ladder, which drives the body's climbing cycle. Null when not climbing. */
  climb?: number | null
  /** A pose the body takes while held. */
  pose?: 'sit' | null
}

/** How `PlayerControl.teleport` lands the avatar. */
export interface TeleportOptions {
  /** Face this way on arrival, camera and body: yaw in radians (0 faces +z), as `Player`'s
   *  `yaw`. Unset keeps the current heading. */
  yaw?: number
  /** Carry the avatar's velocity through the jump. Default false: it arrives at rest. */
  keepVelocity?: boolean
}

/** Imperative handle on the player's avatar, published by `Player` while one is mounted. Safe to
 *  call from anywhere, including outside the canvas (a network message, a UI button). */
export interface PlayerControl {
  /** Move the avatar's body to `position`, in world coordinates (where `Player`'s `position` puts
   *  it). The camera moves with it, so the view doesn't sweep across the world. */
  teleport(position: Vec3, options?: TeleportOptions): void
  /** Hold the avatar at a spot (a seat, a rung of a ladder) with its own movement switched off:
   *  the body turns kinematic, is carried to `pin.feet` and faces `pin.yaw`, and its motion reads
   *  as standing still (or sitting, or climbing). Call it again to move the spot. Pass null to
   *  let go: where it is, or at `to` (as `teleport` takes it). */
  pin(pin: PlayerPin | null, to?: Vec3): void
  /** Cap the avatar's speed over the ground while something slows it (deep water, mud, snow), in
   *  world units per second. Null lifts the cap. Falling is left alone. */
  limitSpeed(speed: number | null): void
}

export interface WorldContextValue {
  /** Meters per unit. Components scale their geometry by this. */
  unit: number
  gravity: Vec3
  /** Baseline ground level (Y, in world units). Floor-sitting and water components
   *  default their placement to it; an explicit `position` wins. Default 0. */
  ground: number
  /** Resolved color slots components default their materials to. */
  palette: WorldPalette
  /** Resolved font roles (display, body) text components draw from. Every role
   *  is filled (the world's overrides over the bundled default), so a text
   *  component can read `fonts[role]` unconditionally. */
  fonts: WorldFonts
  /** Resolved luminance levels glowing surfaces scale their color by (the world's over the
   *  defaults). A hand-rolled provider may leave it out: read it through `useLuminance()`,
   *  which fills the defaults. */
  luminance?: WorldLuminance
  /** The world's answers to material slots: `useMaterial` draws a look naming one of these slots
   *  with the world's material instead of building its own. Absent when the world answers none. */
  materials?: MaterialSlots
  /** Resolved time-of-day. Day/night-aware components (`Sky`, `LightRig`,
   *  `Clock`) read this; defaults to a pinned midday. */
  time: WorldTime
  /** World default camera view for the player, if the world declares one. */
  avatar?: AvatarView
  /** Resolved input bindings (action → `KeyboardEvent.code`s): the world's
   *  `controls` over the defaults, or derived from an explicit `keyboardMap`.
   *  Components can read it to consume or display the actual bindings. */
  controls: WorldControls
  /** The player's avatar, published by `Player` while one is mounted (`null` otherwise).
   *  A mutable ref, not state: read `player.current` inside `useFrame` for where the
   *  player *is*, which in third person is not where the camera is. Absent under a
   *  hand-rolled provider, where components fall back to the camera. */
  player?: RefObject<Object3D | null>
  /** Teleport handle for the player's avatar, set by `Player` while one is mounted (`null`
   *  otherwise). A ref, so app code can keep it and call `playerControl.current?.teleport(...)`
   *  later, from outside React. Absent under a hand-rolled provider. */
  playerControl?: RefObject<PlayerControl | null>
  /** The avatar's live motion (speed, distance, vertical speed, grounded, heading, look), set by
   *  `Player` while one is mounted (`null` otherwise) and written in place, so net code can keep
   *  the ref and read `playerMotion.current` whenever it sends. Absent under a hand-rolled
   *  provider. */
  playerMotion?: RefObject<PlayerMotion | null>
  /** The curved projection the screen is drawn through, set by a `Player` with a wide
   *  first-person view (`null` while the camera's own flat projection is used). Read
   *  `lens.current` per frame, or use `useLensPosition` for `<Html>` labels. Absent under a
   *  hand-rolled provider. */
  lens?: RefObject<Lens | null>
  /** Every figure currently walking a route. Mutable, not state: add yourself on mount, remove
   *  on unmount, and read it inside `useFrame`. Absent under a hand-rolled provider. */
  walkers?: Set<Walker>
  /** Everything currently offering the player actions; the nearest in range is focused. Mutable,
   *  like `walkers`. Absent under a hand-rolled provider. */
  interactions?: Set<Interactor>
  /** Every body of water a figure can get into (`useWater`): an `Ocean`, a `Lake`, a `Pool`.
   *  Mutable, like `walkers`; ask `waterAt(waters, x, top, z)` for the water at a point. Absent
   *  under a hand-rolled provider, where nothing swims. */
  waters?: Set<WaterBody>
  /** Every ladder a figure can climb (`useLadderBody`): a `Ladder`, a `Ship`'s side, a `Pool`'s
   *  steps. Mutable, like `walkers`. Absent under a hand-rolled provider, where nothing climbs. */
  ladders?: Set<LadderBody>
  /** The world's zones (`<Zone>`): which are in sight from the camera. Read through
   *  `useZoneAwake()`; absent under a hand-rolled provider, where nothing is hidden. */
  zones?: ZoneSystem
  /** Detail tiers by distance for components mounted through React (`useLod`). Absent under a
   *  hand-rolled provider, where everything draws at full detail. */
  lod?: LodTracker
  /** The world's keyboard: window key events the world reads, so none aimed at a text field and
   *  none while `input` is off or the world is paused. Listen for `keydown` / `keyup`. Absent
   *  under a hand-rolled provider. */
  keyboard?: EventTarget
  /** Touch input: the on-screen stick and the buttons components ask for (`useTouchStick`,
   *  `useTouchButton`). Absent under a hand-rolled provider. */
  touch?: TouchInput
  /** The world's one open conversation (`useDialogue`), which the panel and `useConversation`
   *  read. Absent under a hand-rolled provider. */
  dialogue?: DialogueHub
  /** The world's wall clock, in epoch milliseconds: `<World now>`, or `Date.now`. Read it for
   *  anything that moves or tells time by the wall clock (routes, trips, live day/night, clock
   *  hands), so viewers whose own clocks disagree still see the same world. Stable across
   *  renders. A hand-rolled provider may leave it out: fall back to `Date.now`. */
  now?: () => number
}
