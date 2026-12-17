import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { fetchIndex } from '../lib.ts'
import { Cache, Project } from './context.ts'
import type { JsonObject, ToolDefinition } from './protocol.ts'
import { createTools, searchItems, summary } from './tools.ts'

const components = fileURLToPath(new URL('../../../components/src', import.meta.url))
const registry = fileURLToPath(new URL('../../../../registry', import.meta.url))

// biome-ignore lint/suspicious/noExplicitAny: tests read tool results by shape
type Out = any

let root: string
let tools: Map<string, ToolDefinition>

const call = async (name: string, args: JsonObject = {}) => {
  const tool = tools.get(name)
  if (!tool) throw new Error(`no tool ${name}`)
  return tool.call(args)
}

const ok = async (name: string, args: JsonObject = {}) => {
  const result = await call(name, args)
  if (result.isError) throw new Error(`${name} failed: ${result.text}`)
  return result.structured as Out
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'runek-mcp-'))
  mkdirSync(join(root, 'worlds'))
  writeFileSync(
    join(root, 'worlds', 'park.json'),
    JSON.stringify({
      version: 1,
      nodes: [
        { type: 'Terrain', props: { size: [40, 40], relief: 3, seed: 7 } },
        { type: 'Person', id: 'p', props: { position: [12, -5, 3] } },
        { type: 'Bench', props: { colr: 'red' } },
      ],
    }),
  )
  writeFileSync(join(root, 'worlds', 'notes.txt'), 'hello')
  const outside = mkdtempSync(join(tmpdir(), 'runek-mcp-outside-'))
  writeFileSync(join(outside, 'secret.json'), '{}')
  symlinkSync(join(outside, 'secret.json'), join(root, 'link.json'))
  const project = new Project({ cwd: root, registry, dir: components })
  tools = new Map(createTools(project).map((t) => [t.name, t]))
})

describe('tool definitions', () => {
  it('are named, read-only, and declare object schemas', () => {
    for (const tool of tools.values()) {
      expect(tool.name).toMatch(/^[a-z_]{1,64}$/)
      expect(tool.annotations?.readOnlyHint).toBe(true)
      expect(tool.annotations?.destructiveHint).toBe(false)
      expect(tool.inputSchema.type).toBe('object')
      expect(tool.outputSchema?.type).toBe('object')
    }
  })
})

describe('search_components', () => {
  it('ranks the name match first and keeps results to one line each', async () => {
    const out = await ok('search_components', { query: 'bench' })
    expect(out.items[0]).toMatchObject({ name: 'bench', type: 'Bench', category: 'interiors' })
    expect(Object.keys(out.items[0]).sort()).toEqual(['category', 'name', 'summary', 'type'])
    expect(out.registry.base).toBe(registry)
  })

  it('lists by category under the limit with no query', async () => {
    const out = await ok('search_components', { limit: 5 })
    expect(out.items).toHaveLength(5)
    expect(out.total).toBeGreaterThan(100)
    expect(out.items[0].category).toBe('character')
  })

  it('filters by category and rejects an unknown one', async () => {
    const out = await ok('search_components', { category: 'water', limit: 500 })
    expect(out.items.every((i: { category: string }) => i.category === 'water')).toBe(true)
    const bad = await call('search_components', { category: 'boats' })
    expect(bad.isError).toBe(true)
    expect(bad.text).toMatch(/categories: character/)
  })

  it('suggests a name when nothing matches', async () => {
    const out = await ok('search_components', { query: 'bookshelff' })
    expect(out.items).toEqual([])
    expect(out.hint).toMatch(/Did you mean "bookshelf"/)
  })
})

describe('searchItems and summary', () => {
  it('matches prop names and needs every word to rank first', async () => {
    const { items } = await fetchIndex(registry)
    const schema = {
      Bench: { kind: 'component' as const, props: { backrest: { type: 'boolean' as const } } },
    }
    expect(searchItems(items, schema, 'backrest')[0].item.name).toBe('bench')
    const [top] = searchItems(items, null, 'street lamp')
    expect(top.matched).toBe(2)
  })

  it('takes the first sentence', () => {
    expect(summary('A bench. With slats.')).toBe('A bench.')
    expect(summary('No full stop')).toBe('No full stop')
    expect(summary('x'.repeat(300))).toHaveLength(200)
  })
})

describe('get_component', () => {
  it('returns the card runek info --json prints, plus the files add writes', async () => {
    const out = await ok('get_component', { name: 'BOOKSHELF' })
    expect(out).toMatchObject({
      name: 'bookshelf',
      title: 'Bookshelf',
      add: 'npx @runek/cli add bookshelf',
    })
    expect(out.props.some((p: { name: string }) => p.name === 'seed')).toBe(true)
    expect(out.files).toContain('Bookshelf.tsx')
    expect(out.example.node.type).toBe('Bookshelf')
  })

  it('says what to search for when the name is wrong', async () => {
    const out = await call('get_component', { name: 'benhc' })
    expect(out).toMatchObject({ isError: true })
    expect(out.text).toMatch(/Did you mean "bench".*search_components/)
  })
})

