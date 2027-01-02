#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { versionOutput } from './banner.ts'
import { applyFixes, describeIssue, loadCoreData, loadGroundRegistry } from './check.ts'
import { componentInfo, formatInfo, resolveItem } from './info.ts'
import {
  type Config,
  cliVersion,
  collectDependencies,
  configExists,
  DEFAULT_CONFIG,
  detectPackageManager,
  fetchIndex,
  fetchManifest,
  fetchPropSchema,
  fetchSkill,
  installCommand,
  installDependencies,
  type Manifest,
  readConfig,
  resolveItems,
  writeConfig,
  writeFiles,
} from './lib.ts'
import { LOCK_FILE, type Lock, lockEntry, normalize, readLock, writeLock } from './lock.ts'
import { splitLines, unifiedDiff } from './merge.ts'
import { previewUrl, SHARE_SOFT_LIMIT } from './preview.ts'
import {
  applyPlan,
  type ComponentPlan,
  type ComponentStatus,
  fileCounts,
  hasPending,
  type ProjectPlan,
  planProject,
  summarize,
  unresolvedConflicts,
} from './update.ts'
import {
  buildReport,
  customTypes,
  exitCode,
  loadValidator,
  parseWorldText,
  type ValidationIssue,
} from './validate.ts'
import { type ResolvedRegistry, resolveRegistry, sameReleaseLine } from './versions.ts'

const color = (code: string) => (s: string) => `\x1b[${code}m${s}\x1b[0m`
const bold = color('1')
const dim = color('2')
const green = color('32')
const yellow = color('33')
const red = color('31')
const cyan = color('36')

type Options = {
  registry?: string
  core?: string
  dir?: string
  'no-install'?: boolean
  overwrite?: boolean
  force?: boolean
  strict?: boolean
  fix?: boolean
  tolerance?: string
  json?: boolean
  out?: string
  open?: boolean
  cwd?: string
  local?: boolean
  upstream?: boolean
  'exit-code'?: boolean
  'dry-run'?: boolean
}

const SKILL_PATH = '.claude/skills/runek/SKILL.md'

const CONFIG_HINT = cyan('runek.config.json')

const HELP = `${bold('runek')} — pull procedural 3D component source into your project

${bold('Usage')}
  runek init [options]              Create ${CONFIG_HINT} and the component directory
  runek add <name...> [options]     Add components (and their dependencies)
  runek list [options]              List everything in the registry
  runek diff [name...] [options]    What an update would change, and your own edits
  runek update [name...] [options]  Re-pull components, merging in your edits
  runek info <name> [options]       Show a component's props, defaults, deps, and examples
  runek validate <file> [options]   Check a world file's types, props, and values
  runek check-world <file> [opts]   Find buried and floating nodes in a world file
  runek preview <file> [--open]     Print a workshop link that opens the world in the browser
  runek skill [--out <path>]        Install the Runek agent skill for coding agents
  runek mcp [options]               Run the read-only MCP server for agent clients (stdio)
  runek version                     Print the CLI version

${bold('Options')}
  --registry <url|path>   Registry base (default: ${DEFAULT_CONFIG.registry})
  --core <version|latest> Use the registry for this @runek/core (default: the project's)
  --dir <path>            Install directory (default: ${DEFAULT_CONFIG.dir})
  --overwrite             Overwrite files that already exist (update: drop your edits)
  --no-install            Print the dependency install command instead of running it
  --force                 (init) overwrite an existing config
  --strict                (validate, check-world) exit non-zero on warnings / anything found
  --fix                   (check-world) write the suggested Y values into the file
  --tolerance <units>     (check-world) allowed gap before flagging (default 0.08)
  --json                  (list, info, validate, check-world) machine-readable output
  --out <path>            (skill) where to write the skill (default: ${SKILL_PATH})
  --open                  (preview) open the link in your browser
  --cwd <path>            (mcp) project root (default: the directory it starts in)
  --local                 (diff) show your edits instead
  --upstream              (diff) show the registry's changes instead
  --exit-code             (diff) exit 1 when an update would change anything
  --dry-run               (update) report what would change, write nothing
  -v, --version           Print the CLI version
  -h, --help              Show this help

${bold('Examples')}
  runek init
  runek add player terrain bookshelf
  runek list --registry ./registry
  runek add bookshelf --core latest
  runek diff
  runek update --core latest
  runek info bookshelf
  runek validate public/world.json
  runek check-world public/world.json --strict
`

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      registry: { type: 'string' },
      core: { type: 'string' },
      dir: { type: 'string' },
      'no-install': { type: 'boolean' },
      overwrite: { type: 'boolean' },
      force: { type: 'boolean' },
      strict: { type: 'boolean' },
      fix: { type: 'boolean' },
      tolerance: { type: 'string' },
      json: { type: 'boolean' },
      out: { type: 'string' },
      open: { type: 'boolean' },
      cwd: { type: 'string' },
      local: { type: 'boolean' },
      upstream: { type: 'boolean' },
      'exit-code': { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  })

  const [command, ...names] = positionals
  const opts = values as Options & { help?: boolean; version?: boolean }

  if (opts.version || command === 'version') {
    process.stdout.write(
      versionOutput(cliVersion(), {
        tty: Boolean(process.stdout.isTTY),
        columns: process.stdout.columns,
        color: !process.env.NO_COLOR,
      }),
    )
    return
  }
  if (opts.help || command === 'help' || !command) {
    process.stdout.write(HELP)
    return
  }

  switch (command) {
    case 'init':
      return init(opts)
    case 'add':
      return add(names, opts)
    case 'list':
    case 'ls':
      return list(opts)
    case 'diff':
      return diff(names, opts)
    case 'update':
      return update(names, opts)
    case 'info':
      return info(names[0], opts)
    case 'validate':
      return validate(names[0], opts)
    case 'check-world':
      return checkWorld(names[0], opts)
    case 'preview':
      return preview(names[0], opts)
    case 'skill':
      return skill(opts)
    case 'mcp': {
      const { runMcp } = await import('./mcp/server.ts')
      return runMcp({
        cwd: resolve(opts.cwd ?? process.cwd()),
        registry: opts.registry,
        core: opts.core,
        dir: opts.dir,
      })
    }
    default:
      throw new Error(`unknown command "${command}" — run "runek --help"`)
  }
}

