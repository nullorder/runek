// Core logic for the Runek CLI, kept free of argument parsing so it can be unit
// tested and reused. The registry is "just data": an index plus one manifest per
// item, served over HTTP or read from a local directory.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

export type RegistryFile = { path: string; content: string; type: string }

export type Manifest = {
  name: string
  title?: string
  type: string
  description?: string
  dependencies: string[]
  registryDependencies: string[]
  files: RegistryFile[]
}

export type IndexItem = {
  name: string
  title?: string
  type: string
  category?: string
  description?: string
}

/** The prop schema shape (mirrors `@runek/core/data`; the CLI stays dependency-free). */
export type PropType =
  | { type: 'number' | 'boolean' | 'color' | 'vec3' | 'function' | 'node' }
  | { type: 'instance'; text?: string }
  | { type: 'string'; suggestions?: string[]; multiline?: boolean }
  | { type: 'enum'; options: (string | number)[] }
  | { type: 'tuple'; items: PropType[] }
  | { type: 'array'; items: PropType }
  | { type: 'object'; ref: string }
  | { type: 'union'; variants: PropType[] }
  | { type: 'unknown'; text?: string }

export type PropSchema = PropType & {
  doc?: string
  optional?: boolean
  default?: unknown
  computed?: string
  palette?: string
}

export type ComponentSchema = {
  kind: 'component' | 'composite'
  seeded?: boolean
  name?: string
  category?: string
  description?: string
  doc?: string
  props: Record<string, PropSchema>
  defs?: Record<string, { props: Record<string, PropSchema> }>
}

export type SchemaMap = Record<string, ComponentSchema>

export type RegistryIndex = { name: string; homepage?: string; items: IndexItem[] }

export type Config = {
  registry: string
  dir: string
}

export const CONFIG_FILE = 'runek.config.json'

export const DEFAULT_CONFIG: Config = {
  registry: 'https://runek.nullorder.org/r',
  dir: 'src/runek',
}

/** The CLI's own version; `package.json` sits one level up from both `src/` and `dist/`. */
export function cliVersion(): string {
  return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
}

// --- config ----------------------------------------------------------------

export function configExists(cwd: string): boolean {
  return existsSync(join(cwd, CONFIG_FILE))
}

export function readConfig(cwd: string): Config {
  const path = join(cwd, CONFIG_FILE)
  if (!existsSync(path)) return { ...DEFAULT_CONFIG }
  return { ...DEFAULT_CONFIG, ...JSON.parse(readFileSync(path, 'utf8')) }
}

export function writeConfig(cwd: string, config: Config): void {
  const body = { $schema: 'https://runek.nullorder.org/registry/config-schema.json', ...config }
  writeFileSync(join(cwd, CONFIG_FILE), `${JSON.stringify(body, null, 2)}\n`)
}

// --- registry client -------------------------------------------------------

function isHttp(base: string): boolean {
  return /^https?:\/\//.test(base)
}

async function readText(base: string, ...segments: string[]): Promise<string> {
  if (isHttp(base)) {
    const url = joinBase(base, ...segments)
    const res = await fetch(url)
    if (!res.ok) throw new Error(`registry request failed (${res.status}) for ${url}`)
    return await res.text()
  }
  const path = join(isAbsolute(base) ? base : resolve(base), ...segments)
  if (!existsSync(path)) throw new Error(`registry file not found: ${path}`)
  return readFileSync(path, 'utf8')
}

async function readJson<T>(base: string, ...segments: string[]): Promise<T> {
  return JSON.parse(await readText(base, ...segments)) as T
}

/** Like `readJson`, but `null` when the file doesn't exist (HTTP 404 or no such path). */
export async function readOptionalJson<T>(base: string, ...segments: string[]): Promise<T | null> {
  if (isHttp(base)) {
    const url = joinBase(base, ...segments)
    const res = await fetch(url)
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`registry request failed (${res.status}) for ${url}`)
    return (await res.json()) as T
  }
  const path = join(isAbsolute(base) ? base : resolve(base), ...segments)
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : null
}

