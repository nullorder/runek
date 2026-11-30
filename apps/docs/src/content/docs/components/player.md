---
title: "Player"
summary: "First/third-person character controller (ecctrl wrapper). WASD moves; mouse-drag or the arrow keys steer the camera in either view. The body it carries turns to face the way it walks, and its motion (speed, distance, heading, jumps, where the camera looks) is published every frame for that body and for net code. In open water (an Ocean, a Lake, a Pool) it wades, swims where the water is over half its height, dives when it leaves the ground over deep water, swims down under the surface while the `dive` control is held, and climbs out onto a bank or a low ledge. Its third-person camera rides higher over a swimmer, the view turns to the water's color and fog while the camera is under the surface, and it leaves splashes, ripples and a wake. Reads the world's `avatar` setting for its default view and the world's `controls` for key bindings."
category: component
component: player
order: 100
---

## Add it

```bash
npx @runek/cli add player
```

Pulls `@react-three/drei@^10.7.7`, `@react-three/fiber@^9.6.1`, `@react-three/rapier@^2.2.0`, `@runek/core@^0.19.0`, `ecctrl@^1.0.97`, `three@^0.184.0`.

## Use it

```tsx
import { Player } from './runek/Player'

<Player position={[0, 0, 0]} seed={1} />
```

Or as a node in a world file ([worlds as data](/docs/worlds-as-data)):

```json
{ "type": "Player", "props": { "position": [0, 0, 0], "seed": 1 } }
```

## Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `position` | `[x, y, z]` | `[0, 3, 0]` | Where the avatar starts: the middle of its capsule, in units. It waits there until the ground under it has loaded. Ground within 4 meters below is ground it starts standing on, at rest; from higher up, or over water, it drops in. |
| `seed` | `number` | `1` | Sets how the avatar's splashes scatter. |
| `view` | `"first" \| "third" \| "overhead"` |  | Camera view: `first` (through the avatar's eyes), `third` (behind it), or `overhead` (high above at a fixed tilt, following it; scroll zooms, WASD walks relative to the screen). Unset defers to the world default (`<World avatar>`); falls back to first-person. An explicit value here always wins. A world `view` control (e.g. `controls: { view: ['KeyV'] }`) cycles the three at runtime. |
| `yaw` | `number` | `0` | Initial camera yaw in radians (0 faces +z). |
| `height` | `number` | `1.3` | How tall the avatar is, feet to crown, in meters: the length of its capsule. |
| `radius` | `number` | `0.3` | The capsule's radius, in meters. |
| `eyeHeight` | `number` |  | Eye height above the feet, in meters: where the first-person camera sits, what the third-person camera turns about, and what others look at when they look at the player. Unset, just under the top of the capsule as it floats (about 1.4 at the default size). |
| `speed` | `number` | `2.5` | Top walking speed, in meters per second. |
| `sprintSpeed` | `number` | `5` | Top speed while the `run` key is held, in meters per second. |
| `swim` | `boolean` | `true` | Swim in open water (an `Ocean`, a `Lake`, a `Pool`). Water slows a walk from the knee up; where it is over half the avatar's height the avatar floats at the surface and swims, leaving the ground over deep water is a dive, and holding the world's `dive` control (C) swims down under the surface. False leaves water as something to look at: the avatar walks the bed under it. |
| `swimSpeed` | `number` | `1.5` | Top swimming speed, in meters per second. Never faster than `speed`. |
| `swimSprintSpeed` | `number` | `2.6` | Top swimming speed while the `run` key is held, in meters per second: a front crawl on a `Person` body. Never faster than `sprintSpeed`. |
| `climb` | `boolean` | `true` | Climb ladders (a `Ladder`, a `Ship`'s side): push at one to take hold, push at it to climb and away to go down, the jump key to let go; at its head the avatar steps over onto the landing behind. A jump at a wall whose top comes within reach of the hands pulls the avatar up onto it. False leaves ladders as something to look at. |
| `climbSpeed` | `number` | `1.2` | How fast the avatar goes up and down a ladder, in meters per second; half again with the `run` key. |
| `underwater` | `boolean` | `true` | The view from under water: while the camera is below the surface of an `Ocean`, a `Lake` or a `Pool`, the world is fogged with the water's color, as far as the water is clear. False leaves the view as it is above. |
| `cameraDistance` | `number` | `5` | How far behind the avatar the third-person camera starts, in meters; scrolling zooms from there. |
| `fov` | `number` | `140` | How wide the first-person view is, in degrees across, on a 16:9 screen. The default, 140, takes in most of what both eyes see, so the world wraps around you instead of sitting behind a window. Like most games it follows the screen's shape, not its size: a wider screen (an ultrawide or curved monitor) keeps the same angle top to bottom and sees more across, up to 200°; a narrower one sees less across, down to 110°, then holds that and opens up top to bottom, until a tall phone screen just shows less across. It is drawn through a gently curved (Panini) lens: true to life straight ahead, the sides squeezed in rather than stretched as a flat camera would. Third-person and overhead keep the world camera's own lens. |
| `peripheralBlur` | `number` | `4` | How blurred the very edge of the first-person view is, in CSS pixels, easing to sharp toward the centre the way peripheral vision does; turn to look at something and it comes into focus. 0 turns it off. |
| `children` | `node` (code only) |  | Custom avatar visual, replacing the default capsule. Size it to the capsule envelope (`height` tall, centered at the character origin, so feet go at y = -height / 2: -0.65 at the default size); the Player lowers it onto the ground beneath the floating capsule and turns it to face the way it travels (in first person, the camera's way when it stops). It is hidden in first-person view. A `Person` here walks in step with the avatar, swims and dives with it, and looks where the camera looks. In world JSON, nest it as a child node of the Player. |

## Migrate

**v0.18.0 → v0.19.0.** Open water (`Ocean`, `Lake`, `Pool`) is no longer only something to look at. The avatar slows as it wades in from the knee up, swims where the water is over half its height, dives when it leaves the ground over deep water, and is lifted out onto a bank or a low ledge it swims into. Pass `swim={false}` to walk the bed under the water as before.

<div class="migration">
<div class="migration__col">
<div class="migration__tag">v0.18.0</div>

```tsx
<Player />
```

</div>
<div class="migration__col migration__col--after">
<div class="migration__tag">v0.19.0</div>

```tsx
// On its feet under the water, as in 0.18
<Player swim={false} />
```

</div>
</div>

- A world that calls `playerControl.limitSpeed` to slow the avatar in water can stop: published water does it.
- A `Player` vendored before 0.19 never swims, and its body stays on its feet, whatever the water does.

## Registry manifest

<a class="manifest-card" href="https://runek.nullorder.org/r/components/player.json">
<span class="manifest-card__label">registry manifest</span>
<span class="manifest-card__path">/r/components/player.json</span>
<span class="manifest-card__hint">Self-contained JSON: inlined source plus resolved dependencies, exactly what <code>runek add player</code> fetches.</span>
</a>

Browse the whole catalog in the **[gallery →](/gallery)**.
