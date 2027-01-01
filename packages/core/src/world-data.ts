import type { ComponentType } from 'react'
import type { WorldFonts } from './font.ts'
import type { WorldControls } from './keyboard.ts'
import { isLodSetting, LOD_SETTING_HINT, type LodSetting } from './lod-setting.ts'
import type { WorldLuminance } from './luminance.ts'
import type { WorldPalette } from './palette.ts'
import { sub } from './rng.ts'
import { isStreamSetting, STREAM_SETTING_HINT, type StreamSetting } from './stream-setting.ts'
import type { WorldTouch } from './touch/store.ts'
import type { AvatarView, Vec3, WorldFog } from './types.ts'

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue }

/** One contributor to a world. */
export interface WorldAuthor {
  name: string
  url?: string
}

/** Where a world lives, so it can be linked, forked, and contributed back to. */
export interface WorldSource {
  /** Full web URL of the canonical repo, e.g. `https://github.com/owner/repo`.
   *  Stored whole (not `owner/repo`) so the host is detectable for the fork flow. */
  url: string
  /** Path to the world file within the repo, e.g. `public/helicon.world.json`. */
  path?: string
  branch?: string
}

/** A world's descriptive identity: attribution, license, and where it lives.
 *  Everything is optional; a world with no `meta` still renders. Travels in the
 *  world file (not tooling config) so it survives a fork. */
export interface WorldMeta {
  title?: string
  description?: string
  /** Worlds accrue contributors, hence an array. */
  authors?: WorldAuthor[]
  /** Free SPDX-ish string. Components are MIT code; a world is content, so authors
   *  often prefer a Creative Commons license for the world itself. */
  license?: string
  source?: WorldSource
}

/** One placed component: a registry key, its props, and optional nested children. */
export interface WorldNode {
  /** Registry key — the component's name, e.g. "Bookshelf". */
  type: string
  /** Stable identity, durable across edits and reorders. Optional in hand-authored
   *  worlds; the editor fills it in (see `assignNodeIds`). Drives React keys,
   *  selection, and minimal PR diffs. */
  id?: string
  /** Measure `position[1]` from the ground instead of absolutely: `ground` is an offset above
   *  the terrain at the node's (x, z), `surface` above whatever is highest there (terrain, a
   *  dock, a floor). Resolved by the renderer; the file keeps the authored offset. */
  anchor?: 'ground' | 'surface'
  props?: Record<string, JsonValue>
  children?: WorldNode[]
}

/** A whole world as plain data — diffable, forkable, version-controlled like any file. */
export interface WorldData {
  /** Editor hint, e.g. `https://runek.nullorder.org/r/world.schema.json`. Kept on save. */
  $schema?: string
  version: 1
  /** The world's identity (title, authors, license, source). Optional. */
  meta?: WorldMeta
  unit?: number
  gravity?: Vec3
  /** Baseline ground level (Y, in units). Floor-sitting and water components default
   *  their placement to it; an explicit `position` wins. Default 0. */
  ground?: number
  /** Pinned time-of-day ("HH:MM", 24h) for a reproducible world. Drives day/night. */
  time?: string
  /** IANA timezone for a live, clock-driven day/night (used when `time` is unset). */
  timezone?: string
  /** World default camera view; `Player` reads it when its own `view` is unset. */
  avatar?: AvatarView
  /** Input-binding overrides (action → `KeyboardEvent.code`s), merged over the
   *  defaults. Unknown action names become custom bindings components can read. */
  controls?: WorldControls
  /** On-screen touch controls: `true` always, `false` never, `{ "hand": "left" }` for the stick
   *  on the right. Unset, they appear once the screen is touched. */
  touch?: WorldTouch
  /** Color-slot overrides applied to every component in the world. */
  palette?: Partial<WorldPalette>
  /** Fonts the world ships, by role (`display`, `body`). Text components draw from
   *  these; unset roles fall back to the bundled default. Values are font URLs. */
  fonts?: Partial<WorldFonts>
  /** How bright glowing surfaces are, per kind (`screen`, `sign`, `tube`, `lamp`, `flame`), in
   *  scene-linear units relative to diffuse white. Unset levels stay at 1 (face value). */
  luminance?: Partial<WorldLuminance>
  fog?: WorldFog
  /** Mount only the nodes near the viewer: `true`, or `{ radius, cell }` in units (default 80
   *  and 20). For dense worlds; a node's footprint is its composite `bounds` or `size`. */
  stream?: StreamSetting
  /** How finely things with detail tiers draw by distance: a scale on their declared distances
   *  (0 draws everything at full detail), or `{ scale, budget }` with `budget` the most drawn at
   *  full detail at once. Default 1, no budget. */
  lod?: LodSetting
  nodes: WorldNode[]
}

