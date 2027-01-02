import { isValidElement, type ReactNode } from 'react'
import * as THREE from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Rain, type RainProps, type RainWeather } from './Rain'

const hooks = vi.hoisted(() => ({
  memoIndex: 0,
  refIndex: 0,
  effectIndex: 0,
  memos: [] as { deps: readonly unknown[]; value: unknown }[],
  refs: [] as { current: unknown }[],
  effects: [] as { deps: readonly unknown[]; cleanup?: () => void }[],
  pending: [] as (() => void)[],
  frame: undefined as ((state: unknown, delta: number) => void) | undefined,
  three: undefined as unknown,
}))

const same = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((value, i) => Object.is(value, b[i]))

// Exercise the actual component, memo dependencies, cleanup and frame callback on real
// Three geometries. Only the renderer and React's hook bookkeeping are stand-ins.
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useMemo: <T>(create: () => T, deps: readonly unknown[]) => {
    const i = hooks.memoIndex++
    const old = hooks.memos[i]
    if (old && same(old.deps, deps)) return old.value as T
    const value = create()
    hooks.memos[i] = { deps, value }
    return value
  },
  useRef: <T>(current: T) => (hooks.refs[hooks.refIndex++] ??= { current }),
  useEffect: (effect: () => undefined | (() => void), deps: readonly unknown[]) => {
    const i = hooks.effectIndex++
    const old = hooks.effects[i]
    if (old && same(old.deps, deps)) return
    hooks.pending.push(() => {
      old?.cleanup?.()
      hooks.effects[i] = { deps, cleanup: effect() ?? undefined }
    })
  },
}))
vi.mock('@react-three/fiber', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@react-three/fiber')>()),
  useFrame: (frame: (state: unknown, delta: number) => void) => {
    hooks.frame = frame
  },
  useThree: (select: (state: unknown) => unknown) => select(hooks.three),
}))
vi.mock('@runek/core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@runek/core')>()
  return {
    ...core,
    useWorld: () => ({ unit: 1, palette: core.DEFAULT_PALETTE }),
    useLuminance: () => core.DEFAULT_LUMINANCE,
    useNodeRenderer: () => false,
  }
})

type Particle = 'streaks' | 'splashes' | 'flakes'
type Counts = Pick<RainProps, Particle>
const kinds: Particle[] = ['streaks', 'splashes', 'flakes']
const zero = { streaks: 0, splashes: 0, flakes: 0 }
const full: RainWeather = { rain: 1, snow: 1, wind: { x: 0, z: 0 }, wetness: 1 }
const dry: RainWeather = { ...full, rain: 0, snow: 0 }

function reset() {
  for (const effect of hooks.effects) effect.cleanup?.()
  hooks.memos.length = hooks.refs.length = hooks.effects.length = hooks.pending.length = 0
  hooks.frame = undefined
  hooks.three = undefined
}
afterEach(reset)

function harness() {
  reset()
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera()
  const gl = {
    getRenderTarget: () => null,
    setRenderTarget: vi.fn(),
    clear: vi.fn(),
    render: vi.fn(),
    shadowMap: { autoUpdate: true, needsUpdate: false },
  }
  hooks.three = { scene, camera, gl }
  let weather = full
  const now = () => weather
  let group: THREE.Group | undefined
  function render(props: RainProps) {
    hooks.memoIndex = hooks.refIndex = hooks.effectIndex = 0
    const rain = Rain({ ...props, weather: now })
    if (!isValidElement<RainProps>(rain) || typeof rain.type !== 'function')
      throw new Error('Rain did not return Fall')
    const node = (rain.type as (props: RainProps) => ReactNode)(rain.props)
    if (!isValidElement<{ object: THREE.Group }>(node))
      throw new Error('Fall did not return a primitive')
    group?.removeFromParent()
    group = node.props.object
    scene.add(group)
    for (const effect of hooks.pending.splice(0)) effect()
    return group
  }
  function step(next: RainWeather) {
    weather = next
    // The cover map is baked after 0.3 s. The stub renderer lets the real frame callback
    // finish that setup without requiring a GPU or skipping the particle draw logic.
    for (let i = 0; i < 4; i++) hooks.frame?.(hooks.three, 0.1)
    expect(group?.visible).toBe(true)
  }
  return { render, step }
}

