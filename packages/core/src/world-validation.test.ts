import { describe, expect, it } from 'vitest'
import type { SchemaMap } from './prop-schema.ts'
import { validateWorld } from './validate.ts'
import { parseWorld } from './world-data.ts'

const schema: SchemaMap = {
  Person: {
    kind: 'component',
    props: {
      dialogue: {
        type: 'array',
        items: { type: 'union', variants: [{ type: 'string' }, { type: 'object', ref: 'Line' }] },
      },
      patrol: { type: 'array', items: { type: 'vec3' } },
      size: { type: 'tuple', items: [{ type: 'number' }, { type: 'number' }] },
      outfit: { type: 'object', ref: 'Outfit' },
      options: {
        type: 'union',
        variants: [{ type: 'string' }, { type: 'array', items: { type: 'number' } }],
      },
    },
    defs: {
      Line: { props: {} },
      Outfit: {
        props: {
          count: { type: 'number' },
          nested: { type: 'object', ref: 'Nested', optional: true },
        },
      },
      Nested: { props: { visible: { type: 'boolean' } } },
    },
  },
}
const world = (fields: object = {}) => ({ version: 1, nodes: [], ...fields })
const person = (props: object) => world({ nodes: [{ type: 'Person', props }] })

// This exercises the same exported functions as the CLI and workshop, using invented scenes.
describe('world structural checks', () => {
  const bad: [unknown, (string | number)[]][] = [
    [null, []],
    [[], []],
    [world({ version: 2 }), ['version']],
    [world({ nodes: {} }), ['nodes']],
    [world({ meta: 'x' }), ['meta']],
    [world({ meta: { authors: 'x' } }), ['meta', 'authors']],
    [world({ controls: [] }), ['controls']],
    [world({ controls: { forward: 'KeyW' } }), ['controls', 'forward']],
    [world({ controls: { forward: ['KeyW', 1] } }), ['controls', 'forward']],
    [world({ fonts: 'x' }), ['fonts']],
    [world({ fonts: { fallback: [3] } }), ['fonts', 'fallback']],
    [world({ fonts: { custom: 3 } }), ['fonts', 'custom']],
    [world({ luminance: 3 }), ['luminance']],
    [world({ luminance: { custom: 'x' } }), ['luminance', 'custom']],
    [world({ timezone: 5 }), ['timezone']],
    [world({ gravity: 'down' }), ['gravity']],
    [world({ gravity: [0, -9.81] }), ['gravity']],
    [world({ gravity: [0, 'down', 0] }), ['gravity']],
    [world({ palette: 7 }), ['palette']],
    [world({ unit: 0 }), ['unit']],
    [world({ unit: -1 }), ['unit']],
    [world({ time: '99:99' }), ['time']],
    [world({ time: '12:60' }), ['time']],
    [world({ nodes: [null] }), ['nodes', 0]],
    [world({ nodes: [{ type: 'Group', id: 5 }] }), ['nodes', 0, 'id']],
    [world({ nodes: [{ type: 'Group', children: { a: 0 } }] }), ['nodes', 0, 'children']],
    [world({ nodes: [{ type: 'Group', children: null }] }), ['nodes', 0, 'children']],
    [world({ fog: { color: '#fff', near: 1, far: null } }), ['fog']],
    [
      world({ nodes: [{ type: 'Group', children: [{ type: 'Group', anchor: 'x' }] }] }),
      ['nodes', 0, 'children', 0, 'anchor'],
    ],
    [world({ nodes: [{ type: 'Group', props: null }] }), ['nodes', 0, 'props']],
  ]
  it.each(bad)('rejects malformed structure %j', (data, path) => {
    expect(() => parseWorld(JSON.stringify(data))).toThrow()
    const errors = validateWorld(data, schema).filter((issue) => issue.severity === 'error')
    expect(errors).toEqual(expect.arrayContaining([expect.objectContaining({ path })]))
    expect(
      errors.filter((issue) => JSON.stringify(issue.path) === JSON.stringify(path)),
    ).toHaveLength(1)
  })
  it('keeps accepted shape and optional/custom fields intact', () => {
    const data = world({
      time: '9:00',
      unit: 0.5,
      gravity: [0, -9.81, 0],
      controls: { custom: [] },
      fonts: { fallback: ['a.woff', 'b.ttf'] },
      luminance: { lamp: 0 },
      nodes: [
        {
          type: 'Group',
          props: { position: [0, 1, 2], rotation: [0, 0, 0] },
          children: [{ type: 'Custom', props: { arbitrary: 1 } }],
        },
      ],
    })
    expect(parseWorld(JSON.stringify(data))).toEqual(data)
    expect(validateWorld(data, schema, ['Custom'])).toEqual([])
  })
})

