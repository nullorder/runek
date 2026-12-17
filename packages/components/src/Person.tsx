import { useFrame } from '@react-three/fiber'
import { CapsuleCollider, type RapierRigidBody, RigidBody } from '@react-three/rapier'
import {
  type DialogueEvent,
  type DialogueLine,
  Dynamic,
  type InteractionAction,
  lazyModule,
  PlayerMotionContext,
  type PlayerSwim,
  rng,
  sub,
  useDialogue,
  useLod,
  useMaterial,
  useNodeRenderer,
  useWorld,
  useZoneAwake,
  type Vec3,
  type WorldComponentProps,
  waterAt,
} from '@runek/core'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  CylinderGeometry,
  Euler,
  type Group,
  Mesh,
  type Object3D,
  Quaternion,
  Group as ThreeGroup,
  TorusGeometry,
  Vector3,
} from 'three'
import { InteractionPrompt } from './Interactable'
import { Emote, SpeechBubble } from './person/Bubble'
import type { BuiltFigure, Lod } from './person/build'
import {
  applyPose,
  createHumanoidPose,
  HUMANOID_BONES,
  type HumanoidPose,
  resetHumanoidPose,
} from './person/humanoid'
import { type PoseContext, type PoseSource, PoseSourceContext } from './person/pose'
import {
  type GaitState,
  PhysicsRouteDriver,
  RouteDriver,
  type WalkRoute,
} from './person/RouteDriver'
import { attach, createRig, type Rig, skinnedMeshes } from './person/rig'
import { buildRoute, type RouteLoop, wanderPoints } from './person/route'
import { figureKey, requestFigure } from './person/scheduler'
import { ARM_SPREAD, BONES, type BoneName, type Shape, shapeFigure } from './person/shape'
import { type PersonSkinName, resolveFigure } from './person/spec'
import {
  divePitch,
  LADDER_RUNG,
  ladderPose,
  STAND_AT,
  STROKE_TRIM,
  STROKES,
  type Stroke,
  SWIM_AT,
  SWIM_CLEARANCE,
  SWIM_PIVOT,
  type SwimStyle,
  strokeFor,
  strokePose,
  styleHabit,
  swimHabit,
} from './person/swim'
import type {
  PersonAccessory,
  PersonAge,
  PersonAnatomy,
  PersonBodySpec,
  PersonBuild,
  PersonDetail,
  PersonEmote,
  PersonFaceSpec,
  PersonFacialHair,
  PersonGarment,
  PersonGender,
  PersonHair,
  PersonHairSpec,
  PersonHat,
  PersonKind,
  PersonOutfit,
  PersonPose,
  PersonSkin,
  PersonStyle,
} from './person/types'
import { Sign } from './Sign'
import { WaterTrail } from './water/trail'
import type { WakeBody } from './water/wake'

// The WebGPU (TSL) twins of the skin's GLSL patch and of a drawn figure's two-tone material,
// loaded only under a node renderer.
const skinNodes = lazyModule(() => import('./nodes/skin'))
const toonNodes = lazyModule(() => import('./nodes/toon'))

export {
  applyPose,
  createHumanoidPose,
  HUMANOID_BONES,
  HUMANOID_PARENT,
  type Humanoid,
  type HumanoidBone,
  type HumanoidBoneName,
  type HumanoidPose,
  humanoidFromTPose,
  resetHumanoidPose,
} from './person/humanoid'
export {
  type PoseContext,
  type PoseSource,
  PoseSourceContext,
  type PoseSourceFactory,
} from './person/pose'
export { type Routed, routed, type WalkRoute } from './person/RouteDriver'
export {
  type PersonTrait,
  type PersonTraitSource,
  type ResolvedGarment,
  type ResolvedPerson,
  resolvePerson,
} from './person/resolve'
export { tripAt } from './person/route'
export { PERSON_COLORS, PERSON_SKINS, type PersonSkinName } from './person/spec'
export {
  LADDER_RUNG,
  ladderPose,
  type Stroke,
  type SwimHabit,
  type SwimStyle,
  strokePose,
  swimHabit,
} from './person/swim'

export type {
  PersonAccessory,
  PersonAge,
  PersonAnatomy,
  PersonBodySpec,
  PersonBuild,
  PersonDetail,
  PersonEmote,
  PersonFaceSpec,
  PersonFacialHair,
  PersonGarment,
  PersonGarmentType,
  PersonGender,
  PersonHair,
  PersonHairSpec,
  PersonHat,
  PersonKind,
  PersonNose,
  PersonOutfit,
  PersonPose,
  PersonSkin,
  PersonStyle,
} from './person/types'

