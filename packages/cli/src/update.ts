// What `runek diff` reports and `runek update` writes: for each installed component, its files
// as installed (base), as they are now (yours) and as the target snapshot ships them (theirs),
// merged three ways. Pure planning plus one function that writes a plan; no printing.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fetchIndex, fetchManifest, joinBase, type Manifest } from './lib.ts'
import { hashContent, type Lock, type LockEntry, lockEntry, normalize } from './lock.ts'
import { changeCount, joinLines, merge3, splitLines, usesCrlf } from './merge.ts'
import { compareVersions, type ResolvedRegistry } from './versions.ts'

export type FileStatus =
  /** Yours already matches the target. */
  | 'same'
  /** The registry changed it and you didn't: take the target. */
  | 'update'
  /** You changed it and the registry didn't: keep yours. */
  | 'edited'
  /** Both changed it and the changes combine. */
  | 'merge'
  /** Both changed the same lines, or there are unresolved markers from a previous update. */
  | 'conflict'
  /** In the target, not on disk (new in the target, or deleted here): write it. */
  | 'add'
  /** Gone from the target: yours stays, unmanaged. */
  | 'drop'

export type FilePlan = {
  path: string
  status: FileStatus
  base?: string
  yours?: string
  target?: string
  /** What `update` writes; absent for an already unresolved conflict. */
  result?: string
  conflicts: number
}

export type ComponentStatus = 'up to date' | 'update' | 'edited' | 'merge' | 'conflict' | 'removed'

export type ComponentPlan = {
  name: string
  /** The snapshot it was installed from (the merge base); null when unknown. */
  from: string | null
  /** The base was guessed: no record and no snapshot matched the files exactly. */
  assumed: boolean
  /** The target snapshot; null for an unversioned registry. */
  to: string | null
  status: ComponentStatus
  files: FilePlan[]
  target: Manifest | null
}

export type Fetch = (version: string | null, name: string) => Promise<Manifest | null>

/** Manifests from the registry's root, by snapshot; null when the component isn't in it. */
export function fetcher(registry: ResolvedRegistry): Fetch {
  const cache = new Map<string, Promise<Manifest | null>>()
  return (version, name) => {
    const key = `${version}|${name}`
    let hit = cache.get(key)
    if (!hit) {
      const base = version && registry.index ? joinBase(registry.root, version) : registry.root
      hit = fetchManifest(base, name).catch((err: Error) => {
        if (/\(404\)|not found/.test(err.message)) return null
        throw err
      })
      cache.set(key, hit)
    }
    return hit
  }
}

/** Run `fn` over `items`, at most `limit` at a time, keeping order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>) {
  const out: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

const readLocal = (root: string, path: string) => {
  const full = join(root, path)
  return existsSync(full) ? readFileSync(full, 'utf8') : undefined
}

const same = (a: string, b: string) => normalize(a) === normalize(b)

/** Every file of `manifest` is in `root`, exactly as the registry serves it. */
function identical(root: string, manifest: Manifest): boolean {
  return manifest.files.every((f) => {
    const local = readLocal(root, f.path)
    return local !== undefined && same(local, f.content)
  })
}

export type Installed = { name: string; entry?: LockEntry }

/**
 * The components in the project: those in the lock, plus any of `candidates` (the target's
 * index) whose main file (the first in its manifest) is in the component directory. Not every
 * file: a newer release may add helper files the project doesn't have yet.
 */
export async function findInstalled(
  componentDir: string,
  lock: Lock,
  candidates: string[],
  targetVersion: string | null,
  fetch: Fetch,
): Promise<Installed[]> {
  const recorded = Object.keys(lock.components)
  const rest = candidates.filter((name) => !(name in lock.components))
  const found = await mapLimit(rest, 8, async (name) => {
    const manifest = await fetch(targetVersion, name)
    if (!manifest || manifest.files.length === 0) return null
    return existsSync(join(componentDir, manifest.files[0].path)) ? name : null
  })
  return [
    ...recorded.map((name) => ({ name, entry: lock.components[name] })),
    ...found.filter((name): name is string => name !== null).map((name) => ({ name })),
  ].sort((a, b) => a.name.localeCompare(b.name))
}

export type Base = { version: string | null; manifest: Manifest | null; assumed: boolean }

/**
 * The snapshot a component was installed from. A lock entry names it (and the registry still
 * serves it with the recorded content); otherwise the newest served snapshot at or below `cap`
 * whose files match the ones on disk exactly; otherwise, assumed, the newest at or below `cap`.
 */
