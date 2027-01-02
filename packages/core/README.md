# @runek/core

**The runtime behind [Runek](https://runek.nullorder.org) worlds.**

Runek is a source registry of procedural, seeded components for React Three Fiber. You copy a component's source into your project with the [CLI](https://www.npmjs.com/package/@runek/cli), and that source imports this package: the `<World>` provider, the hooks (`useWorld` and others), seeded randomness, and the component contract.

## Install

`npx @runek/cli add <component>` installs this package and everything else the component needs. To install it yourself:

```sh
npm install @runek/core react three @react-three/fiber @react-three/drei @react-three/rapier
```

`leva` is an optional peer dependency. Only `@runek/core/editor` needs it.

## Usage

Pull a few components into your project:

```sh
npx @runek/cli init
npx @runek/cli add player terrain bookshelf
```

Then put them in a `<World>`, which sets up the canvas, lights, physics and controls:

```tsx
import { World } from '@runek/core'
import { Bookshelf } from './runek/Bookshelf'
import { Player } from './runek/Player'
import { Terrain } from './runek/Terrain'

export function FirstWorld() {
  return (
    <World>
      <Terrain size={[40, 40]} />
      <Bookshelf position={[0, 1, 0]} seed={42} fill={0.8} />
      <Player />
    </World>
  )
}
```

## Entry points

| Import | What it has |
|---|---|
| `@runek/core` | `<World>`, the hooks, and the runtime that components use |
| `@runek/core/data` | World data and ground queries, without React, three.js or the physics engine, so it's safe to import from Node |
| `@runek/core/editor` | `<WorldEditor>`, the runtime editor (needs `leva`) |
| `@runek/core/worker` | `serveBuilds`, for the module of a build worker |

## Links

[Docs](https://runek.nullorder.org/docs) · [The World provider](https://runek.nullorder.org/docs/the-world-provider) · [Changelog](https://github.com/nullorder/runek/blob/main/CHANGELOG.md) · [GitHub](https://github.com/nullorder/runek)

MIT © nullorder
