// Outside motion for a figure: a source that fills a canonical pose each frame in place of the
// built-in gait (a clip library, motion matching, poses off the network).
import type { PlayerSwim } from '@runek/core'
import { createContext } from 'react'
import type { HumanoidPose } from './humanoid'

/** What a figure knows about its motion each frame, handed to its pose source. Distances and
 *  speeds are in world units; angles in radians. */
export interface PoseContext {
  /** Seconds since the last frame. */
  dt: number
  /** Ground speed: the route's, the `gait` prop's, or the carrying `Player`'s. */
  speed: number
  /** Distance walked, the stride's phase. On a figure with its own body it is where the drawn body
   *  has got to, a frame behind its route, so a stride driven by it keeps the feet planted. */
  distance: number
  /** On the ground (false while a carrying `Player` is in the air). */
  grounded: boolean
  /** Vertical speed, positive rising. */
  vertical: number
  /** Which way the body faces in the world (0 faces +z). */
  heading: number
  /** Where the figure looks relative to its body: yaw, positive toward its left. A `Player`'s
   *  body looks where the camera looks; another figure at the avatar it is watching, else ahead. */
  lookYaw: number
  /** Pitch, positive looking up. */
  lookPitch: number
  /** Hip height above the soles: scale strides and the pose's `hips` offset by it. */
  legLength: number
  /** Standing height. */
  height: number
  /** Which way the body travels, as a turn from `heading`: 0 ahead, π straight back, a quarter
   *  turn toward its left. A carrying `Player` sets it in first person when the avatar backs up or
   *  steps aside at a walk without turning, so a source can pick a backpedal or a sidestep. */
  course: number
  /** How far up a ladder the body has climbed, in world units, while its carrier is on one (a
   *  `Player` that took hold of a ladder, or one an app holds there with `PlayerControl.pin`).
   *  The built-in climbing cycle follows it. Null when not climbing. */
  climb: number | null
  /** While the body hauls itself up over an edge (out of the water onto a rim or a dock, onto a
   *  wall it jumped at, over a ladder's head): how far the top still is over its feet, in world
   *  units. Null otherwise. */
  ledge: number | null
  /** What the figure is doing in water: `swim` afloat, `dive` in the air head first on its way
   *  in, `glide` under the surface after a dive, `under` swimming down or along beneath it. Null
   *  on land and while it wades. The figure lies down and keeps to the surface by itself; a
   *  source's `swim` fills the stroke. */
  swim: PlayerSwim | null
  /** How far a swimming figure is under the height it rests at, in world units: more than 0
   *  after a dive, a drop into the water or a swim down, less while it is over it. */
  submerged: number
  /** Where the figure stands in the world this frame, for a source that places footfalls. */
  position: [number, number, number]
}

/**
 * Motion for a `Person` from outside its built-in gait. Each frame `update` gets the figure's
 * motion and a pose reset to the T-pose; fill it and return true, or return false to leave the
 * figure to its own gait that frame. An authored `pose` (sitting, waving, drinking) and the head
 * turning to look still play over it. In water `swim` is called instead, when the source has one.
 */
export interface PoseSource {
  update(ctx: PoseContext, out: HumanoidPose): boolean
  /** `update` for a figure in water, called in its place while `ctx.swim` is set: fill the
   *  stroke and return true, or return false for the built-in one. A source without it is not
   *  asked while its figure swims or dives. */
  swim?(ctx: PoseContext, out: HumanoidPose): boolean
  /** Called when a figure lets go of a source it made with a `PoseSourceContext` factory. */
  dispose?(): void
}

/** Makes a figure's own `PoseSource`. */
export type PoseSourceFactory = (figure: { seed: number }) => PoseSource

/** A pose source for every `Person` below it without a `poseSource` of its own: each figure calls
 *  the factory once and keeps what it returns until the factory changes. */
export const PoseSourceContext = createContext<PoseSourceFactory | null>(null)
