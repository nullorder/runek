---
title: MCP server
summary: "runek mcp: a read-only MCP server that gives agent clients tools to search components, read their props, check worlds, and link previews."
category: guide
order: 15
---

`runek mcp` runs a [Model Context Protocol](https://modelcontextprotocol.io) server, so an agent client (Claude Code, Cursor, VS Code, Codex, Claude Desktop, and others) can look up Runek components and check worlds with tool calls instead of shell commands and web fetches. It answers the same questions as the [CLI](/docs/cli), from the same registry snapshot, and returns the same data as the CLI's `--json` output.

The server is read-only. It never writes a file, installs a package, or changes your config. It runs on your machine, started by your client over stdio, and only reads from the registry and these docs. Installing components stays a shell command the agent runs where you can see it (`npx @runek/cli add <name>`).

## Add it to your client

Run it from your project's root, so it finds `runek.config.json` and your installed `@runek/core`.

**Claude Code:**

```bash
claude mcp add runek --scope project -- npx -y @runek/cli mcp
```

That writes `.mcp.json`, which you can commit so everyone working on the project gets the tools. Written by hand, the file (and Cursor's `.cursor/mcp.json`) is:

```json
{
  "mcpServers": {
    "runek": { "command": "npx", "args": ["-y", "@runek/cli", "mcp"] }
  }
}
```

**VS Code** (`.vscode/mcp.json`):

```json
{
  "servers": {
    "runek": { "type": "stdio", "command": "npx", "args": ["-y", "@runek/cli", "mcp"] }
  }
}
```

**Clients that don't start servers in your project** (Claude Desktop, a global config): add `--cwd` with the project's path, e.g. `"args": ["-y", "@runek/cli", "mcp", "--cwd", "/path/to/my-world"]`.

## Tools

| Tool | What it does |
|---|---|
| `search_components` | Find components by keyword (names, categories, prop names, descriptions), or list the catalog. One line each. |
| `get_component` | One component's props (type, default, doc), the shapes of object props, dependencies, the files `add` writes, and an example node. Same as `runek info --json`. |
| `validate_world` | Unknown types and props (with suggestions), wrong value types, bad world settings. Same as `runek validate --json`. |
| `check_world` | Nodes buried in or floating above the ground, with suggested heights; `fix: true` returns the corrected world for the agent to save. Same as `runek check-world --json`. |
| `preview_world` | A [workshop](/docs/the-workshop) link with the world in it, for you to walk and tune. |
| `read_docs` | These docs as Markdown: the [llms.txt](/llms.txt) index, or one page by slug. |
| `project_status` | The project root, config, installed `@runek/core`, registry snapshot, and installed components. |
| `outdated` | Which installed components the registry has changed, which you edited, and whether an update merges cleanly; `core: "latest"` previews an upgrade. Same as `runek diff --json`. Applying it is `runek update`. |

A world goes to `validate_world`, `check_world` and `preview_world` either as a `path` (a `.json` file inside the project; paths outside it are refused) or inline as `world` (the JSON text or object).

## Which versions it answers for

Like `runek add`, the server reads the [registry snapshot](/docs/cli#versions) that matches the project's `@runek/core`, so it only suggests components and props your installed core can render. It notices when you upgrade core. If a component only exists in a newer release, `get_component` says so, with the `--core latest` command that would install it (which also upgrades `@runek/core`).

`validate_world` checks with the project's own `@runek/core`. In a project that hasn't installed it yet, it uses the copy bundled with the CLI, and its result says which one ran. `check_world` needs the components installed, because it reads the ground from their source.

## Options

```bash
npx @runek/cli mcp [--cwd <path>] [--registry <url|path>] [--core <version|latest>] [--dir <path>]
```

| Option | Meaning |
|---|---|
| `--cwd` | The project root (default: the directory the client starts it in). |
| `--registry` | Registry base, as for every command. A local path is read fresh on every call, handy when you're writing components. |
| `--core` | Answer for this `@runek/core` version, or `latest`, instead of the installed one. |
| `--dir` | The component directory, if not the config's. |

The server speaks MCP `2026-07-28` and the earlier `2025-11-25`, `2025-06-18` and `2025-03-26` revisions, so it works with clients old and new. It logs to stderr only.
