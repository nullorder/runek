import { KeyboardControls, type KeyboardControlsEntry, PerformanceMonitor } from '@react-three/drei'
import { Canvas, type GLProps, useFrame } from '@react-three/fiber'
import { Physics, useRapier } from '@react-three/rapier'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Object3D } from 'three'
import { WorldContext } from './context'
import { DialoguePanel } from './dialogue/DialoguePanel'
import { type Conversation, DialogueHub } from './dialogue/store'
import { DEFAULT_FONTS, type WorldFonts } from './font'
import { useKeySource } from './input'
import { controlsToMap, resolveControls, type WorldControls } from './keyboard'
import { LightBudget } from './LightBudget'
import type { LadderBody } from './ladder'
import type { Lens } from './lens'
import { LodTracker, LodTracking } from './lod'
import { type LodSetting, lodOptions } from './lod-setting'
import { DEFAULT_LUMINANCE, type WorldLuminance } from './luminance'
import type { MaterialSlots } from './material'
import { MirrorPlanes } from './mirror'
import { DEFAULT_PALETTE, type WorldPalette } from './palette'
import { glProps } from './renderer'
import { ShadowRate } from './ShadowRate'
import { StaticBatching } from './StaticBatching'
import { resolveWorldTime } from './time'
import { TouchInput, type WorldTouch } from './touch/store'
import { TouchControls } from './touch/TouchControls'
import type {
  AvatarView,
  Interactor,
  PlayerControl,
  PlayerMotion,
  Vec3,
  Walker,
  WorldFog,
} from './types'
import type { WaterBody } from './water'
import { ZoneCulling } from './Zone'
import { ZoneSystem } from './zone-system'