function init(opts: Options): void {
  const cwd = process.cwd()
  if (configExists(cwd) && !opts.force) {
    throw new Error(`${CONFIG_HINT} already exists — pass --force to overwrite`)
  }
  const config: Config = { ...DEFAULT_CONFIG }
  if (opts.registry) config.registry = opts.registry
  if (opts.dir) config.dir = opts.dir

  writeConfig(cwd, config)
  mkdirSync(resolve(cwd, config.dir), { recursive: true })

  console.log(`${green('✓')} wrote ${CONFIG_HINT}`)
  console.log(`${green('✓')} created ${cyan(config.dir)}`)
  console.log(`\n${bold('Next:')} runek add player terrain bookshelf`)
  console.log(
    dim(
      'Using a coding agent? "runek skill" installs the Runek skill for it; "runek mcp" serves its tools over MCP.',
    ),
  )
}

async function add(names: string[], opts: Options): Promise<void> {
  if (names.length === 0)
    throw new Error('specify at least one component, e.g. "runek add bookshelf"')

  const cwd = process.cwd()
  const config = readConfig(cwd)
  if (opts.dir) config.dir = opts.dir

  const registry = await registryFor(opts, cwd)
  await explainMissing(registry, names)
  const manifests = await resolveItems(registry.base, names)
  const { core } = registry
  if (opts.core && core && registry.version && !sameReleaseLine(core.version, registry.version)) {
    console.log(
      yellow(
        `⚠ this moves @runek/core from ${core.version} to ^${registry.version}; components you added before may need re-adding (--overwrite)`,
      ),
    )
  }
  const requested = new Set(names)
  for (const m of manifests) {
    const tag = requested.has(m.name) ? '' : dim(' (dependency)')
    console.log(`${cyan('•')} ${m.name}${tag}`)
  }

  const files = manifests.flatMap((m) => m.files)
  const { written, skipped } = writeFiles(cwd, config.dir, files, !!opts.overwrite)
  for (const path of written) console.log(`  ${green('+')} ${config.dir}/${path}`)
  for (const path of skipped)
    console.log(`  ${yellow('•')} ${config.dir}/${path} ${dim('(exists, skipped)')}`)
  if (skipped.length > 0) console.log(dim('  pass --overwrite to replace skipped files'))
  recordInstalls(cwd, resolve(cwd, config.dir), manifests, registry.version ?? null)

  const deps = collectDependencies(manifests)
  if (deps.length === 0) {
    console.log(`\n${green('✓')} done`)
    return
  }

  const pm = detectPackageManager(cwd)
  if (opts['no-install']) {
    console.log(`\n${bold('Install dependencies:')}\n  ${installCommand(pm, deps)}`)
    return
  }
  console.log(`\n${bold('Installing')} ${deps.join(', ')} ${dim(`(${pm})`)}`)
  installDependencies(cwd, pm, deps)
  console.log(`\n${green('✓')} done`)
}