/**
 * A composite: a named arrangement of component nodes, held in a registry as data
 * instead of code. A world places it as one reference node (`{ type: "House" }`);
 * the renderer expands it eagerly into its arrangement.
 */
export interface CompositeDef {
  kind: 'composite'
  name?: string
  description?: string
  /** The arrangement's box `[w, h, d]` in units: its footprint when a world streams (`stream`). */
  bounds?: [number, number, number]
  /** Stands on the ground: the world check flags an instance that is buried or floating. */
  groundSitting?: boolean
  nodes: WorldNode[]
}

// biome-ignore lint/suspicious/noExplicitAny: a registry holds components with heterogeneous prop types
export type RegistryEntry = ComponentType<any> | CompositeDef

export type ComponentRegistry = Record<string, RegistryEntry>

/** True when a registry entry is a composite arrangement rather than a component. */
export function isCompositeDef(entry: RegistryEntry | undefined): entry is CompositeDef {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    (entry as CompositeDef).kind === 'composite' &&
    Array.isArray((entry as CompositeDef).nodes)
  )
}

/**
 * Apply a composite instance's `seed` to its arrangement: children that don't pin
 * their own seed get a stable derived one (`sub(seed, index)`), so one instance seed
 * re-rolls the whole arrangement deterministically. Without a seed, nodes pass
 * through unchanged.
 */
export function seedCompositeNodes(nodes: WorldNode[], seed?: number): WorldNode[] {
  if (seed === undefined) return nodes
  return nodes.map((node, index) =>
    node.props?.seed !== undefined
      ? node
      : { ...node, props: { ...node.props, seed: sub(seed, index) } },
  )
}

/**
 * Expand a composite instance node into an editable `Group` subtree (the editor's
 * "unpack"). The instance transform moves to the group; an instance seed is baked
 * into the children so the unpacked result renders identically. The copy carries no
 * ids — run the result through `assignNodeIds`.
 */
export function unpackComposite(node: WorldNode, def: CompositeDef): WorldNode {
  const props = node.props ?? {}
  const out: WorldNode = { type: 'Group', props: {} }
  if (props.position !== undefined) out.props = { ...out.props, position: props.position }
  if (props.rotation !== undefined) out.props = { ...out.props, rotation: props.rotation }
  const seeded = seedCompositeNodes(def.nodes, props.seed as number | undefined)
  out.children = JSON.parse(JSON.stringify(seeded)) as WorldNode[]
  return out
}

/** Recreate a node with its keys in canonical order, recursing into children. */
function normalizeNode(node: WorldNode): WorldNode {
  const out: WorldNode = { type: node.type }
  if (node.id !== undefined) out.id = node.id
  if (node.anchor !== undefined) out.anchor = node.anchor
  if (node.props !== undefined) out.props = node.props
  if (node.children !== undefined) out.children = node.children.map(normalizeNode)
  return out
}

/**
 * Serialize a world to pretty JSON text with a canonical, stable key order
 * (`$schema, version, meta, unit, gravity, ground, time, timezone, avatar, controls,
 * touch, palette, fonts, luminance, fog, stream, lod, nodes`; each node `type, id, anchor, props, children`). Stable
 * output means an unchanged node never churns the diff, so PR reviews show only
 * the real change.
 */
