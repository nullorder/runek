---
title: "Interactable"
summary: "Wrap anything to make it something the player can act on: walk within range and a prompt shows its actions with the keys the world binds to them; press one and onAction gets its id. Only the nearest in range takes the key, and keys yield to text fields."
category: component
component: interactable
order: 100
---

## Add it

```bash
npx @runek/cli add interactable
```

Pulls `sign`, `@react-three/drei@^10.7.7`, `@runek/core@^0.20.0`, `three@^0.184.0`.

## Use it

```tsx
import { Interactable } from './runek/Interactable'

<Interactable position={[0, 0, 0]} />
```

Or as a node in a world file ([worlds as data](/docs/worlds-as-data)):

```json
{ "type": "Interactable", "props": { "position": [0, 0, 0] } }
```

## Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `actions` | `InteractionAction[]` | `[]` | What the player can do here. Each is pressed with a world `controls` action: `interact` (E) unless it names another (declare that one in the world: `controls: { read: ['KeyR'] }`). |
| `radius` | `number` | `2` | How close the avatar must come for the prompt to show, in units. |
| `promptHeight` | `number` | `1.4` | Height of the prompt above the origin, in units. |
| `onAction` | `function` (code only) |  |  |
| `dialogue` | `string \| dialogue[]` |  | Lines it says when talked to (a signpost, a terminal): as `Person`'s `dialogue`, shown in the world's panel, with a Talk action on `interact`. |
| `speaker` | `string` |  | The speaker's name in the panel. |
| `onSelect` | `function` (code only) |  | An answer was picked in the conversation: its `id`. |
| `onDialogue` | `function` (code only) |  | Everything that happens in the conversation. |
| `children` | `node` (code only) |  |  |
| `position` | `[x, y, z]` | `[0, 0, 0]` | Position [x, y, z] in units (1 unit = 1 m, Y-up). |
| `rotation` | `[x, y, z]` | `[0, 0, 0]` | Euler rotation [x, y, z] in radians. |
| `seed` | `number` |  | Accepted for the component contract; this component has no seeded variation yet. |

### `InteractionAction`

| Prop | Type | Default | Description |
|---|---|---|---|
| `id` | `string` | **required** | Passed back to `onAction`. |
| `label` | `string` | **required** | Shown in the prompt, e.g. `Talk`. |
| `control` | `string` |  | The world `controls` action that triggers it. Default `interact` (E); name your own and declare it in the world's `controls` (`talk: ['KeyT']`). The prompt shows the key bound to it, so a remap relabels it. |

### `Interactable.dialogue`

| Prop | Type | Default | Description |
|---|---|---|---|
| `say` | `string` | **required** | The words. |
| `id` | `string` |  | A name for this line, for an answer's `goto`. |
| `choices` | `DialogueChoice[]` |  | Answers to pick from; the conversation waits until one is picked. |
| `goto` | `string` |  | Where to go after this line (one without answers): a line's `id`, or `"end"`. Unset: the next line. |

### `DialogueChoice`

| Prop | Type | Default | Description |
|---|---|---|---|
| `id` | `string` | **required** | Reported to `onSelect` when picked. |
| `label` | `string` | **required** | What the player says, shown on the button. |
| `goto` | `string` |  | The `id` of the line to go to, or `"end"`. Unset: the line after this one. |

## Registry manifest

<a class="manifest-card" href="https://runek.nullorder.org/r/components/interactable.json">
<span class="manifest-card__label">registry manifest</span>
<span class="manifest-card__path">/r/components/interactable.json</span>
<span class="manifest-card__hint">Self-contained JSON: inlined source plus resolved dependencies, exactly what <code>runek add interactable</code> fetches.</span>
</a>

Browse the whole catalog in the **[gallery →](/gallery)**.