/**
 * Record in the lock what `add` put in place: a component whose files are all as the registry
 * serves them (written now, or already identical). One with a file left as you had it keeps
 * its old record, so `diff` and `update` still know what you started from.
 */
function recordInstalls(
  cwd: string,
  componentDir: string,
  manifests: Manifest[],
  version: string | null,
): void {
  const lock = readLock(cwd)
  let changed = false
  for (const m of manifests) {
    if (!asServed(componentDir, m)) continue
    lock.components[m.name] = lockEntry(m, version)
    changed = true
  }
  if (changed) writeLock(cwd, lock)
}

/** Every file of `m` is on disk exactly as the registry serves it. */
function asServed(componentDir: string, m: Manifest): boolean {
  return m.files.every((f) => {
    const path = join(componentDir, f.path)
    return existsSync(path) && normalize(readFileSync(path, 'utf8')) === normalize(f.content)
  })
}

type Planned = ProjectPlan & {
  cwd: string
  dir: string
  componentDir: string
  registry: ResolvedRegistry
  lock: Lock
}

/** Plan `diff` / `update` for the named components (all installed ones when none are named). */
async function planFor(names: string[], opts: Options): Promise<Planned> {
  const cwd = process.cwd()
  const config = readConfig(cwd)
  const dir = opts.dir ?? config.dir
  const componentDir = resolve(cwd, dir)
  const registry = await registryFor(opts, cwd)
  const lock = readLock(cwd)
  const plan = await planProject({
    componentDir,
    registry,
    lock,
    names,
    overwrite: !!opts.overwrite,
  })
  if (plan.installed.length === 0) {
    throw new Error(`no Runek components found in ${dir}; add some with "runek add <name>"`)
  }
  return { ...plan, cwd, dir, componentDir, registry, lock }
}

const STATUS_COLOR: Record<ComponentStatus, (s: string) => string> = {
  'up to date': dim,
  update: cyan,
  edited: (s) => s,
  merge: yellow,
  conflict: red,
  removed: yellow,
}

function describePlan(plan: ComponentPlan): string {
  const changed = plan.files.filter((f) => f.status !== 'same')
  if (plan.status === 'removed') return dim('not in this registry snapshot; your files stay')
  if (plan.status === 'conflict') {
    return changed
      .filter((f) => f.status === 'conflict')
      .map((f) => `${f.path} (${f.conflicts} conflict${f.conflicts === 1 ? '' : 's'})`)
      .join(', ')
  }
  return changed
    .map((f) => {
      const { yours, registry } = fileCounts(f)
      if (f.status === 'add') return `${f.path} (new)`
      if (f.status === 'drop') return `${f.path} (dropped by the registry; yours stays)`
      if (f.status === 'edited') return `${f.path} yours +${yours.added} -${yours.removed}`
      if (f.status === 'merge') {
        return `${f.path} yours +${yours.added} -${yours.removed}, registry +${registry.added} -${registry.removed}`
      }
      return `${f.path} +${registry.added} -${registry.removed}`
    })
    .join(', ')
}

function printPlans(planned: Planned): void {
  const width = Math.max(...planned.plans.map((p) => p.name.length))
  for (const plan of planned.plans) {
    const from = plan.from ?? '?'
    const versions = plan.to && plan.from !== plan.to ? `${from} → ${plan.to}` : from
    const assumed = plan.assumed ? dim(' (base guessed)') : ''
    const detail = describePlan(plan)
    console.log(
      `  ${plan.name.padEnd(width)}  ${versions.padEnd(17)} ${STATUS_COLOR[plan.status](plan.status.padEnd(10))} ${detail}${assumed}`,
    )
  }
  if (planned.adds.length)
    console.log(`  ${green('+')} adds ${planned.adds.join(', ')} ${dim('(new dependencies)')}`)
}

function reportUnresolved(planned: Planned): boolean {
  const unresolved = unresolvedConflicts(planned.plans)
  if (!unresolved.length) return false
  console.error(red(`${unresolved.length} file(s) with unresolved conflict markers:`))
  for (const path of unresolved) console.error(`  ${planned.dir}/${path}`)
  console.error('Resolve these markers before updating.')
  process.exitCode = 1
  return true
}