describe('validate_world', () => {
  it('validates a file in the project with the project core', async () => {
    const out = await ok('validate_world', { path: 'worlds/park.json' })
    expect(out.valid).toBe(true)
    expect(out.issues).toEqual([
      expect.objectContaining({ pathString: 'nodes[2].props.colr', severity: 'warning' }),
    ])
    expect(out.validator.source).toBe('project')
    expect((await ok('validate_world', { path: 'worlds/park.json', strict: true })).valid).toBe(
      false,
    )
  })

  it('takes the world inline, as text (with line and column) or as an object', async () => {
    const text = await ok('validate_world', { world: '{ "version": 1,\n "nodes": [,] }' })
    expect(text.valid).toBe(false)
    expect(text.issues[0].message).toMatch(/line 2/)
    const object = await ok('validate_world', { world: { version: 1, nodes: [{ type: 'Bench' }] } })
    expect(object).toMatchObject({ valid: true, errors: 0, warnings: 0 })
  })

  it('reads only .json files inside the project, and wants exactly one input', async () => {
    const cases = [
      [{ path: '../outside.json' }, /outside the project|no file/],
      [{ path: 'link.json' }, /outside the project/],
      [{ path: '/etc/hosts' }, /not a \.json file/],
      [{ path: 'worlds/notes.txt' }, /not a \.json file/],
      [{ path: 'worlds/missing.json' }, /no file/],
      [{}, /exactly one/],
      [{ path: 'worlds/park.json', world: {} }, /exactly one/],
    ] as const
    for (const [args, message] of cases) {
      const out = await call('validate_world', args)
      expect(out.isError, JSON.stringify(args)).toBe(true)
      expect(out.text).toMatch(message)
    }
  })
})

describe('check_world', () => {
  it('finds buried and floating nodes and returns the fixed world without writing it', async () => {
    const out = await ok('check_world', { path: 'worlds/park.json', fix: true })
    expect(out.surfaces).toContain('Terrain')
    expect(out.issues.map((i: { kind: string; path: string }) => [i.path, i.kind])).toContainEqual([
      '1',
      'buried',
    ])
    expect(out.issues[0].message).toMatch(/below the ground/)
    expect(out.fixedCount).toBeGreaterThan(0)
    const fixed = JSON.parse(out.fixed)
    expect(fixed.nodes[1].props.position[1]).toBeGreaterThan(-5)
    const again = await ok('check_world', { world: out.fixed })
    expect(again.issues).toEqual([])
  })

  it('needs the components installed', async () => {
    const project = new Project({ cwd: root, registry })
    const check = createTools(project).find((t) => t.name === 'check_world')
    const out = await check?.call({ world: { version: 1, nodes: [] } })
    expect(out).toMatchObject({ isError: true })
    expect(out?.text).toMatch(/no components at src\/runek/)
  })
})

describe('preview_world', () => {
  it('links the workshop with the world in the hash', async () => {
    const out = await ok('preview_world', { world: { version: 1, nodes: [{ type: 'Bench' }] } })
    expect(out.url).toMatch(/^https:\/\/runek\.nullorder\.org\/workshop#s=/)
    expect(out.tooLong).toBe(false)
  })
})

describe('read_docs', () => {
  it('refuses anything but a docs slug before fetching', async () => {
    for (const slug of ['../secret', 'a b', 'https://evil.example/x?y']) {
      const out = await call('read_docs', { slug })
      expect(out.isError, slug).toBe(true)
    }
  })
})

describe('project_status', () => {
  it('reports the root, the registry, and what is installed', async () => {
    const out = await ok('project_status')
    expect(out.root).toBe(root)
    expect(out.core).toBeNull()
    expect(out.config.file).toBe(false)
    expect(out.installed).toEqual(expect.arrayContaining(['Bench', 'Terrain', 'Person']))
    expect(out.registry.base).toBe(registry)
  })
})

describe('outdated', () => {
  it('reports every installed component against the registry', async () => {
    const out = await ok('outdated', { names: ['bench'] })
    expect(out.registry).toBeNull()
    expect(out.components).toEqual([
      expect.objectContaining({ name: 'bench', status: expect.any(String) }),
    ])
    expect(typeof out.pending).toBe('boolean')
  })

  it('refuses names that are not installed', async () => {
    const out = await call('outdated', { names: ['no-such-thing'] })
    expect(out.isError).toBe(true)
  })
})

describe('Cache', () => {
  it('serves the last value when a refresh fails, and says so', async () => {
    const cache = new Cache()
    expect(await cache.get('k', 0, async () => 1)).toBe(1)
    expect(await cache.get('k', 0, async () => 2)).toBe(2)
    const live = new Cache()
    await live.get('k', 1, async () => 'old')
    await new Promise((r) => setTimeout(r, 5))
    expect(await live.get('k', 1, () => Promise.reject(new Error('offline')))).toBe('old')
    expect(live.stale).toBe(true)
    await expect(
      new Cache().get('x', 1, () => Promise.reject(new Error('offline'))),
    ).rejects.toThrow('offline')
  })
})