describe('safe component and prop lookup', () => {
  it.each([
    'constructor',
    'toString',
    'hasOwnProperty',
    '__proto__',
  ])('never resolves inherited component %s', (type) => {
    const issues = validateWorld(world({ nodes: [{ type, props: { a: 1 } }] }), schema)
    expect(issues).toEqual([
      expect.objectContaining({
        path: ['nodes', 0, 'type'],
        severity: 'warning',
        message: expect.stringContaining('Unknown component'),
      }),
    ])
  })
  it('flags inherited prop names and Group typos', () => {
    const data = world({
      nodes: [
        { type: 'Person', props: JSON.parse('{"constructor": 1, "__proto__": 2}') },
        { type: 'Group', props: { positon: [0, 0, 0] } },
      ],
    })
    expect(validateWorld(data, schema).map((issue) => issue.path)).toEqual([
      ['nodes', 0, 'props', 'constructor'],
      ['nodes', 0, 'props', '__proto__'],
      ['nodes', 1, 'props', 'positon'],
    ])
  })
  it('flags non-finite tuple and vector members at their precise paths', () => {
    const data = JSON.parse(
      '{"version":1,"nodes":[{"type":"Person","props":{"size":[1e999,2],"patrol":[[0,1e999,0]],"outfit":{"count":1e999}}}]}',
    )
    expect(validateWorld(data, schema).map((issue) => issue.path)).toEqual([
      ['nodes', 0, 'props', 'size', 0],
      ['nodes', 0, 'props', 'patrol', 0, 1],
      ['nodes', 0, 'props', 'outfit', 'count'],
    ])
  })
  it('loads empty ids and warns once at each exact path, including nested nodes', () => {
    const data = world({
      nodes: [
        { type: 'Group', id: '' },
        { type: 'Group', children: [{ type: 'Group', id: '' }] },
        { type: 'Group' },
        { type: 'Group', id: 'existing' },
      ],
    })
    expect(parseWorld(JSON.stringify(data))).toEqual(data)
    expect(validateWorld(data, schema)).toEqual([
      expect.objectContaining({ path: ['nodes', 0, 'id'], severity: 'warning' }),
      expect.objectContaining({
        path: ['nodes', 1, 'children', 0, 'id'],
        severity: 'warning',
      }),
    ])
  })
  it('continues to reject duplicate nonempty ids even with empty ids present', () => {
    const data = world({
      nodes: [
        { type: 'Group', id: 'same' },
        { type: 'Group', id: '' },
        { type: 'Group', id: 'same' },
      ],
    })
    expect(parseWorld(JSON.stringify(data))).toEqual(data)
    expect(validateWorld(data, schema)).toEqual([
      expect.objectContaining({ path: ['nodes', 1, 'id'], severity: 'warning' }),
      expect.objectContaining({ path: ['nodes', 2, 'id'], severity: 'error' }),
    ])
  })
  it('reports bad array, tuple, object and union members at their paths', () => {
    const data = person({
      patrol: [1, 2],
      size: ['x', 2],
      outfit: { count: 3, nested: { visible: 'yes' } },
      options: [1, 'x'],
    })
    expect(validateWorld(data, schema).map((issue) => issue.path)).toEqual([
      ['nodes', 0, 'props', 'patrol', 0],
      ['nodes', 0, 'props', 'size', 0],
      ['nodes', 0, 'props', 'outfit', 'nested', 'visible'],
      ['nodes', 0, 'props', 'options', 1],
    ])
    expect(
      validateWorld(
        person({
          patrol: [[1, 2, 3]],
          size: [1, 2],
          outfit: { count: 3, nested: { visible: true } },
          options: [1, 2],
        }),
        schema,
      ),
    ).toEqual([])
  })
})

describe('malformed conversations', () => {
  const bad: [unknown, (string | number)[]][] = [
    [[null], [0]],
    [[{ say: 'Hi', choices: [null] }], [0, 'choices', 0]],
    [[{ say: 'Hi', choices: 'not a list' }], [0, 'choices']],
    [[{ say: 'Hi', choices: null }], [0, 'choices']],
    [[{ say: 'Hi', choices: [{ id: 'a' }] }], [0, 'choices', 0, 'label']],
    [[{ say: 'Hi', goto: 3 }], [0, 'goto']],
  ]
  it.each(bad)('reports malformed dialogue %j', (dialogue, path) => {
    const issues = validateWorld(person({ dialogue }), schema)
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ['nodes', 0, 'props', 'dialogue', ...path],
          severity: 'error',
        }),
      ]),
    )
  })
  it('preserves semantic checks and valid branch targets', () => {
    expect(
      validateWorld(
        person({
          dialogue: [
            { say: 'Hi', choices: [{ id: 'x', label: 'Go', goto: 'next' }] },
            { say: 'Bye', id: 'next', goto: 'end' },
          ],
        }),
        schema,
      ),
    ).toEqual([])
    expect(
      validateWorld(person({ dialogue: [{ say: 'Hi', goto: 'nowhere' }] }), schema)[0].path,
    ).toEqual(['nodes', 0, 'props', 'dialogue', 0, 'goto'])
  })
})
