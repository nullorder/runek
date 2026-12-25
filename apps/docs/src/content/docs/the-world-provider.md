---
title: The World provider
summary: "<World> sets up the canvas, lighting, physics, and controls — every component lives inside it."
category: guide
order: 12
---

`<World>` is the root of every Runek scene. It wires up the React Three Fiber canvas, a default light rig, the Rapier physics world, and keyboard controls, then exposes scene-wide settings to its children through context.

```tsx
import { World } from '@runek/core'
import { Bookshelf } from './runek/Bookshelf'
import { Player } from './runek/Player'

<World>
  <Bookshelf position={[0, 1, 0]} seed={7} />
  <Player />
</World>
```

## What it sets up

- A `<Canvas>` with shadows and a sensible default camera.
- A default **light rig** (ambient + a shadow-casting sun). Turn it off with `lights={false}` to supply your own — e.g. `<LightRig>`, or [an HDR image](/docs/embedding-a-world#light-from-an-hdr-image).
- A Rapier `<Physics>` world. Every component registers its colliders here.
- `KeyboardControls` so `<Player>` (and your own input) work out of the box.

## Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `unit` | `number` | `1` | World scale: `1` unit = 1 meter. Read it via `useWorld()`. |
| `gravity` | `[x, y, z]` | `[0, -9.81, 0]` | Physics gravity. |
| `lights` | `boolean` | `true` | Render the default lights. Set `false` to use your own. |
| `palette` | `Partial<WorldPalette>` | built-in | Override color slots; every component re-themes at once. |
| `luminance` | `Partial<WorldLuminance>` | all `1` | How bright glowing surfaces are, per kind (`screen`, `sign`, `tube`, `lamp`, `flame`). See [Luminance](#luminance). |
| `materials` | `MaterialSlots` | none | Materials of your own for named surfaces (`asphalt`, `glass`, `wood`, …). Code only. See [Material slots](#material-slots). |
| `controls` | `Record<string, string[]>` | built-in | Remap input bindings (action → key codes); serializable. |
| `fog` | `{ color, near, far }` | off | Linear distance fog; pair the color with the sky's horizon. |
| `input` | `boolean` | `true` | Read the keyboard. Set `false` to ignore it, e.g. while a modal is open. |
| `dialogue` | `boolean` | `true` | Draw the conversation panel for figures with `dialogue`. `false` to draw your own (see [Conversations](#conversations)). |
| `onConversation` | `(c: Conversation \| null) => void` | none | The open conversation, on each line, and `null` when it closes. |
| `touch` | `boolean \| { hand }` | shown on touch | On-screen controls for phones and tablets. Unset, they appear once the screen is touched; `false` never, `true` always; `{ hand: 'left' }` mirrors them. See [Touch controls](#touch-controls). |
| `paused` | `boolean` | `false` | Stop rendering and physics until set back to `false`. |
| `lightBudget` | `number \| { point, spot }` | `{ point: 6, spot: 2 }` | Real lights the world lends to its lamps (`useLight` emitters), each frame to the ones that matter most to the view. Under `WebGPURenderer` every point lamp gets its own light, up to `point` (default 1024). |
| `shadowRate` | `number` | `30` | How many times a second shadow maps are redrawn. `Infinity` redraws every frame. |
| `mirrors` | `number \| { planes, scale }` | `2` planes at `0.5` | Reflection planes for mirror surfaces (a `Floor` with `reflect`, a `Road` with `wet`). See [Reflections](#reflections). |
| `zones` | `boolean` | `true` | Hide `<Zone>`s out of sight from the camera. `false` draws every zone (an editor's orbit camera). See [Zones](#zones). |
| `lod` | `number \| { scale, budget }` | `1` | How finely components with detail tiers draw by distance: a scale on their declared distances (`0` keeps everything full), and the most drawn at full detail at once. |
| `batching` | `boolean \| { cell }` | `true` | Merge static parts that share a material into one mesh per material per 20 m cell (or `cell` m). Moving parts and anything inside `<Dynamic>` stay as they are. |
| `dpr` | `number \| [min, max]` | `[1, 1.5]` | Pixel ratio to render at. A range follows the screen's own up to `max` and steps toward `min` while frames run slow. |
| `now` | `() => number` | `Date.now` | The world's wall clock, in epoch milliseconds. Walking figures, trips, live day/night and `Clock` read it; pass a server-synced clock so every player sees the same world. |
| `renderer` | R3F `gl` | WebGL | The renderer to draw with: parameters, an instance, or a (sync or async) factory. See [Embedding a world](/docs/embedding-a-world#your-own-renderer). |
| `debug` | `boolean` | `false` | Draw Rapier collider wireframes. |

## Controls

Input bindings are a world setting, not a hardcode. The defaults move with
WASD and steer the camera with the arrow keys (Left/Right turn, Up/Down look
— in first *and* third person, composing with mouse-drag). Space jumps, Shift
runs, C, held, swims down under water (the `dive` action), and E interacts: it
answers interaction prompts and talks to people (the `interact` action). Override any
subset; the rest keep their defaults:

```tsx
<World controls={{ forward: ['KeyW', 'KeyZ'], leftward: ['KeyA', 'KeyQ'] }}>
  {/* AZERTY-friendly: ZQSD moves too */}
</World>
```

Keys are `KeyboardEvent.code` names. Bind an action to `[]` to disable it, or
add your own action names — they become bindings any component can read with
drei's `useKeyboardControls`. The resolved map is available to components at
`useWorld().controls`. For a completely custom drei map there's still the
low-level `keyboardMap` prop, which wins verbatim when given.

## Touch controls

On a phone or tablet a world draws its controls over the canvas once the screen is touched:

- **A stick under the left thumb.** Put a thumb anywhere in the lower-left of the screen and the stick appears under it. A light push walks slowly, a harder push faster, and a push to the rim runs. Lift the thumb to stop.
- **Looking around.** Drag anywhere else, as with a mouse. Pinch to zoom in third person.
- **Buttons under the right thumb.** Each one presses one of the world's `controls` actions, so it does exactly what that key does: **Jump** always, **Dive** while swimming (hold it), a labelled button such as **Talk** for each action of whatever prompt is showing, and a view switch in the corner when the world binds `view`.

A key press or a mouse move puts the controls away, so a touchscreen laptop used with a keyboard stays clear; the next touch brings them back. Remapping an action relabels nothing on screen, but the button presses the new key. An action bound to `[]` has no button.

```tsx
<World touch={{ hand: 'left' }}>{/* stick on the right, buttons on the left */}</World>
<World touch={false}>{/* never draw them, e.g. when the app has its own */}</World>
```

The controls are only drawn when something in the world uses them: a `Player` claims the stick and its buttons. Your own components can ask for a button too, for one of the world's actions:

```tsx
import { useTouchButton } from '@runek/core'

function Torch() {
  // `torch: ['KeyF']` in the world's controls; the button presses F.
  useTouchButton('torch', { label: 'Torch' })
  return null
}
```

`useTouchShown()` says whether the controls are up (an `Interactable` prompt drops its key caps then), and `useTouchStick()` gives the stick itself for anything else that moves with it. They take `input={false}` and `paused` like the keyboard: nothing shows and nothing stays pressed.

## Conversations

Give a `Person` (or an `Interactable`) `dialogue` and it can be talked to. Near it, its prompt offers **Talk** on `interact` (E). The conversation shows in a panel at the bottom of the world, in the world's `body` font, with the speaker's `label` over it in the palette's `accent`:

```json
{
  "type": "Person",
  "props": {
    "label": "Mara",
    "dialogue": [
      "Oh, a visitor.",
      {
        "id": "ask",
        "say": "Here for the map?",
        "choices": [
          { "id": "map", "label": "I'm here for the map.", "goto": "map" },
          { "id": "bye", "label": "Just looking.", "goto": "end" }
        ]
      },
      { "id": "map", "say": "Third shelf from the window.", "goto": "ask" }
    ]
  }
}
```

- Lines play in order: E, a click or a tap goes on. A line with `choices` waits for an answer, picked with the number keys or a click. An answer's `goto` jumps to a line's `id`, or `"end"`; so does a plain line's, after it's been read. With no `goto`, the next line follows.
- The figure stops and turns to face you while you talk, with a "…" over its head, and walks on afterwards, catching up with its route.
- Walk away (past one and a half times its `actionRadius`) or press Escape and the conversation closes. Talk again and it picks up where it was; once it has reached its end, it starts over.
- One conversation is open at a time: while it is, nobody else's prompt shows.
- `onSelect(choiceId)` hears each answer, and `onDialogue` every step (`open`, `line`, `choice`, `close` with its reason). `runek validate` catches a `goto` that names no line.

## Sharing the page

A world often sits beside ordinary UI: a chat box, a settings form, a modal. Keys typed into a text field (`input`, `textarea`, `select`, or anything `contenteditable`) are left to the page, so typing "wasd" into a form never walks the avatar. To ignore the keyboard entirely, pass `input={false}`. Keys held at that moment are released, and so are keys held when the window loses focus. Mouse look listens on the canvas only, so anything drawn over the canvas already takes the pointer.

When the world isn't on screen (a background tab of your app, a hidden panel), `paused` stops the frame loop and the physics steps so the world costs nothing:

```tsx
<World paused={!visible} input={!modalOpen}>
  {/* … */}
</World>
```

On resume, animations carry on from where they stopped, and anything driven by the wall clock (a walking `Person`) is already where it should be. `WorldRenderer` and `WorldEditor` take both props too.

## The palette

Components default their colors to named slots — `wood`, `wall`, `foliage`, `waterDeep`, and friends — read from context. Override any subset on `<World>` and the whole scene re-themes; explicit color props on a component still win:

```tsx
<World palette={{ wood: '#7a5a40', foliage: '#557d3c' }}>
  <Bookshelf seed={7} />          {/* frame picks up the new wood */}
  <Trees seed={4} />              {/* leaves pick up the new foliage */}
  <Chair color="#222" />          {/* explicit prop beats the palette */}
</World>
```

The full slot list is the `WorldPalette` interface in `@runek/core`.

## Luminance

Glowing surfaces (a screen, neon, a bulb, a flame) are drawn unlit, and how bright each one looks is the world's call, not the component's. `luminance` sets a level per kind of light source, in scene-linear units relative to diffuse white: `1` draws a color at face value, `4` four times brighter. Above 1 a surface goes past what the display shows, which is what feeds bloom when you add a post-processing pass.

| Level | What follows it |
|---|---|
| `screen` | `Screen`, `Monitor`, `Tv`, arcade screens |
| `sign` | a `Sign` with `lit` |
| `tube` | `NeonStrip`, an arcade marquee |
| `lamp` | the bulbs of `Lamp`, `CeilingLight`, `DeskLamp`, `Chandelier`, `PictureLight`, `Lighthouse`, and the shades and glass they light |
| `flame` | `Campfire`, `TikiTorch` |

```tsx
<World luminance={{ lamp: 6, tube: 4, screen: 1.5 }}>
  {/* street lamps outshine neon, neon outshines the shop's screens */}
</World>
```

Every level defaults to `1`, so a world that sets none looks as it always has. Changing one rescales every surface of that kind at once. The light a lamp casts on its surroundings is still its own `intensity` prop. In your own components, read the levels with `useLuminance()` and build the shared material for a glowing color with `glowLook`:

```tsx
import { glowLook, useLuminance, useMaterials } from '@runek/core'

const { tube } = useLuminance()
const m = useMaterials({ core: glowLook('#ffffff', tube), sleeve: glowLook(color, tube) })
```

## Material slots

A component builds every surface from a look of plain colors and numbers, which keeps it asset-free. A look can also name the surface it stands for, its `slot`: a road deck is `asphalt`, a window pane `glass`, a table top `wood`. `materials` answers slots with materials of your own, so one entry changes every surface of that kind in the world, with no component edits:

```tsx
import { MeshPhysicalMaterial, MeshStandardMaterial } from 'three'
import type { MaterialSlots } from '@runek/core'

// Module scope (or useMemo): a new function on every render would make new materials.
const materials: MaterialSlots = {
  // One material for every look naming the slot.
  glass: new MeshPhysicalMaterial({ roughness: 0.05, transparent: true, opacity: 0.3 }),
  // Or a function of the component's look, called once per distinct look.
  asphalt: (look) => new MeshStandardMaterial({ color: look.color, roughness: 0.9, map: asphaltTexture }),
}

<World materials={materials}>…</World>
```

A slot you leave out draws as the component's look says, so removing an entry puts the component's own surface back, and a world that sets none renders exactly as before. The materials you return are yours: the world shares them like any other (the static batcher merges what they draw unless they're transparent) but never disposes them, and any textures they carry are your app's assets, as with a `Screen`'s `texture`. `materials` holds functions, so it lives in code, not in a world file; `WorldRenderer` and `WorldEditor` pass it through like the other runtime props.

| Slot | Surfaces |
|---|---|
| `asphalt` | road decks |
| `concrete` | slabs, kerbs, plinths |
| `stone` | masonry, paving, steps, rock |
| `brick` | brickwork |
| `plaster` | rendered and painted walls |
| `floor` | interior floor finishes |
| `roofing` | roof coverings, thatch |
| `wood` | timber, joinery, wooden furniture |
| `glass` | windows, glass walls and rails |
| `metal.painted` | poles, frames, appliance bodies |
| `metal.bare` | chrome, steel, brass |
| `automotive.paint` | car, cab and bus body paint |
| `fabric` | upholstery, rugs, canvas, sails |
| `leather` | leather upholstery |
| `plastic` | molded plastic: bezels, consoles |
| `ceramic` | tiles, tableware, pots |
| `ground` | soil, terrain, dirt paths |
| `sand` | shores and beaches |
| `foliage` | leaves, hedges |
| `bark` | trunks and branches |

The same list is `MATERIAL_SLOTS` in `@runek/core`. In your own components, add the slot that fits to the look and keep the rest of it complete, since that is what draws when the world doesn't answer:

```tsx
const m = useMaterials({
  deck: { slot: 'asphalt', color: palette.stone, roughness: 1 },
  kerb: { slot: 'concrete', color: palette.wall, roughness: 1 },
})
```

## Reflections

A polished floor or a wet street reflects the world through `useMirrorMaterial`. Drawing the world again for every reflective patch would multiply the cost of everything else, so the world keeps one reflection per surface height and lends it to every surface there: twenty wet paving slabs on one street cost one extra scene render a frame, not twenty. That render runs at half the screen's size, only in frames where one of the surfaces is in view, and never inside another such pass (a `Rift`'s view). A world with no reflective surfaces pays nothing.

`mirrors` caps how many heights reflect at once (default 2: a ground floor and a terrace, say). A surface at a height past the cap draws without its reflection until a slot frees, which happens a few seconds after every surface on a plane leaves the view. `{ planes, scale }` also sets the reflection's size against the screen's; `0` turns reflections off.

```tsx
<World mirrors={{ planes: 1, scale: 0.35 }}>
  <Floor size={[12, 12]} reflect={0.6} />
  <Road position={[0, 0, 10]} wet={0.8} />
</World>
```

In your own components, use it for flat, upward-facing surfaces, with the look you'd give `useMaterial` and a strength from 0 to 1 (at 0 it is `useMaterial(look)`):

```tsx
import { useMirrorMaterial } from '@runek/core'

const material = useMirrorMaterial({ color: palette.floor, roughness: 0.3 }, reflect)
```

Reflections need `WebGLRenderer`; under `WebGPURenderer` these surfaces draw without one. Anything else that draws the world again should run inside `scenePass()` and skip when `inScenePass()` is true, so passes never nest.

## Zones

Walls don't stop the renderer: a room behind one is drawn in full if it's in front of you. Wrap a room in `<Zone>` and say where its openings are, and the world draws it only when you can see into it.

```tsx
import { Zone } from '@runek/core'

<Zone
  id="shop"
  box={[[-4, 0, -3], [4, 3.5, 3]]}
  portals={[{ to: 'outside', at: [0, 1.1, 3], size: [1.2, 2.2], facing: 0 }]}
>
  <Counter position={[0, 0, -1]} />
  <Lamp position={[2, 0, -2]} />
</Zone>
```

- The viewer is in the smallest zone whose `box` holds the camera (or the avatar, when the camera is in none), and sees that zone, then through each portal in view the zone beyond it, two portals deep. Everything else is hidden.
- A portal is an opening in the zone's frame: `at` its center, `size` its `[width, height]`, `to` the zone it opens onto, and `facing` the heading you look through it with from this side (`0` looks along +z, like a `Player`'s `yaw`; `"up"` or `"down"` for a level opening such as an open roof). Declare each opening once; the zone on the other side sees back through it.
- `outside` is everything not in a zone, and is never hidden. Keep a building's shell (what you see from the street) outside its zone and the furnishings inside, or the building vanishes from the skyline while you're elsewhere.
- A hidden zone isn't drawn, casts no shadow, and its lamps get none of the world's lights, so the room you stand in keeps them. It stays mounted, colliders included, and its batches are kept, so walking back in shows it in the same frame. Components inside skip their per-frame work through `useZoneAwake()`.
- Leave `box` out and the zone takes the box of what's inside it once things settle.
- Zones don't split static batches. A batch takes parts from any zones in its cell and draws only the stretches whose zone is in sight, neighbouring zones as one draw, so a zone per room costs no more draw calls than the same rooms left unzoned, however few pieces each holds. The workshop's Street of houses template, a zone per floor, draws within 2% of the unzoned street in the main pass and 11 to 42% fewer shadows.

The library on this site is two zones: the reading room, and the inside of the gallery hall. Facing away from the doorway, the hall's few thousand parts and its dozen lamps cost nothing.

## useWorld()

Components read the shared scale from the provider so they size consistently:

```tsx
import { useWorld } from '@runek/core'

function MyThing() {
  const { unit, palette } = useWorld()
  const width = 2 * unit // 2 meters, whatever the world's scale
  const color = palette.wood // themed with the rest of the world
  // …
}
```

While a `Player` is mounted, `useWorld().player?.current` is its avatar (an `Object3D` at eye
height), so a component can react to where the player *is* rather than where the camera is.
In third person those differ: the camera trails a few meters behind. Read it inside
`useFrame`, and fall back to the camera when it's `null` (no `Player`, e.g. an orbit view).

`useWorld().playerControl?.current` moves the avatar after it has spawned: a checkpoint, fast
travel, a respawn, or a position the server corrected. The camera comes along, so the view
doesn't sweep across the world, and the avatar arrives at rest unless you keep its velocity:

```tsx
const { playerControl } = useWorld()
playerControl?.current?.teleport([0, 2, -12], { yaw: Math.PI })
```

`position` is in world coordinates, like `Player`'s own `position`, and `yaw` (radians, 0 faces
+z) turns the view and the body. The handle is a ref, so keep `playerControl` and call it from
anywhere, a network message handler or a button outside the canvas included. A `Rift` carries
the avatar through the same call.

`useWorld().playerMotion?.current` is what the avatar is doing, in every view: ground `speed`,
`distance` covered, `vertical` speed, `grounded`, the body's `heading`, and where the camera
looks relative to it (`lookYaw`, `lookPitch`). It is written in place after every physics step,
so keep the ref and read it whenever you need it, a network send included. In water it also
says what the body is doing (`swim`: `'swim'`, `'dive'`, `'glide'`, `'under'` or `null`), how
much of it is under (`immersion`, 0 to 1) and how far it is below where it floats
(`submerged`). On a ladder `climb` is how far up it the body is, and while it hauls itself up
over an edge `ledge` is how far its feet still are under the top. The body
`Player` carries reads the same record through `PlayerMotionContext` (see [embedding a
world](/docs/embedding-a-world#several-players-one-world) for feeding a remote copy).

`useWorld().waters` is every body of water a figure can get into: an `Ocean`, a `Lake` and a
`Pool` each publish themselves with `useWater` while mounted. `waterAt(waters, x, top, z)`
answers with the water over a point (its still `level`, the `swell` on it now, and the `body`
of water it is) for something whose highest point is `top`, or `null` where there is none.
`Player` and `Person` ask it every frame, which is all it takes for them to wade, swim and
dive; your own floating crate or boat can ask the same way. A water component of your own
joins in with one call:

```tsx
import { planeWater, useWater } from '@runek/core'

const mesh = useRef<Mesh>(null)
// A flat sheet in the mesh's local X-Y plane, 8 by 5, with a floor 1.2 below it, murky green
// from inside: a camera under it sees 6 units through it.
const water = useMemo(
  () => planeWater(() => mesh.current, [8, 5], { depth: 1.2, color: '#3f6b4f', clarity: 6 }),
  [],
)
useWater(water)
```

`color` and `clarity` are what the water looks like from inside: while a `Player`'s camera is
under the surface, the world's fog takes that color and closes at that distance. Draw the
sheet on both sides (`side: DoubleSide`) so there is a surface to look up at.

`useWorld().ladders` is every ladder a figure can climb: a `Ladder`, a `Ship`'s boarding
ladder and a `Dock`'s each publish themselves with `useLadderBody` while mounted, and the
`Player` takes hold of one it is pushed at. A climbable of your own joins in the same way:

```tsx
import { planeLadder, useLadderBody } from '@runek/core'

const foot = useRef<Group>(null)
// Rails rising along the group's local +Y from its origin, the face looking along +Z: 3 units
// from the foot to the head, where a climber steps off onto the landing behind it.
const ladder = useMemo(
  () => planeLadder(() => foot.current, { height: 3, width: 0.5, rung: 0.3 }),
  [],
)
useLadderBody(ladder)
```

`ladderReach(span, x, y, z)` says how a point stands to a ladder (how far up it, out from its
rungs and across them), for anything else that wants to find one.

`useWorld().materials` holds the world's slot answers (absent when it gives none); `useMaterial` reads it for you.

`useWorld().luminance` holds the resolved levels; `useLuminance()` reads the same with the defaults filled in under a hand-rolled provider.

`useWorld().now()` is the world's clock in epoch milliseconds (`<World now>`, or `Date.now`).
Anything that moves or tells time by the wall clock reads it instead of `Date.now()`.

Next: [the component contract](/docs/the-component-contract) — the rules every component follows.
