---
title: "Ocean"
summary: "Camera-following animated-shader ocean that reaches the world fog horizon (no textures); sits at the world ground. Its swell is a sum of Gerstner waves you set with `waves`, drawn on a mesh that is dense under the camera with its normal shaded per pixel. A Player or a Person wades in, swims and dives in it, riding the swell that is drawn, and from under it the surface shows the sky's light through a window overhead."
category: component
component: ocean
order: 100
---

## Add it

```bash
npx @runek/cli add ocean
```

Pulls `@react-three/fiber@^9.6.1`, `@runek/core@^0.20.0`, `three@^0.184.0`.

## Use it

```tsx
import { Ocean } from './runek/Ocean'

<Ocean position={[0, 0, 0]} />
```

Or as a node in a world file ([worlds as data](/docs/worlds-as-data)):

```json
{ "type": "Ocean", "props": { "position": [0, 0, 0] } }
```

## Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `position` | `[x, y, z]` |  | Position [x, y, z] in units (1 unit = 1 m, Y-up). |
| `rotation` | `[x, y, z]` | `[0, 0, 0]` | Euler rotation [x, y, z] in radians. |
| `seed` | `number` |  | Accepted for the component contract; this component has no seeded variation yet. |
| `size` | `[number, number]` | `[400, 400]` | Plane size `[width, depth]`, in units. With `follow` on (the default) this patch tracks the camera, so keep it large enough to reach past the world fog. |
| `colorDeep` | `color` | palette `waterDeep` | Defaults to the world palette's `waterDeep` slot. |
| `colorShallow` | `color` | palette `waterShallow` | Defaults to the world palette's `waterShallow` slot. |
| `sunPosition` | `[x, y, z]` | `[80, 30, 40]` | Direction the sun glint comes from; pair with your Sky's `sunPosition`. |
| `waves` | `OceanWave[]` | `[{ "length": 110.21436, "direction": -37.87498, "amplitude": 0.25, "phase": 4.71238898038469 }, { "length": 110.21436, "direction": 37.87498, "amplitude": 0.25, "phase": 4.71238898038469 }, { "length": 100.30333, "direction": 73.30076, "amplitude": 0.25, "phase": 0 }, { "length": 100.30333, "direction": -73.30076, "amplitude": 0.25, "phase": 3.141592653589793 }, { "length": 49.36537, "direction": -45, "amplitude": 0.125, "phase": 4.71238898038469 }]` | The swell, as travelling waves: `length` (crest to crest) and `amplitude` (half the crest to trough) in units, `direction` in degrees in the world's XZ plane (0 runs toward +X, 90 toward -Z, as a `rotation` about +Y turns), `steepness` 0..1 (default 0.4) and a `phase` in radians (default 0). Speeds come from deep-water dispersion, and at most 8 waves are drawn. The default has the lengths, directions and heights of the sea this component always drew. |
| `waveHeight` | `number` | `0.4` | A multiplier on every wave's amplitude (default 0.4). |
| `waveSpeed` | `number` | `0.6` | A multiplier on the swell's clock (default 0.6): slows the sea without changing its shape. |
| `segments` | `number` | `160` | Quads per side of the near mesh (default 160). Its vertices are dense under the camera and coarse at the rim, where the far water is shaded instead. |
| `follow` | `boolean` | `true` | Track the camera horizontally for an endless sea (default true). Set false to pin it. |

### `OceanWave`

| Prop | Type | Default | Description |
|---|---|---|---|
| `length` | `number` | **required** | Crest-to-crest length, in units. |
| `direction` | `number` | **required** | Direction of travel in the world's XZ plane, in degrees: 0 runs toward +X, 90 toward -Z, the way a `rotation` about +Y turns. |
| `amplitude` | `number` | **required** | Half the crest-to-trough height, in units at `waveHeight` 1. |
| `steepness` | `number` |  | Gerstner steepness, 0..1 (default 0.4): how far a crest leans over the trough beside it. |
| `phase` | `number` |  | Phase offset in radians (default 0), so the crests don't all line up into one wall. |

## Registry manifest

<a class="manifest-card" href="https://runek.nullorder.org/r/components/ocean.json">
<span class="manifest-card__label">registry manifest</span>
<span class="manifest-card__path">/r/components/ocean.json</span>
<span class="manifest-card__hint">Self-contained JSON: inlined source plus resolved dependencies, exactly what <code>runek add ocean</code> fetches.</span>
</a>

Browse the whole catalog in the **[gallery →](/gallery)**.