async function diff(names: string[], opts: Options): Promise<void> {
  if (opts.local && opts.upstream) throw new Error('pass --local or --upstream, not both')
  const planned = await planFor(names, opts)
  const unresolved = reportUnresolved(planned)
  if (opts['exit-code'] && hasPending(planned)) process.exitCode = 1
  if (opts.json) {
    printJson(summarize(planned.registry, planned))
    return
  }
  if (names.length === 0 && !opts.local && !opts.upstream) {
    printPlans(planned)
    if (unresolved) return
    console.log(
      hasPending(planned)
        ? dim('\n"runek diff <name>" shows the changes; "runek update" applies them')
        : `\n${green('✓')} nothing to update`,
    )
    return
  }
  const where = (path: string) => `${planned.dir}/${path}`
  for (const plan of planned.plans) {
    for (const file of plan.files) {
      const lines = (text?: string) => (text === undefined ? [] : splitLines(text))
      let out = ''
      if (opts.local) {
        out = unifiedDiff(lines(file.base), lines(file.yours), {
          from: `registry ${plan.from ?? '?'}/${file.path}`,
          to: where(file.path),
        })
      } else if (opts.upstream) {
        out = unifiedDiff(lines(file.base), lines(file.target), {
          from: `registry ${plan.from ?? '?'}/${file.path}`,
          to: `registry ${plan.to ?? '?'}/${file.path}`,
        })
      } else if (file.result !== undefined) {
        out = unifiedDiff(lines(file.yours), lines(file.result), {
          from: where(file.path),
          to: `${where(file.path)} (after update)`,
        })
      }
      if (out) process.stdout.write(colorDiff(out))
    }
  }
}

function colorDiff(text: string): string {
  if (!process.stdout.isTTY || process.env.NO_COLOR) return text
  return text
    .split('\n')
    .map((line) =>
      line.startsWith('+++') || line.startsWith('---')
        ? bold(line)
        : line.startsWith('@@')
          ? cyan(line)
          : line.startsWith('+')
            ? green(line)
            : line.startsWith('-')
              ? red(line)
              : line,
    )
    .join('\n')
}

async function update(names: string[], opts: Options): Promise<void> {
  const planned = await planFor(names, opts)
  if (reportUnresolved(planned)) return
  const { registry } = planned
  const core = registry.core?.version
  const crossing = Boolean(core && registry.version && !sameReleaseLine(core, registry.version))
  if (crossing && names.length && !opts.force) {
    throw new Error(
      `moving to registry ${registry.version} also moves @runek/core from ${core}; update every component together ("runek update${opts.core ? ` --core ${opts.core}` : ''}") so none is left on the old API, or pass --force`,
    )
  }
  printPlans(planned)
  const changing = planned.plans.filter((p) => ['update', 'merge', 'conflict'].includes(p.status))
  if (opts['dry-run']) {
    console.log(dim('\n--dry-run: nothing written'))
    return
  }

  const written = applyPlan(planned.componentDir, planned.plans, planned.lock)
  for (const path of written) console.log(`  ${green('~')} ${planned.dir}/${path}`)

  // Crossing a release line moves @runek/core, which every component's dependencies carry.
  let manifests: Manifest[] = (crossing ? planned.plans : changing).flatMap((p) =>
    p.target ? [p.target] : [],
  )
  if (planned.adds.length) {
    const added = await resolveItems(registry.base, planned.adds)
    const fresh = added.filter((m) => !planned.installed.some((i) => i.name === m.name))
    const result = writeFiles(
      planned.cwd,
      planned.dir,
      fresh.flatMap((m) => m.files),
      false,
    )
    for (const path of result.written) console.log(`  ${green('+')} ${planned.dir}/${path}`)
    for (const m of fresh) {
      if (asServed(planned.componentDir, m)) {
        planned.lock.components[m.name] = lockEntry(m, registry.version ?? null)
      }
    }
    manifests = [...manifests, ...fresh]
  }
  writeLock(planned.cwd, planned.lock)
  console.log(dim(`  wrote ${LOCK_FILE}`))

  const conflicted = planned.plans.flatMap((p) =>
    p.files.filter((f) => f.status === 'conflict').map((f) => `${planned.dir}/${f.path}`),
  )
  // Before installing, so a failed install doesn't hide which files need resolving.
  if (conflicted.length) {
    console.log(
      `\n${red(`${conflicted.length} file(s) with conflicts`)}, marked <<<<<<< yours / >>>>>>> registry:`,
    )
    for (const path of conflicted) console.log(`  ${path}`)
    process.exitCode = 1
  }
  const deps = collectDependencies(manifests)
  if (deps.length) {
    const pm = detectPackageManager(planned.cwd)
    if (opts['no-install']) {
      console.log(`\n${bold('Install dependencies:')}\n  ${installCommand(pm, deps)}`)
    } else {
      console.log(`\n${bold('Installing')} ${deps.join(', ')} ${dim(`(${pm})`)}`)
      installDependencies(planned.cwd, pm, deps)
    }
  }
  if (conflicted.length) return
  console.log(`\n${green('✓')} ${changing.length ? 'updated' : 'nothing to update'}`)
}

