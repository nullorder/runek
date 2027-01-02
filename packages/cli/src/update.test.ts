import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { Manifest } from './lib.ts'
import { hashContent, type Lock, lockEntry, readLock, writeLock } from './lock.ts'
import {
  applyPlan,
  componentStatus,
  fetcher,
  findBase,
  findInstalled,
  missingDependencies,
  planFile,
  planUpdates,
} from './update.ts'
import { resolveRegistry } from './versions.ts'

const LABELS = { yours: 'yours', theirs: 'registry 0.2.0' }

function write(root: string, files: Record<string, unknown>) {
  for (const [path, value] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), typeof value === 'string' ? value : JSON.stringify(value))
  }
}

const manifest = (
  name: string,
  files: Record<string, string>,
  registryDependencies: string[] = [],
): Manifest => ({
  name,
  type: 'registry:component',
  dependencies: ['@runek/core@^0.2.0'],
  registryDependencies,
  files: Object.entries(files).map(([path, content]) => ({
    path,
    content,
    type: 'registry:component',
  })),
})

const BENCH_1 = 'export function Bench() {\n  const length = 1.6\n  return null\n}\n'
const BENCH_2 = 'export function Bench() {\n  const length = 1.6\n  return <group />\n}\n'
const SIGN_1 = 'export const Sign = () => null\n'

/** A versioned registry with two releases: 0.2.0 changes Bench and gives it a dependency. */
function registryFixture() {
  const root = mkdtempSync(join(tmpdir(), 'runek-update-'))
  write(root, {
    'versions.json': { latest: '0.2.0', versions: ['0.2.0', '0.1.0'], retired: ['0.0.9'] },
    '0.1.0/registry.json': { name: 'runek', items: [{ name: 'bench' }, { name: 'sign' }] },
    '0.1.0/components/bench.json': manifest('bench', { 'Bench.tsx': BENCH_1 }),
    '0.1.0/components/sign.json': manifest('sign', { 'Sign.tsx': SIGN_1 }),
    '0.2.0/registry.json': {
      name: 'runek',
      items: [{ name: 'bench' }, { name: 'sign' }, { name: 'plank' }],
    },
    '0.2.0/components/bench.json': manifest('bench', { 'Bench.tsx': BENCH_2 }, ['plank']),
    '0.2.0/components/sign.json': manifest('sign', { 'Sign.tsx': SIGN_1 }),
    '0.2.0/components/plank.json': manifest('plank', { 'Plank.tsx': 'export const Plank = 1\n' }),
  })
  return root
}

function project(core: string, files: Record<string, string>) {
  const cwd = mkdtempSync(join(tmpdir(), 'runek-project-'))
  write(cwd, {
    'node_modules/@runek/core/package.json': { name: '@runek/core', version: core },
    ...Object.fromEntries(Object.entries(files).map(([p, c]) => [`src/runek/${p}`, c])),
  })
  return { cwd, dir: join(cwd, 'src/runek') }
}