export interface WorldProps {
  unit?: number
  gravity?: Vec3
  /** Baseline ground level (Y). Floor-sitting and water components default to it;
   *  an explicit `position` still wins. Default 0. */
  ground?: number
  /** Remap input bindings: a partial action → `KeyboardEvent.code[]` map merged
   *  over the defaults (serializable — travels in world files as `controls`).
   *  Unknown action names become custom bindings components can read. */
  controls?: WorldControls
  /** Low-level escape hatch: a complete drei keyboard map, passed verbatim.
   *  Wins over `controls` when given. Prefer `controls`, which serializes. */
  keyboardMap?: KeyboardControlsEntry[]
  /** Read the keyboard. Keys aimed at a text field or other editable element are always
   *  left to the page; set false to ignore the keyboard entirely (e.g. while a modal is
   *  open). Pointer look listens on the canvas only, so it already yields to overlays. */
  input?: boolean
  /** On-screen controls for touch screens: a stick under one thumb, buttons under the other
   *  that press this world's `controls` actions. Unset (or `{ hand }`), they appear once the
   *  screen is touched and step aside when a key or a mouse is used; `true` always shows them,
   *  `false` never. `{ hand: 'left' }` puts the stick on the right. Only drawn when something in
   *  the world uses them (a `Player`, a `useTouchButton`). */
  touch?: WorldTouch
  /** Draw the conversation panel (`Person` and `Interactable` `dialogue`). Default true; set
   *  false to draw your own from `onConversation` (or `useConversation()` inside the world). */
  dialogue?: boolean
  /** Called with the open conversation each time it changes, and with null when it closes: for
   *  an app drawing conversations its own way. */
  onConversation?: (conversation: Conversation | null) => void
  /** Stop the frame loop and physics: no rendering, no steps, no input. Animation clocks
   *  carry on from where they stopped, and anything driven by the wall clock (walking
   *  `Person`s) is simply where it should be on resume. */
  paused?: boolean
  /** Render the default light rig. Set false to supply your own (e.g. <LightRig>). */
  lights?: boolean
  /** Override color slots; unset slots keep their defaults. Components read these via `useWorld()`. */
  palette?: Partial<WorldPalette>
  /** Fonts the world ships, by role (`display`, `body`). Text components draw from
   *  these; unset roles fall back to the bundled default. Values are font URLs. */
  fonts?: Partial<WorldFonts>
  /** How bright glowing surfaces are, per kind (`screen`, `sign`, `tube`, `lamp`, `flame`), in
   *  scene-linear units relative to diffuse white. Unset levels stay at 1 (face value). */
  luminance?: Partial<WorldLuminance>
  /** Materials of your own for named surfaces: wherever a component's look names a slot here
   *  (`asphalt`, `glass`, `metal.painted`, see `MATERIAL_SLOTS`), it draws with your material, or
   *  with what your function makes from the look. Slots you leave out draw as the component says.
   *  Code only (not part of a world file); keep the object stable, since a new function makes new
   *  materials. You own what you return, textures included. */
  materials?: MaterialSlots
  /** Linear distance fog. Pair the color with your sky's horizon. */
  fog?: WorldFog
  /** Pin a fixed time-of-day ("HH:MM", 24h) so the world is reproducible. Drives
   *  day/night-aware components. A `timezone` instead makes it track a live clock. */
  time?: string
  /** IANA timezone (e.g. "Asia/Kolkata") for a live, clock-driven day/night. Ignored
   *  when `time` is set (a pin wins); used as the live source otherwise. */
  timezone?: string
  /** World default camera view. `Player` reads it when its own `view` is unset. */
  avatar?: AvatarView
  /** Fired when a pointer click misses every object (used to deselect in the editor). */
  onPointerMissed?: () => void
  /** Keep the WebGL backbuffer so the canvas can be snapshotted via `toDataURL`
   *  (the editor enables this for the "suggest changes" PNG). Off by default — it can
   *  cost a little performance. */
  preserveDrawingBuffer?: boolean
  /** The renderer to draw with, passed to the canvas as R3F's `gl`: renderer parameters, a
   *  renderer instance, or a function (sync or async) that receives the default parameters and
   *  returns one. Use it to run on three's `WebGPURenderer`. A factory also receives
   *  `preserveDrawingBuffer`. Unset, a `WebGLRenderer`. */
  renderer?: GLProps
  /** The world's wall clock, in epoch milliseconds. Everything that moves or tells time by the
   *  wall clock (walking `Person`s and their trips, live day/night, `Clock`) reads it, so viewers
   *  whose system clocks disagree can share one: pass a server-synced clock in a multiplayer app.
   *  Default `Date.now`. */
  now?: () => number
  /** Pixel ratio to render at. A number pins it. A `[min, max]` range follows the display's own
   *  ratio up to `max`, and steps down toward `min` while frames run slow (back up when they
   *  recover). Default `[1, 1.5]`: sharp on a high-density screen at about half the cost of 2x. */
  dpr?: number | [number, number]
  /** Merge static parts that share a material into one mesh per material per cell, so draw
   *  calls follow the number of looks, not the number of parts. Moving parts, interactive ones
   *  and anything under `<Dynamic>` stay as they are. `true` uses 20 m cells; pass `{ cell }` to
   *  size them; `false` turns it off. Default `true`. */
  batching?: boolean | { cell?: number }
  /** Real lights the world lends to its lamps (`useLight` emitters): a number of point lights,
   *  or `{ point, spot }`. Each frame they go to the emitters that matter most to the view,
   *  fading as they hand off; the count never changes, so nothing recompiles. Default 6 point
   *  lights and 2 spotlights. Under `WebGPURenderer` point lights are shaded in screen tiles, so
   *  every point emitter gets one of its own and `point` is the most there can be (default
   *  1024). */
  lightBudget?: number | { point?: number; spot?: number }
  /** Reflection planes for mirror surfaces (`useMirrorMaterial`: a polished `Floor`, a wet
   *  `Road`): every reflective surface at one height shares one reflection, drawn once a frame
   *  while one of them is in view. A number of planes (distinct heights), or `{ planes, scale }`
   *  with `scale` the reflection's size against the screen's. Surfaces past the limit draw
   *  without a reflection; `0` turns reflections off. Default 2 planes at half size. */
  mirrors?: number | { planes?: number; scale?: number }
  /** How many times a second shadow maps are redrawn. Redrawing walks the whole scene for the
   *  light, so a big world saves a millisecond or two by not doing it every frame; moving
   *  shadows still read as smooth at the default 30. `Infinity` redraws every frame. */
  shadowRate?: number
  /** Hide `<Zone>`s out of sight from the camera (behind walls, through no portal in view).
   *  `false` draws every zone, for an editor's orbit camera or debugging. Default `true`; a world
   *  without zones is unaffected. */
  zones?: boolean
  /** How finely components with detail tiers (`useLod`, a streamed `build`'s `lod`) draw by
   *  distance: a scale on their declared distances (0 draws everything at full detail), or
   *  `{ scale, budget }` with `budget` the most drawn at full detail at once, nearest first.
   *  Default 1, no budget. */
  lod?: LodSetting
  debug?: boolean
  children?: ReactNode
}