async function list(opts: Options): Promise<void> {
  const index = await fetchIndex((await registryFor(opts)).base)
  if (opts.json) {
    printJson(index.items)
    return
  }

  const byCategory = new Map<string, typeof index.items>()
  for (const item of index.items) {
    const key = item.category ?? 'other'
    const group = byCategory.get(key) ?? []
    group.push(item)
    byCategory.set(key, group)
  }

  for (const [category, items] of [...byCategory].sort()) {
    console.log(`\n${bold(category)}`)
    for (const item of items) {
      console.log(`  ${cyan(item.name.padEnd(12))} ${dim(item.description ?? '')}`)
    }
  }
}

async function checkWorld(file: string | undefined, opts: Options): Promise<void> {
  if (!file) throw new Error('specify a world file, e.g. "runek check-world public/world.json"')
  const cwd = process.cwd()
  const config = readConfig(cwd)
  const dir = resolve(cwd, opts.dir ?? config.dir)
  const path = resolve(cwd, file)
  const tolerance = opts.tolerance === undefined ? undefined : Number(opts.tolerance)
  if (tolerance !== undefined && !(tolerance >= 0)) throw new Error('--tolerance must be a number')

  const core = await loadCoreData([dir, cwd, dirname(path)])
  const registry = await loadGroundRegistry(dir)
  const world = core.parseWorld(readFileSync(path, 'utf8'))
  const issues = core.checkWorld(world, registry, { tolerance })

  const surfaces = Object.entries(registry)
    .filter(([, entry]) => 'surface' in entry)
    .map(([type]) => type)
  if (opts.json) {
    const fixed = opts.fix && issues.length ? applyFixes(world, issues) : 0
    if (fixed) writeFileSync(path, core.serializeWorld(world))
    printJson({ surfaces, issues, ...(opts.fix ? { fixed } : {}) })
    if (opts.strict && issues.length && !opts.fix) process.exitCode = 1
    return
  }
  console.log(dim(`surfaces from ${opts.dir ?? config.dir}: ${surfaces.join(', ') || 'none'}`))

  if (issues.length === 0) {
    console.log(`${green('✓')} nothing buried or floating in ${file}`)
    return
  }
  for (const issue of issues) {
    const mark = issue.kind === 'floating' ? yellow('floating') : red(issue.kind)
    console.log(`  ${mark} ${describeIssue(issue)}`)
  }

  if (opts.fix) {
    const fixed = applyFixes(world, issues)
    writeFileSync(path, core.serializeWorld(world))
    console.log(`\n${green('✓')} fixed ${fixed} node(s) in ${file}`)
    return
  }
  console.log(
    `\n${bold(`${issues.length} issue(s).`)} ${dim('--fix writes the suggested Y values')}`,
  )
  if (opts.strict) process.exitCode = 1
}

async function info(name: string | undefined, opts: Options): Promise<void> {
  if (!name) throw new Error('specify a component, e.g. "runek info bookshelf"')
  const registry = await registryFor(opts)
  const base = registry.base
  const [index, schema] = await Promise.all([
    fetchIndex(base),
    inSnapshot(registry, fetchPropSchema(base), 'prop schema'),
  ])
  const item = resolveItem(index.items, name)
  const manifest = await fetchManifest(base, item.name)
  const card = componentInfo(item, manifest, item.title ? schema[item.title] : undefined)
  if (opts.json) printJson(card)
  else process.stdout.write(formatInfo(card, { bold, dim }))
}

