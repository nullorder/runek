---
title: CLI reference
summary: "runek init / add / diff / update / list / info / validate / check-world / preview / skill / mcp: pull editable component source into your project, keep it up to date, and check your worlds."
category: reference
order: 30
---

The `runek` CLI copies component **source** from the registry into your project — you own and edit the files. Run it with `npx @runek/cli <command>`.

## init

```bash
npx @runek/cli init [options]
```

Writes `runek.config.json` and creates the install directory. Run it once per project.

## add

```bash
npx @runek/cli add <name...> [options]
```

Pulls one or more components. For each, it:

1. resolves **registry dependencies** recursively (e.g. `house` also pulls its walls, floor, roof, door, and window as source),
2. writes the source into your install directory verbatim (components import `@runek/core` from npm, so there's no import to rewrite),
3. installs the npm **dependencies**, including `@runek/core`, with your package manager (auto-detected from the lockfile),
4. records what it wrote in [`runek.lock.json`](#runeklockjson), so `diff` and `update` can later tell your edits from the registry's.

```bash
npx @runek/cli add player terrain bookshelf
```

## diff

```bash
npx @runek/cli diff [name...] [options]
```

Compares your components with the registry. Without names it lists every installed component: the release it came from, the release it would move to, and a status.

```text
$ npx @runek/cli diff --core latest
registry 0.19.1 (--core latest)
  bench      0.17.0 → 0.19.1   update     Bench.tsx +84 -71
  bookshelf  0.17.0 → 0.19.1   conflict   Bookshelf.tsx (1 conflict)
  chair      0.17.0 → 0.19.1   merge      Chair.tsx yours +2 -0, registry +1 -1
  sign       0.17.0 → 0.19.1   update     Sign.tsx +108 -19, nodes/text.ts (new)
  + adds ladder (new dependencies)
```

| Status | Means |
|---|---|
| `up to date` | Your files match the release. |
| `update` | The registry changed the component and you didn't. |
| `edited` | You changed it and the registry didn't. |
| `merge` | Both changed it, on different lines: `update` combines them. |
| `conflict` | Both changed the same lines, or a previous update left unresolved conflict markers. |
| `removed` | The release no longer has this component; your files stay. |

With names, it prints the unified diff `update` would apply to each file. `--local` shows your own edits instead (the release you installed → your file), `--upstream` the registry's (that release → the new one). `--json` gives the table as data; `--exit-code` exits 1 when an update would change anything, for CI. Existing unresolved conflict markers are reported and exit 1 even without that option.

It targets the release matching your installed `@runek/core`, like every command; `--core latest` previews an upgrade.

## update

```bash
npx @runek/cli update [name...] [options]
```

Re-pulls components and keeps your edits: each file is merged three ways, between the release you installed, your file, and the target release. Lines only the registry changed take its version, lines only you changed keep yours, and lines both changed are marked as a conflict, the way git marks them:

```text
<<<<<<< yours
    frame: { color: color ?? '#5a3d2b' },
=======
    frame: { slot: 'wood', color: color ?? palette.wood },
>>>>>>> registry 0.19.1
```

A conflicted file won't compile until you pick, and `update` lists them and exits 1. Files a release adds are written, files it drops stay as yours, new registry dependencies are added, and the npm dependencies are installed as `add` does. `runek.lock.json` then points at the new release. If a later update still finds those markers, it exits 1 before writing files, advancing the lock, or installing dependencies. Resolve the markers first, or use `--overwrite` if you intend to discard your edits.

- **The usual upgrade** is `update --core latest`: it moves every component and `@runek/core` together. Or bump `@runek/core` yourself and run `update`.
- **Moving to a new release line** (0.19 → 0.20) updates every component: naming only some is refused, since the others would be left on an API the new core may have changed (`--force` does it anyway). Within a line, name what you like.
- `--dry-run` reports and writes nothing; `--overwrite` takes the registry's files and drops your edits.
- **Projects from before the lock** work too: `update` finds the release each component came from by comparing your files with each served release. When you've edited a file it takes the closest release and says the base was guessed.
- **Formatters:** if Biome or Prettier rewrites the component folder, every file reads as edited and merges trip over formatting. Leave the folder out of the formatter.

## list

```bash
npx @runek/cli list [options]
```

Prints the catalog, grouped by category. `--json` prints the registry index items instead (`name`, `title`, `type`, `category`, `description`, `files`).

## info

```bash
npx @runek/cli info <name> [options]
```

Shows one component without installing it: its description, the `add` command, the npm and registry dependencies it pulls, every prop with its type, default, and doc (code-only props such as callbacks are marked), the nested types it takes (like `Person`'s `PersonGarment`), and a minimal world node and JSX line to start from. `<name>` is the registry name (`bookshelf`) or the world-data type (`Bookshelf`), in any case; a near miss suggests the closest name. It reads only the registry, so it works before `init`.

```bash
npx @runek/cli info bench
#   Bench (bench, interiors)
#   ...
#   Props
#     length      number     = 1.6
#                 Length, in units.
#     back        boolean    = true
#                 Include a backrest.
#     color       color      = palette.wood
#   World node
#     {"type":"Bench","props":{"position":[0,0,0]}}
```

`--json` prints the same card as one object: `name`, `title`, `kind`, `category`, `description`, `doc`, `add`, `dependencies`, `registryDependencies`, `props` (`name`, `type`, `optional`, `default`, `palette`, `computed`, `doc`, `codeOnly`), `types`, and `example` (`node`, `jsx`).

## validate

```bash
npx @runek/cli validate <world.json> [options]
```

Checks a world file against the components' prop schema (served at `/r/props.json`): unknown world fields, node fields and component types, props a component doesn't have, and values of the wrong type or outside an enum, each with a "did you mean" when a name is close. Invalid JSON is reported with its line and column. Components that are not in the registry but have a source file in your install directory (your own `MyThing.tsx`) are accepted as is.

```bash
npx @runek/cli validate public/world.json
#   error   avatar Avatar is "first", "third" or "overhead".
#   warning nodes[1].props.colr Bookshelf has no prop "colr". Did you mean "color"?
#   warning nodes[2].type Unknown component "Benchh". Did you mean "Bench"?
```

Errors (the world can't load) exit non-zero; warnings (it renders, maybe not as meant) only with `--strict`. `--json` prints `{ valid, errors, warnings, issues: [{ path, pathString, severity, message }] }`, where `path` is the JSON path as an array (`["nodes", 1, "props", "colr"]`). It uses `validateWorld` from your installed `@runek/core` (0.14 or newer). Editors can check the same rules as you type through the world JSON Schema: see [Worlds as data](/docs/worlds-as-data).

## check-world

```bash
npx @runek/cli check-world <world.json> [options]
```

Finds nodes that are **buried** (below the terrain) or **floating** (above the highest surface), and open water that stands above its shore. It reads the ground from your own component source (the `surfaces/*.ts` modules that ship with `terrain`, `dock`, `floor`, `slab`, `shore`, and `lake`) and the ground math from your installed `@runek/core`, so it checks exactly what your app renders. Only components marked `groundSitting` are checked, and anchored nodes pass by construction.

```bash
npx @runek/cli check-world public/world.json
#   buried Tent [70] at (-28, 0.42, 110) is 1.8 below the ground (2.22); set position[1] to 2.216, or anchor it
```

`--fix` writes each suggested Y into the file; `--strict` exits non-zero when anything is found, so an app can run it in CI. `--json` prints `{ surfaces, issues }` (plus `fixed` with `--fix`), each issue with its `kind`, ground-index `path`, `type`, `id`, `at`, `ground`, and suggested `fix`. Loading `.ts` surfaces needs Node 22.18 or newer. See [Placing things on uneven ground](/docs/placing-things-on-uneven-ground).

## preview

```bash
npx @runek/cli preview <world.json> [--open]
```

Prints a [workshop](/docs/the-workshop) link that carries the whole world in its URL, the same as the workshop's own share links, so you (or whoever you send it to) can see a world file rendered without running an app. `--open` opens it in your browser. Very large worlds make long links; past 8,000 characters it warns. With a registry served by a Runek docs site (a URL ending in `/r`), the link points at that site's workshop.

## skill

```bash
npx @runek/cli skill [--out <path>] [--overwrite]
```

Installs the Runek agent skill (served at `/r/agents/SKILL.md`): how to add components, write and check world files, and place things, for coding agents working in your project. It writes `.claude/skills/runek/SKILL.md` by default; `--out` puts it anywhere else, such as another agent's rules folder. An existing file is kept unless you pass `--overwrite`. See [Runek for agents](/docs/for-agents).

## mcp

```bash
npx @runek/cli mcp [--cwd <path>] [--registry <url|path>] [--core <version|latest>] [--dir <path>]
```

Runs a read-only [MCP server](/docs/mcp) over stdio, for an agent client to start: tools to search components, read a component's props, validate and ground-check a world, link a preview, and read these docs. You don't run it by hand; add it to your client's config (`claude mcp add runek --scope project -- npx -y @runek/cli mcp`). It writes nothing. `--cwd` sets the project root when the client starts it elsewhere.

## Options

| Option | Commands | Description |
|---|---|---|
| `--registry <url\|path>` | all | Registry base. Defaults to the configured one (`https://runek.nullorder.org/r`). A local path works for development. |
| `--core <version\|latest>` | add, diff, update, list, info, validate, skill, mcp | Read the registry for this `@runek/core` instead of the project's (see [Versions](#versions)). `latest` is the newest release. |
| `--dir <path>` | init, add, diff, update, validate, check-world, mcp | Install directory (default `src/runek`). |
| `--overwrite` | add, update, skill | Replace files that already exist (otherwise they're skipped); for `update`, take the registry's files over your edits. |
| `--no-install` | add, update | Print the dependency install command instead of running it. |
| `--force` | init, update | Overwrite an existing `runek.config.json`; let `update` move only some components to a new release line. |
| `--local`, `--upstream` | diff | Show your edits, or the registry's changes, instead of what `update` would do. |
| `--exit-code` | diff | Exit 1 when an update would change anything. |
| `--dry-run` | update | Report what would change and write nothing. |
| `--strict` | validate, check-world | Exit non-zero on any issue (validate: warnings too). |
| `--fix` | check-world | Write the suggested Y values into the world file. |
| `--tolerance <units>` | check-world | Allowed gap before a node is flagged (default `0.08`). |
| `--json` | list, info, diff, validate, check-world | Machine-readable JSON on stdout, for scripts and agents. |
| `--out <path>` | skill | Where to write the skill (default `.claude/skills/runek/SKILL.md`). |
| `--open` | preview | Open the link in your browser. |
| `--cwd <path>` | mcp | The project root (default: the directory it starts in). |
| `-v, --version` | — | Print the CLI version (also `runek version`): a pixel banner in a terminal, the bare version when piped. |
| `-h, --help` | — | Show help. |

## runek.config.json

```json
{
  "$schema": "https://runek.nullorder.org/registry/config-schema.json",
  "registry": "https://runek.nullorder.org/r",
  "dir": "src/runek"
}
```

- **registry** — where components are fetched from: the base URL or path, without a version (the CLI adds it).
- **dir** — where component source is written. The runtime comes from the `@runek/core` npm package, not copied here.

## runek.lock.json

Written by `add` and `update`, beside the config; commit it with your source. For each component, the registry release its files came from and a hash of each file as the registry served it:

```json
{
  "version": 1,
  "components": {
    "bookshelf": {
      "registry": "0.19.1",
      "files": { "Bookshelf.tsx": "sha256-…" }
    }
  }
}
```

That's how `diff` and `update` know what you started from, so your edits survive an update. Don't edit it by hand; deleting it is safe (the CLI works the releases out from your files again).

## Registry index

The default registry is served at `https://runek.nullorder.org/r`. Its index, [`/r/registry.json`](https://runek.nullorder.org/r/registry.json), lists every component (name, type, description); each entry resolves to a self-contained manifest under `components/<name>.json`. Point `--registry` at it (the default) or at a local copy for development.

<a class="manifest-card" href="https://runek.nullorder.org/r/registry.json">
<span class="manifest-card__label">registry index</span>
<span class="manifest-card__path">/r/registry.json</span>
<span class="manifest-card__hint">The catalog the CLI reads first: every component name, type, and description.</span>
</a>

## Versions

Component source is written against a particular `@runek/core`, so the registry keeps one snapshot per release: `/r/0.15.0/registry.json`, `/r/0.15.0/components/bookshelf.json`, and so on. [`/r/versions.json`](https://runek.nullorder.org/r/versions.json) lists them, and `/r` itself serves the latest release.

Every command that reads the registry picks the snapshot that matches your project's `@runek/core`, and says which on stderr:

```text
$ npx @runek/cli add bookshelf
registry 0.15.0 (matches installed @runek/core 0.15.0)
```

- It reads the installed `node_modules/@runek/core`, else the version range in your `package.json`. With neither (a new project), it uses the latest release, and `add` installs the matching core.
- With no exact snapshot it takes the newest older one in the same release line (`0.15.3` → `0.15.2`). Before 1.0 a minor can break, so it never crosses into another minor.
- A component that only exists in a newer release fails with the fix: `--core latest` pulls from the newest release and upgrades `@runek/core` to match. Components you added earlier came from the old snapshot, so re-add them (`--overwrite`) if the new core breaks them.
- **Old releases are retired.** The registry serves every patch of the newest release line and the newest patch of the five lines before it; `versions.json` lists the rest under `retired`. A project on a retired core gets "the registry for @runek/core 0.13.0 was retired", and `update --core latest` moves it forward.
- A registry without `versions.json` (a local checkout, your own fork) is used as-is, so `--registry ./registry` behaves as before.