export function World({
  unit = 1,
  gravity = [0, -9.81, 0],
  ground = 0,
  controls,
  keyboardMap,
  input = true,
  touch,
  dialogue = true,
  onConversation,
  paused = false,
  lights = true,
  palette,
  fonts,
  luminance,
  materials,
  fog,
  time,
  timezone,
  avatar,
  onPointerMissed,
  preserveDrawingBuffer = false,
  renderer,
  now,
  dpr = DEFAULT_DPR,
  batching = true,
  zones: zoneCulling = true,
  lod,
  lightBudget,
  mirrors = 2,
  shadowRate = 30,
  debug = false,
  children,
}: WorldProps) {
  // An explicit keyboardMap wins verbatim; otherwise the world's partial
  // `controls` merge over the defaults. The context always reflects the
  // bindings actually in effect, so components can read/display them.
  const resolvedControls = useMemo(
    () =>
      keyboardMap
        ? Object.fromEntries(keyboardMap.map((entry) => [entry.name, entry.keys]))
        : resolveControls(controls),
    [keyboardMap, controls],
  )
  const inputMap = useMemo(
    () => keyboardMap ?? controlsToMap(resolvedControls),
    [keyboardMap, resolvedControls],
  )

  const keySource = useKeySource(input && !paused)

  // One stable function on the context that always reads the latest `now`, so an inline clock
  // doesn't re-render every component that reads the world.
  const clock = useRef(now)
  clock.current = now
  const worldNow = useCallback(() => (clock.current ?? Date.now)(), [])

  const player = useRef<Object3D | null>(null)
  const playerControl = useRef<PlayerControl | null>(null)
  const playerMotion = useRef<PlayerMotion | null>(null)
  const lens = useRef<Lens | null>(null)
  const walkers = useMemo(() => new Set<Walker>(), [])
  const interactions = useMemo(() => new Set<Interactor>(), [])
  const waters = useMemo(() => new Set<WaterBody>(), [])
  const ladders = useMemo(() => new Set<LadderBody>(), [])
  const touchInput = useMemo(() => new TouchInput(), [])
  const dialogueHub = useMemo(() => new DialogueHub(), [])
  const reportConversation = useRef(onConversation)
  reportConversation.current = onConversation
  useEffect(
    () => dialogueHub.subscribe(() => reportConversation.current?.(dialogueHub.snapshot())),
    [dialogueHub],
  )
  const zones = useMemo(() => new ZoneSystem(), [])
  zones.enabled = zoneCulling
  const lodTracker = useMemo(() => new LodTracker(), [])
  lodTracker.options = lodOptions(lod)
  lodTracker.unit = unit

  const context = useMemo(
    () => ({
      unit,
      gravity,
      ground,
      palette: { ...DEFAULT_PALETTE, ...palette },
      fonts: { ...DEFAULT_FONTS, ...fonts },
      luminance: { ...DEFAULT_LUMINANCE, ...luminance },
      materials,
      time: resolveWorldTime({ time, timezone }, worldNow()),
      avatar,
      controls: resolvedControls,
      player,
      playerControl,
      playerMotion,
      lens,
      walkers,
      interactions,
      waters,
      ladders,
      zones,
      lod: lodTracker,
      keyboard: keySource,
      touch: touchInput,
      dialogue: dialogueHub,
      now: worldNow,
    }),
    [
      unit,
      gravity,
      ground,
      palette,
      fonts,
      luminance,
      materials,
      time,
      timezone,
      avatar,
      resolvedControls,
      walkers,
      interactions,
      waters,
      ladders,
      zones,
      lodTracker,
      keySource,
      touchInput,
      dialogueHub,
      worldNow,
    ],
  )

  const gl = useMemo(
    () => glProps(renderer, preserveDrawingBuffer),
    [renderer, preserveDrawingBuffer],
  )

  const [minDpr, maxDpr] = typeof dpr === 'number' ? [dpr, dpr] : dpr
  const [dprCeiling, setDprCeiling] = useState(maxDpr)
  const ceiling = Math.min(Math.max(dprCeiling, minDpr), maxDpr)

  return (
    // drei types `domElement` as an element but only listens on it, so any EventTarget works.
    <KeyboardControls map={inputMap} domElement={keySource as HTMLElement}>
      {/* The canvas fills this, and the touch controls lie over it. */}
      <div
        style={{ position: 'relative', width: '100%', height: '100%' }}
        onPointerDownCapture={(event) => {
          if (event.pointerType === 'touch' && touch !== false) touchInput.setShown(true)
        }}
      >
        <Canvas
          frameloop={paused ? 'never' : 'always'}
          shadows
          dpr={[minDpr, ceiling]}
          camera={{ position: [6, 4, 6], fov: 60 }}
          gl={gl}
          onPointerMissed={onPointerMissed}
        >
          <WorldContext.Provider value={context}>
            <KeepClock />
            <ShadowRate rate={shadowRate} />
            {batching && (
              <StaticBatching cell={(typeof batching === 'object' && batching.cell) || 20} />
            )}
            {minDpr < maxDpr && (
              <PerformanceMonitor
                factor={1}
                flipflops={4}
                onChange={({ factor }) =>
                  setDprCeiling(Math.round((minDpr + (maxDpr - minDpr) * factor) * 20) / 20)
                }
                onFallback={() => setDprCeiling(minDpr)}
              />
            )}
            {fog && <fog attach="fog" args={[fog.color, fog.near * unit, fog.far * unit]} />}
            {lights && (
              <>
                <ambientLight intensity={0.6} />
                <directionalLight
                  position={[12, 18, 8]}
                  intensity={1.6}
                  castShadow
                  shadow-mapSize={[2048, 2048]}
                  shadow-camera-near={1}
                  shadow-camera-far={60}
                  shadow-camera-left={-25}
                  shadow-camera-right={25}
                  shadow-camera-top={25}
                  shadow-camera-bottom={-25}
                />
              </>
            )}
            <LightBudget
              point={typeof lightBudget === 'number' ? lightBudget : lightBudget?.point}
              spot={typeof lightBudget === 'number' ? undefined : lightBudget?.spot}
            >
              <MirrorPlanes
                planes={typeof mirrors === 'number' ? mirrors : mirrors.planes}
                scale={typeof mirrors === 'number' ? undefined : mirrors.scale}
              >
                {/* Stepped by <FrameStep> below, never by rapier's own loop. */}
                <Physics gravity={gravity} paused debug={debug} timeStep="vary">
                  <FrameStep />
                  {children}
                  {/* After the children, so the camera is where the Player just put it; the light
                      pool (a parent) scores lamps after this. */}
                  <ZoneCulling zones={zones} />
                  <LodTracking tracker={lodTracker} />
                </Physics>
              </MirrorPlanes>
            </LightBudget>
          </WorldContext.Provider>
        </Canvas>
        <TouchControls
          input={touchInput}
          controls={resolvedControls}
          keys={keySource}
          touch={touch}
          enabled={input && !paused}
        />
        {dialogue && (
          <DialoguePanel
            hub={dialogueHub}
            touch={touchInput}
            fonts={context.fonts}
            accent={context.palette.accent}
          />
        )}
      </div>
    </KeyboardControls>
  )
}

