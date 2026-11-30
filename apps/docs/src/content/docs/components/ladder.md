---
title: "Ladder"
summary: "A climbable ladder (steel, timber or rope): the Player takes hold by pushing at it, climbs, and steps over its head onto the landing behind; one reaching into water is climbed out of it. Instanced rungs, one slab collider."
category: component
component: ladder
order: 100
---

## Add it

```bash
npx @runek/cli add ladder
```

Pulls `@react-three/rapier@^2.2.0`, `@runek/core@^0.19.1`, `three@^0.184.0`.

## Use it

```tsx
import { Ladder } from './runek/Ladder'

<Ladder position={[0, 0, 0]} height={3} rails={0.9} seed={1} />
```

Or as a node in a world file ([worlds as data](/docs/worlds-as-data)):

```json
{ "type": "Ladder", "props": { "position": [0, 0, 0], "height": 3, "rails": 0.9, "seed": 1 } }
```

## Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `height` | `number` | `3` | From the foot to the head, along the rails, in units: the head is where a climber steps off onto the landing behind it. |
| `width` | `number` | `0.5` | Between the rails, in units. |
| `rung` | `number` | `0.3` | From one rung to the next, in units. |
| `lean` | `number` | `0` | How far the head leans back from upright, in radians, toward local −Z (a ladder propped against a wall). 0 stands it upright, as one fixed to a wall or a hull. |
| `rails` | `number` | `0` | How far the rails rise over the head, in units: handholds for stepping off and on. |
| `kind` | `"metal" \| "wood" \| "rope"` | `"metal"` | Steel tube, timber, or rope sides with wooden rungs. |
| `color` | `color` |  | Rails and rungs; defaults to the world palette's `metal` or `wood`. |
| `collider` | `boolean` | `true` | Solid, so it stands in the way. The ladder can be climbed either way. |
| `position` | `[x, y, z]` | `[0, 0, 0]` | Position [x, y, z] in units (1 unit = 1 m, Y-up). |
| `rotation` | `[x, y, z]` | `[0, 0, 0]` | Euler rotation [x, y, z] in radians. |
| `seed` | `number` | `1` | Seed for the deterministic variation: same seed, same result. |

## Registry manifest

<a class="manifest-card" href="https://runek.nullorder.org/r/components/ladder.json">
<span class="manifest-card__label">registry manifest</span>
<span class="manifest-card__path">/r/components/ladder.json</span>
<span class="manifest-card__hint">Self-contained JSON: inlined source plus resolved dependencies, exactly what <code>runek add ladder</code> fetches.</span>
</a>

Browse the whole catalog in the **[gallery →](/gallery)**.
