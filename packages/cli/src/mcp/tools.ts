// The tools `runek mcp` serves. Each wraps what a CLI command already does and returns the
// same data its `--json` output carries; none writes a file.
import { existsSync, readdirSync } from 'node:fs'
import { relative } from 'node:path'
import { applyFixes, describeIssue, findCoreData, loadGroundRegistry } from '../check.ts'
import { componentInfo } from '../info.ts'
import type { IndexItem, SchemaMap } from '../lib.ts'
import { readLock } from '../lock.ts'
import { previewUrl, SHARE_SOFT_LIMIT, SITE, siteOrigin } from '../preview.ts'
import { hasPending, planProject, summarize } from '../update.ts'
import { buildReport, customTypes, findValidator, parseWorldText } from '../validate.ts'
import { coreVersion, resolveRegistry } from '../versions.ts'
import { Project, SHORT_TTL_MS } from './context.ts'
import { type JsonObject, type ToolDefinition, ToolError, type ToolResult } from './protocol.ts'

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true }

const SEARCH_LIMIT = 20

const worldInput = {
  path: {
    type: 'string',
    description:
      'A world .json file, relative to the project root (it must stay inside the project). Give this or `world`.',
  },
  world: {
    description:
      'The world itself: its JSON text (keeps line and column in syntax errors) or the object. Give this or `path`.',
    type: ['string', 'object'],
  },
}

const registrySchema = {
  type: 'object',
  description: 'The registry snapshot the answer came from.',
  properties: {
    base: { type: 'string' },
    version: { type: 'string' },
    latest: { type: 'string' },
    reason: { type: 'string' },
  },
  required: ['base'],
}

/** The first sentence of a description, for one-line listings. */
export function summary(description = ''): string {
  const flat = description.replace(/\s+/g, ' ').trim()
  const first = flat.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? flat
  return first.length > 200 ? `${first.slice(0, 199)}…` : first
}

type Scored = { item: IndexItem; matched: number; score: number }

/** Plain substring scoring: name, then title, category, prop names, description. */
export function searchItems(items: IndexItem[], schema: SchemaMap | null, query: string): Scored[] {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean)
  const scored: Scored[] = []
  for (const item of items) {
    const name = item.name.toLowerCase()
    const title = (item.title ?? '').toLowerCase()
    const category = (item.category ?? '').toLowerCase()
    const description = (item.description ?? '').toLowerCase()
    const props = Object.keys((item.title && schema?.[item.title]?.props) || {}).map((p) =>
      p.toLowerCase(),
    )
    let matched = 0
    let score = 0
    for (const t of tokens) {
      const s =
        (name === t ? 100 : name.includes(t) ? 40 : 0) +
        (title.includes(t) ? 30 : 0) +
        (category === t ? 25 : 0) +
        (props.includes(t) ? 15 : props.some((p) => p.includes(t)) ? 8 : 0) +
        (description.includes(t) ? 8 : 0)
      if (s > 0) matched++
      score += s
    }
    if (matched > 0) scored.push({ item, matched, score })
  }
  return scored.sort(
    (a, b) => b.matched - a.matched || b.score - a.score || a.item.name.localeCompare(b.item.name),
  )
}

function readWorld(project: Project, args: JsonObject): { text: string; path?: string } {
  const { path, world } = args
  if ((path === undefined) === (world === undefined)) {
    throw new ToolError('give exactly one of "path" (a world .json file) or "world" (the world)')
  }
  if (path !== undefined) {
    if (typeof path !== 'string') throw new ToolError('"path" must be a string')
    return { text: project.readWorldFile(path), path }
  }
  if (typeof world === 'string') return { text: world }
  if (typeof world === 'object' && world !== null) return { text: JSON.stringify(world) }
  throw new ToolError('"world" must be the world JSON text or object')
}

function optionalString(args: JsonObject, key: string): string | undefined {
  const value = args[key]
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new ToolError(`"${key}" must be a string`)
  return value
}