function snapshot(group: THREE.Group, kind: Particle, expected: number, draw = expected) {
  const node = group.getObjectByName(`runek:rain:${kind}`)
  if (expected === 0) {
    expect(Boolean(node)).toBe(false)
    return null
  }
  if (kind === 'streaks') {
    expect(node).toBeInstanceOf(THREE.LineSegments)
  } else if (kind === 'flakes') {
    expect(node).toBeInstanceOf(THREE.Points)
  } else {
    expect(node).toBeInstanceOf(THREE.Mesh)
  }
  if (
    !(
      node instanceof THREE.LineSegments ||
      node instanceof THREE.Points ||
      node instanceof THREE.Mesh
    )
  )
    throw new Error('Missing particle mesh')
  const geometry: THREE.BufferGeometry = node.geometry
  if (kind === 'splashes') {
    expect(geometry).toBeInstanceOf(THREE.InstancedBufferGeometry)
    expect(geometry.getAttribute('aSeed').count).toBe(expected)
    expect((geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(draw)
  } else {
    const vertices = kind === 'streaks' ? 2 : 1
    for (const attribute of Object.values(geometry.attributes))
      expect(attribute.count).toBe(expected * vertices)
    expect(geometry.drawRange).toEqual({ start: 0, count: draw * vertices })
  }
  expect(node.visible).toBe(draw > 0)
  return Object.fromEntries(
    Object.entries(geometry.attributes).map(([name, attribute]) => {
      const data = Array.from(attribute.array)
      expect(data.every(Number.isFinite)).toBe(true)
      return [name, data]
    }),
  )
}

for (const kind of kinds) {
  describe(`Rain ${kind} counts`, () => {
    it.each([
      [-1, 0],
      [0, 0],
      [0.4, 0],
      [1.5, 2],
      [2.2, 2],
      [3, 3],
    ])('count %s draws exactly %s whole particles', (requested, expected) => {
      const kit = harness()
      const first = kit.render({ ...zero, [kind]: requested, seed: 7 })
      kit.step(full)
      const actual = snapshot(first, kind, expected)
      kit.step(dry)
      snapshot(first, kind, expected, 0)
      kit.step(full)
      expect(snapshot(first, kind, expected)).toEqual(actual)
      const next = kit.render({ ...zero, [kind]: expected, seed: 7 })
      kit.step(full)
      expect(snapshot(next, kind, expected)).toEqual(actual)
    })
  })
}

it.each([
  [
    { streaks: 3, splashes: 1.4, flakes: 3 },
    { streaks: 3, splashes: 1, flakes: 3 },
    { streaks: 2, splashes: 0, flakes: 2 },
  ],
  [
    { streaks: 1.5, splashes: 2.4, flakes: 0.6 },
    { streaks: 2, splashes: 2, flakes: 1 },
    { streaks: 1, splashes: 1, flakes: 1 },
  ],
])('keeps mixed particle geometry and draw ranges deterministic', (requested, rounded, halfDraw) => {
  const kit = harness()
  const first = kit.render({ ...requested, seed: 7 })
  kit.step(full)
  const actual = kinds.map((kind) => snapshot(first, kind, rounded[kind]))
  kit.step({ ...full, rain: 0.5, snow: 0.5 })
  for (const kind of kinds) snapshot(first, kind, rounded[kind], halfDraw[kind])
  kit.step(dry)
  for (const kind of kinds) snapshot(first, kind, rounded[kind], 0)
  kit.step(full)
  expect(kinds.map((kind) => snapshot(first, kind, rounded[kind]))).toEqual(actual)
  const next = kit.render({ ...rounded, seed: 7 })
  kit.step(full)
  expect(kinds.map((kind) => snapshot(next, kind, rounded[kind]))).toEqual(actual)
})

it('preserves default counts and seeded geometry of whole particles', () => {
  const kit = harness()
  const defaults: Required<Counts> = { streaks: 8000, splashes: 400, flakes: 4000 }
  const group = kit.render({ seed: 9 })
  kit.step(full)
  const baseline = kinds.map((kind) => snapshot(group, kind, defaults[kind]))
  const explicit = kit.render({ ...defaults, seed: 9 })
  kit.step(full)
  expect(kinds.map((kind) => snapshot(explicit, kind, defaults[kind]))).toEqual(baseline)
  const another = kit.render({ ...defaults, seed: 10 })
  kit.step(full)
  expect(kinds.map((kind) => snapshot(another, kind, defaults[kind]))).not.toEqual(baseline)
})

it('replaces the old geometry and materials when counts change, then draws the new counts', () => {
  const kit = harness()
  const first = kit.render({ streaks: 3, splashes: 3, flakes: 3, seed: 7 })
  kit.step(full)
  const disposed = vi.fn()
  for (const node of first.children) {
    if (
      !(
        node instanceof THREE.LineSegments ||
        node instanceof THREE.Mesh ||
        node instanceof THREE.Points
      )
    )
      throw new Error('Missing particle mesh')
    node.geometry.addEventListener('dispose', disposed)
    const material = node.material
    if (Array.isArray(material)) throw new Error('Expected a particle material')
    material.addEventListener('dispose', disposed)
  }
  const next = kit.render({ streaks: 1.5, splashes: 0, flakes: 2.2, seed: 7 })
  expect(next).not.toBe(first)
  expect(disposed).toHaveBeenCalledTimes(6)
  kit.step(full)
  snapshot(next, 'streaks', 2)
  snapshot(next, 'splashes', 0)
  snapshot(next, 'flakes', 2)
  kit.step({ ...full, rain: 0.5, snow: 0.5 })
  snapshot(next, 'streaks', 2, 1)
  snapshot(next, 'flakes', 2, 1)
})