export async function findBase(
  name: string,
  componentDir: string,
  entry: LockEntry | undefined,
  registry: ResolvedRegistry,
  cap: string | null,
  fetch: Fetch,
): Promise<Base> {
  if (!registry.index) {
    const manifest = await fetch(null, name)
    if (manifest && entry && matchesEntry(manifest, entry)) {
      return { version: null, manifest, assumed: false }
    }
    if (manifest && identical(componentDir, manifest)) {
      return { version: null, manifest, assumed: false }
    }
    return { version: null, manifest: null, assumed: false }
  }
  if (entry?.registry) {
    const manifest = await fetch(entry.registry, name)
    if (manifest && matchesEntry(manifest, entry)) {
      return { version: entry.registry, manifest, assumed: !!entry.assumed }
    }
  }
  const ceiling = entry?.registry ?? cap
  const served = registry.index.versions
    .filter((v) => !ceiling || compareVersions(v, ceiling) <= 0)
    .sort((a, b) => compareVersions(b, a))
  // Nothing matches exactly when you've edited the files: guess the snapshot they're closest to.
  let best: Base & { distance: number } = {
    version: null,
    manifest: null,
    assumed: true,
    distance: Infinity,
  }
  for (const version of served) {
    const manifest = await fetch(version, name)
    if (!manifest) break
    const distance = distanceTo(componentDir, manifest)
    if (distance === 0) return { version, manifest, assumed: false }
    if (distance < best.distance) best = { version, manifest, assumed: true, distance }
  }
  return { version: best.version, manifest: best.manifest, assumed: best.manifest !== null }
}

/** Lines that differ between the files on disk and `manifest`'s (a missing file counts whole). */
function distanceTo(root: string, manifest: Manifest): number {
  let total = 0
  for (const f of manifest.files) {
    const local = readLocal(root, f.path)
    const theirs = splitLines(f.content)
    if (local === undefined) total += theirs.length
    else {
      const { added, removed } = changeCount(splitLines(local), theirs)
      total += added + removed
    }
  }
  return total
}

function matchesEntry(manifest: Manifest, entry: LockEntry): boolean {
  return manifest.files.every((f) => entry.files[f.path] === hashContent(f.content))
}

/** Existing whole marker lines; a separator alone may be ordinary text. */
function existingConflicts(text: string): number {
  let starts = 0
  let ends = 0
  for (const line of splitLines(text)) {
    if (/^<<<<<<<(?:[ \t].*)?$/.test(line)) starts++
    if (/^>>>>>>>(?:[ \t].*)?$/.test(line)) ends++
  }
  return Math.max(starts, ends)
}

/** One file's three versions → what to do with it. `overwrite` takes the target whatever you changed. */
export function planFile(
  path: string,
  base: string | undefined,
  yours: string | undefined,
  target: string | undefined,
  labels: { yours: string; theirs: string },
  overwrite = false,
): FilePlan {
  const plan = { path, base, yours, target, conflicts: 0 }
  if (target === undefined) {
    // A tracked file can disappear from a later snapshot before its old conflict is resolved.
    if (!overwrite && base !== undefined && yours !== undefined && !same(yours, base)) {
      const conflicts = existingConflicts(yours)
      if (conflicts) return { ...plan, status: 'conflict', conflicts }
    }
    return { ...plan, status: 'drop' }
  }
  if (yours === undefined) return { ...plan, status: 'add', result: target }
  if (same(yours, target)) return { ...plan, status: 'same' }
  const crlf = usesCrlf(yours)
  const written = (text: string) => (crlf ? joinLines(splitLines(text), true) : text)
  if (overwrite) return { ...plan, status: 'update', result: written(target) }
  if (base !== undefined && same(yours, base)) {
    return { ...plan, status: 'update', result: written(target) }
  }
  // The lock already moved when the markers were written. Do not merge or advance it again
  // until the user resolves them (or explicitly chooses to overwrite the file).
  const conflicts = existingConflicts(yours)
  if (conflicts) return { ...plan, status: 'conflict', conflicts }
  if (base !== undefined && same(target, base)) return { ...plan, status: 'edited' }
  const merged = merge3(splitLines(base ?? ''), splitLines(yours), splitLines(target), labels)
  return {
    ...plan,
    status: merged.conflicts ? 'conflict' : 'merge',
    result: joinLines(merged.lines, crlf),
    conflicts: merged.conflicts,
  }
}

export function componentStatus(files: FilePlan[]): ComponentStatus {
  const has = (...s: FileStatus[]) => files.some((f) => s.includes(f.status))
  if (has('conflict')) return 'conflict'
  if (has('merge') || (has('update', 'add') && has('edited'))) return 'merge'
  if (has('update', 'add')) return 'update'
  if (has('edited')) return 'edited'
  return 'up to date'
}

export type PlanOptions = {
  componentDir: string
  registry: ResolvedRegistry
  lock: Lock
  installed: Installed[]
  /** The newest snapshot a base may come from when nothing records it (the installed core). */
  cap: string | null
  overwrite?: boolean
  fetch: Fetch
}