/** Every tool, in the fixed order `tools/list` returns them. */
export function createTools(project: Project): ToolDefinition[] {
  /** Reset the per-call stale flag, run, and say when a cached copy stood in for the network. */
  const tracked =
    (call: (args: JsonObject) => Promise<JsonObject>) =>
    async (args: JsonObject): Promise<ToolResult> => {
      project.cache.stale = false
      try {
        const structured = await call(args)
        return { structured: project.cache.stale ? { ...structured, stale: true } : structured }
      } catch (err) {
        if (err instanceof ToolError) return { isError: true, text: err.message }
        throw err
      }
    }

  const searchComponents: ToolDefinition = {
    name: 'search_components',
    title: 'Search Runek components',
    description:
      "Find Runek components (procedural 3D React Three Fiber components) by keyword: matches names, categories, prop names and descriptions. With no query, lists the catalog by category. Returns one line per component from the registry snapshot that matches the project's @runek/core. Follow up with get_component for props before writing any.",
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'Words to match, e.g. "bench", "street lamp", "water", "seed". Omit to list.',
        },
        category: {
          type: 'string',
          description:
            'Only this category: character, environment, interiors, structures, systems, terrain, vegetation, water.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 500,
          description: `How many to return (default ${SEARCH_LIMIT}).`,
        },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        registry: registrySchema,
        total: { type: 'integer', description: 'Matches before the limit.' },
        categories: { type: 'array', items: { type: 'string' } },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Registry name, for get_component and add.' },
              type: { type: 'string', description: 'The world-data node type.' },
              category: { type: 'string' },
              summary: { type: 'string' },
            },
            required: ['name', 'type', 'summary'],
          },
        },
        hint: { type: 'string' },
      },
      required: ['registry', 'total', 'items'],
    },
    annotations: { ...READ_ONLY, openWorldHint: true },
    call: tracked(async (args) => {
      const query = optionalString(args, 'query')?.trim() ?? ''
      const category = optionalString(args, 'category')?.toLowerCase()
      const limit = args.limit === undefined ? SEARCH_LIMIT : Number(args.limit)
      if (!Number.isInteger(limit) || limit < 1)
        throw new ToolError('"limit" must be a positive integer')

      const registry = await project.registry()
      const [index, schema] = await Promise.all([
        project.index(registry),
        query ? project.propSchema(registry) : null,
      ])
      const categories = [...new Set(index.items.map((i) => i.category ?? 'other'))].sort()
      if (category && !categories.includes(category)) {
        throw new ToolError(`no category "${category}"; categories: ${categories.join(', ')}`)
      }
      const pool = category
        ? index.items.filter((i) => (i.category ?? 'other') === category)
        : index.items
      const found = query
        ? searchItems(pool, schema, query).map((s) => s.item)
        : [...pool].sort(
            (a, b) =>
              (a.category ?? 'other').localeCompare(b.category ?? 'other') ||
              a.name.localeCompare(b.name),
          )

      let hint: string | undefined
      if (found.length === 0 && query && !query.includes(' ')) {
        try {
          await project.findItem(registry, index.items, query)
        } catch (err) {
          hint = (err as Error).message
        }
      }
      return {
        registry: Project.ref(registry),
        total: found.length,
        categories,
        items: found.slice(0, limit).map((item) => ({
          name: item.name,
          type: item.title ?? item.name,
          ...(item.category ? { category: item.category } : {}),
          summary: summary(item.description),
        })),
        ...(hint ? { hint } : {}),
      }
    }),
  }

  const getComponent: ToolDefinition = {
    name: 'get_component',
    title: 'Get a Runek component',
    description:
      "One component's card: every prop with its type, default and doc, the shapes of object props, npm and component dependencies, the files `runek add` writes, and an example world node and JSX. Use only prop names listed here. Installing is a shell command, not a tool: `npx @runek/cli add <name>`.",
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Registry name ("bookshelf") or world type ("Bookshelf"), any case.',
        },
      },
      required: ['name'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        registry: registrySchema,
        name: { type: 'string' },
        title: { type: 'string', description: 'The world-data node type.' },
        kind: { type: 'string' },
        category: { type: 'string' },
        description: { type: 'string' },
        doc: { type: 'string' },
        add: { type: 'string', description: 'The shell command that installs it.' },
        dependencies: { type: 'array', items: { type: 'string' } },
        registryDependencies: { type: 'array', items: { type: 'string' } },
        files: { type: 'array', items: { type: 'string' } },
        props: { type: 'array', items: { type: 'object' } },
        types: { type: 'object' },
        example: { type: 'object' },
      },
      required: ['registry', 'name', 'title', 'add', 'props', 'example'],
    },
    annotations: { ...READ_ONLY, openWorldHint: true },
    call: tracked(async (args) => {
      const name = optionalString(args, 'name')
      if (!name) throw new ToolError('"name" is required, e.g. "bookshelf"')
      const registry = await project.registry()
      const [index, schema] = await Promise.all([
        project.index(registry),
        project.propSchema(registry),
      ])
      const item = await project.findItem(registry, index.items, name)
      const manifest = await project.manifest(registry, item.name)
      const card = componentInfo(item, manifest, item.title ? schema?.[item.title] : undefined)
      return {
        registry: Project.ref(registry),
        ...card,
        files: manifest.files.map((f) => f.path),
        ...(schema ? {} : { note: 'this registry snapshot has no prop schema (before 0.14.0)' }),
      }
    }),
  }

  const validateWorld: ToolDefinition = {
    name: 'validate_world',
    title: 'Validate a Runek world',
    description:
      "Check a world's JSON against the registry's prop schema: unknown component types and props (with suggestions), wrong value types, bad world-level settings. Uses the project's own @runek/core when installed, else the copy bundled with the CLI. Your own components in the component directory count as known types. Run after every edit to a world; fix all errors.",
    inputSchema: {
      type: 'object',
      properties: {
        ...worldInput,
        strict: { type: 'boolean', description: 'Count warnings as failures.' },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        valid: { type: 'boolean' },
        errors: { type: 'integer' },
        warnings: { type: 'integer' },
        issues: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              path: { type: 'array', items: { type: ['string', 'integer'] } },
              pathString: { type: 'string', description: 'e.g. nodes[3].props.color' },
              severity: { enum: ['error', 'warning'] },
              message: { type: 'string' },
            },
            required: ['path', 'pathString', 'severity', 'message'],
          },
        },
        registry: registrySchema,
        validator: {
          type: 'object',
          properties: { source: { enum: ['project', 'bundled'] }, version: { type: 'string' } },
        },
        custom: { type: 'array', items: { type: 'string' } },
      },
      required: ['valid', 'errors', 'warnings', 'issues'],
    },
    annotations: { ...READ_ONLY, openWorldHint: true },
    call: tracked(async (args) => {
      const { text } = readWorld(project, args)
      const parsed = parseWorldText(text)
      if (parsed.issue) return buildReport([parsed.issue])

      const dir = project.componentDir()
      const registry = await project.registry()
      const [schema, validator] = await Promise.all([
        project.requirePropSchema(registry),
        findValidator([dir, project.root]),
      ])
      const custom = customTypes(dir, schema)
      const report = buildReport(validator.validateWorld(parsed.data, schema, custom))
      return {
        ...report,
        valid: args.strict ? report.errors + report.warnings === 0 : report.valid,
        registry: Project.ref(registry),
        validator: {
          source: validator.source,
          ...(validator.version ? { version: validator.version } : {}),
        },
        ...(custom.length ? { custom } : {}),
      }
    }),
  }

  const checkWorld: ToolDefinition = {
    name: 'check_world',
    title: 'Check a Runek world against the ground',
    description:
      'Find nodes buried in or floating above the ground (terrain, decks, floors) and water standing above its shore, using the ground code of the components installed in this project. Each issue suggests a position[1]; `fix: true` also returns the whole world with those values written, which you can save. Nothing is written for you. Needs the components installed (`npx @runek/cli add ...`).',
    inputSchema: {
      type: 'object',
      properties: {
        ...worldInput,
        tolerance: {
          type: 'number',
          minimum: 0,
          description: 'Allowed gap in meters before flagging (default 0.08).',
        },
        fix: {
          type: 'boolean',
          description: 'Also return `fixed`: the world text with every suggested height applied.',
        },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        surfaces: { type: 'array', items: { type: 'string' } },
        issues: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              kind: { enum: ['buried', 'floating', 'water-above-ground'] },
              path: { type: 'string', description: 'Index path in the node tree, e.g. "3/0".' },
              id: { type: 'string' },
              type: { type: 'string' },
              at: { type: 'array', items: { type: 'number' } },
              ground: { type: 'number' },
              fix: { type: 'number', description: 'Suggested position[1].' },
              message: { type: 'string' },
            },
            required: ['kind', 'path', 'type', 'message'],
          },
        },
        fixed: { type: 'string' },
        fixedCount: { type: 'integer' },
        core: { type: 'object' },
      },
      required: ['surfaces', 'issues'],
    },
    annotations: { ...READ_ONLY, openWorldHint: false },
    call: tracked(async (args) => {
      const dir = project.componentDir()
      const shown = relative(project.root, dir) || '.'
      if (!existsSync(dir)) {
        throw new ToolError(
          `no components at ${shown}: check_world reads the ground from the installed component source. Install what the world uses first (npx @runek/cli add terrain ...).`,
        )
      }
      const tolerance = args.tolerance === undefined ? undefined : Number(args.tolerance)
      if (tolerance !== undefined && !(tolerance >= 0)) {
        throw new ToolError('"tolerance" must be a number of meters, 0 or more')
      }
      const { text } = readWorld(project, args)
      const parsed = parseWorldText(text)
      if (parsed.issue) throw new ToolError(parsed.issue.message)

      const [{ core, source, version }, ground] = await Promise.all([
        findCoreData([dir, project.root]),
        loadGroundRegistry(dir),
      ])
      let world: ReturnType<typeof core.parseWorld>
      try {
        world = core.parseWorld(text)
      } catch (err) {
        throw new ToolError(`not a world: ${(err as Error).message}`)
      }
      const issues = core.checkWorld(world, ground, { tolerance })
      const surfaces = Object.entries(ground)
        .filter(([, entry]) => 'surface' in entry)
        .map(([type]) => type)
      const out: JsonObject = {
        surfaces,
        issues: issues.map((issue) => ({ ...issue, message: describeIssue(issue) })),
        core: { source, ...(version ? { version } : {}) },
      }
      if (args.fix) {
        out.fixedCount = applyFixes(world, issues)
        out.fixed = core.serializeWorld(world)
      }
      return out
    }),
  }

  const previewWorld: ToolDefinition = {
    name: 'preview_world',
    title: 'Preview link for a Runek world',
    description:
      'A link that opens the world in the Runek workshop in a browser, carried in the URL itself (nothing is uploaded), for a person to walk around in and tune. Give it to the user.',
    inputSchema: { type: 'object', properties: worldInput, additionalProperties: false },
    outputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string' },
        length: { type: 'integer' },
        tooLong: {
          type: 'boolean',
          description: 'Past what some apps keep intact when the link is pasted.',
        },
      },
      required: ['url', 'length', 'tooLong'],
    },
    annotations: { ...READ_ONLY, openWorldHint: false },
    call: tracked(async (args) => {
      const parsed = parseWorldText(readWorld(project, args).text)
      if (parsed.issue) throw new ToolError(parsed.issue.message)
      const url = previewUrl(parsed.data, project.registryBase())
      return { url, length: url.length, tooLong: url.length > SHARE_SOFT_LIMIT }
    }),
  }

  const readDocs: ToolDefinition = {
    name: 'read_docs',
    title: 'Read the Runek docs',
    description:
      'The Runek documentation as Markdown. With no slug, the index (llms.txt) listing every page; with a slug such as "worlds-as-data", "placing-things-on-uneven-ground" or "for-agents", that page.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: {
          type: 'string',
          description:
            'The page, as in https://runek.nullorder.org/docs/<slug>.md. Omit for the index.',
        },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { url: { type: 'string' }, markdown: { type: 'string' } },
      required: ['url', 'markdown'],
    },
    annotations: { ...READ_ONLY, openWorldHint: true },
    call: tracked(async (args) => {
      const raw = optionalString(args, 'slug')?.trim()
      const site = siteOrigin(project.registryBase()) || SITE
      let url = `${site}/llms.txt`
      if (raw) {
        const slug = raw
          .replace(/^https?:\/\/[^/]+/, '')
          .replace(/^\/?(docs\/)?/, '')
          .replace(/(\.md|\/)$/, '')
        if (!/^[a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)*$/.test(slug)) {
          throw new ToolError(
            `"${raw}" isn't a docs page slug; call read_docs with no slug for the index`,
          )
        }
        url = `${site}/docs/${slug}.md`
      }
      const markdown = await project.cache.get(`docs|${url}`, SHORT_TTL_MS, async () => {
        const res = await fetch(url)
        if (res.status === 404) {
          throw new ToolError(`no docs page "${raw}"; call read_docs with no slug for the index`)
        }
        if (!res.ok) throw new ToolError(`docs request failed (${res.status}) for ${url}`)
        return await res.text()
      })
      return { url, markdown }
    }),
  }

  const projectStatus: ToolDefinition = {
    name: 'project_status',
    title: 'Runek project status',
    description:
      "Where this server is looking: the project root, runek.config.json, the installed @runek/core, which registry snapshot answers (and the newest one), the component directory, the components installed there, and any of your own component types. Call first when a project's setup is unclear.",
    inputSchema: { type: 'object', additionalProperties: false },
    outputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        config: { type: 'object' },
        core: { type: ['object', 'null'] },
        registry: registrySchema,
        registryError: { type: 'string' },
        componentDir: { type: 'string' },
        installed: { type: 'array', items: { type: 'string' } },
        custom: { type: 'array', items: { type: 'string' } },
      },
      required: ['root', 'config', 'core', 'componentDir', 'installed'],
    },
    annotations: { ...READ_ONLY, openWorldHint: true },
    call: tracked(async () => {
      const { file, ...config } = project.config()
      const dir = project.componentDir()
      const installed = existsSync(dir)
        ? readdirSync(dir)
            .filter((f) => /^[A-Z]\w*\.tsx?$/.test(f))
            .map((f) => f.replace(/\.tsx?$/, ''))
            .sort()
        : []
      const out: JsonObject = {
        root: project.root,
        config: { ...config, file },
        core: coreVersion(project.root),
        componentDir: relative(project.root, dir) || '.',
        installed,
      }
      try {
        const registry = await project.registry()
        out.registry = Project.ref(registry)
        const schema = await project.propSchema(registry)
        if (schema && existsSync(dir)) out.custom = customTypes(dir, schema)
      } catch (err) {
        out.registryError = (err as Error).message
      }
      return out
    }),
  }

  const outdated: ToolDefinition = {
    name: 'outdated',
    title: 'Runek component updates',
    description:
      "Which installed components the registry has changed since they were added, which ones the user edited, and whether an update merges cleanly: per component, the snapshot it came from, the target snapshot, a status (up to date, update, edited, merge, conflict, removed) and the files involved, plus registry dependencies an update would add. Pass core: 'latest' to preview an upgrade. Applying updates is the shell command `npx @runek/cli update`.",
    inputSchema: {
      type: 'object',
      properties: {
        names: {
          type: 'array',
          items: { type: 'string' },
          description: 'Components to check (registry names); all installed ones when omitted.',
        },
        core: {
          type: 'string',
          description:
            "Check against the registry for this @runek/core instead of the installed one: a version or 'latest'.",
        },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        registry: { type: ['string', 'null'] },
        components: { type: 'array', items: { type: 'object' } },
        adds: { type: 'array', items: { type: 'string' } },
        pending: { type: 'boolean' },
      },
      required: ['registry', 'components', 'adds', 'pending'],
    },
    annotations: { ...READ_ONLY, openWorldHint: true },
    call: tracked(async (args) => {
      const names = args.names
      if (
        names !== undefined &&
        (!Array.isArray(names) || names.some((n) => typeof n !== 'string'))
      ) {
        throw new ToolError('"names" must be an array of strings')
      }
      const core = optionalString(args, 'core')
      const registry = core
        ? await resolveRegistry(project.registryBase(), project.root, core)
        : await project.registry()
      try {
        const plan = await planProject({
          componentDir: project.componentDir(),
          registry,
          lock: readLock(project.root),
          names: names as string[] | undefined,
        })
        return { ...summarize(registry, plan), pending: hasPending(plan) }
      } catch (err) {
        throw new ToolError((err as Error).message)
      }
    }),
  }

  return [
    searchComponents,
    getComponent,
    validateWorld,
    checkWorld,
    previewWorld,
    readDocs,
    projectStatus,
    outdated,
  ]
}

export const INSTRUCTIONS = `Runek is a registry of procedural 3D components for React Three Fiber; a world is JSON ({ "version": 1, "nodes": [{ "type": "Bench", "props": { "seed": 7 } }] }). Before writing props, find components with search_components and read their props with get_component; never guess prop names. After editing a world, run validate_world and then check_world, and fix what they report. preview_world gives a link for the user. outdated reports which installed components have registry updates and whether they merge with the user's edits. These tools only read: install components with the shell command \`npx @runek/cli add <name>\`, update them with \`npx @runek/cli update\`.`