export function serializeWorld(data: WorldData): string {
  // Build with a fixed key insertion order (nodes last); a plain record lets us add
  // the optional fields conditionally without TypeScript demanding `nodes` up front.
  const out: Record<string, unknown> = {}
  if (data.$schema !== undefined) out.$schema = data.$schema
  out.version = data.version
  if (data.meta !== undefined) out.meta = data.meta
  if (data.unit !== undefined) out.unit = data.unit
  if (data.gravity !== undefined) out.gravity = data.gravity
  if (data.ground !== undefined) out.ground = data.ground
  if (data.time !== undefined) out.time = data.time
  if (data.timezone !== undefined) out.timezone = data.timezone
  if (data.avatar !== undefined) out.avatar = data.avatar
  if (data.controls !== undefined) out.controls = data.controls
  if (data.touch !== undefined) out.touch = data.touch
  if (data.palette !== undefined) out.palette = data.palette
  if (data.fonts !== undefined) out.fonts = data.fonts
  if (data.luminance !== undefined) out.luminance = data.luminance
  if (data.fog !== undefined) out.fog = data.fog
  if (data.stream !== undefined) out.stream = data.stream
  if (data.lod !== undefined) out.lod = data.lod
  out.nodes = data.nodes.map(normalizeNode)
  return `${JSON.stringify(out, null, 2)}\n`
}

type ShapeIssue = { path: (string | number)[]; message: string }

export const isWorldObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

/** Structural checks shared by the loader and the authoring tools. These do not depend on the
 * component registry: unknown components and props are a separate authoring concern. */
export function worldShapeIssues(value: unknown): ShapeIssue[] {
  const issues: ShapeIssue[] = []
  const add = (path: ShapeIssue['path'], message: string) => issues.push({ path, message })
  if (!isWorldObject(value)) {
    add([], 'A world is a JSON object: { "version": 1, "nodes": [...] }.')
    return issues
  }
  if (value.version !== 1) add(['version'], 'Expected "version": 1.')
  if (!Array.isArray(value.nodes)) add(['nodes'], 'Expected a "nodes" array.')
  if (value.meta !== undefined) {
    if (!isWorldObject(value.meta)) add(['meta'], 'World "meta" must be an object.')
    else if (value.meta.authors !== undefined && !Array.isArray(value.meta.authors))
      add(['meta', 'authors'], 'World "meta.authors" must be an array.')
  }
  if (
    value.time !== undefined &&
    (typeof value.time !== 'string' || !/^(?:[0-9]|[01][0-9]|2[0-3]):[0-5][0-9]$/.test(value.time))
  )
    add(['time'], 'Time is "HH:MM" (24h), e.g. "18:30".')
  if (value.timezone !== undefined && typeof value.timezone !== 'string')
    add(['timezone'], 'World "timezone" must be a string.')
  if (
    value.avatar !== undefined &&
    !['first', 'third', 'overhead'].includes(value.avatar as string)
  )
    add(['avatar'], 'Avatar is "first", "third" or "overhead".')
  if (value.touch !== undefined && !isWorldTouch(value.touch))
    add(['touch'], 'Touch is true, false, or { "hand": "left" } (or "right").')
  if (value.unit !== undefined && (!finite(value.unit) || value.unit <= 0))
    add(['unit'], 'World "unit" is a positive number.')
  if (value.ground !== undefined && !finite(value.ground))
    add(['ground'], 'World "ground" is a number.')
  if (
    value.gravity !== undefined &&
    (!Array.isArray(value.gravity) || value.gravity.length !== 3 || !value.gravity.every(finite))
  )
    add(['gravity'], 'Gravity is [x, y, z] (numbers).')
  if (value.palette !== undefined && !isWorldObject(value.palette))
    add(['palette'], 'World "palette" is an object of color slots.')
  if (value.controls !== undefined) {
    if (!isWorldObject(value.controls))
      add(['controls'], 'World "controls" must be an object of action to key codes.')
    else
      for (const [action, keys] of Object.entries(value.controls)) {
        if (!Array.isArray(keys) || keys.some((key) => typeof key !== 'string'))
          add(['controls', action], 'World "controls" values must be arrays of key-code strings.')
      }
  }
  if (value.fonts !== undefined) {
    if (!isWorldObject(value.fonts))
      add(['fonts'], 'World "fonts" must be an object of role to font URL.')
    else
      for (const [role, font] of Object.entries(value.fonts)) {
        const urls = role === 'fallback' && Array.isArray(font) ? font : [font]
        if (urls.some((url) => typeof url !== 'string'))
          add(
            ['fonts', role],
            role === 'fallback'
              ? 'Fallback is a font URL or a list of them.'
              : 'A font role is a font URL.',
          )
      }
  }
  if (value.stream !== undefined && !isStreamSetting(value.stream))
    add(['stream'], STREAM_SETTING_HINT)
  if (value.lod !== undefined && !isLodSetting(value.lod)) add(['lod'], LOD_SETTING_HINT)
  if (value.luminance !== undefined) {
    if (!isWorldObject(value.luminance))
      add(['luminance'], 'World "luminance" must be an object of level to number.')
    else
      for (const [level, number] of Object.entries(value.luminance)) {
        if (!finite(number)) add(['luminance', level], 'World "luminance" values must be numbers.')
      }
  }
  if (
    value.fog !== undefined &&
    (!isWorldObject(value.fog) ||
      typeof value.fog.color !== 'string' ||
      !finite(value.fog.near) ||
      !finite(value.fog.far))
  )
    add(['fog'], 'Fog is { "color": "#…", "near": n, "far": n }.')
  return issues
}

