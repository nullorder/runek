---
title: Embedding a world in an app
summary: Host a world beside ordinary UI, in a browser or a desktop webview. Content security policy, lazy loading, input that yields to the page, pausing, figures driven by app state, and HDR lighting and models of your own.
category: guide
order: 22
---

A Runek world doesn't have to be the whole page. It can be one panel of a larger app: a map beside a sidebar, a room under a chat composer, a scene in a desktop app's webview. This guide covers what changes when it is.

## Content security policy

A world needs three things a strict policy usually blocks. On top of whatever your app already allows:

| Directive | Add | Why |
|---|---|---|
| `script-src` | `'wasm-unsafe-eval'` | Rapier, the physics engine, is WebAssembly. Without it the world fails to start. |
| `script-src` | `blob:` | Text (`Sign`, a `Person`'s `label`, interaction prompts) is laid out in a worker that loads its code from `blob:` URLs. |
| `connect-src` | `data:` | The default font bundled in `@runek/core` and the box face for characters no font has are `data:` URLs, fetched from that worker. Fonts your world declares in `fonts` need their own origins here too. |

So a host that otherwise allows only itself ends up with:

```
default-src 'self';
script-src 'self' 'wasm-unsafe-eval' blob:;
connect-src 'self' data:;
```

`worker-src` falls back to `script-src`, so it needs nothing unless your policy sets it, in which case add `blob:` there too, and `'self'` for the workers that build `Person` figures (without it they're built on the main thread, only slower). Nothing else is fetched for text, whatever it says: `Sign` sets troika's default font to a face built in code that draws a box for anything the world's fonts lack, so troika never looks a character up on its CDN. If your app draws its own drei `<Text>` before any `Sign` loads, do the same first: `configureTextBuilder({ defaultFontURL: lastResortFont() })` from `troika-three-text` and `@runek/core`. `img-src` and `font-src` need nothing: no component loads an image or a CSS font. Development servers usually want more than this (inline scripts for hot reload), which is between you and your bundler.

In Tauri the policy lives in `app.security.csp` in `tauri.conf.json`.

## Desktop webviews

Every desktop webview runs WebGL2, which is all a world needs:

- **macOS** uses WKWebView (Safari's engine).
- **Windows** uses WebView2 (Chromium).
- **Linux** uses WebKitGTK, the slowest of the three. A room or a house is fine; for a large world, lean on each component's level of detail and keep `Person` counts modest.

## Load it lazily

three.js, Rapier, and drei are a large download. Put the world behind `React.lazy` so the rest of your app starts without them:

```tsx
const Room = lazy(() => import('./world/Room'))

export function RoomPage() {
  return (
    <Suspense fallback={<p>Loading the room…</p>}>
      <Room />
    </Suspense>
  )
}
```

The editor ships from its own entry, `@runek/core/editor`, and is the only part that imports `leva`. An app that never mounts `WorldEditor` doesn't need `leva` installed.

## Builds in a worker

`Person` builds its figures in workers of its own, with nothing to set up: one to three of them, depending on the machine, started by the first figure and stopped when there's nothing left to build. They come with the component's source (`person/build.worker.ts`), and Vite, webpack 5 and Next pick them up. Where workers aren't available the figures are built on the main thread, a few milliseconds at a time.

In a production build those workers also keep the figures they finish in the visitor's browser (IndexedDB, `runek-figures`, up to 200 MB, the ones unused longest go first), so on a second visit they're there at once. A figure is kept under a hash of the code that built it, so editing the component's source builds it again. Where storage is refused or full they're just built each time, and with `connect-src` set the worker needs `'self'` there to read its own script. Nothing but the figures is stored. If you'd rather keep nothing on a visitor's device, set `LIMIT` to `0` in `person/store.ts`.

The rest of this section is about streamed worlds.

A world that streams (`"stream": true`, see [worlds as data](/docs/worlds-as-data)) builds the components that export a `build` as you move. Those builds are plain data, so they can run off the main thread. Only your bundler knows where your components live, so the worker module is yours, and two lines long:

```ts
// builds.worker.ts
import { serveBuilds } from '@runek/core/worker'
import { registry } from './runek/registry'

serveBuilds(registry)
```

Hand the world a factory for it, written where your bundler can see the URL (Vite, webpack 5, Rollup and esbuild all understand this form):

```tsx
const buildWorker = () =>
  new Worker(new URL('./builds.worker.ts', import.meta.url), { type: 'module' })

<WorldRenderer data={world} registry={registry} buildWorker={buildWorker} />
```

`buildWorker` is also a prop of `<WorldNodes>`. Keep the factory stable (a module-level function, as above), since a new one starts a new worker. Builds are cached by their props, so a street of identical crates builds once. Nothing waits on the worker: a type it can't build (not in what you passed `serveBuilds`, or one that throws there) builds on the main thread from then on, and if the worker fails to start, every build does. In development, Vite's React plugin adds a refresh preamble to every `.tsx` module that reads `window`, which a worker doesn't have; import a module that sets `globalThis.window ??= globalThis` before your components in the worker (the workshop's `builds.worker.ts` does). Production builds don't need it. Under a strict policy the worker is a script from your own origin, so `script-src 'self'` (or `worker-src`) covers it.

## Input that yields to the page

`World` reads the keyboard from the whole window, but never keys aimed at a text field, a select, or editable text, so typing "wasd" into a composer beside the canvas never walks the avatar. Pointer look listens on the canvas only, so panels drawn over it already take the pointer.

Switch the keyboard off entirely while a modal is open:

```tsx
<World input={!modalOpen}>…</World>
```

Keys held when input switches off are released, so none stay stuck down.

## On a phone

A world draws its own touch controls once the screen is touched: a stick under the left thumb, buttons under the right, and dragging anywhere else looks around (see [Touch controls](/docs/the-world-provider#touch-controls)). They live inside the world's box, so lay the world out at the size you want on a phone and they follow it. They stay inside the safe area of a notched screen, and `input={false}` puts them away with the keyboard. If your app draws its own controls, pass `touch={false}`.

## Pause when hidden

A world in a tab nobody is looking at should cost nothing. `paused` stops the frame loop and physics: no rendering, no steps, no input.

```tsx
<World paused={!pageVisible}>…</World>
```

Anything driven by the wall clock is simply where it should be on resume. A `Person` on a route was never stepping along it; its position is a function of the time, so pausing for an hour and resuming puts it exactly where an hour of walking would have.

## A view of the whole place

An app showing many figures at once usually wants to open on all of them. `view="overhead"` puts the camera high above the avatar at a fixed tilt; it follows as the avatar walks, scroll zooms, and WASD walks relative to the screen. Give the world a `view` control and the player can switch between overhead, third person, and first person:

```tsx
<World avatar="overhead" controls={{ view: ['KeyV'] }}>
  <Player />
</World>
```

## Figures driven by app state

When people in the world stand for something live in your app (agents, players, orders), give each one a trip whenever its state moves it. A trip is a `route` with a start time:

```tsx
<Person
  seed={hashOf(agent.id)}
  position={trip.from}
  route={trip.waypoints}            // relative to position, like patrol
  departAt={trip.startedAt}         // epoch ms
  pose="work"                       // held on arrival
  onArrive={() => report(agent.id, trip.to)}
/>
```

Before `departAt` the figure waits at the first point; after the last it stays put, facing the way it came, in its `pose`. Because the position is a function of `(route, departAt, now)`, two windows showing the same world agree, and reopening the page puts everyone mid-stride where they should be without replaying anything.

`onArrive` fires once per trip, on the first frame the trip is over. That includes a trip that ended while the world was paused or not mounted at all, so the arrival is always reported; dedupe by `departAt` if your app remounts the world.

Pathfinding stays in your app: compute the waypoints (a small graph through your doorways is plenty) and hand them over. If a new trip starts before the last one ended, `tripAt(waypoints, departAt, now())` (with `now` from `useWorld()`, or `Date.now` in app code that runs on the system clock) gives where the figure had got to, in the same node-local frame, as the start of the next.

## Several players, one world

Routes, trips and a live time of day are functions of the wall clock, so two windows on one machine always agree. Players on different machines agree only as far as their system clocks do, and those can be seconds apart. Give the world the clock your server keeps, estimated the usual way from round trips, and every figure, trip and sunset lines up for everyone:

```tsx
const offset = useServerClockOffset() // your app's estimate, in ms
const now = useCallback(() => Date.now() + offset, [offset])

<World now={now}>{/* … */}</World>
```

`departAt` is then a time on that clock too. `now` isn't part of the world file: it's a fact about where the world runs, like `paused`.

When the server rejects a move (too fast, through a wall) or respawns the player, put the avatar where it says with the teleport handle. It moves the camera along with the body, so the correction doesn't show as a sweep:

```tsx
const { playerControl } = useWorld()
socket.on('correct', ({ x, y, z }) => playerControl?.current?.teleport([x, y, z]))
```

`Player` takes the body's size and speeds as props (`height`, `radius`, `eyeHeight`, `speed`, `sprintSpeed`, `swimSpeed`, `swimSprintSpeed`, and `cameraDistance` for third person), so an avatar can match the scale of your world and of the `Person` figures in it:

```tsx
<Player height={1.75} eyeHeight={1.62} speed={4} sprintSpeed={6.5}>
  <Person physics={false} height={1.75} position={[0, -0.875, 0]} />
</Player>
```

The body turns to face the way the avatar travels and holds that heading when it stops (in first person, it turns to the camera at rest). What it is doing is published every physics step in every view as `useWorld().playerMotion`: ground `speed`, `distance` covered, `vertical` speed, `grounded`, the body's `heading`, where the camera looks relative to it (`lookYaw`, `lookPitch`), and in water what it is doing there (`swim`, `immersion`, `submerged`). It's plain numbers written in place, so send it with the position:

```tsx
const { player, playerMotion } = useWorld()
const eye = new Vector3()
setInterval(() => {
  const motion = playerMotion?.current
  if (!player?.current || !motion) return
  player.current.getWorldPosition(eye) // the eyes: `eyeHeight` above the feet
  socket.emit('move', { eye: eye.toArray(), ...motion })
}, 100)
```

On the other side, hand a remote player's latest motion to a `Person` through `PlayerMotionContext`, and turn it by the `heading`. It strides from the same `distance`, swims and dives when that player does, and looks where that player looks, so it matches what they see of their own body:

```tsx
import { PlayerMotionContext } from '@runek/core'

const motion = useRef(remote.motion) // Object.assign(motion.current, msg) as messages arrive
const [x, y, z] = remote.eye
<group position={[x, y - 1.62, z]} rotation={[0, motion.current.heading, 0]}>
  <PlayerMotionContext.Provider value={motion}>
    <Person physics={false} height={1.75} seed={remote.seed} />
  </PlayerMotionContext.Provider>
</group>
```

## Swimming

Open water needs no wiring: an `Ocean`, a `Lake` and a `Pool` publish where their surface is, and the `Player` reads it.

- **Wading.** From the knee up the water slows a walk, easing down to the swimming speed at the waist.
- **Swimming.** Where the still water is over half the avatar's height it floats, its eye just over the surface, riding the swell the water draws. `swimSpeed` (1.5 m/s) is the cruise and `swimSprintSpeed` (2.6 m/s) the pace with the `run` key. It stands again where the water is a little shallower than it started swimming in, so a sloping beach doesn't flip it back and forth.
- **Diving.** Leaving the ground over water at least a body deep, moving, with the feet 0.3 m or more over the surface, is a dive: head first, a glide under the surface, then up. From a standstill the avatar drops in feet first.
- **Going under.** Hold the `dive` control (C by default) and a swimmer goes down at the swimming speed, as far as the bed, steering with the movement keys as it does at the surface. Let go and it floats back up. Held through a dive, it carries on down.
- **Getting out.** A beach walks out. Swimming into a bank, a step or a ledge up to 0.9 m over the surface (a pool's rim, a dock, a jetty's edge) lifts the avatar onto it. Over a wall (a ledge out of the water whose top stands 0.9 m or more over the bed) it hauls itself out, taking about a second. Anything higher, a ship's side, wants a ladder (see below).

A `Person` body does the strokes. Each figure has a seeded habit: most tread water when still, swim breaststroke at a cruise and a front crawl at a sprint; some dog paddle or swim backstroke, some swim butterfly flat out, and some lie back and float when still. `stroke` on a `Person` picks one instead (`'breast'`, `'crawl'`, `'back'`, `'fly'`, `'paddle'`, or `'float'`, which floats still and swims backstroke). It makes an arrow of itself for a dive, pulls and kicks its way along under water, and hauls out hands first, pressing up and bringing a knee onto the top. Every other `Person` follows the same half-height rule on its own: one placed in deep water treads (or floats) at the surface, and a walker swims the stretch of its route that crosses water. A figure swimming on its own body lifts its collider to the surface with it, so the avatar swims into it rather than over it, and walkers steer round one placed in the water. A `Crowd` whose lane runs through water swims that stretch too. `swim={false}` on a `Player` or a `Person` leaves water as something to look at.

`playerMotion.swim` is `'swim'`, `'dive'`, `'glide'`, `'under'` or `null`; `immersion` is how much of the body is under the still water (0 to 1); `submerged` is how far it is below where it floats. While the body hauls itself up over an edge (out of the water, onto a ledge, over a ladder's head), `playerMotion.ledge` is how far its feet still are under the top. A pose source that wants to do the strokes itself adds a `swim(ctx, out)` method beside `update` and reads `ctx.swim`; without one it isn't asked while its figure is in the water, and the built-in strokes play.

## Ladders and ledges

A `Ladder` (and the boarding ladder down a `Ship`'s side, and the one at the end of a `Dock`) publishes where it stands, and the `Player` climbs it with nothing wired per world:

- **Taking hold.** Push at a ladder from in front of it: on the ground, in the air, or swimming up to one that reaches into the water.
- **Climbing.** Pushing at it climbs (1.2 m/s, `climbSpeed`; half again with the `run` key) and pushing away goes down. At the foot a push away steps off onto the ground, or in water lets go into it. The jump key lets go, pushing off.
- **The head.** With a landing behind it (a deck, a roof, a dock), climbing past the head steps over onto the landing. From the landing, walking out over the edge at the head steps back down onto the ladder.
- **Ledges.** A jump at a wall whose top comes within reach of the hands (up to about 1.15 times the avatar's height over its feet) catches the top and pulls the avatar up onto it.

`climb={false}` on the `Player` leaves ladders and ledges alone. `playerMotion.climb` is how far up a ladder the body is, or `null` off one, and a `Person` body climbs hand over hand by it; an app that holds the avatar on a ladder of its own with `PlayerControl.pin` (`climb` on the pin) gets the same climbing cycle. A component of your own becomes climbable with one call (see [the world provider](/docs/the-world-provider)).

A `Person`'s raised collider and every other figure's body are left out of what the avatar climbs and hauls onto.

### The camera in the water

In third person the camera rides higher behind a swimmer, at least 20 degrees over an avatar afloat at the surface, so it looks down at the water instead of skimming it. The mouse and the look keys raise it further. Under water it goes back to following level, and comes down with a diver.

While the camera is below the surface the view is the water's: the world's fog takes the water's color and closes in to how far that water is clear (30 m in an `Ocean`, 16 in a `Lake`, 40 in a `Pool`), and a backdrop of the same color stands in for the sky and whatever lies further off. Looking up, an `Ocean` or a `Lake` shows its underside: the sky's light through a window overhead, the sun where it comes down through the surface, and what floats or stands over the water seen through it. Back above the surface the world's fog is as it was. `underwater={false}` on the `Player` leaves the view alone, and a world with a camera of its own can mount the same helper beside it:

```tsx
import { Underwater } from './runek/player/Underwater'

<World>
  <MyCameraRig />
  <Underwater />
</World>
```

### Splashes and wakes

A body in water marks it. Going in is a splash sized by the fall: a ripple from a walk, rings and thrown drops from a dive. Swimming leaves a ring every half meter, and the line of them opens into a wake; treading water or wading leaves a slow ring now and then. The `Player` draws its own (in first person too) and every other `Person` in water draws its own, as two instanced draws that are made the first time a body is in water and cost nothing before. `Player`'s `seed` sets how its splashes scatter. For a body of your own, `WaterTrail` takes a record you fill each frame:

```tsx
import { WaterTrail } from './runek/water/trail'

// wet: in the water and breaking its surface. y: the water's surface there. fall: speed downward.
const source = useRef({ wet: false, x: 0, y: 0, z: 0, fall: 0 })
<WaterTrail source={source} seed={7} />
```

Not yet: a touch or gamepad button for going under, bubbles, and ledges higher than 0.6 m (a ship's side).

## Seats, ladders and wading

To sit the player down or put them on a ladder, hold the avatar with `pin`. The body turns kinematic, is carried to `feet` and faces `yaw`, and its own movement is off until you let go. Move the spot from frame to frame (up a ladder, say) by calling `pin` again. A carried `Person` sits when the pin says `pose: 'sit'`, and `climb` (the height climbed) reaches a pose source as `PoseContext.climb` for a climbing cycle:

```tsx
const { playerControl } = useWorld()
playerControl?.current?.pin({ feet: [2, 0.45, 1], yaw: Math.PI, pose: 'sit' })
// later: stand up in front of the seat
playerControl?.current?.pin(null, [2, 1.2, 1.6])
```

`limitSpeed` caps how fast the avatar crosses the ground while something slows it (mud, snow, water of your own); `null` lifts the cap. Published water slows a wader by itself. In first person, below a jog, an avatar that backs up or steps aside keeps facing where it looks and publishes the way it travels as `playerMotion.course`, so its body (and other players' copies of it) can backpedal or sidestep. `playerMotion.sag` is how far the capsule has settled under its float spring: add it to the capsule's height when you need where the feet are.

Outside first person the camera stops at walls, floors and roofs, swept through the physics world from the avatar's head. Give a collider `collisionGroups={CAMERA_PASSES}` (from `@runek/components`) to let the camera through it (glass, a stool) while bodies still run into it.

## Your own animation

A `Person` animates itself with a procedural walk cycle. To drive it with something else (a clip library, motion matching, poses off the network), give it a `poseSource`, or put a `PoseSourceContext` around many figures. Each frame the source gets what the figure knows about its motion (`speed`, `distance` walked, `heading`, `grounded`, `vertical`, look direction, `legLength`) and a pose reset to the T-pose, fills it, and returns `true`:

```tsx
import { PoseSourceContext, type PoseSourceFactory } from './runek/Person'

const e = new Euler()
const stroll: PoseSourceFactory = () => ({
  update(ctx, out) {
    const phase = (ctx.distance / (ctx.legLength * 1.6)) * Math.PI * 2
    const swing = Math.sin(phase) * Math.min(ctx.speed / 1.3, 1) * 0.5
    out.rotations.leftUpperArm.setFromEuler(e.set(0, 0, -1.3)) // arms down from the T-pose
    out.rotations.rightUpperArm.setFromEuler(e.set(0, 0, 1.3))
    out.rotations.leftUpperLeg.setFromEuler(e.set(-swing, 0, 0)) // negative x swings forward
    out.rotations.rightUpperLeg.setFromEuler(e.set(swing, 0, 0))
    return true
  },
})

<PoseSourceContext.Provider value={stroll}>{/* every Person below walks this way */}</PoseSourceContext.Provider>
```

A pose names bones as VRM 1.0 does (`hips`, `spine`, `chest`, `leftUpperArm`, `leftLowerLeg` and so on, listed in `HUMANOID_BONES`), each rotation relative to a T-pose facing +Z, plus a `hips` offset in units. The same pose reads the same on every figure, whatever its build. Names a figure has no bone for (`upperChest`, the shoulders) fold into the bones below them, and the toes drop out. Stride from `ctx.distance` rather than time and the feet stay planted at any speed, on a route walker, a figure with an explicit `gait`, or a `Player`'s body.

The authored `pose` still plays over the source while the figure stands (a seated figure sits, `wave` and `drink` take the right arm), and the head still turns to look. Return `false` for a frame to leave the figure to its own walk cycle; removing the source brings it back without a remount. To share clips with a glTF rig, `humanoidFromTPose(root, bones)` measures one standing in T-pose into the same table, and `applyPose` drives it.

## Your own renderer

`<World>` draws with a `WebGLRenderer` unless you pass `renderer`: renderer parameters, an instance, or a function (sync or async) that gets the default parameters and returns a renderer. It goes to R3F's `Canvas` as `gl`, so three's `WebGPURenderer` runs a world like this:

```tsx
import { WebGPURenderer } from 'three/webgpu'

<World
  renderer={async (props) => {
    const renderer = new WebGPURenderer(props)
    await renderer.init()
    return renderer
  }}
>
  {/* … */}
</World>
```

`shadowRate` keeps its meaning under both renderers. Lamps light more under WebGPU: three's tiled lighting shades many point lights at once, so instead of lending a handful of lights to the lamps nearest the view, the world gives every `useLight` point lamp a light of its own (up to `lightBudget.point`, default 1024), and a street of two hundred lamps is lit end to end with no hand-offs as you walk. Spotlights are still lent from `lightBudget.spot`, and a lamp with no `distance` reaches 20 m under tiled lighting, which culls each light by its reach. The tiled lighting code loads only when the renderer is WebGPU. Under WebGPU, components that build their materials from `useMaterial` looks render as they do under WebGL. Those that write their own shaders carry a node (TSL) twin of each one, loaded only when the renderer is WebGPU (so a WebGL world never downloads `three/webgpu`): `Lake`, `Ocean`, `Grass`, `Screen`'s static, `Portal`, `Rift` with its live far view, `Sky` and its stars, `Person` skin, `Sign` text, mirror surfaces (`Floor` `reflect`, `Road` `wet`) and the first-person lens. A few things still differ: a `Rift` doesn't cut away what stands between the carried camera and the far end (`WebGPURenderer` has no global clipping planes), a `Sign`'s soft `glow` halo isn't drawn (its letters are), and `Sky`'s night stars are seeded where drei's are random.

WebGPU applies the renderer's tone mapping to the whole frame, unlit surfaces included, where WebGL leaves a material with `toneMapped: false` alone. Under R3F's default ACES, glowing and unlit surfaces (water, screens, neon) read a little darker in the shadows and softer in the highlights; set `toneMapping` to `NoToneMapping` on the renderer if you need them identical.

A component of your own that writes a shader can do the same: pick the material with `useNodeRenderer()` and load the node half with `lazyModule()`, both from `@runek/core` (see `Lake` and `nodes/water.ts`).

## Light from an HDR image

Components never need an image, but your app can bring one to light the world. Children of `<World>` render inside its canvas, so drei's `<Environment>` works as it does in any React Three Fiber scene:

```tsx
import { Environment } from '@react-three/drei'
import { Suspense } from 'react'
import { LightRig } from './runek/LightRig'

<World lights={false}>
  <Suspense fallback={null}>
    <Environment files="/studio.hdr" environmentIntensity={0.8} />
  </Suspense>
  <LightRig ambient={0} skyColor="#000" groundColor="#000" />
  {/* … */}
</World>
```

- **Keep the `<Suspense>`.** Without one of its own, a file that is still loading holds back the whole world, and the canvas stays blank until it arrives. With it the world shows at once and the light follows.
- **Turn off the fill light.** The image replaces it, and both together wash the scene out. `LightRig` has two: `ambient`, and a sky and ground light that black `skyColor` and `groundColor` switch off. Its sun stays, which is where the shadows come from. The default lights have a fill you can't turn off, hence `lights={false}`.
- **Host the file yourself.** drei's `preset`s load from a CDN.

Most surfaces take the light and reflect it, polished floors and wet roads included. The ones that draw light in their own way don't: `Sky`, the water of `Lake` and `Ocean`, and a `Person` with `style="punk"`, which is black without a sun or a lamp. `background` on `<Environment>` draws the image as the sky, in place of `Sky`. The image doesn't follow the world's `time`, so a world with a day and night needs to change `environmentIntensity`, or the file, itself.

## Your own models

A world file names components, and `registry` says what each name is, so a component of your own sits beside Runek's. It can draw anything, a glTF model included:

```tsx
import { useGLTF } from '@react-three/drei'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { WorldRenderer, type WorldComponentProps } from '@runek/core'
import { Suspense, useMemo } from 'react'
import { registry } from './runek/registry'

function Model({ position, rotation }: WorldComponentProps) {
  const { scene } = useGLTF('/car.glb', false) // false: no Draco decoder from a CDN
  const car = useMemo(() => {
    const copy = scene.clone() // one object can only be in one place
    copy.traverse((part) => {
      part.castShadow = true
      part.receiveShadow = true
    })
    return copy
  }, [scene])
  return (
    <RigidBody type="fixed" colliders={false} position={position} rotation={rotation}>
      <CuboidCollider args={[0.9, 0.7, 2]} position={[0, 0.7, 0]} />
      <primitive object={car} />
    </RigidBody>
  )
}

const Car = (props: WorldComponentProps) => (
  <Suspense fallback={null}>
    <Model {...props} />
  </Suspense>
)

const components = { ...registry, Car } // once, not on every render

<WorldRenderer data={world} registry={components} />
```

`{ "type": "Car", "props": { "position": [4, 0, 0] } }` now places one. Use the name of a Runek component instead (`{ ...registry, Crate: Car }`) and yours draws wherever the world has that one. `<Environment>` goes into a world file the same way, as a component of your own with no `position`, which also keeps it mounted when the world streams.

`runek validate` warns that it doesn't know your component, and passes. A model with a skeleton needs `clone` from `three/examples/jsm/utils/SkeletonUtils.js` in place of `scene.clone()`; to move it with the poses a `Person` uses, see [Your own animation](#your-own-animation).

## Actions near a figure

Give a figure `actions` and a prompt appears over it when the avatar comes close, showing the key bound to each:

```tsx
<World controls={{ talk: ['KeyT'], info: ['KeyI'] }}>
  <Person
    actions={[
      { id: 'talk', label: 'Talk', control: 'talk' },
      { id: 'info', label: 'Info', control: 'info' },
    ]}
    actionRadius={2}
    onAction={(id) => (id === 'talk' ? openChat(agent) : openSheet(agent))}
  />
</World>
```

Only the nearest figure in range shows its prompt and takes the key, so two people standing together never both answer `T`. Keys come through the world's keyboard, so they yield to text fields, `input={false}`, and `paused` like everything else. The prompt reads its key names from the world's `controls`, so remapping `talk` relabels it.

An action without a `control` is pressed with `interact`, which every world binds to E. Anything else can offer actions the same way by wrapping it in `Interactable`:

```tsx
<Interactable actions={[{ id: 'sit', label: 'Sit' }]} onAction={sitDown}>
  <Sofa />
</Interactable>
```

## Conversations your own way

A figure with `dialogue` (see [Conversations](/docs/the-world-provider#conversations)) talks through the world's own panel. To draw conversations in your app's UI instead, turn the panel off and take the open conversation from `onConversation`:

```tsx
const [talk, setTalk] = useState<Conversation | null>(null)

<World dialogue={false} onConversation={setTalk}>…</World>
{talk && (
  <MyDialog
    speaker={talk.speaker}
    text={talk.say}
    answers={talk.choices.map((c) => c.label)}
    onNext={talk.next}
    onAnswer={talk.choose}
    onClose={talk.close}
  />
)}
```

It's called on every line and with `null` when the conversation closes. Inside the world, `useConversation()` reads the same thing. The keys keep working either way: `interact` goes on, digits answer, Escape closes.

Clicking works the same way: a `Book` or a `Bookshelf` book only lights up and takes a click once the avatar is within `reach` of it (3 units from its eyes by default), so a shelf across the room can't be opened from where you stand. With no `Player` mounted, as in an orbit-camera viewer or the editor, everything stays clickable. Your own clickable meshes can follow the same rule with `useReach` from `@runek/core`:

```tsx
const inReach = useReach() // or useReach(2) for a tighter reach
<mesh onClick={(e) => inReach(e.point) && open()} />
```

## The first-person lens

In first person, `Player` draws the world through a gently curved lens instead of the camera's flat projection, and softens the edges of the view the way peripheral vision does (`peripheralBlur`, 0 to turn it off). Like most games, the view follows the canvas's shape rather than its size: 140° across on a 16:9 canvas (set it with `fov`), more across on a wider one (about 160° at 21:9, up to 200°), and less on a narrower one, down to 110°, below which a tall canvas like an upright phone just shows less across. Up to 150° across it draws the world once and warps it; wider (an ultrawide) it draws it three times, so a very wide canvas costs more. It takes over the frame's render while it's on, so a post-processing pass that also renders the scene itself won't combine with it; use third person, or a lower-level effect, if you need one.

Clicks and hovers already follow the lens. If you pin a drei `<Html>` label to something in the world, give it `calculatePosition={useLensPosition()}` from `@runek/core` so it stays on its target near the edges of the view:

```tsx
const labelAt = useLensPosition()
<Html position={[0, 1, 0]} calculatePosition={labelAt}>…</Html>
```