/** The plan for every installed component, against the registry's chosen snapshot. */
export async function planUpdates(options: PlanOptions): Promise<ComponentPlan[]> {
  const { componentDir, registry, installed, cap, fetch } = options
  const to = registry.version ?? null
  return mapLimit(installed, 8, async ({ name, entry }) => {
    const [target, base] = await Promise.all([
      fetch(to, name),
      findBase(name, componentDir, entry, registry, cap, fetch),
    ])
    if (!target) {
      return {
        name,
        from: base.version,
        assumed: base.assumed,
        to,
        status: 'removed' as const,
        files: [],
        target: null,
      }
    }
    const labels = { yours: 'yours', theirs: to ? `registry ${to}` : 'registry' }
    const paths = [
      ...new Set([
        ...(base.manifest?.files.map((f) => f.path) ?? []),
        ...target.files.map((f) => f.path),
      ]),
    ]
    const files = paths.map((path) =>
      planFile(
        path,
        base.manifest?.files.find((f) => f.path === path)?.content,
        readLocal(componentDir, path),
        target.files.find((f) => f.path === path)?.content,
        labels,
        options.overwrite,
      ),
    )
    return {
      name,
      from: base.version,
      assumed: base.assumed,
      to,
      status: componentStatus(files),
      files,
      target,
    }
  })
}

/** Registry dependencies of the targets that aren't installed yet. */
export function missingDependencies(plans: ComponentPlan[], installed: Installed[]): string[] {
  const have = new Set(installed.map((i) => i.name))
  const wanted = plans.flatMap((p) => p.target?.registryDependencies ?? [])
  return [...new Set(wanted)].filter((name) => !have.has(name)).sort()
}

/** Lines changed on each side, for the status table. */
export function fileCounts(file: FilePlan) {
  const lines = (text?: string) => (text === undefined ? [] : splitLines(text))
  return {
    yours: changeCount(lines(file.base), lines(file.yours)),
    registry: changeCount(lines(file.base ?? file.yours), lines(file.target)),
  }
}

/** Paths with existing conflicts, as distinct from new conflicts a plan would write. */
export function unresolvedConflicts(plans: ComponentPlan[]): string[] {
  return [
    ...new Set(
      plans.flatMap((plan) =>
        plan.files
          .filter((file) => file.status === 'conflict' && file.result === undefined)
          .map((file) => file.path),
      ),
    ),
  ]
}

/**
 * Write a plan's files and point the lock at the target. Returns the paths written. A helper
 * file several components ship (`nodes/uniforms.ts`) is written once, from the first plan.
 */
export function applyPlan(componentDir: string, plans: ComponentPlan[], lock: Lock): string[] {
  const unresolved = unresolvedConflicts(plans)
  if (unresolved.length) throw new Error(`unresolved conflicts: ${unresolved.join(', ')}`)
  const written: string[] = []
  for (const plan of plans) {
    if (!plan.target) continue
    for (const file of plan.files) {
      if (file.result === undefined || written.includes(file.path)) continue
      const full = join(componentDir, file.path)
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, file.result)
      written.push(file.path)
    }
    lock.components[plan.name] = lockEntry(plan.target, plan.to)
  }
  return written
}

export type ProjectPlan = { installed: Installed[]; plans: ComponentPlan[]; adds: string[] }

/** Plan the named components (every installed one when `names` is empty) against `registry`. */
export async function planProject(options: {
  componentDir: string
  registry: ResolvedRegistry
  lock: Lock
  names?: string[]
  overwrite?: boolean
}): Promise<ProjectPlan> {
  const { componentDir, registry, lock } = options
  const names = options.names ?? []
  const fetch = fetcher(registry)
  const index = await fetchIndex(registry.base)
  const installed = await findInstalled(
    componentDir,
    lock,
    index.items.map((i) => i.name),
    registry.version ?? null,
    fetch,
  )
  const unknown = names.filter((n) => !installed.some((i) => i.name === n))
  if (unknown.length) throw new Error(`not installed: ${unknown.join(', ')}`)
  const chosen = names.length ? installed.filter((i) => names.includes(i.name)) : installed
  const plans = await planUpdates({
    componentDir,
    registry,
    lock,
    installed: chosen,
    cap: registry.core?.version ?? registry.version ?? null,
    overwrite: options.overwrite,
    fetch,
  })
  return { installed, plans, adds: missingDependencies(plans, installed) }
}

/** Something would change: an update, a merge, a conflict, or a new dependency. */
export const hasPending = ({ plans, adds }: ProjectPlan) =>
  adds.length > 0 || plans.some((p) => ['update', 'merge', 'conflict'].includes(p.status))

/** A plan as data (`runek diff --json`, the `outdated` MCP tool). */
export function summarize(registry: ResolvedRegistry, { plans, adds }: ProjectPlan) {
  return {
    registry: registry.version ?? null,
    components: plans.map((p) => ({
      name: p.name,
      from: p.from,
      to: p.to,
      assumed: p.assumed,
      status: p.status,
      files: p.files
        .filter((f) => f.status !== 'same')
        .map((f) => ({ path: f.path, status: f.status, conflicts: f.conflicts, ...fileCounts(f) })),
    })),
    adds,
  }
}
