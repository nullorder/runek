---
title: "Vehicle"
summary: "A parked vehicle: a seeded car, cab or city bus with spoked wheels in arch cut-outs, framed lamps, indicators and glazed window bays. A pure `build` with one cuboid collider, so a streamed world can place hundreds; with `lit` its lenses and cab sign glow at the world's luminance and the light pool lends it one headlamp spot."
category: component
component: vehicle
order: 100
---

## Add it

```bash
npx @runek/cli add vehicle
```

Pulls `@runek/core@^0.20.0`.

## Use it

```tsx
import { Vehicle } from './runek/Vehicle'

<Vehicle position={[0, 0, 0]} kind="taxi" lit={true} seed={1} />
```

Or as a node in a world file ([worlds as data](/docs/worlds-as-data)):

```json
{ "type": "Vehicle", "props": { "position": [0, 0, 0], "kind": "taxi", "lit": true, "seed": 1 } }
```

## Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `position` | `[x, y, z]` | `[0, 0, 0]` | Position [x, y, z] in units (1 unit = 1 m, Y-up). |
| `rotation` | `[x, y, z]` | `[0, 0, 0]` | Euler rotation [x, y, z] in radians. |
| `kind` | `"car" \| "taxi" \| "bus"` | `"car"` | Which vehicle to park: a private car, a cab, or a city bus. |
| `paint` | `color` | palette `metal` | Body paint; defaults to the world palette's `metal` slot for a car or cab, and `fabric` for a bus. |
| `livery` | `color` | palette `accent` | The second body colour; defaults to the world palette's `accent` slot for a cab's belt and roof, and `wall` for a bus's waist stripe. |
| `lit` | `boolean` | `false` | Lamps on: the lenses glow, a cab's sign and a bus's windows with them, and the world's light pool lends the vehicle one headlamp spot. |
| `seed` | `number` | `1` | Seed for the deterministic variation: same seed, same vehicle. |

## Registry manifest

<a class="manifest-card" href="https://runek.nullorder.org/r/components/vehicle.json">
<span class="manifest-card__label">registry manifest</span>
<span class="manifest-card__path">/r/components/vehicle.json</span>
<span class="manifest-card__hint">Self-contained JSON: inlined source plus resolved dependencies, exactly what <code>runek add vehicle</code> fetches.</span>
</a>

Browse the whole catalog in the **[gallery →](/gallery)**.