describe('planFile', () => {
  it('takes the registry when you changed nothing', () => {
    expect(planFile('a', 'x\n', 'x\n', 'y\n', LABELS)).toMatchObject({
      status: 'update',
      result: 'y\n',
    })
  })

  it('keeps yours when the registry changed nothing', () => {
    expect(planFile('a', 'x\n', 'mine\n', 'x\n', LABELS)).toMatchObject({ status: 'edited' })
  })

  it.each([
    ['<<<<<<< yours\nmine\n=======\ntheirs\n>>>>>>> registry 0.2.0\n', 1],
    ['<<<<<<< yours\r\nmine\r\n=======\r\ntheirs\r\n>>>>>>> registry 0.2.0\r\n', 1],
    ['<<<<<<< yours\nmine\n', 1],
    ['theirs\n>>>>>>> registry 0.2.0', 1],
    ['<<<<<<< HEAD\nx\n=======\ny\n>>>>>>> branch\n<<<<<<< yours\nz\n', 2],
  ])('reports existing marker lines without rewriting the file (%j)', (yours, conflicts) => {
    for (const target of ['base\n', 'new release\n']) {
      const planned = planFile('a', 'base\n', yours, target, LABELS)
      expect(planned).toMatchObject({ status: 'conflict', conflicts })
      expect(planned.result).toBeUndefined()
    }
  })

  it('keeps a tracked file unresolved if a newer release wants to drop it', () => {
    const yours = '<<<<<<< yours\nmine\n=======\ntheirs\n>>>>>>> registry 0.2.0\n'
    expect(planFile('a', 'base\n', yours, undefined, LABELS)).toMatchObject({
      status: 'conflict',
      conflicts: 1,
    })
    expect(planFile('a', 'base\n', yours, undefined, LABELS).result).toBeUndefined()
    expect(planFile('a', 'base\n', yours, undefined, LABELS, true).status).toBe('drop')
    expect(planFile('a', yours, yours, undefined, LABELS).status).toBe('drop')
  })

  it('leaves inline marker text, separators, and registry-provided examples alone', () => {
    const literal = 'const marker = "<<<<<<< yours"\n=======\n// >>>>>>> registry 0.2.0\n'
    expect(planFile('a', 'base\n', literal, 'base\n', LABELS).status).toBe('edited')
    const example = '<<<<<<< yours\nmine\n=======\ntheirs\n>>>>>>> registry 0.2.0\n'
    expect(planFile('a', example, example, 'new\n', LABELS)).toMatchObject({
      status: 'update',
      result: 'new\n',
    })
    expect(planFile('a', example, example, example, LABELS).status).toBe('same')
    expect(
      planFile('a', 'base\n', example.replace(/\n/g, '\r\n'), 'new\n', LABELS, true),
    ).toMatchObject({
      status: 'update',
      result: 'new\r\n',
    })
  })

  it('merges, conflicts, and reports equal files', () => {
    expect(planFile('a', '1\n2\n3\n', '0\n1\n2\n3\n', '1\n2\n3\n4\n', LABELS)).toMatchObject({
      status: 'merge',
      result: '0\n1\n2\n3\n4\n',
    })
    expect(planFile('a', '1\n', '2\n', '3\n', LABELS)).toMatchObject({
      status: 'conflict',
      conflicts: 1,
    })
    expect(planFile('a', '1\n', '2\n', '2\n', LABELS).status).toBe('same')
  })

  it('adds new files, leaves dropped ones, and overwrites on request', () => {
    expect(planFile('a', undefined, undefined, 'n\n', LABELS)).toMatchObject({ status: 'add' })
    expect(planFile('a', 'x\n', 'x\n', undefined, LABELS).status).toBe('drop')
    expect(planFile('a', '1\n', '2\n', '3\n', LABELS, true)).toMatchObject({
      status: 'update',
      result: '3\n',
    })
  })

  it('keeps CRLF line endings and ignores them when comparing', () => {
    expect(planFile('a', 'x\n', 'x\r\n', 'x\n', LABELS).status).toBe('same')
    expect(planFile('a', 'x\n', 'x\r\n', 'y\n', LABELS).result).toBe('y\r\n')
  })
})

describe('componentStatus', () => {
  const f = (status: string) => ({ path: 'p', status, conflicts: 0 }) as never
  it('ranks the files of a component', () => {
    expect(componentStatus([f('same')])).toBe('up to date')
    expect(componentStatus([f('update'), f('same')])).toBe('update')
    expect(componentStatus([f('edited')])).toBe('edited')
    expect(componentStatus([f('update'), f('edited')])).toBe('merge')
    expect(componentStatus([f('merge'), f('conflict')])).toBe('conflict')
  })
})

