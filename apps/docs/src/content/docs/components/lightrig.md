---
title: "LightRig"
summary: "Sun + hemisphere/ground fill with shadow configuration."
category: component
component: lightrig
order: 100
---

## Add it

```bash
npx @runek/cli add lightrig
```

Pulls `@runek/core@^0.20.0`, `three@^0.184.0`.

## Use it

```tsx
import { LightRig } from './runek/LightRig'

<LightRig position={[0, 0, 0]} />
```

Or as a node in a world file ([worlds as data](/docs/worlds-as-data)):

```json
{ "type": "LightRig", "props": { "position": [0, 0, 0] } }
```

## Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `seed` | `number` |  | Accepted for the component contract; this component has no seeded variation yet. |
| `sunPosition` | `[x, y, z]` |  |  |
| `sunColor` | `color` |  |  |
| `sunIntensity` | `number` |  |  |
| `ambient` | `number` |  |  |
| `ambientColor` | `color` |  | Colour of the ambient light, to tint the fill that keeps shadowed faces from going flat black. |
| `hemisphere` | `number` |  | Intensity of the hemisphere light. By default it follows the time of day. |
| `skyColor` | `color` | `"#bcd4ff"` |  |
| `groundColor` | `color` | `"#4a4030"` |  |
| `shadows` | `boolean` | `true` |  |
| `shadowRange` | `number` | `30` | Half-extent of the shadow camera frustum, in units. |
| `moon` | `moon` |  | The night's light source. After dark the directional light shines from `direction` (a unit vector toward the moon) instead of from the sun below the horizon, at a strength that follows `light` (0 to 1, say by the moon's phase and height). Moonlight keeps its tint. By day it does nothing. |

### `LightRig.moon`

| Prop | Type | Default | Description |
|---|---|---|---|
| `direction` | `[x, y, z]` | **required** |  |
| `light` | `number` | **required** |  |

## Registry manifest

<a class="manifest-card" href="https://runek.nullorder.org/r/components/lightrig.json">
<span class="manifest-card__label">registry manifest</span>
<span class="manifest-card__path">/r/components/lightrig.json</span>
<span class="manifest-card__hint">Self-contained JSON: inlined source plus resolved dependencies, exactly what <code>runek add lightrig</code> fetches.</span>
</a>

Browse the whole catalog in the **[gallery →](/gallery)**.