async function validate(file: string | undefined, opts: Options): Promise<void> {
  if (!file) throw new Error('specify a world file, e.g. "runek validate public/world.json"')
  const cwd = process.cwd()
  const config = readConfig(cwd)
  const dir = resolve(cwd, opts.dir ?? config.dir)
  const path = resolve(cwd, file)

  const parsed = parseWorldText(readFileSync(path, 'utf8'))
  let issues: ValidationIssue[]
  if (parsed.issue) issues = [parsed.issue]
  else {
    const registry = await registryFor(opts, cwd)
    const [validateWorld, schema] = await Promise.all([
      loadValidator([dir, cwd, dirname(path)]),
      inSnapshot(registry, fetchPropSchema(registry.base), 'prop schema'),
    ])
    issues = validateWorld(parsed.data, schema, customTypes(dir, schema))
  }

  const report = buildReport(issues)
  process.exitCode = exitCode(report, !!opts.strict)
  if (opts.json) {
    printJson(report)
    return
  }
  if (report.issues.length === 0) {
    console.log(`${green('✓')} ${file} is a valid world`)
    return
  }
  for (const issue of report.issues) {
    const mark = issue.severity === 'error' ? red('error  ') : yellow('warning')
    console.log(`  ${mark} ${cyan(issue.pathString)} ${issue.message}`)
  }
  console.log(`\n${bold(`${report.errors} error(s), ${report.warnings} warning(s).`)}`)
}

function preview(file: string | undefined, opts: Options): void {
  if (!file) throw new Error('specify a world file, e.g. "runek preview public/world.json"')
  const config = readConfig(process.cwd())
  const parsed = parseWorldText(readFileSync(resolve(file), 'utf8'))
  if (parsed.issue) throw new Error(`${file}: ${parsed.issue.message}`)
  const url = previewUrl(parsed.data, opts.registry ?? config.registry)
  console.log(url)
  if (url.length > SHARE_SOFT_LIMIT)
    console.error(yellow(`⚠ the link is ${url.length} characters; some apps truncate long links`))
  if (opts.open) openUrl(url)
}

function openUrl(url: string): void {
  const [cmd, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]]
  spawn(cmd, args, { stdio: 'ignore', detached: true }).unref()
}

async function skill(opts: Options): Promise<void> {
  const cwd = process.cwd()
  const dest = resolve(cwd, opts.out ?? SKILL_PATH)
  const shown = relative(cwd, dest) || dest
  if (existsSync(dest) && !opts.overwrite) {
    console.log(`${yellow('•')} ${shown} ${dim('(exists, skipped; pass --overwrite to replace)')}`)
    return
  }
  const registry = await registryFor(opts, cwd)
  const text = await inSnapshot(registry, fetchSkill(registry.base), 'agent skill')
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, text)
  console.log(`${green('✓')} wrote ${cyan(shown)}`)
}

/**
 * The registry for this project: the snapshot matching its @runek/core when the registry is
 * versioned. Says which on stderr, so `--json` output stays clean.
 */
async function registryFor(opts: Options, cwd = process.cwd()): Promise<ResolvedRegistry> {
  const base = opts.registry ?? readConfig(cwd).registry
  const registry = await resolveRegistry(base, cwd, opts.core)
  if (registry.version) console.error(dim(`registry ${registry.version} (${registry.reason})`))
  return registry
}

/** Fail early, with the fix, when a requested item only exists in a newer release. */
async function explainMissing(registry: ResolvedRegistry, names: string[]): Promise<void> {
  if (!registry.version || !registry.latestBase || registry.version === registry.latest) return
  const have = new Set((await fetchIndex(registry.base)).items.map((i) => i.name))
  const missing = names.filter((n) => !have.has(n))
  if (missing.length === 0) return
  const newer = new Set((await fetchIndex(registry.latestBase)).items.map((i) => i.name))
  const later = missing.filter((n) => newer.has(n))
  if (later.length === 0) return
  throw new Error(
    `${later.join(', ')} isn't in registry ${registry.version}; it's in ${registry.latest}.\n  runek add ${names.join(' ')} --core latest   (also upgrades @runek/core to ^${registry.latest})`,
  )
}

/** Releases before 0.14.0 serve only components; say so instead of a bare 404. */
async function inSnapshot<T>(registry: ResolvedRegistry, read: Promise<T>, what: string) {
  try {
    return await read
  } catch (err) {
    const notFound = /\(404\)|not found/.test(err instanceof Error ? err.message : '')
    if (!registry.version || !notFound) throw err
    throw new Error(
      `registry ${registry.version} has no ${what} (served from 0.14.0 on); upgrade @runek/core or pass --core latest`,
    )
  }
}

function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`)
}

main().catch((err: unknown) => {
  console.error(red(`✖ ${err instanceof Error ? err.message : String(err)}`))
  process.exit(1)
})