describe('findBase', () => {
  it('finds the snapshot an unrecorded component came from by its content', async () => {
    const root = registryFixture()
    const { cwd, dir } = project('0.2.0', { 'Bench.tsx': BENCH_1 })
    const registry = await resolveRegistry(root, cwd)
    const base = await findBase('bench', dir, undefined, registry, '0.2.0', fetcher(registry))
    expect(base).toMatchObject({ version: '0.1.0', assumed: false })
  })

  it('assumes the closest snapshot when you edited the files', async () => {
    const root = registryFixture()
    const { cwd, dir } = project('0.2.0', { 'Bench.tsx': `// mine\n${BENCH_1}` })
    const registry = await resolveRegistry(root, cwd)
    const base = await findBase('bench', dir, undefined, registry, '0.2.0', fetcher(registry))
    expect(base).toMatchObject({ version: '0.1.0', assumed: true })
  })

  it('trusts the lock when the snapshot still serves what it recorded', async () => {
    const root = registryFixture()
    const { cwd, dir } = project('0.2.0', { 'Bench.tsx': '// edited\n' })
    const registry = await resolveRegistry(root, cwd)
    const entry = lockEntry(manifest('bench', { 'Bench.tsx': BENCH_1 }), '0.1.0')
    const base = await findBase('bench', dir, entry, registry, '0.2.0', fetcher(registry))
    expect(base).toMatchObject({ version: '0.1.0', assumed: false })
  })
})

describe('findInstalled', () => {
  it('counts a component whose newer release added files it lacks', async () => {
    const root = registryFixture()
    write(root, {
      '0.2.0/components/sign.json': manifest('sign', {
        'Sign.tsx': SIGN_1,
        'nodes/text.ts': 'export const text = 1\n',
      }),
    })
    const { cwd, dir } = project('0.2.0', { 'Sign.tsx': SIGN_1 })
    const registry = await resolveRegistry(root, cwd)
    const fetch = fetcher(registry)
    const lock: Lock = { version: 1, components: {} }
    const installed = await findInstalled(dir, lock, ['sign'], '0.2.0', fetch)
    expect(installed.map((i) => i.name)).toEqual(['sign'])
    const [plan] = await planUpdates({
      componentDir: dir,
      registry,
      lock,
      installed,
      cap: '0.2.0',
      fetch,
    })
    expect(plan.files.map((f) => [f.path, f.status])).toEqual([
      ['Sign.tsx', 'same'],
      ['nodes/text.ts', 'add'],
    ])
  })
})

describe('applyPlan', () => {
  it('writes a helper file shared by two components once', () => {
    const dir = mkdtempSync(join(tmpdir(), 'runek-apply-'))
    const shared = {
      path: 'nodes/uniforms.ts',
      status: 'add' as const,
      result: 'u\n',
      conflicts: 0,
    }
    const plan = (name: string) => ({
      name,
      from: '0.1.0',
      to: '0.2.0',
      assumed: false,
      status: 'update' as const,
      files: [shared],
      target: manifest(name, { [`${name}.tsx`]: '', 'nodes/uniforms.ts': 'u\n' }),
    })
    const lock: Lock = { version: 1, components: {} }
    expect(applyPlan(dir, [plan('a'), plan('b')], lock)).toEqual(['nodes/uniforms.ts'])
    expect(Object.keys(lock.components)).toEqual(['a', 'b'])
  })
})