/** Append path segments to a registry base, URL or local path alike. */
export function joinBase(base: string, ...segments: string[]): string {
  return isHttp(base) ? [base.replace(/\/+$/, ''), ...segments].join('/') : join(base, ...segments)
}

export function fetchIndex(base: string): Promise<RegistryIndex> {
  return readJson<RegistryIndex>(base, 'registry.json')
}

export function fetchManifest(base: string, name: string): Promise<Manifest> {
  return readJson<Manifest>(base, 'components', `${name}.json`)
}

/** Every component's props as data (`registry/props.json`), keyed by world-data type. */
export function fetchPropSchema(base: string): Promise<SchemaMap> {
  return readJson<SchemaMap>(base, 'props.json')
}

/** The agent skill the registry serves (`agents/SKILL.md`). */
export function fetchSkill(base: string): Promise<string> {
  return readText(base, 'agents', 'SKILL.md')
}

/**
 * Resolve the given item names plus their registry dependencies, returning
 * manifests with every dependency ordered before the item that needs it.
 */
export async function resolveItems(base: string, names: string[]): Promise<Manifest[]> {
  const seen = new Set<string>()
  const ordered: Manifest[] = []

  async function visit(name: string): Promise<void> {
    if (seen.has(name)) return
    seen.add(name)
    const manifest = await fetchManifest(base, name)
    for (const dep of manifest.registryDependencies ?? []) await visit(dep)
    ordered.push(manifest)
  }

  for (const name of names) await visit(name)
  return ordered
}

// --- writing files ---------------------------------------------------------

export type WriteResult = { written: string[]; skipped: string[] }

/**
 * Write component source verbatim. Components import `@runek/core` from npm
 * (installed as a dependency), so there's no import to rewrite.
 */
export function writeFiles(
  cwd: string,
  dir: string,
  files: RegistryFile[],
  overwrite: boolean,
): WriteResult {
  const result: WriteResult = { written: [], skipped: [] }
  for (const file of files) {
    const dest = join(resolve(cwd, dir), file.path)
    if (existsSync(dest) && !overwrite) {
      result.skipped.push(file.path)
      continue
    }
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, file.content)
    result.written.push(file.path)
  }
  return result
}

/** Union of npm dependencies across resolved manifests, sorted and deduped. */
export function collectDependencies(manifests: Manifest[]): string[] {
  return [...new Set(manifests.flatMap((m) => m.dependencies ?? []))].sort()
}

// --- package manager -------------------------------------------------------

export type PackageManager = 'pnpm' | 'yarn' | 'bun' | 'npm'

export function detectPackageManager(cwd: string): PackageManager {
  let dir = resolve(cwd)
  while (true) {
    if (existsSync(join(dir, 'pnpm-lock.yaml'))) return 'pnpm'
    if (existsSync(join(dir, 'yarn.lock'))) return 'yarn'
    if (existsSync(join(dir, 'bun.lockb')) || existsSync(join(dir, 'bun.lock'))) return 'bun'
    const pkgPath = join(dir, 'package.json')
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { packageManager?: unknown }
        if (typeof pkg.packageManager === 'string') {
          const name = pkg.packageManager.split('@')[0]
          if (name === 'pnpm' || name === 'yarn' || name === 'bun' || name === 'npm') return name
        }
      } catch {
        // Ignore an unreadable package.json and keep looking for a lockfile.
      }
    }
    if (existsSync(join(dir, '.git'))) break
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return 'npm'
}

export function installCommand(pm: PackageManager, deps: string[]): string {
  const verb = pm === 'npm' ? 'install' : 'add'
  return `${pm} ${verb} ${deps.join(' ')}`
}

export function installDependencies(cwd: string, pm: PackageManager, deps: string[]): void {
  const verb = pm === 'npm' ? 'install' : 'add'
  execFileSync(pm, [verb, ...deps], { cwd, stdio: 'inherit' })
}