export interface PersonProps extends WorldComponentProps {
  /** Proportion and face template: `stylized` (default) is an animated-film look with a big
   *  head and eyes, small features, and slender limbs; `realistic` keeps canonical human
   *  proportions; `anime` pushes the eyes and legs further; `punk` is drawn the way an animator
   *  would, with long legs, tall flat eyes under a lash line, hair in chunky locks, and flat
   *  two-tone color inside an ink line (no ink line under `WebGPURenderer`). */
  style?: PersonStyle
  /** How much of the body is built: `bones` is the bare frame, `muscle` the frame with its
   *  muscles on, `surface` (default) the finished body. For looking at how a build is put
   *  together, with `clothes={[]}`. */
  anatomy?: PersonAnatomy
  /** Role preset: fills `outfit`, `hat`, and `accessories` unless you set them. */
  kind?: PersonKind
  /** Silhouette cues only; every trait it influences stays overridable. Seeded when unset. */
  gender?: PersonGender
  /** Head-to-body ratio, stature, and (for `elder`) a stooped spine. */
  age?: PersonAge
  /** The body: `build`, skin `tone`, and `height`. The flat props below are shorthands for
   *  the same fields; when both are set, this object wins. */
  body?: PersonBodySpec
  /** The face, part by part: eye color and size, brow color and weight, nose shape, lip
   *  color and fullness, blush. */
  face?: PersonFaceSpec
  /** Clothing layers, inner to outer, each with its own type, color, and options. The order
   *  decides the fit: a shirt listed before the jeans is tucked in, and each layer drapes over
   *  the ones listed before it. Replaces `outfit`; `[]` is the bare base body (a smooth
   *  mannequin). */
  clothes?: PersonGarment[]
  /** Standing height, in units. Every other measurement derives from it. */
  height?: number
  /** Limb thickness and torso depth. Seeded when unset. */
  build?: PersonBuild
  /** Skin color; seeded from a curated set of tones when unset. */
  skinTone?: string
  /** Cosmetic loadout: a preset name from `PERSON_SKINS` (e.g. `"winter"`) or a custom
   *  `PersonSkin` bundle. Individual props win over it. Plain JSON either way, so an editor
   *  or an in-world UI can swap a figure's whole look by writing this one prop. */
  skin?: PersonSkinName | PersonSkin
  /** A style name, or `{ style, color }`. */
  hair?: PersonHair | PersonHairSpec
  hairColor?: string
  facialHair?: PersonFacialHair
  /** One-word outfit; expands to a `clothes` stack (e.g. `tunic`: trousers, tunic, shoes). */
  outfit?: PersonOutfit
  /** Outermost top's color; defaults to a seeded shade of a palette slot. A garment's own
   *  `color` wins over it. */
  topColor?: string
  /** Bottoms' color; defaults to a seeded shade of the palette's `woodDark`, `stone`, or `metal`. */
  bottomColor?: string
  /** Footwear color; defaults to the palette's `metal`. */
  shoeColor?: string
  /** The lit seams and stripes of street clothes (`runner`, `shell`, `rig`, `street`, a hoodie's
   *  cords) and a visor's slit. Defaults to a lamp color picked by the seed. They shine on a
   *  `punk` figure and are plain color on the others. */
  trimColor?: string
  hat?: PersonHat
  /** Worn extras. A `belt`, `scarf` or `cape` becomes a clothing layer on the outside of an
   *  `outfit`, except a belt under a top that hangs over the waist (a hoodie, a jacket), which
   *  goes on the bottoms beneath it. */
  accessories?: PersonAccessory[]
  /** What the figure is doing when it isn't walking. `sit` and `type` need a seat under them
   *  (`type` is seated at a desk, fingers tapping); `work` leans over a counter; `play` works
   *  controls at waist height; `drink` holds a mug and sips from it now and then; `lie` lies on its
   *  back centered on `position`, head toward local -Z, so it takes a `Bed`'s position and
   *  rotation at mattress height. */
  pose?: PersonPose
  /** Walk these waypoints, relative to `position` and turning with `rotation`, in units.
   *  Height follows the ground; a waypoint's y lifts the figure above it. */
  patrol?: Vec3[]
  /** Wander a seeded loop of five points within this radius of `position`, in units. `patrol`
   *  wins when both are set. */
  wander?: number
  /** Walking speed, in units per second. Defaults by age: child 1.0, adult 1.3, elder 0.8. */
  speed?: number
  /** Seconds held at each waypoint. Walking always stands; the authored `pose` plays here. */
  pause?: number
  /** `loop` walks from the last waypoint back to the first; `pingpong` retraces the route. */
  loop?: RouteLoop
  /** A one-way trip through these waypoints, relative to `position` like `patrol`, setting off
   *  at `departAt`. Before then the figure waits at the first point facing its `rotation`; after
   *  the last it stays there, facing the way it came, in its `pose`. Wins over `patrol` and
   *  `wander`. Give a new trip a new `position` (the old one's end) and `departAt`. */
  route?: Vec3[]
  /** When the `route` trip sets off, in epoch milliseconds on the world's clock
   *  (`useWorld().now()`, which is `Date.now()` unless the world is given a clock). Plain data, so
   *  every viewer sees the figure at the same point of its trip. Unset, the trip is long over. */
  departAt?: number
  /** Called once per trip (`route` + `departAt`) when the figure has arrived, on the first
   *  frame it has, so a trip that ended while the world was paused or unmounted still reports. */
  onArrive?: () => void
  /** Walk-cycle speed, in units per second, for a figure something else moves (a cart, a
   *  script). Unset, a route drives it, and a `Player`'s body walks at the avatar's speed. */
  gait?: number
  /** Motion from outside the built-in gait (a clip library, motion matching, poses off the
   *  network): each frame it fills a canonical humanoid pose from the figure's speed, distance
   *  walked and heading, in place of the walk cycle and idle. The authored `pose` and the head
   *  turning to look still play over it. In water its `swim` is asked for the stroke instead, when
   *  it has one. A `PoseSourceContext` gives every figure below it one; this wins. */
  poseSource?: PoseSource
  /** Swim in open water (an `Ocean`, a `Lake`, a `Pool`): where the water is over half its
   *  height a standing figure treads water at the surface, and a walking one swims that stretch
   *  of its route. False keeps it on its feet under the water (a diver on the seabed, a figure in
   *  a hull below the waterline). A `Player`'s body swims when the `Player` does. */
  swim?: boolean
  /** What it swims. `auto`, its seeded habit: most swim breaststroke and a crawl when hurried
   *  and tread water when still; some dog paddle or swim backstroke, some swim butterfly flat
   *  out, some lie back and float. A stroke swims that one whenever it moves; `float` lies on its
   *  back, still or swimming backstroke. */
  stroke?: SwimStyle
  /** Breathing, weight shift, and blinking. */
  idle?: boolean
  /** Turn the head (and eyes) toward the player's avatar (or the camera, when no `Player` is
   *  mounted) when it comes within `lookRadius`. */
  lookAt?: boolean
  /** How close the avatar must be for `lookAt` to engage, in units. */
  lookRadius?: number
  /** Floating name above the head. */
  label?: string
  /** A short line in a speech bubble over the head (what the figure is saying or doing right
   *  now). Long lines wrap and are cut after a few. */
  bubble?: string
  /** A small animated sign over the head: `sleep` (rising z's), `alert` (a bouncing !), `think`
   *  (pulsing dots), `happy` (a heart), `coffee` (a steaming cup). */
  emote?: PersonEmote
  /** What the player can do with this figure (`Talk`, `Info`). When the avatar comes within
   *  `actionRadius` a prompt shows them over the head, with the key each world `controls`
   *  action is bound to; pressing one calls `onAction` with its `id`. Only the nearest figure
   *  (or other `Interactable`) in range shows a prompt and takes the key. */
  actions?: InteractionAction[]
  /** How close the avatar must come for `actions` and Talk, in units. */
  actionRadius?: number
  onAction?: (id: string) => void
  /** What the figure says when talked to: lines in order, each the words alone or
   *  `{ say, id, choices }` (answers to pick from; an answer's `goto` jumps to a line's `id`, or
   *  `"end"`). Near it, a Talk action joins the prompt, on the world's `interact` key (E); the
   *  conversation shows in the world's panel, and the figure stops and faces the avatar until it
   *  ends. Walking away closes it; talking again picks up where it was, or starts over once
   *  finished. */
  dialogue?: DialogueLine[]
  /** An answer was picked in the conversation: its `id`. */
  onSelect?: (choiceId: string) => void
  /** Everything that happens in the conversation: `open`, each `line`, each `choice`, `close`. */
  onDialogue?: (event: DialogueEvent) => void
  /** Capsule collider, so the figure is something you bump into. */
  collider?: boolean
  /** Render as a bare visual with no `RigidBody`: for a parent that owns the physics
   *  (e.g. as `Player`'s third-person avatar). When false, `collider` is ignored. */
  physics?: boolean
  /** `auto` builds the full-detail mesh only within ~10 units of the camera; `high` always;
   *  `low` never. */
  detail?: PersonDetail
}

const WALK_SPEED: Record<PersonAge, number> = { child: 1, adult: 1.3, elder: 0.8 }
/** Walking speed (m/s) at which the walk cycle reaches full swing. */
const CRUISE = 1.3
/** Full detail builds within about 10 units of the viewer and drops past 11.1 (the shared
 *  tier hysteresis brings it back at 90% of the distance). */
const PERSON_LOD = { simple: 11.1 }
/** Past these distances a figure is posed every third frame, then every sixth. */
const POSE_THIRD = 22
const POSE_SIXTH = 45
/** How far away a drawn figure's ink line is still drawn: past it the line is under a pixel. */
const INK_RANGE = 32
/** Seconds between sips for `drink`, and how long a sip takes. */
const SIP_EVERY = 7
const SIP = 1.8
const MAX_YAW = 1.2
const MAX_PITCH = 0.4
const EYE_REACH = 0.35

const NO_ACTIONS: InteractionAction[] = []

/** Turn every bone of `pose` toward `other`'s by `weight`. */
function mixPose(pose: HumanoidPose, other: HumanoidPose, weight: number) {
  for (const name of HUMANOID_BONES) pose.rotations[name].slerp(other.rotations[name], weight)
  pose.hips.lerp(other.hips, weight)
}

