import { DEFAULT_PALETTE } from '@runek/core'
import { describe, expect, it } from 'vitest'
import { uncovered } from './build'
import { type Field, finish, type Raw, surfaceNets } from './sdf'
import { type PartDef, type Shape, shapeFigure } from './shape'
import { GARMENT_REGION, resolveFigure, type TraitInput } from './spec'
import type { PersonGarmentType, PersonHair, PersonHat, PersonStyle } from './types'

const bare: TraitInput = {
  seed: 11,
  style: 'stylized',
  kind: 'villager',
  age: 'adult',
  hat: 'none',
  hair: 'bald',
  facialHair: 'none',
  accessories: [],
  clothes: [],
}
const shapeOf = (traits: Partial<TraitInput>) =>
  shapeFigure(resolveFigure({ ...bare, ...traits }, DEFAULT_PALETTE, 1).spec)

const mesh = (part: PartDef, shape: Shape) =>
  finish(surfaceNets(part.field, part.min, part.max, (part.near * shape.height) / 1.65))

/** The parts of a figure as meshed at full detail, by name. */
function meshes(traits: Partial<TraitInput>, pick: (name: string) => boolean) {
  const shape = shapeOf(traits)
  return shape.parts
    .filter((p) => !p.farOnly && pick(p.name))
    .map((p) => ({ name: p.name, ...topology(mesh(p, shape)) }))
}

/**
 * `open`: edges with one face, where a mesh is cut off. `holes`: ways through it, from the Euler
 * characteristic (a ring has one). A hole torn in a thin sheet has no open edge, since its two
 * sides are joined round it, so both are needed. Where two sheets touch at an edge the count is
 * half a hole off.
 */
function topology({ positions, indices }: Raw) {
  const count = positions.length / 3
  const faces = new Map<number, number>()
  const parent = Int32Array.from({ length: count }, (_, i) => i)
  const root = (v: number) => {
    let r = v
    while (parent[r] !== r) r = parent[r] = parent[parent[r]]
    return r
  }
  for (let t = 0; t < indices.length; t += 3)
    for (let q = 0; q < 3; q++) {
      const a = indices[t + q]
      const b = indices[t + ((q + 1) % 3)]
      const key = Math.min(a, b) * count + Math.max(a, b)
      faces.set(key, (faces.get(key) ?? 0) + 1)
      parent[root(a)] = root(b)
    }
  let open = 0
  for (const n of faces.values()) if (n === 1) open++
  const used = new Set(indices)
  const pieces = new Set([...used].map(root)).size
  return { open, holes: pieces - (used.size - faces.size + indices.length / 3) / 2 }
}

/** The ways through each garment there should be: a neck or a waist to put it on by. */
const THROUGH: Partial<Record<PersonGarmentType, number>> = {
  tshirt: 1,
  shirt: 1,
  sweater: 1,
  hoodie: 1,
  blazer: 1,
  vest: 1,
  tunic: 1,
  coat: 1,
  dress: 1,
  robe: 1,
  croptop: 1,
  tank: 1,
  shell: 1,
  techvest: 1,
  belt: 1,
  scarf: 1,
}
const garments = Object.keys(GARMENT_REGION) as PersonGarmentType[]
/** A drawn figure has other proportions, and its tops other cuts. */
const stylesOf = (type: PersonGarmentType): PersonStyle[] =>
  GARMENT_REGION[type] === 'top' ? ['stylized', 'punk'] : ['stylized']

describe('a garment at full detail', () => {
  it.each(
    garments.flatMap((type) => stylesOf(type).map((style) => [type, style] as const)),
  )('has no tears: %s, %s', (type, style) => {
    const parts = meshes({ style, clothes: [{ type }] }, (n) => n.startsWith(`${type}#`))
    expect(parts.length).toBeGreaterThan(0)
    for (const { name, open, holes } of parts) {
      expect(open, `${name}: cut off`).toBe(0)
      const through = name.endsWith('.collar') ? 1 : (THROUGH[type] ?? 0)
      expect(holes, `${name}: holes`).toBeLessThanOrEqual(through + 1.5)
    }
  })
})

describe('a head at full detail', () => {
  const hats: PersonHat[] = ['cap', 'straw', 'brim', 'bandana', 'hood', 'chef', 'beanie']
  const hair: PersonHair[] = ['short', 'long', 'ponytail', 'braid', 'cropped']

  it('is whole, crown included, when bald', () => {
    for (const { name, open } of meshes({}, (n) => ['body', 'head', 'hands'].includes(n)))
      expect(open, name).toBe(0)
  })

  it.each([
    ...hats.map((hat) => ['hat', { hat }] as const),
    ...hair.map((h) => ['hair', { hair: h }] as const),
  ])('has a whole %s: %o', (part, traits) => {
    const [{ open, holes }] = meshes(traits, (n) => n === part)
    expect(open).toBe(0)
    expect(holes).toBeLessThanOrEqual(2)
  })

  it('leaves out only what is under the hair', () => {
    const shape = shapeOf({ hair: 'short' })
    const head = shape.parts.find((p) => p.name === 'head') as PartDef
    const whole = mesh(head, shape)
    const shown = uncovered(whole, head.under as Field)
    expect(shown.positions.length).toBeLessThan(whole.positions.length * 0.85)
    expect(shown.indices.reduce((a, b) => Math.max(a, b))).toBe(shown.positions.length / 3 - 1)
    const face = ({ positions }: Raw) => {
      let n = 0
      for (let i = 1; i < positions.length; i += 3) if (positions[i] < shape.marks.eyeY) n++
      return n
    }
    expect(face(shown)).toBe(face(whole))
  })
})

describe('the weight of a figure', () => {
  it('stays near what the perf budget was set for', { timeout: 20_000 }, () => {
    const spec = resolveFigure(
      { seed: 42, style: 'stylized', age: 'adult', kind: 'guard' },
      DEFAULT_PALETTE,
      1,
    ).spec
    const shape = shapeFigure(spec)
    let vertices = 0
    for (const part of shape.parts) {
      if (part.farOnly) continue
      const raw = mesh(part, shape)
      vertices += (part.under ? uncovered(raw, part.under) : raw).positions.length / 3
    }
    expect(vertices).toBeLessThan(136_000)
  })
})
