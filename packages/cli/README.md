# runek

**Procedural 3D components for React Three Fiber — pull the source, own the world.**

[Runek](https://runek.nullorder.org) is a source registry of procedural, seeded R3F components ("shadcn for 3D worlds"). Every component — a bookshelf, a lake, a whole house — generates its geometry from props and a `seed`. No models, no textures, no CDN. This CLI copies editable component **source** into your project; you own the files.

## Usage

```sh
npx @runek/cli init                          # write runek.config.json + the install dir
npx @runek/cli add player terrain bookshelf  # pull source + deps into your project
npx @runek/cli diff                          # what the registry changed, and what you did
npx @runek/cli update --core latest          # re-pull components, merging in your edits
npx @runek/cli list                          # browse the catalog
npx @runek/cli info bookshelf                # props, defaults, deps, and examples for one component
npx @runek/cli validate public/world.json    # check types, props, and values in a world file
npx @runek/cli check-world public/world.json # find buried and floating nodes
npx @runek/cli preview public/world.json     # a workshop link that opens the world in the browser
npx @runek/cli skill                         # install the Runek skill for coding agents
npx @runek/cli mcp                           # read-only MCP server for agent clients (stdio)
```

`add` resolves registry dependencies recursively (`house` pulls its walls, floor, roof, door, and window), writes the source verbatim (components import the published `@runek/core`), and installs the npm packages the components need via your detected package manager. It records what it wrote in `runek.lock.json`, so `update` can later merge the registry's changes with your edits instead of overwriting them ([docs](https://runek.nullorder.org/docs/cli#update)).

`list`, `info`, `diff`, `validate`, and `check-world` take `--json` for scripts and agents. Agent clients can instead start `runek mcp`, which serves the same lookups and checks as read-only MCP tools: `claude mcp add runek --scope project -- npx -y @runek/cli mcp` ([docs](https://runek.nullorder.org/docs/mcp)).

Then compose a world:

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

Same `seed` → same world, every time.

## Options

```
--registry <url|path>   Registry base (default: https://runek.nullorder.org/r)
--core <version|latest> Use the registry for this @runek/core (default: the project's)
--dir <path>            Install directory (default: src/runek)
--overwrite             Overwrite files that already exist
--no-install            Print the dependency install command instead of running it
--strict                (validate, check-world) exit non-zero on warnings / anything found
--fix                   (check-world) write the suggested Y values into the file
--tolerance <units>     (check-world) allowed gap before flagging (default 0.08)
--json                  (list, info, validate, check-world) machine-readable output
--out <path>            (skill) where to write the skill (default: .claude/skills/runek/SKILL.md)
--open                  (preview) open the link in your browser
--cwd <path>            (mcp) project root (default: the directory it starts in)
-v, --version           Print the CLI version
```

Full reference: [runek.nullorder.org/docs/cli](https://runek.nullorder.org/docs/cli).

## Links

[Docs](https://runek.nullorder.org/docs) · [Component gallery](https://runek.nullorder.org/gallery) · [Walk the library](https://runek.nullorder.org/library) · [GitHub](https://github.com/nullorder/runek)

MIT © nullorder
