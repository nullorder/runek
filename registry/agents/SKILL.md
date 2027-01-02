---
name: runek
description: Build procedural 3D worlds for React Three Fiber with Runek. Use whenever a project has runek.config.json, a src/runek/ folder, @runek/core in package.json, or a *.world.json file, or when the user asks to add Runek components, compose or edit a Runek world, place 3D props, terrain, buildings, people or water in a walkable R3F scene, or fix a world that renders wrong (missing, buried, floating, or misnamed components).
---

# Runek

Runek is a source registry of procedural 3D components for React Three Fiber. The CLI copies a component's TypeScript source into the project (default `src/runek/`); the source imports the small runtime `@runek/core` from npm. Every component builds its geometry from props plus a `seed`, so a whole world is plain JSON.

Docs index: https://runek.nullorder.org/llms.txt (every page is also Markdown: add `.md` to its URL).

## Workflow

If the `runek` MCP tools are available (`search_components`, `get_component`, `validate_world`, `check_world`, `preview_world`, `outdated`), use them for steps 1, 4 and 5 instead of the CLI: same answers, structured. They only read; installing is still `npx @runek/cli add`. To add them: `claude mcp add runek --scope project -- npx -y @runek/cli mcp` (other clients: https://runek.nullorder.org/docs/mcp.md).

1. **Discover.** `npx @runek/cli list --json` for the catalog, `npx @runek/cli info <name>` for one component's props, types, defaults and an example. Never guess prop names: use only what `info` or https://runek.nullorder.org/r/props.json lists.
2. **Install.** `npx @runek/cli init` once, then `npx @runek/cli add <name...>`. It pulls dependent components as source and installs npm packages (`--no-install` prints the command instead). The CLI reads the registry for the project's installed `@runek/core`, so `list` and `info` show what that version has. If a component is only in a newer release, `add` says so: ask the user before passing `--core latest`, since it also upgrades `@runek/core`. Commit `runek.lock.json` with the source; it records what was installed.
3. **Compose.** Write the world as JSON (below), or as JSX inside `<World>` from `@runek/core`. Render JSON with `<WorldRenderer data={parseWorld(text)} registry={{ Bench, Sky, ... }} />`, where the registry keys are the node `type`s.
4. **Check.** `npx @runek/cli validate world.json` (unknown types and props, wrong value types, with suggestions), then `npx @runek/cli check-world world.json --fix` (snaps buried or floating nodes to the ground). Both accept `--json` and `--strict`. Fix every reported issue before moving on.
5. **Preview.** `npx @runek/cli preview world.json` prints a workshop link with the world loaded, for a person to walk and tune.

To update components, run `npx @runek/cli diff` (or `outdated` over MCP) to see what changed, then `npx @runek/cli update` (`--core latest` to upgrade `@runek/core` too; ask the user first). It merges the registry's changes with edits made to the component files. Resolve any `<<<<<<< yours` / `>>>>>>> registry` conflict markers it reports before updating again; existing unresolved markers cause `diff` and `update` to exit 1. Then typecheck. Never re-add components with `--overwrite` to upgrade: that drops the edits.

## World format

```json
{
  "$schema": "https://runek.nullorder.org/r/world.schema.json",
  "version": 1,
  "nodes": [
    { "type": "Sky" },
    { "type": "LightRig" },
    { "type": "Terrain", "props": { "size": [80, 80], "seed": 3 } },
    { "type": "Bench", "anchor": "ground", "props": { "position": [2, 0, -4], "rotation": [0, 1.5708, 0] } },
    { "type": "Player", "props": { "position": [0, 2, 6] } }
  ]
}
```

- `type` is the PascalCase title (`Bookshelf`); `add` takes the lowercase name (`bookshelf`). `Group` is a built-in container for `children`; `Zone` is one the world hides while it can't be seen (`{ id, box, portals }`, see below).
- Node keys are only `type`, `id`, `anchor`, `props`, `children`. Every component prop goes under `props`.
- World-level keys: `version` (always 1), `meta`, `unit`, `gravity`, `ground`, `time` ("HH:MM"), `timezone`, `avatar` ("first" | "third" | "overhead"), `controls`, `touch` (`false` to hide the on-screen touch controls, `{ "hand": "left" }` to mirror them; unset, they appear on a touch screen), `palette`, `fonts` (`display`, `body`, and `fallback`: a URL or a list, for text the role font can't draw), `stream` (`true` or `{ radius, cell, build, instance }`: mount only nodes near the viewer, for dense worlds; composites placed in one need `bounds`), `lod` (a number scaling detail distances, or `{ scale, budget }`), `luminance` (glow levels `screen`, `sign`, `tube`, `lamp`, `flame`; 1 is face value), `fog`, `nodes`.
- Rooms: wrap a room's contents in a `Zone` node (`{ "type": "Zone", "props": { "id": "shop", "portals": [{ "to": "outside", "at": [0, 1.1, 3], "size": [1.2, 2.2], "facing": 0 }] }, "children": [...] }`) and the world skips drawing and lighting it while no portal into it is in view. `facing` is the heading you look through the opening with from inside (`"up"` for an open roof); `"outside"` is everything not in a zone. Keep a building's outer walls outside its zone so it stays on the skyline.

## Conventions

- 1 unit = 1 meter, Y up, rotations in radians (`[x, y, z]`).
- `seed` is an integer: same seed, same geometry. Change it to vary, keep it to lock. Components marked `"seeded": false` in props.json look the same for every seed.
- `"anchor": "ground"` makes `position[1]` a height above the terrain at that spot; `"surface"` stands on the highest thing there (dock, floor). Prefer anchoring over guessing heights on uneven terrain.
- Leave colors unset to follow the world `palette`; set a CSS color string to override.
- Callbacks, React children, and live three.js objects (a `Screen`'s `texture`) are code only; they cannot appear in JSON.
- Components are owned source: edit them in `src/runek/` when a prop is not enough. Keep them deterministic (geometry from props and `seed` only, no `Math.random`, no binary assets).
- When editing or writing a component, follow the world's render rules (`@runek/core`): static materials come from `useMaterial({ color, roughness })` and are shared, so never change one in place (give a recognizable surface its `slot`, e.g. `slot: 'asphalt'`, so an app's `<World materials>` can swap it); parts moved or reshaped after mount go inside `<Dynamic>`; light comes from `useLight({ color, intensity, distance })` with its `ref` placed where it shines, never a `<pointLight>`. A reflective surface uses `useMirrorMaterial(look, strength)`, never its own render of the scene. Outside `<World>` (your own `<Canvas>`), wrap the scene in `<LightBudget>` or lamps give no light, and in `<MirrorPlanes>` for reflections. Anything that moves or tells time by the wall clock reads `useWorld().now()`, never `Date.now()`, so a world given a shared clock (`<World now>`) stays in sync.
- To make a `Person` (or `Interactable`) talk, give it `dialogue`: an array of lines, each a string or `{ "say", "id", "choices": [{ "id", "label", "goto" }], "goto" }`; `goto` names a line `id` or `"end"`. The world's panel shows it and E (`interact`) starts it; `runek validate` checks every `goto`. Interaction actions need no `control`: they default to `interact`.
- `<World>` batches static parts onto `BATCHED_LAYER`: a raycaster of your own must `raycaster.layers.enable(BATCHED_LAYER)` to hit them (pointer events already do).

## Reference

- Agents guide: https://runek.nullorder.org/docs/for-agents.md
- Prop schema: https://runek.nullorder.org/r/props.json
- World JSON Schema: https://runek.nullorder.org/r/world.schema.json
- Catalog: https://runek.nullorder.org/r/registry.json
- Component source: https://runek.nullorder.org/r/components/<name>.json