const isInside = (o: Object3D, ancestor: Object3D) => {
  for (let p = o.parent; p; p = p.parent) if (p === ancestor) return true
  return false
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

/** Keep a build of `lod` while `want` holds; `null` until it's ready. */
function useBuild(
  spec: Parameters<typeof requestFigure>[0],
  key: string,
  lod: Lod,
  want: boolean,
  distance: { current: number },
) {
  const [built, setBuilt] = useState<BuiltFigure | null>(null)
  useEffect(() => {
    if (!want) {
      setBuilt(null)
      return
    }
    let live = true
    const cancel = requestFigure(
      spec,
      key,
      lod,
      () => distance.current,
      (b) => {
        if (live) setBuilt(b)
      },
    )
    return () => {
      live = false
      cancel()
    }
    // `spec` is identified by `key`.
  }, [key, lod, want, distance])
  return built && want ? built : null
}

/** What an authored pose does to the body: how far it leans, where the arms and legs go, how far
 *  it sits down. */
function poseParams(pose: PersonPose, marks: Shape['marks'], stoop: number) {
  const sit = pose === 'sit' || pose === 'type'
  const lean: Partial<Record<PersonPose, number>> = {
    work: 0.42,
    lean: -0.14,
    type: 0.14,
    play: 0.1,
    sit: 0.06,
  }
  const armX: Partial<Record<PersonPose, number>> = {
    work: -0.7,
    type: -0.5,
    play: -0.45,
    sit: -0.25,
    drink: -0.12,
  }
  const elbow: Partial<Record<PersonPose, number>> = {
    work: -0.6,
    type: -1.15,
    play: -1.25,
    sit: -0.5,
    drink: -0.35,
    lie: -0.08,
  }
  return {
    sit,
    lie: pose === 'lie',
    drop: sit ? -(marks.hipY - marks.thigh * 0.92) : 0,
    spineX: stoop * (pose === 'lie' ? 0 : 1) + (lean[pose] ?? 0),
    armX: armX[pose] ?? 0,
    armZ: pose === 'lean' ? 0.1 : pose === 'lie' ? 0.16 : 0.02,
    elbow: elbow[pose] ?? -0.18,
    thighX: sit ? -Math.PI / 2 : 0,
    shinX: sit ? Math.PI / 2.1 : 0,
    wave: pose === 'wave',
    drink: pose === 'drink',
    /** Finger tapping (keys, buttons): how fast. */
    tap: pose === 'type' ? 17 : pose === 'play' ? 9 : 0,
  }
}
type PoseParams = ReturnType<typeof poseParams>

/** The bones `wave` and `drink` take over from a pose source; every other pose takes them all. */
const ONE_ARM: readonly BoneName[] = ['upperArm.R', 'foreArm.R', 'hand.R']

/** One frame of the built-in motion: the walk-cycle and authored-pose blends (`s`, `q`) and what
 *  they drive. */
interface FrameMotion {
  t: number
  /** Stride phase, radians: one full cycle per two steps. */
  phase: number
  s: number
  q: number
  swing: number
  bob: number
  breath: number
  sway: number
  sip: number
  waving: boolean
}

/** The built-in body (idle, walk cycle, authored pose) written onto every bone but the head's
 *  turn, so it also clears whatever a pose source left. */
function posture(rig: Rig, p: PoseParams, m: FrameMotion, H: number, stoop: number) {
  const b = rig.bones
  const { t, s, q, swing, breath, sway, sip } = m
  const tap = (side: number) => (p.tap ? Math.sin(t * p.tap + side) * 0.035 * q : 0)
  b.root.position.y = p.drop * q + breath * 0.003 * H + m.bob
  const hips = rig.humanoid.hips
  if (hips) b.pelvis.position.copy(hips.rest)
  b.pelvis.rotation.set(0, 0, sway * 0.022)
  const lean = stoop + (p.spineX - stoop) * q + s * 0.05
  b.spine.rotation.set(lean * 0.45, 0, 0)
  b.chest.rotation.set(lean * 0.55 + breath * 0.012, swing * 0.18, -sway * 0.012)
  b.neck.rotation.set(0, 0, 0)
  b.head.rotation.set(0, 0, 0)
  // Opposite arm to leg: an arm swings back as its leg reaches forward.
  b['upperArm.L'].rotation.set(p.armX * q - sway * 0.06 + swing * 0.7, 0, p.armZ - ARM_SPREAD)
  b['foreArm.L'].rotation.set(p.elbow * q - 0.18 * (1 - q) - s * 0.25 + tap(0), 0, 0)
  if (p.drink && q > 0.05) {
    // Mug at the chest, lifted to the lips for a sip.
    b['upperArm.R'].rotation.set((-0.35 - 0.3 * sip) * q, 0, ARM_SPREAD + (0.4 + 0.12 * sip) * q)
    b['foreArm.R'].rotation.set((-1.75 - 0.6 * sip) * q - 0.18 * (1 - q), 0, 0)
  } else if (m.waving) {
    // Upper arm out just above level, forearm raised and rocking at the elbow.
    b['upperArm.R'].rotation.set(-0.25, 0, ARM_SPREAD - 1.75)
    b['foreArm.R'].rotation.set(0, 0, -1.15 - Math.sin(t * 6) * 0.35)
  } else {
    b['upperArm.R'].rotation.set(p.armX * q + sway * 0.06 - swing * 0.7, 0, ARM_SPREAD - p.armZ)
    b['foreArm.R'].rotation.set(p.elbow * q - 0.18 * (1 - q) - s * 0.25 + tap(2.1), 0, 0)
  }
  b['hand.L'].rotation.set(0, 0, 0)
  b['hand.R'].rotation.set(0, 0, 0)
  // Legs: the thigh swings (negative X is forward), and the knee flexes while that leg travels
  // forward, which is what lifts the foot clear of the ground.
  const knee = (side: number) => s * (0.12 + 0.6 * Math.max(0, Math.cos(m.phase + side)))
  b['thigh.L'].rotation.set(p.thighX * q - swing, 0, 0)
  b['thigh.R'].rotation.set(p.thighX * q + swing, 0, 0)
  b['shin.L'].rotation.set(p.shinX * q + knee(0), 0, 0)
  b['shin.R'].rotation.set(p.shinX * q + knee(Math.PI), 0, 0)
  b['foot.L'].rotation.set(-knee(0) * 0.3, 0, 0)
  b['foot.R'].rotation.set(-knee(Math.PI) * 0.3, 0, 0)
}

/**
 * A procedural person: a sculpted, clothed, skinned figure generated from a seed.
 *
 * The body is one continuous surface grown from a few dozen smooth primitives on an 18-bone
 * skeleton (no seams at the joints), with a sculpted face, real eyelids, and eyeballs that
 * follow you. Clothes, hair, and hats are layers over it, each fitted to the body by offsetting
 * its surface, so any garment fits any build, age, or style. No layer passes through another:
 * each garment sits a few millimetres over the ones under it wherever it covers them, and shows
 * them past its hems, necklines and openings. Skin weights come from the same primitives, so the
 * whole figure bends as one.
 *
 * Every trait resolves the same way: a part object (`body`, `face`, `hair`, `clothes`) wins, then
 * the flat shorthand prop, then the `skin` bundle, then the `kind` preset, then a seeded roll.
 * So `<Person seed={3} />` is a complete villager and each prop narrows it.
 *
 * `position` is the spawn point. Give it a `patrol` (waypoints) or a `wander` radius and it
 * walks: where it is on the route is a function of the clock and the seed, so every viewer sees
 * it in the same place, and it steps around the player and other walkers in its way. A `route`
 * with a `departAt` time is a one-way trip instead (to a desk, to bed), with `onArrive` when it
 * ends. It stands
 * on one capsule collider, kinematic while it walks. Pass `physics={false}` for a bare visual,
 * which is how it becomes `Player`'s third-person body (walking in step with the avatar):
 * `<Player><Person physics={false} height={1.3} position={[0, -0.65, 0]} /></Player>`.
 *
 * Meshes build in the background a few milliseconds per frame, coarse first; the full-detail
 * mesh only builds near the camera. Identical figures share one build.
 *
 * The skeleton also answers to the VRM 1.0 humanoid bone names, and `applyPose` writes a pose
 * given relative to a T-pose, so one pose reads the same on every figure. A `poseSource` (or a
 * `PoseSourceContext` above) fills one each frame in place of the walk cycle, from the figure's
 * speed, distance walked and heading; the authored `pose` and the head turning to look play over
 * it.
 *
 * `resolvePerson(props)` reports what every trait resolves to and where it came from (prop,
 * skin, kind, seed, or default), so an editor can show what the seed chose; `PERSON_COLORS`
 * holds the curated skin, hair, and eye colors the seed rolls from.
 */
export function Person({
  position,
  rotation = [0, 0, 0],
  seed = 1,
  style = 'stylized',
  anatomy,
  kind = 'villager',
  gender,
  age = 'adult',
  body,
  face,
  clothes,
  height,
  build,
  skinTone,
  skin,
  hair,
  hairColor,
  facialHair,
  outfit,
  topColor,
  bottomColor,
  shoeColor,
  trimColor,
  hat,
  accessories,
  pose: authored = 'stand',
  patrol,
  wander,
  speed,
  pause = 1.5,
  loop = 'loop',
  route: trip,
  departAt = 0,
  onArrive,
  gait,
  poseSource,
  swim = true,
  stroke = 'auto',
  idle = true,
  lookAt = true,
  lookRadius = 5,
  label,
  bubble,
  emote,
  actions,
  actionRadius = 2,
  onAction,
  dialogue,
  onSelect,
  onDialogue,
  collider = true,
  physics = true,
  detail = 'auto',
}: PersonProps) {
  const { unit, palette, ground, player, waters, walkers } = useWorld()
  const avatarMotion = useContext(PlayerMotionContext)
  // Whoever carries the body can seat it (`PlayerMotion.pose`), over the authored pose.
  const [carried, setCarried] = useState<'sit' | null>(null)
  const pose: PersonPose = carried ?? authored
  // A placed figure stands on the world's ground baseline; a bare visual is positioned by
  // whatever parent owns it (a `Player` capsule, a vehicle), so it starts at its own origin.
  const at: Vec3 = position ?? (physics ? [0, ground, 0] : [0, 0, 0])

  const traits = JSON.stringify([
    seed,
    style,
    anatomy,
    kind,
    gender,
    age,
    body,
    face,
    clothes,
    height,
    build,
    skinTone,
    skin,
    hair,
    hairColor,
    facialHair,
    outfit,
    topColor,
    bottomColor,
    shoeColor,
    trimColor,
    hat,
    accessories,
  ])
  const { spec, motion } = useMemo(
    () =>
      resolveFigure(
        {
          seed,
          style,
          anatomy,
          kind,
          gender,
          age,
          body,
          face,
          clothes,
          height,
          build,
          skinTone,
          skin,
          hair,
          hairColor,
          facialHair,
          outfit,
          topColor,
          bottomColor,
          shoeColor,
          trimColor,
          hat,
          accessories,
        },
        palette,
        unit,
      ),
    [traits, palette, unit],
  )
  const key = useMemo(() => figureKey(spec), [spec])
  // Joints and landmarks only: cheap, and the same for every level of detail.
  const shape = useMemo(() => shapeFigure(spec), [key])
  // A new look (a shirt color, a hat) keeps the skeleton, and with it the stride, the gesture and
  // where the figure looks; only new proportions rebuild it.
  const jointsKey = JSON.stringify(shape.joints)
  const rig = useMemo(() => createRig(shape.joints), [jointsKey])
  const marks = shape.marks

  // The route is node-local geometry like any other: waypoints scale by `unit` and turn with the
  // node. Wander points come from their own seed stream so they don't reshuffle the figure. A
  // trip's clock starts at `departAt`; a cycle's at a seeded point, so walkers don't march in step.
  const patrolKey = patrol && JSON.stringify(patrol)
  const tripKey = trip && JSON.stringify(trip)
  const route = useMemo<WalkRoute | null>(() => {
    const points = trip ?? patrol ?? (wander ? wanderPoints(wander, sub(seed, 1)) : undefined)
    if (!points || (!trip && points.length < 2)) return null
    const built = buildRoute(
      points.map(([x, y, z]) => [x * unit, y * unit, z * unit]),
      { speed: (speed ?? WALK_SPEED[age]) * unit, pause, loop: trip ? 'once' : loop },
    )
    if (trip) return { ...built, phase: -departAt / 1000 }
    if (!built.period) return null
    return { ...built, phase: rng(sub(seed, 2))() * built.period }
  }, [tripKey, departAt, patrolKey, wander, seed, speed, age, pause, loop, unit])
  const arrive = useRef(onArrive)
  arrive.current = onArrive
  const handleArrive = useMemo(() => () => arrive.current?.(), [])

  // ---- level of detail -------------------------------------------------------------------------
  const distance = useRef(Number.POSITIVE_INFINITY)
  const root = useRef<Group>(null)
  const tier = useLod(root, detail === 'auto' ? PERSON_LOD : undefined, 'simple')
  const wantNear = detail === 'high' || (detail === 'auto' && tier === 'full')
  // Out of sight in a zone: not posed at all.
  const awake = useZoneAwake()
  // The coarse build always comes first (it's quick), so a figure is never missing for long.
  const far = useBuild(spec, key, 'far', true, distance)
  const near = useBuild(spec, key, 'near', wantNear, distance)
  const active = near ?? far

  // Under WebGPU the skin's GLSL patch doesn't compile: its node twin stands in, and a drawn
  // figure takes three's toon node material.
  const nodeRenderer = useNodeRenderer()
  const nodes = nodeRenderer ? skinNodes() : null
  const skinMaterial = nodes?.skinMaterial()
  const toon = nodeRenderer && spec.st.drawn ? toonNodes()?.toonMaterial : undefined
  const meshes = useMemo(
    () => (active ? skinnedMeshes(active, rig, skinMaterial, toon) : null),
    [active, rig, skinMaterial, toon],
  )
  useEffect(() => {
    if (!meshes) return
    for (const m of meshes.meshes) rig.group.add(m)
    return meshes.dispose
  }, [meshes, rig])

  // Keyed on what `attach` reads, so a change of clothes keeps the eyes and lids.
  const { eye, skin: skinColor, metal, wood } = spec.colors
  const attachKey = JSON.stringify([shape.eyes, shape.lidRadius, shape.props])
  const parts = useMemo(
    () => attach(rig, shape, shape.joints, eye, skinColor, metal, wood, skinMaterial, toon),
    [rig, attachKey, eye, skinColor, metal, wood, skinMaterial, toon],
  )
  useEffect(() => parts.dispose, [parts])
  const detailed = active?.lod === 'near'
  const shown = active !== null
  useEffect(() => {
    for (const l of parts.lids) l.visible = detailed
    for (const e of parts.eyes) e.visible = shown
    for (const o of parts.props) o.visible = shown
  }, [parts, detailed, shown])
  const inked = useRef(true)

  const {
    focused,
    talking,
    talkingRef,
    actions: offered,
  } = useDialogue(root, {
    dialogue,
    speaker: label ?? null,
    actions: actions ?? NO_ACTIONS,
    radius: actionRadius,
    onAction,
    onSelect,
    onDialogue,
  })
  const nameTag = useRef<Group>(null)
  const nodeFrame = useRef<Group>(null)
  const walker = useRef<Group>(null)
  const facing = useRef<Group>(null)
  const bodyRef = useRef<RapierRigidBody>(null)
  // A standing figure in a conversation turns to the avatar, and back when it ends. A walking one
  // is turned by its route driver; a seated or lying one stays as it is.
  const toward = useMemo(() => new Vector3(), [])
  useFrame((_, delta) => {
    const f = facing.current
    if (!f || route || !f.parent) return
    const turn = talkingRef.current && !p.sit && !p.lie
    const avatar = player?.current
    let target = 0
    if (turn && avatar) {
      avatar.getWorldPosition(toward)
      f.parent.worldToLocal(toward)
      target = Math.atan2(toward.x, toward.z)
    } else if (Math.abs(f.rotation.y) < 1e-3) {
      f.rotation.y = 0
      return
    }
    const d = Math.atan2(Math.sin(target - f.rotation.y), Math.cos(target - f.rotation.y))
    f.rotation.y += d * (1 - Math.exp(-6 * Math.min(delta, 0.1)))
  })
  const scratch = useMemo(() => new Vector3(), [])
  const walk = useRef<GaitState>({ speed: 0, distance: 0 })
  // Eased blend weights: `stride` is how far into the walk cycle the limbs are (0 standing, 1
  // full swing); `posed` how far into the authored pose (walking always stands).
  const blend = useRef({ stride: 0, posed: 1 })

  const H = spec.height
  const p = useMemo(() => poseParams(pose, marks, motion.stoop), [pose, marks, motion.stoop])

  // A mug for `drink`, held in the right hand and kept upright whatever the wrist does.
  const mugMaterial = useMaterial({
    kind: 'physical',
    color: '#efe9df',
    roughness: 0.35,
    clearcoat: 0.4,
  })
  const mug = useMemo(() => {
    const k = H / 1.7
    const body = new CylinderGeometry(0.036 * k, 0.032 * k, 0.09 * k, 14)
    const handle = new TorusGeometry(0.022 * k, 0.006 * k, 6, 12, Math.PI)
    const g = new ThreeGroup()
    const cup = new Mesh(body, mugMaterial)
    const ear = new Mesh(handle, mugMaterial)
    ear.rotation.z = -Math.PI / 2
    ear.position.set(0, 0, -0.036 * k)
    ear.rotation.y = Math.PI / 2
    cup.castShadow = true
    g.add(cup, ear)
    g.position.set(0.012 * k, -0.075 * k, 0.03 * k)
    const dispose = () => {
      body.dispose()
      handle.dispose()
    }
    return { group: g, dispose }
  }, [H, mugMaterial])
  useEffect(() => {
    if (!p.drink) return
    const hand = rig.bones['hand.R']
    hand.add(mug.group)
    return () => {
      hand.remove(mug.group)
    }
  }, [p.drink, rig, mug])
  useEffect(() => mug.dispose, [mug])
  const quat = useMemo(() => ({ a: new Quaternion(), b: new Quaternion() }), [])

  // ---- outside motion ---------------------------------------------------------------------------
  const factory = useContext(PoseSourceContext)
  const made = useRef<PoseSource | null>(null)
  useEffect(() => {
    if (poseSource || !factory) return
    const own = factory({ seed })
    made.current = own
    return () => {
      if (made.current === own) made.current = null
      own.dispose?.()
    }
  }, [poseSource, factory, seed])
  const poseOut = useMemo(() => createHumanoidPose(), [])
  const ctx = useMemo<PoseContext>(
    () => ({
      dt: 0,
      speed: 0,
      distance: 0,
      grounded: true,
      vertical: 0,
      heading: 0,
      lookYaw: 0,
      lookPitch: 0,
      legLength: 0,
      height: 0,
      course: 0,
      climb: null,
      ledge: null,
      swim: null,
      submerged: 0,
      position: [0, 0, 0],
    }),
    [],
  )
  // The bones an authored pose takes over from a source while the figure stands, and the source's
  // pose kept aside while the built-in one is worked out over it.
  const layer = useMemo(() => {
    if (pose === 'stand') return null
    const names: readonly BoneName[] = pose === 'wave' || pose === 'drink' ? ONE_ARM : BONES
    return new Set<Object3D>(names.map((n) => rig.bones[n]))
  }, [pose, rig])
  const held = useMemo(() => {
    const bones = Object.values(rig.humanoid).map((e) => e.bone)
    return { bones, quats: bones.map(() => new Quaternion()), hips: new Vector3() }
  }, [rig])
  const lastDistance = useRef<number | null>(null)
  // In water: the stroke being swum and the eased weight of each, the stroke clock (set off by
  // the seed, so swimmers don't stroke in time), how far into the water the body has settled
  // (`weight`) and onto the surface (`afloat`), and how it lies.
  const habit = useMemo(() => styleHabit(stroke, swimHabit(seed)), [stroke, seed])
  // A figure on its own body swimming: how far its collider rides up to where it is drawn, and
  // the obstacle it is to walkers while it swims.
  const lifted = useRef(0)
  const obstacle = useMemo(() => ({ x: 0, z: 0, radius: 0, added: false }), [])
  useEffect(
    () => () => {
      walkers?.delete(obstacle)
      obstacle.added = false
    },
    [walkers, obstacle],
  )
  const ladderPoseOut = useMemo(() => createHumanoidPose(), [])
  const climber = useRef(0)
  const swimmer = useMemo(
    () => ({
      stroke: 'tread' as Stroke,
      roll: 0,
      weights: Object.fromEntries(STROKES.map((stroke) => [stroke, 0])) as Record<Stroke, number>,
      clock: motion.phase,
      weight: 0,
      afloat: 0,
      pitch: 0,
      rise: 0,
      swimming: false,
      pose: createHumanoidPose(),
      other: createHumanoidPose(),
      sample: { level: 0, swell: 0 },
    }),
    [motion.phase],
  )
  // The rings and splashes it leaves on water, mounted the first time it is in any. The local
  // avatar's are its `Player`'s.
  const wake = useMemo<{ current: WakeBody }>(
    () => ({ current: { wet: false, x: 0, y: 0, z: 0, fall: 0 } }),
    [],
  )
  const [wakes, setWakes] = useState(false)
  const floaters = useRef<Group>(null)
  const headRest = shape.joints[BONES.indexOf('head')]
  const look = useRef({ yaw: 0, pitch: 0 })
  const tmp = useMemo(
    () => ({ q: new Quaternion(), euler: new Euler(0, 0, 0, 'YXZ'), dir: new Vector3() }),
    [],
  )
  const frameMotion = useMemo<FrameMotion>(
    () => ({
      t: 0,
      phase: 0,
      s: 0,
      q: 0,
      swing: 0,
      bob: 0,
      breath: 0,
      sway: 0,
      sip: 0,
      waving: false,
    }),
    [],
  )

  // Bones don't compose their matrices on every render of their own accord (a street of standing
  // figures is thousands of bones, recomposed in every pass, moved or not): the frame below
  // rebuilds them on the frames it poses them.
  useEffect(() => {
    for (const bone of rig.skeleton.bones) {
      bone.matrixAutoUpdate = false
      bone.updateMatrix()
    }
  }, [rig])
  // Frames a far figure has gone unposed and the time they covered, and which frame of every six
  // is this figure's, so a crowd doesn't all pose on the same frame.
  const unposed = useRef({ frame: Math.floor(rng(sub(seed, 3))() * 6), owed: 0 })

  useFrame((state, frameDt) => {
    if (!awake.current) return
    const t = state.clock.elapsedTime
    const b = rig.bones
    const rest = unposed.current
    rest.owed += frameDt

    if (root.current) {
      distance.current =
        root.current.getWorldPosition(scratch).distanceTo(state.camera.position) / unit
      const ink = distance.current < INK_RANGE
      if (meshes && (ink !== inked.current || meshes.lines[0]?.visible !== ink)) {
        inked.current = ink
        for (const line of meshes.lines) line.visible = ink
      }
    }
    // A figure is posed every frame where a face can be read, every third frame further off and
    // every sixth beyond that, with the time it skipped made up on the frame it is posed.
    const every = distance.current > POSE_SIXTH ? 6 : distance.current > POSE_THIRD ? 3 : 1
    rest.frame = (rest.frame + 1) % 6
    if (rest.frame % every !== 0) return
    const dt = Math.min(rest.owed, 0.25)
    rest.owed = 0
    const k = 1 - Math.exp(-7 * dt)

    // Walking speed comes from the route, else an explicit `gait`, else the carrying `Player`
    // (which also says how far it has gone). Otherwise distance is integrated so the stride phase
    // still tracks the feet.
    const w = walk.current
    const m = avatarMotion?.current
    // A carrier that holds the body on a seat sits it down, over the authored pose.
    const seat = (!route && m?.pose) || null
    if (seat !== carried) {
      setCarried(seat)
      // Ease down into the seat from standing. Getting up is a cut, like the step off it.
      if (seat) blend.current.posed = 0
    }
    if (!route) {
      if (gait !== undefined) {
        w.speed = gait
        w.distance += gait * dt
      } else if (m) {
        w.speed = m.speed
        // A `Player` vendored before this release publishes only its speed.
        w.distance = Number.isFinite(m.distance) ? m.distance : w.distance + m.speed * dt
      } else w.speed = 0
    }
    // A figure on its own kinematic body is drawn where its route put it a frame ago (the body
    // takes each move at the next physics step), so its stride follows the distance from then.
    const drawn = physics && route ? (lastDistance.current ?? w.distance) : w.distance
    lastDistance.current = w.distance

    const bl = blend.current
    const moving = w.speed > 0.05 * unit
    bl.stride += (Math.min(w.speed / (CRUISE * unit), 1) - bl.stride) * (1 - Math.exp(-10 * dt))
    bl.posed += ((moving ? 0 : 1) - bl.posed) * (1 - Math.exp(-8 * dt))
    const s = bl.stride
    const q = bl.posed
    // Lying down turns the whole figure onto its back, centered on the origin, back on the
    // surface, head toward -Z.
    const lie = p.lie ? q : 0
    rig.group.rotation.x = -(Math.PI / 2) * lie
    rig.group.rotation.y = 0
    rig.group.position.set(0, 0.075 * H * lie, (H / 2) * lie)
    const cyc = (t + motion.phase * 3) % SIP_EVERY
    const sip = p.drink && cyc < SIP ? Math.sin((cyc / SIP) * Math.PI) * q : 0
    // Stride phase from distance walked: one full cycle (two steps) per 0.8 body heights.
    const phase = (drawn / (0.8 * H)) * Math.PI * 2
    const fm = frameMotion
    fm.t = t
    fm.phase = phase
    fm.s = s
    fm.q = q
    fm.swing = Math.sin(phase) * s * Math.min(0.3 + 0.2 * (w.speed / unit), 0.7)
    fm.bob = s * 0.012 * H * (Math.abs(Math.cos(phase)) - 0.6)
    fm.breath = idle ? Math.sin(t * 1.6 + motion.phase) : 0
    fm.sway = idle ? Math.sin(t * 0.42 + motion.phase) * (1 - s) : 0
    fm.sip = sip
    fm.waving = p.wave && q > 0.5

    // Where to look: the target in the head's own parent space gives yaw and pitch directly. The
    // target is the player's avatar when a `Player` is mounted (in third person the camera trails
    // behind it), else the camera. Outside the radius, or behind the shoulder, the head eases back
    // to neutral; the eyes lead the head and cover what it can't. A figure that *is* the avatar's
    // body (or a copy fed a player's motion) looks where that player's camera looks.
    const h = b.head
    let yaw = idle ? fm.sway * 0.05 : 0
    let pitch = 0
    let wanted = 0
    let tracking = false
    const avatar = player?.current
    const self = avatar?.parent != null && isInside(h, avatar.parent)
    if (lookAt && m && !p.lie) {
      wanted = m.lookYaw
      if (Math.abs(wanted) < MAX_YAW + EYE_REACH) {
        tracking = true
        yaw = clamp(wanted, -MAX_YAW, MAX_YAW)
        pitch = clamp(-m.lookPitch, -MAX_PITCH, MAX_PITCH)
      }
    } else if (lookAt && h.parent && !self && !p.lie) {
      if (avatar) avatar.getWorldPosition(scratch)
      else scratch.copy(state.camera.position)
      h.parent.worldToLocal(scratch).sub(h.position)
      const flat = Math.hypot(scratch.x, scratch.z)
      wanted = Math.atan2(scratch.x, scratch.z)
      if (scratch.length() < lookRadius * unit && Math.abs(wanted) < MAX_YAW + EYE_REACH) {
        tracking = true
        yaw = clamp(wanted, -MAX_YAW, MAX_YAW)
        pitch = clamp(-Math.atan2(scratch.y, flat), -MAX_PITCH, MAX_PITCH)
      }
    }

    // In water: a carried body does what its carrier does; one on its own swims where the still
    // water is over half of it, while it stands or walks. `surface` is the water over it, swell
    // included, for placing it.
    const sw = swimmer
    let swimPhase: PlayerSwim | null = null
    let surface: number | null = null
    const mark = wake.current
    mark.wet = false
    const wetted = m ? m.swim || (!self && (m.immersion ?? 0) > 0) : false
    if (swim && root.current && (m ? wetted : waters?.size && (pose === 'stand' || moving))) {
      root.current.getWorldPosition(scratch)
      const water = waterAt(waters, scratch.x, scratch.y + H, scratch.z, sw.sample)
      if (water) surface = water.level + water.swell
      if (m) swimPhase = m.swim ?? null
      else {
        const immersion = water ? (water.level - scratch.y) / H : 0
        sw.swimming = immersion > (sw.swimming ? STAND_AT : SWIM_AT)
        if (sw.swimming) swimPhase = 'swim'
      }
      if (water && surface !== null && !self) {
        // Feet in the water and the head not far under it; one swimming on its own is drawn at
        // the surface however deep it stands.
        const crown = sw.swimming ? surface : scratch.y + H
        mark.wet = scratch.y < water.level - 0.05 * H && crown > surface - 0.15 * unit
        mark.x = scratch.x
        mark.y = surface
        mark.z = scratch.z
        mark.fall = Math.max(-(m?.vertical ?? 0), 0)
        if (mark.wet && !wakes) setWakes(true)
      }
    } else sw.swimming = false
    // On its own body, a swimmer's collider rides up to the surface where it is drawn, as a
    // `Player`'s does, so the avatar swims into it rather than over it; and walkers keep clear.
    const own = !m && physics
    const lift =
      own && sw.swimming && surface !== null ? Math.max(surface - 0.85 * H - scratch.y, 0) : 0
    lifted.current = lift
    const standing = own && sw.swimming && !route
    if (standing && walkers && !obstacle.added) {
      obstacle.x = scratch.x
      obstacle.z = scratch.z
      obstacle.radius = 0.105 * H
      walkers.add(obstacle)
      obstacle.added = true
    } else if (!standing && obstacle.added) {
      walkers?.delete(obstacle)
      obstacle.added = false
    }
    const submerged = (m && swimPhase && m.submerged) || 0
    // Hauling up over an edge (out of the water, onto a wall, over a ladder's head): the height
    // still to rise, not a depth. The body is drawn where its carrier has it.
    const ledge = m?.ledge ?? null
    const hauling = ledge !== null
    const sunk = hauling ? 0 : submerged

    // On land a source's `update` is asked; in water its `swim`, if it has one.
    const source = poseSource ?? made.current
    let sourced = false
    if (source && (!swimPhase || source.swim)) {
      ctx.dt = dt
      ctx.speed = w.speed
      ctx.distance = drawn
      ctx.grounded = m?.grounded ?? true
      ctx.vertical = m?.vertical ?? 0
      if (m) ctx.heading = m.heading
      else if (root.current) {
        root.current.getWorldDirection(tmp.dir)
        ctx.heading = Math.atan2(tmp.dir.x, tmp.dir.z)
      }
      ctx.lookYaw = m ? m.lookYaw : tracking ? wanted : 0
      ctx.lookPitch = m ? m.lookPitch : tracking ? -pitch : 0
      ctx.legLength = marks.hipY
      ctx.height = H
      ctx.course = m?.course ?? 0
      ctx.climb = m?.climb ?? null
      ctx.ledge = ledge
      ctx.swim = swimPhase
      ctx.submerged = submerged
      if (root.current) {
        root.current.getWorldPosition(scratch)
        ctx.position[0] = scratch.x
        ctx.position[1] = scratch.y
        ctx.position[2] = scratch.z
      }
      resetHumanoidPose(poseOut)
      sourced = swimPhase ? (source.swim?.(ctx, poseOut) ?? false) : source.update(ctx, poseOut)
    }

    if (!sourced) posture(rig, p, fm, H, motion.stoop)
    else {
      applyPose(rig, poseOut)
      b.root.position.y = 0
      if (layer && q > 0.001) {
        // The authored pose over the source's, weighted by how far into it the figure is.
        const { bones, quats, hips } = held
        for (let i = 0; i < bones.length; i++) quats[i].copy(bones[i].quaternion)
        hips.copy(b.pelvis.position)
        fm.s = 0
        fm.q = 1
        fm.swing = 0
        fm.bob = 0
        posture(rig, p, fm, H, motion.stoop)
        for (let i = 0; i < bones.length; i++) {
          const bone = bones[i]
          if (!layer.has(bone)) bone.quaternion.copy(quats[i])
          else bone.quaternion.copy(tmp.q.copy(quats[i]).slerp(bone.quaternion, q))
        }
        b.pelvis.position.lerpVectors(hips, b.pelvis.position, layer.has(b.pelvis) ? q : 0)
        b.root.position.y = layer.has(b.pelvis) ? (p.drop + fm.breath * 0.003 * H) * q : 0
      }
    }

    // On a ladder its carrier holds it to, the climbing cycle, by the height climbed.
    const onLadder = m?.climb !== null && m?.climb !== undefined && !(sourced && !swimPhase)
    climber.current += ((onLadder ? 1 : 0) - climber.current) * (1 - Math.exp(-10 * dt))
    if (!onLadder && climber.current < 0.002) climber.current = 0
    if (climber.current > 0) {
      resetHumanoidPose(ladderPoseOut)
      const climbed = m?.climb ?? 0
      ladderPose((climbed / (LADDER_RUNG * unit)) * Math.PI, ladderPoseOut)
      applyPose(rig, ladderPoseOut, climber.current)
      b.root.position.y *= 1 - climber.current
    }

    // Swimming plays over whatever the body was doing: the strokes blended by their weights, the
    // whole figure tipped about its middle and kept at the surface. Hauling up over an edge plays
    // the same way, on land too.
    const wet = swimPhase !== null || hauling
    sw.weight += ((wet ? 1 : 0) - sw.weight) * (1 - Math.exp(-6 * dt))
    if (!wet && sw.weight < 0.002) sw.weight = 0
    if (sw.weight > 0) {
      const pace = w.speed / unit
      if (wet) {
        const next: Stroke = hauling
          ? 'climb'
          : swimPhase === 'swim'
            ? strokeFor(pace, sw.stroke, habit)
            : swimPhase === 'under'
              ? 'under'
              : 'streamline'
        // Straight into the first stroke: there is nothing to ease from.
        if (sw.weight < 0.05) for (const stroke of STROKES) sw.weights[stroke] = 0
        sw.stroke = next
      }
      sw.clock += (dt * Math.PI * 2) / STROKE_TRIM[sw.stroke].period(pace)
      // Quicker into the climb, which is over in a second.
      const ease = 1 - Math.exp(-(sw.stroke === 'climb' ? 12 : 5) * dt)
      let total = 0
      let pitch = 0
      let roll = 0
      let depth = 0
      for (const stroke of STROKES) {
        const weights = sw.weights
        weights[stroke] += ((stroke === sw.stroke ? 1 : 0) - weights[stroke]) * ease
        const weight = stroke === sw.stroke ? Math.max(weights[stroke], 0.001) : weights[stroke]
        if (weight < 0.001) continue
        const trim = STROKE_TRIM[stroke]
        const along = stroke === 'streamline' || stroke === 'under'
        pitch += weight * (along ? divePitch(w.speed, m?.vertical ?? 0, unit) : trim.pitch)
        roll += weight * (trim.roll ?? 0)
        depth += weight * trim.depth
        const into = total === 0 ? sw.pose : sw.other
        resetHumanoidPose(into)
        // The haul follows the top, measured from where the feet are drawn.
        const climbed = ((ledge ?? 0) - sw.rise * sw.afloat) / H
        strokePose(stroke, stroke === 'climb' ? climbed : sw.clock, into)
        total += weight
        if (into === sw.other) mixPose(sw.pose, sw.other, weight / total)
      }
      pitch /= total
      roll /= total
      depth /= total
      const settle = sw.weight < 0.05 ? 1 : 1 - Math.exp(-8 * dt)
      sw.pitch += (pitch - sw.pitch) * settle
      sw.roll += (roll - sw.roll) * settle
      if (!(sourced && wet)) applyPose(rig, sw.pose, sw.weight)
      b.root.position.y *= 1 - sw.weight

      const tip = sw.pitch * sw.weight
      const pivot = SWIM_PIVOT * H
      // Afloat, the body's middle rides `depth` under the surface, wherever its carrier is, but
      // never lower than it would stand: in chest-deep water a still figure stands and sculls.
      const floating =
        surface !== null &&
        !hauling &&
        (swimPhase === 'swim' || swimPhase === 'glide' || swimPhase === 'under')
      sw.afloat += ((floating ? 1 : 0) - sw.afloat) * (1 - Math.exp(-5 * dt))
      if (surface !== null && root.current) {
        const feet = root.current.getWorldPosition(scratch).y
        const lowest = feet + Math.max(pivot * Math.cos(tip), SWIM_CLEARANCE * H)
        sw.rise = Math.max(surface - depth * H - sunk, lowest) - (feet + pivot)
      }
      rig.group.rotation.x = tip
      rig.group.rotation.y = sw.roll * sw.weight
      rig.group.position.set(
        0,
        pivot * (1 - Math.cos(tip)) + sw.rise * sw.afloat,
        -pivot * Math.sin(tip),
      )
    } else sw.afloat = 0
    for (const bone of rig.skeleton.bones) bone.updateMatrix()

    if (p.drink) {
      // Undo the wrist's turn so the mug stays upright, tipping only as it reaches the lips.
      rig.group.updateMatrixWorld()
      rig.group.getWorldQuaternion(quat.a).invert()
      b['hand.R'].getWorldQuaternion(quat.b)
      mug.group.quaternion.copy(quat.a.multiply(quat.b)).invert()
      mug.group.rotateX(0.5 * sip)
    }

    // Blink: the lid sweeps down over the eye and back.
    if (parts.lids.length) {
      const blink = (t + motion.blinkPhase) % motion.blinkEvery
      const closed = idle && blink < 0.14 ? Math.sin((blink / 0.14) * Math.PI) : 0
      for (const lid of parts.lids) lid.rotation.x = -0.95 + closed * 1.75
    }

    // The head turns by its own eased layer, over the source's head when there is one.
    const lk = look.current
    lk.yaw += (yaw - lk.yaw) * k
    lk.pitch += (pitch - 0.25 * sip - lk.pitch) * k
    if (h.rotation.order !== 'YXZ') h.rotation.order = 'YXZ'
    // Over a pose that set the head (a source's, a stroke's) the turn is added to it, and it
    // fades as the body lies down: prone, a turn about the neck would roll the face.
    const turn = 1 - sw.weight * clamp(sw.pitch / 1.2, 0, 1)
    if (sourced || sw.weight > 0) {
      h.quaternion.multiply(tmp.q.setFromEuler(tmp.euler.set(lk.pitch * turn, lk.yaw * turn, 0)))
    } else h.rotation.set(lk.pitch, lk.yaw, 0)
    h.updateMatrix()
    const eyeYaw = tracking ? clamp(wanted - lk.yaw, -EYE_REACH, EYE_REACH) : 0
    for (const e of parts.eyes) {
      // A drawn eye rests turned along the face (`userData.yaw`) and looks about from there.
      const rest = (e.userData.yaw as number | undefined) ?? 0
      e.rotation.y += (rest + eyeYaw - e.rotation.y) * Math.min(1, k * 3)
    }

    // What floats over the head goes where a swimmer's head is.
    const over = floaters.current
    if (over && root.current && sw.weight > 0) {
      root.current.worldToLocal(h.getWorldPosition(scratch))
      over.position.set(scratch.x - headRest[0], scratch.y - headRest[1], scratch.z - headRest[2])
    } else if (over && over.position.lengthSq() > 0) over.position.set(0, 0, 0)

    // Keep the name legible from wherever it's read.
    if (nameTag.current?.parent) {
      scratch.copy(state.camera.position)
      nameTag.current.parent.worldToLocal(scratch)
      nameTag.current.rotation.y = Math.atan2(scratch.x, scratch.z)
    }
  })

  // Where floating things go: over the head, which for a lying figure is near the surface at -Z.
  const overhead: Vec3 = p.lie ? [0, 0.32 * H, -0.42 * H] : [0, H + marks.headH * 0.55 + p.drop, 0]
  // Stacked over the head, bottom to top: name, bubble, emote, action prompt. While talking the
  // words are in the world's panel: the bubble only shows that this one is speaking.
  const said = talking ? '…' : bubble
  const sign = talking ? undefined : emote
  const [bubbleH, setBubbleH] = useState(0)
  const above = (y: number): Vec3 => [overhead[0], overhead[1] + y, overhead[2]]
  const bubbleY = (label ? 0.2 : 0.05) * unit
  const emoteY = bubbleY + (said ? bubbleH + 0.05 * unit : 0.08 * unit)
  const promptY = emoteY + (sign ? 0.3 * unit : 0) + (said || sign ? 0.04 * unit : 0)
  const figure = (
    <group ref={root}>
      <primitive object={rig.group} />
      {wakes && <WaterTrail source={wake} seed={sub(seed, 4)} />}
      <group ref={floaters}>
        {label && (
          <group ref={nameTag} position={overhead}>
            <Sign variant="body" size={0.13} color={palette.accent}>
              {label}
            </Sign>
          </group>
        )}
        {said && (
          <SpeechBubble
            text={said}
            position={above(bubbleY)}
            onHeight={(h) => setBubbleH((prev) => (Math.abs(prev - h) > 0.002 ? h : prev))}
          />
        )}
        {sign && <Emote kind={sign} position={above(emoteY)} />}
        {focused && !talking && offered.length > 0 && (
          <InteractionPrompt
            actions={offered}
            position={above(said || sign ? promptY : (label ? 0.26 : 0.08) * unit)}
          />
        )}
      </group>
    </group>
  )

  // One capsule spanning the standing (or seated) body: an obstacle you bump into, not a
  // collider per limb (CONTRACT §5). A walking figure keeps the standing one throughout.
  const seated = p.sit && !route
  const bottom = seated ? H * 0.06 : 0
  const top = H + (seated ? p.drop : 0)
  const radius = Math.min(0.105 * H, (top - bottom) / 2)
  const half = Math.max((top - bottom) / 2 - radius, 0.01 * H)
  const driven = route && {
    route,
    frame: nodeFrame,
    facing,
    gait: walk,
    radius,
    waist: marks.waistY,
    unit,
    talking: talkingRef,
    onArrive: handleArrive,
  }

  if (!physics) {
    return (
      <group ref={nodeFrame} position={at} rotation={rotation}>
        <group ref={walker}>
          <group ref={facing}>
            <Dynamic>{figure}</Dynamic>
          </group>
        </group>
        {driven && (
          <RouteDriver
            {...driven}
            move={(to) => walker.current?.position.copy(nodeFrame.current?.worldToLocal(to) ?? to)}
          />
        )}
      </group>
    )
  }

  // A walking figure's body is kinematic, moved by its route; the node frame it walks in is a
  // bare sibling, since the body itself leaves the spawn point. A standing one stays fixed.
  // `excludeEcctrlRay` keeps the avatar from treating a walker as a moving platform to ride, and
  // `figure` from climbing onto anyone.
  return (
    <>
      {driven && (
        <>
          <group ref={nodeFrame} position={at} rotation={rotation} />
          <PhysicsRouteDriver {...driven} body={bodyRef} />
        </>
      )}
      <RigidBody
        key={driven ? 'walk' : 'stand'}
        ref={bodyRef}
        type={driven ? 'kinematicPosition' : 'fixed'}
        userData={driven ? { excludeEcctrlRay: true, figure: true } : { figure: true }}
        colliders={false}
        position={at}
        rotation={rotation}
      >
        {collider &&
          (p.lie && !route ? (
            <CapsuleCollider
              args={[Math.max(H / 2 - radius, 0.01 * H), radius]}
              rotation={[Math.PI / 2, 0, 0]}
              position={[0, radius, 0]}
            />
          ) : (
            <SwimCollider
              half={half}
              radius={radius}
              y={(top + bottom) / 2}
              lift={lifted}
              step={0.05 * H}
            />
          ))}
        <group ref={facing}>
          <Dynamic>{figure}</Dynamic>
        </group>
      </RigidBody>
    </>
  )
}

/** The figure's standing collider, raised by `lift` (re-made in steps of `step`, not every
 *  frame) while it swims at the surface over deeper water. */
function SwimCollider({
  half,
  radius,
  y,
  lift,
  step,
}: {
  half: number
  radius: number
  y: number
  lift: { current: number }
  step: number
}) {
  const [raised, setRaised] = useState(0)
  useFrame(() => {
    const next = Math.round(lift.current / step) * step
    if (Math.abs(next - raised) > step / 2) setRaised(next)
  })
  return <CapsuleCollider args={[half, radius]} position={[0, y + raised, 0]} />
}

Person.groundSitting = true