describe('applying plans with old conflicts', () => {
  it('does not write an earlier component or advance the lock if another file is unresolved', () => {
    const dir = mkdtempSync(join(tmpdir(), 'runek-unresolved-'))
    const lock: Lock = { version: 1, components: {} }
    try {
      expect(() =>
        applyPlan(
          dir,
          [
            {
              name: 'clean',
              from: '0.1.0',
              to: '0.2.0',
              assumed: false,
              status: 'update',
              files: [{ path: 'Clean.tsx', status: 'add', result: 'new\n', conflicts: 0 }],
              target: manifest('clean', { 'Clean.tsx': 'new\n' }),
            },
            {
              name: 'unresolved',
              from: '0.1.0',
              to: '0.2.0',
              assumed: false,
              status: 'conflict',
              files: [{ path: 'Unresolved.tsx', status: 'conflict', conflicts: 1 }],
              target: manifest('unresolved', { 'Unresolved.tsx': 'target\n' }),
            },
          ],
          lock,
        ),
      ).toThrow(/unresolved/i)
      expect(existsSync(join(dir, 'Clean.tsx'))).toBe(false)
      expect(lock.components).toEqual({})
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('planUpdates', () => {
  it('finds installed components, merges your edits, and writes the lock', async () => {
    const root = registryFixture()
    const edited = `// tuned\n${BENCH_1}`
    const { cwd, dir } = project('0.2.0', {
      'Bench.tsx': edited,
      'Sign.tsx': SIGN_1,
      'Own.tsx': '',
    })
    const registry = await resolveRegistry(root, cwd)
    const fetch = fetcher(registry)
    const lock: Lock = { version: 1, components: {} }
    const installed = await findInstalled(dir, lock, ['bench', 'sign', 'plank'], '0.2.0', fetch)
    expect(installed.map((i) => i.name)).toEqual(['bench', 'sign'])

    const plans = await planUpdates({
      componentDir: dir,
      registry,
      lock,
      installed,
      cap: '0.2.0',
      fetch,
    })
    expect(plans.map((p) => [p.name, p.from, p.to, p.status])).toEqual([
      ['bench', '0.1.0', '0.2.0', 'merge'],
      ['sign', '0.2.0', '0.2.0', 'up to date'],
    ])
    expect(missingDependencies(plans, installed)).toEqual(['plank'])

    expect(applyPlan(dir, plans, lock)).toEqual(['Bench.tsx'])
    expect(readFileSync(join(dir, 'Bench.tsx'), 'utf8')).toBe(`// tuned\n${BENCH_2}`)
    writeLock(cwd, lock)
    expect(readLock(cwd).components.bench).toEqual({
      registry: '0.2.0',
      files: { 'Bench.tsx': hashContent(BENCH_2) },
    })
  })

  it('reports a component the target no longer has', async () => {
    const root = registryFixture()
    const { cwd, dir } = project('0.1.0', { 'Sign.tsx': SIGN_1 })
    const registry = await resolveRegistry(root, cwd)
    const plans = await planUpdates({
      componentDir: dir,
      registry,
      lock: { version: 1, components: {} },
      installed: [{ name: 'plank' }],
      cap: '0.1.0',
      fetch: fetcher(registry),
    })
    expect(plans[0].status).toBe('removed')
  })
})

describe('unresolved conflicts in the CLI', () => {
  it('reports old conflicts and leaves the source and lock alone until they are resolved or overwritten', {
    timeout: 20_000,
  }, () => {
    const root = registryFixture()
    const { cwd, dir } = project('0.2.0', {})
    const file = join(dir, 'Bench.tsx')
    const lockPath = join(cwd, 'runek.lock.json')
    const cli = fileURLToPath(new URL('./index.ts', import.meta.url))
    function run(...args: string[]) {
      const result = spawnSync(
        process.execPath,
        [cli, ...args, '--registry', root, '--no-install'],
        {
          cwd,
          encoding: 'utf8',
        },
      )
      if (result.error) throw result.error
      expect(result.signal).toBeNull()
      return { code: result.status, out: result.stdout, err: result.stderr }
    }
    try {
      expect(run('add', 'bench', '--core', '0.1.0').code).toBe(0)
      expect(readLock(cwd).components.bench.registry).toBe('0.1.0')
      writeFileSync(file, BENCH_1.replace('return null', 'return <mesh />').replace(/\n/g, '\r\n'))
      const first = run('update', '--core', 'latest')
      expect(first.code).toBe(1)
      expect(first.out).toContain('Bench.tsx')
      const conflicted = readFileSync(file, 'utf8')
      expect(conflicted).toContain('<<<<<<< yours\r\n  return <mesh />\r\n=======\r\n')
      expect(conflicted).toContain('>>>>>>> registry 0.2.0\r\n')
      expect(readLock(cwd).components.bench.registry).toBe('0.2.0')
      const locked = readFileSync(lockPath)
      const past = new Date('2020-01-01T00:00:00Z')
      utimesSync(file, past, past)
      utimesSync(lockPath, past, past)
      const commands = [
        ['diff'],
        ['diff', 'bench'],
        ['diff', 'bench', '--local'],
        ['diff', 'bench', '--upstream'],
        ['diff', '--exit-code'],
        ['diff', '--json'],
        ['update', '--dry-run'],
        ['update'],
      ]
      for (const args of commands) {
        const result = run(...args)
        const label = args.join(' ')
        console.log(`unresolved ${label}: exit ${result.code}`)
        expect.soft(result.code, label).toBe(1)
        expect.soft(result.err, label).toMatch(/unresolved/i)
        expect.soft(result.err, label).toContain('Bench.tsx')
        expect.soft(result.out, label).not.toContain('nothing to update')
        if (args.includes('--json')) {
          const data = JSON.parse(result.out)
          expect
            .soft(data.components.find((c: { name: string }) => c.name === 'bench'))
            .toMatchObject({
              status: 'conflict',
              files: [{ path: 'Bench.tsx', status: 'conflict', conflicts: 1 }],
            })
        }
      }
      expect.soft(readFileSync(file, 'utf8')).toBe(conflicted)
      expect.soft(readFileSync(lockPath)).toEqual(locked)
      expect.soft(statSync(file).mtimeMs).toBe(past.getTime())
      expect.soft(statSync(lockPath).mtimeMs).toBe(past.getTime())

      // Even a newer snapshot must not merge over an unresolved conflict or advance the lock.
      const bench3 = BENCH_2.replace('return <group />', 'return <scene />')
      write(root, {
        'versions.json': { latest: '0.2.1', versions: ['0.2.1', '0.2.0', '0.1.0'] },
        '0.2.1/registry.json': {
          name: 'runek',
          items: [{ name: 'bench' }, { name: 'plank' }, { name: 'extra' }],
        },
        '0.2.1/components/bench.json': manifest('bench', { 'Bench.tsx': bench3 }, [
          'plank',
          'extra',
        ]),
        '0.2.1/components/plank.json': manifest('plank', {
          'Plank.tsx': 'export const Plank = 1\n',
        }),
        '0.2.1/components/extra.json': manifest('extra', {
          'Extra.tsx': 'export const Extra = 1\n',
        }),
      })
      const newer = run('update', '--core', 'latest')
      console.log(
        `unresolved newer update: exit ${newer.code}; lock ${readLock(cwd).components.bench.registry}; unchanged source ${readFileSync(file, 'utf8') === conflicted}`,
      )
      expect.soft(newer.code).toBe(1)
      expect.soft(newer.err).toMatch(/unresolved/i)
      expect.soft(newer.err).toContain('Bench.tsx')
      expect.soft(readFileSync(file, 'utf8')).toBe(conflicted)
      expect.soft(readFileSync(lockPath)).toEqual(locked)
      expect.soft(existsSync(join(dir, 'Extra.tsx'))).toBe(false)
      expect.soft(newer.out).not.toContain('Install dependencies:')

      // Explicit replacement still works, and a subsequent ordinary local edit isn't a conflict.
      const overwrite = run('update', '--core', 'latest', '--overwrite')
      expect(overwrite.code).toBe(0)
      expect(readFileSync(file, 'utf8')).toBe(bench3.replace(/\n/g, '\r\n'))
      expect(readLock(cwd).components.bench.registry).toBe('0.2.1')
      expect(existsSync(join(dir, 'Extra.tsx'))).toBe(true)
      const edited = `// text contains <<<<<<< yours\r\n${readFileSync(file, 'utf8')}`
      writeFileSync(file, edited)
      const clean = run('diff', '--core', 'latest', '--exit-code')
      expect(clean.code).toBe(0)
      expect(clean.out).toContain('nothing to update')
      expect(run('update', '--core', 'latest').code).toBe(0)
      expect(readFileSync(file, 'utf8')).toBe(edited)
    } finally {
      rmSync(cwd, { recursive: true, force: true })
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('retired snapshots', () => {
  it('says so when the project needs one', async () => {
    const root = registryFixture()
    const { cwd } = project('0.0.9', {})
    await expect(resolveRegistry(root, cwd)).rejects.toThrow(
      /registry for @runek\/core 0.0.9 was retired/,
    )
  })
})
