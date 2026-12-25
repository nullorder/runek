---
title: "Road"
summary: "A paved street: a flat stone deck with low kerbs, draped on the ground like Path, with optional lane markings, concrete joints and tyre-polished wear; decorative (no collider)."
category: component
component: road
order: 100
---

## Add it

```bash
npx @runek/cli add road
```

Pulls `@runek/core@^0.20.0`, `three@^0.184.0`.

## Use it

```tsx
import { Road } from './runek/Road'

<Road position={[0, 0, 0]} lanes={2} joints={4.5} wear={0.5} seed={1} />
```

Or as a node in a world file ([worlds as data](/docs/worlds-as-data)):

```json
{ "type": "Road", "props": { "position": [0, 0, 0], "lanes": 2, "joints": 4.5, "wear": 0.5, "seed": 1 } }
```

## Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `length` | `number` | `12` | Length along local Z, in units. |
| `width` | `number` | `3` | Width along local X, in units. |
| `color` | `color` |  | Deck color; defaults to the palette's `stone`. |
| `kerbColor` | `color` |  | Kerb color; defaults to the palette's `woodDark`. |
| `wet` | `number` | `0` | How wet the deck is, 0 (dry, the default) to 1 (standing water): it darkens and reflects the street, through the world's shared mirror for its height. |
| `lanes` | `number` | `0` | Lanes marked on the deck, 0 (none, the default) or more: a solid edge line inside each kerb and a dashed line between lanes, a lane's width being the deck's width over this. |
| `paint` | `color` | `"#ece6da"` | The lane and edge paint; defaults to a worn off-white. |
| `joints` | `number` | `0` | A concrete panel's length in units, 0 (none, the default): transverse joints across the deck, a shade and a slight wander a panel, and a longitudinal joint along each lane line. |
| `wear` | `number` | `0` | How worn the deck is, 0 (as laid, the default) to 1 (neglected): tyre-polished wheel paths in each lane, oil between them, and chipped, faded markings, all moved by `seed`. |
| `position` | `[x, y, z]` | `[0, 0, 0]` | Position [x, y, z] in units (1 unit = 1 m, Y-up). |
| `rotation` | `[x, y, z]` | `[0, 0, 0]` | Euler rotation [x, y, z] in radians. |
| `seed` | `number` | `0` | Seed for the deterministic variation: same seed, same result. |

## Registry manifest

<a class="manifest-card" href="https://runek.nullorder.org/r/components/road.json">
<span class="manifest-card__label">registry manifest</span>
<span class="manifest-card__path">/r/components/road.json</span>
<span class="manifest-card__hint">Self-contained JSON: inlined source plus resolved dependencies, exactly what <code>runek add road</code> fetches.</span>
</a>

Browse the whole catalog in the **[gallery →](/gallery)**.
