import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  cliVersion,
  collectDependencies,
  detectPackageManager,
  installCommand,
  resolveItems,
  writeFiles,
} from './lib.ts'

const localRegistry = fileURLToPath(new URL('../../../registry', import.meta.url))

describe('collectDependencies', () => {
  it('unions, dedupes, and sorts across manifests', () => {
    const deps = collectDependencies([
      {
        name: 'a',
        type: 'registry:component',
        dependencies: ['three', 'react'],
        registryDependencies: [],
        files: [],
      },
      {
        name: 'b',
        type: 'registry:component',
        dependencies: ['three'],
        registryDependencies: [],
        files: [],
      },
    ])
    expect(deps).toEqual(['react', 'three'])
  })
})

describe('installCommand', () => {
  it('uses "install" for npm and "add" elsewhere', () => {
    expect(installCommand('npm', ['three'])).toBe('npm install three')
    expect(installCommand('pnpm', ['three'])).toBe('pnpm add three')
  })
})

describe('detectPackageManager', () => {
  it.each([
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lockb', 'bun'],
    ['bun.lock', 'bun'],
  ] as const)('detects %s', (lockfile, pm) => {
    const root = mkdtempSync(join(tmpdir(), 'runek-pm-'))
    try {
      writeFileSync(join(root, lockfile), '')
      expect(detectPackageManager(root)).toBe(pm)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('detects each packageManager field in package.json', () => {
    for (const pm of ['pnpm', 'yarn', 'bun', 'npm'] as const) {
      const root = mkdtempSync(join(tmpdir(), 'runek-pm-'))
      try {
        writeFileSync(join(root, 'package.json'), JSON.stringify({ packageManager: `${pm}@1.0.0` }))
        expect(detectPackageManager(root)).toBe(pm)
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    }
  })

  it('walks up from a nested workspace folder to the root lockfile', () => {
    const root = mkdtempSync(join(tmpdir(), 'runek-pm-'))
    try {
      writeFileSync(join(root, 'pnpm-lock.yaml'), '')
      const nested = join(root, 'apps', 'web')
      mkdirSync(nested, { recursive: true })
      expect(detectPackageManager(nested)).toBe('pnpm')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('stops at the repository root', () => {
    const outer = mkdtempSync(join(tmpdir(), 'runek-pm-'))
    try {
      writeFileSync(join(outer, 'yarn.lock'), '')
      const repo = join(outer, 'repo')
      mkdirSync(join(repo, '.git'), { recursive: true })
      const nested = join(repo, 'apps', 'web')
      mkdirSync(nested, { recursive: true })
      expect(detectPackageManager(nested)).toBe('npm')
    } finally {
      rmSync(outer, { recursive: true, force: true })
    }
  })

  it('falls back to npm when nothing is found', () => {
    const root = mkdtempSync(join(tmpdir(), 'runek-pm-'))
    try {
      expect(detectPackageManager(root)).toBe('npm')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('resolveItems', () => {
  it('resolves sibling component dependencies, deps before dependents', async () => {
    const manifests = await resolveItems(localRegistry, ['house'])
    const names = manifests.map((m) => m.name)
    expect(names).toContain('wall')
    expect(names).not.toContain('core') // core is an npm dep now, not a copied item
    expect(names.at(-1)).toBe('house')
    expect(names.indexOf('wall')).toBeLessThan(names.indexOf('house'))
  })

  it('does not duplicate a shared dependency', async () => {
    const manifests = await resolveItems(localRegistry, ['house', 'wall'])
    const walls = manifests.filter((m) => m.name === 'wall')
    expect(walls).toHaveLength(1)
  })

  it('declares @runek/core as an npm dependency on each component', async () => {
    const [bookshelf] = await resolveItems(localRegistry, ['bookshelf'])
    expect(bookshelf.dependencies.some((d) => d.startsWith('@runek/core@'))).toBe(true)
  })

  it('resolves a composite: its arrangement JSON plus the parts it references', async () => {
    const manifests = await resolveItems(localRegistry, ['house'])
    const house = manifests.find((m) => m.name === 'house')
    expect(house?.type).toBe('registry:composite')
    expect(house?.files.map((f) => f.path)).toEqual(['composites/house.json'])
    const arrangement = JSON.parse(house?.files[0].content ?? '')
    expect(arrangement.kind).toBe('composite')
    expect(Array.isArray(arrangement.nodes)).toBe(true)
    // parts arrive as ordinary component manifests, dependencies first
    const names = manifests.map((m) => m.name)
    for (const part of ['level', 'door', 'window', 'roof', 'staircase', 'plant']) {
      expect(names.indexOf(part)).toBeGreaterThanOrEqual(0)
      expect(names.indexOf(part)).toBeLessThan(names.indexOf('house'))
    }
  })
})

describe('cliVersion', () => {
  it("reads the CLI's package.json", async () => {
    const pkg = await import('../package.json', { with: { type: 'json' } })
    expect(cliVersion()).toBe(pkg.default.version)
  })
})

describe('writeFiles', () => {
  it('resolves an absolute dir directly instead of joining it under cwd', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'runek-cwd-'))
    const absDir = mkdtempSync(join(tmpdir(), 'runek-abs-'))
    try {
      const result = writeFiles(
        cwd,
        absDir,
        [{ path: 'Bench.tsx', type: 'component', content: 'export {}' }],
        true,
      )
      expect(result.written).toEqual(['Bench.tsx'])
      expect(existsSync(join(absDir, 'Bench.tsx'))).toBe(true)
      expect(readFileSync(join(absDir, 'Bench.tsx'), 'utf8')).toBe('export {}')
    } finally {
      rmSync(cwd, { recursive: true, force: true })
      rmSync(absDir, { recursive: true, force: true })
    }
  })
})