export function nodeShapeIssues(node: unknown, path: ShapeIssue['path']): ShapeIssue[] {
  const issues: ShapeIssue[] = []
  const add = (key: string, message: string) => issues.push({ path: [...path, key], message })
  if (!isWorldObject(node)) return [{ path, message: 'A node is an object with a "type".' }]
  if (typeof node.type !== 'string' || node.type === '')
    return [{ path, message: 'A node needs a "type" (a component name).' }]
  if (node.id !== undefined && (typeof node.id !== 'string' || node.id === ''))
    add('id', 'Node "id" must be a nonempty string.')
  if (node.anchor !== undefined && node.anchor !== 'ground' && node.anchor !== 'surface')
    add('anchor', 'Anchor is "ground" or "surface".')
  if (node.props !== undefined && !isWorldObject(node.props)) add('props', '"props" is an object.')
  if (node.children !== undefined && !Array.isArray(node.children))
    add('children', '"children" is an array of nodes.')
  return issues
}

/** Parse and lightly validate world JSON text. Throws on an unsupported shape. */
export function parseWorld(json: string): WorldData {
  const value: unknown = JSON.parse(json)
  const fail = (issue: ShapeIssue) => {
    throw new Error(`${issue.path.join('.') || 'World'}: ${issue.message}`)
  }
  const first = worldShapeIssues(value)[0]
  if (first) fail(first)
  const data = value as WorldData
  const walk = (nodes: WorldNode[], path: ShapeIssue['path']) => {
    nodes.forEach((node, index) => {
      const at = [...path, index]
      const issue = nodeShapeIssues(node, at)[0]
      if (issue) fail(issue)
      if (node.children) walk(node.children, [...at, 'children'])
    })
  }
  walk(data.nodes, ['nodes'])
  return data
}

/** Collect every existing node id in the tree into `into`. */
function collectIds(nodes: WorldNode[], into: Set<string>): void {
  for (const node of nodes) {
    if (node.id) into.add(node.id)
    if (node.children) collectIds(node.children, into)
  }
}

/** A short id, unique within the `taken` set (which it also updates). */
function makeNodeId(taken: Set<string>): string {
  let id: string
  do {
    id = `n${Math.random().toString(36).slice(2, 8)}`
  } while (taken.has(id))
  taken.add(id)
  return id
}

function withIds(nodes: WorldNode[], taken: Set<string>): WorldNode[] {
  return nodes.map((node) => ({
    ...node,
    id: node.id ?? makeNodeId(taken),
    ...(node.children ? { children: withIds(node.children, taken) } : {}),
  }))
}

/**
 * Return a copy of the world where every node has a stable `id`. Existing ids are
 * preserved; missing ones are generated (unique within the world). The editor calls
 * this on load, so edits and serialized output carry durable node identity even when
 * the source world was hand-authored without ids.
 */
export function assignNodeIds(data: WorldData): WorldData {
  const taken = new Set<string>()
  collectIds(data.nodes, taken)
  return { ...data, nodes: withIds(data.nodes, taken) }
}

/** A valid world `touch` setting. */
export function isWorldTouch(value: unknown): value is WorldTouch {
  if (typeof value === 'boolean') return true
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const keys = Object.keys(value)
  const hand = (value as { hand?: unknown }).hand
  return (
    keys.every((k) => k === 'hand') && (hand === undefined || hand === 'left' || hand === 'right')
  )
}
