// What every tool call shares: the project root, its config, the registry snapshot that
// matches its @runek/core (re-picked when the installed core changes), a fetch cache, and the
// guard that keeps world paths inside the project.
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { resolveItem } from '../info.ts'
import type { IndexItem, Manifest, RegistryIndex, SchemaMap } from '../lib.ts'
import { type Config, fetchIndex, fetchManifest, fetchPropSchema, readConfig } from '../lib.ts'
import { type ResolvedRegistry, resolveRegistry } from '../versions.ts'
import { ToolError } from './protocol.ts'

export type ProjectOptions = {
  /** Project root; world paths resolve against it and may not leave it. */
  cwd: string
  registry?: string
  core?: string
  dir?: string
}

/** A remote, unversioned read (versions.json, a flat registry, docs) is fresh for this long. */
export const SHORT_TTL_MS = 10 * 60_000

type Entry = { value: unknown; at: number }

/**
 * Process-lifetime cache. A read that fails with an older value in hand serves that value and
 * marks the call stale instead of failing.
 */
export class Cache {
  private entries = new Map<string, Entry>()
  stale = false

  async get<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
    const hit = this.entries.get(key)
    if (hit && Date.now() - hit.at < ttl) return hit.value as T
    try {
      const value = await load()
      if (ttl > 0) this.entries.set(key, { value, at: Date.now() })
      return value
    } catch (err) {
      if (!hit) throw err
      this.stale = true
      return hit.value as T
    }
  }
}

const isHttp = (base: string) => /^https?:\/\//.test(base)

export type RegistryRef = { base: string; version?: string; latest?: string; reason?: string }

export class Project {
  readonly options: ProjectOptions
  readonly root: string
  readonly cache = new Cache()

  constructor(options: ProjectOptions) {
    this.options = options
    this.root = resolve(options.cwd)
  }

  config(): Config & { file: boolean } {
    return { ...readConfig(this.root), file: existsSync(join(this.root, 'runek.config.json')) }
  }

  /** The registry base as configured: a URL or a local path (resolved against the root). */
  registryBase(): string {
    const base = this.options.registry ?? this.config().registry
    return isHttp(base) ? base : resolve(this.root, base)
  }

  componentDir(): string {
    return resolve(this.root, this.options.dir ?? this.config().dir)
  }

  /** What decides the snapshot: the config and the installed or declared @runek/core. */
  private stamp(): string {
    const files = [join(this.root, 'package.json'), join(this.root, 'runek.config.json')]
    for (let dir = this.root; ; dir = dirname(dir)) {
      const core = join(dir, 'node_modules', '@runek', 'core', 'package.json')
      if (existsSync(core)) {
        files.push(core)
        break
      }
      if (dirname(dir) === dir) break
    }
    return files.map((f) => (existsSync(f) ? `${f}@${statSync(f).mtimeMs}` : '')).join('|')
  }

  /** How long a read from `base` stays fresh: snapshots never change, local files always may. */
  ttl(base: string, registry?: ResolvedRegistry): number {
    if (!isHttp(base)) return 0
    if (registry?.version && base.startsWith(registry.base)) return Infinity
    if (registry?.latest && registry.latestBase && base.startsWith(registry.latestBase)) {
      return Infinity
    }
    return SHORT_TTL_MS
  }

  async registry(): Promise<ResolvedRegistry> {
    const base = this.registryBase()
    const key = `registry|${base}|${this.options.core ?? ''}|${this.stamp()}`
    return this.cache.get(key, isHttp(base) ? SHORT_TTL_MS : 0, () =>
      resolveRegistry(base, this.root, this.options.core),
    )
  }

  static ref(registry: ResolvedRegistry): RegistryRef {
    return {
      base: registry.base,
      ...(registry.version ? { version: registry.version } : {}),
      ...(registry.latest ? { latest: registry.latest } : {}),
      ...(registry.reason ? { reason: registry.reason } : {}),
    }
  }

  index(registry: ResolvedRegistry, base = registry.base): Promise<RegistryIndex> {
    return this.cache.get(`index|${base}`, this.ttl(base, registry), () => fetchIndex(base))
  }

  manifest(registry: ResolvedRegistry, name: string): Promise<Manifest> {
    const base = registry.base
    return this.cache.get(`manifest|${base}|${name}`, this.ttl(base, registry), () =>
      fetchManifest(base, name),
    )
  }

  /** The prop schema, or null for a snapshot that predates it (before 0.14.0). */
  async propSchema(registry: ResolvedRegistry): Promise<SchemaMap | null> {
    const base = registry.base
    try {
      return await this.cache.get(`props|${base}`, this.ttl(base, registry), () =>
        fetchPropSchema(base),
      )
    } catch (err) {
      if (registry.version && /\(404\)|not found/.test((err as Error).message)) return null
      throw err
    }
  }

  async requirePropSchema(registry: ResolvedRegistry): Promise<SchemaMap> {
    const schema = await this.propSchema(registry)
    if (schema) return schema
    throw new ToolError(
      `registry ${registry.version} has no prop schema (served from 0.14.0 on); upgrade @runek/core, or start the server with --core latest`,
    )
  }

  /** A component by name, or a ToolError saying where it is instead. */
  async findItem(
    registry: ResolvedRegistry,
    items: IndexItem[],
    query: string,
  ): Promise<IndexItem> {
    const q = query.toLowerCase()
    const hit = items.find((i) => i.name.toLowerCase() === q || i.title?.toLowerCase() === q)
    if (hit) return hit
    if (registry.latestBase && registry.latest && registry.version !== registry.latest) {
      const newer = (await this.index(registry, registry.latestBase)).items.find(
        (i) => i.name.toLowerCase() === q || i.title?.toLowerCase() === q,
      )
      if (newer) {
        throw new ToolError(
          `${newer.name} isn't in registry ${registry.version} (the project's @runek/core); it's in ${registry.latest}. Installing it needs "npx @runek/cli add ${newer.name} --core latest", which also upgrades @runek/core to ^${registry.latest}: ask the user first.`,
        )
      }
    }
    try {
      return resolveItem(items, query)
    } catch (err) {
      throw new ToolError(
        (err as Error).message.replace('Run "runek list".', 'Try search_components.'),
      )
    }
  }

  /** Read a world file: relative to the root, inside it, and `.json`. */
  readWorldFile(path: string): string {
    if (!path.toLowerCase().endsWith('.json')) {
      throw new ToolError(`"${path}" is not a .json file; worlds are JSON`)
    }
    const full = isAbsolute(path) ? path : resolve(this.root, path)
    if (!existsSync(full)) throw new ToolError(`no file at ${path} (relative to ${this.root})`)
    const real = realpathSync(full)
    const rel = relative(realpathSync(this.root), real)
    if (rel === '' || rel.startsWith(`..${sep}`) || rel === '..' || isAbsolute(rel)) {
      throw new ToolError(
        `${path} is outside the project (${this.root}); pass the world inline as "world" instead`,
      )
    }
    return readFileSync(real, 'utf8')
  }
}