const DEFAULT_DPR: [number, number] = [1, 1.5]

// The longest single physics step. A longer frame (a hitch, a tab coming back into view) is split
// into sub-steps so nothing moves far enough in one step to pass through a thin collider.
const MAX_STEP = 1 / 30

/**
 * Step physics once per rendered frame, by that frame's delta. The avatar controller
 * (ecctrl) pushes its body and moves its camera every rendered frame, so a fixed 1/60 step that
 * runs zero or two times a frame (always, on a 120 Hz display) makes the view stall and lurch.
 */
function FrameStep() {
  const { step } = useRapier()
  useFrame((_, dt) => {
    const frame = Math.min(dt, 0.5)
    const n = Math.ceil(frame / MAX_STEP)
    for (let i = 0; i < n; i++) step(frame / n)
  })
  return null
}

/**
 * R3F zeroes the clock whenever the frame loop restarts, which would snap every
 * clock-driven animation back to its start on resume. The clock only ever runs backwards
 * at such a restart, so put it back to where it stopped. Runs before other frame callbacks.
 */
function KeepClock() {
  const last = useRef(0)
  useFrame(({ clock, frameloop }) => {
    if (frameloop === 'never') return
    if (clock.elapsedTime < last.current) clock.elapsedTime = last.current
    last.current = clock.elapsedTime
  }, -1)
  return null
}
