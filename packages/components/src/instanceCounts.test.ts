import { isValidElement, type ReactNode } from 'react'
import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { Clouds, type CloudsProps } from './Clouds'
import { Flowers } from './Flowers'
import { Grass } from './Grass'

const hooks = vi.hoisted(() => ({
  layouts: [] as Array<() => void>,
  effects: [] as Array<() => undefined | (() => void)>,
}))

// Run the components' own layout effects on real Three meshes without a WebGL renderer.
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useMemo: <T>(create: () => T) => create(),
  useRef: <T>(current: T) => ({ current }),
  useLayoutEffect: (effect: () => void) => hooks.layouts.push(effect),
  useEffect: (effect: () => undefined | (() => void)) => hooks.effects.push(effect),
}))
vi.mock('@react-three/fiber', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@react-three/fiber')>()),
  useFrame: vi.fn(),
}))
vi.mock('@runek/core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@runek/core')>()
  return {
    ...core,
    useWorld: () => ({ unit: 1, palette: core.DEFAULT_PALETTE }),
    useMaterial: () => undefined,
    useMaterials: () => ({}),
    useNodeRenderer: () => false,
  }
})

type MeshProps = {
  children?: ReactNode
  args: [undefined, undefined, number]
  ref: { current: THREE.InstancedMesh | null }
}

function meshProps(node: ReactNode): MeshProps[] {
  if (Array.isArray(node)) return node.flatMap(meshProps)
  if (!isValidElement<MeshProps>(node)) return []
  return node.type === 'instancedMesh' ? [node.props] : meshProps(node.props.children)
}

function capture(
  component: (props: Pick<CloudsProps, 'count' | 'seed'>) => ReactNode,
  props: Pick<CloudsProps, 'count' | 'seed'>,
) {
  hooks.layouts.length = 0
  hooks.effects.length = 0
  const meshes: THREE.InstancedMesh[] = []
  const writes: number[][] = []
  try {
    for (const element of meshProps(component(props))) {
      const mesh = new THREE.InstancedMesh(undefined, undefined, element.args[2])
      meshes.push(mesh)
      element.ref.current = mesh
      const indices: number[] = []
      writes.push(indices)
      const setMatrixAt = mesh.setMatrixAt.bind(mesh)
      mesh.setMatrixAt = (index, matrix) => {
        indices.push(index)
        return setMatrixAt(index, matrix)
      }
    }
    for (const layout of hooks.layouts) layout()
    return meshes.map((mesh, i) => ({
      count: mesh.count,
      capacity: mesh.instanceMatrix.count,
      matrices: Array.from(mesh.instanceMatrix.array),
      colors: mesh.instanceColor ? Array.from(mesh.instanceColor.array) : null,
      writes: writes[i],
    }))
  } finally {
    for (const effect of hooks.effects) effect()?.()
    for (const mesh of meshes) {
      mesh.dispose()
      mesh.geometry.dispose()
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const material of materials) material.dispose()
    }
  }
}

const components = [
  { name: 'Clouds', component: Clouds, instances: 5, meshes: 1, defaultCount: 8 },
  { name: 'Flowers', component: Flowers, instances: 1, meshes: 2, defaultCount: 60 },
  { name: 'Grass', component: Grass, instances: 1, meshes: 1, defaultCount: 600 },
]

for (const { name, component, instances, meshes, defaultCount } of components) {
  describe(`${name} instance counts`, () => {
    it.each([
      [-1, 0],
      [0, 0],
      [1.6, 2],
      [2.2, 2],
      [3, 3],
    ])('count %s allocates and fills exactly %s whole items', (count, expected) => {
      const actual = capture(component, { count, seed: 7 })
      expect(actual).toHaveLength(meshes)
      for (const mesh of actual) {
        const size = expected * instances
        expect(mesh.count).toBe(size)
        expect(mesh.capacity).toBe(size)
        expect(mesh.matrices).toHaveLength(size * 16)
        expect(mesh.matrices.every(Number.isFinite)).toBe(true)
        expect(mesh.writes).toEqual(Array.from({ length: size }, (_, index) => index))
        if (mesh.colors) {
          expect(mesh.colors).toHaveLength(size * 3)
          expect(mesh.colors.every(Number.isFinite)).toBe(true)
        }
      }
      expect(actual).toEqual(capture(component, { count: expected, seed: 7 }))
    })

    it('keeps the default count and deterministic seed', () => {
      const actual = capture(component, { seed: 9 })
      expect(actual).toHaveLength(meshes)
      expect(actual.every((mesh) => mesh.count === defaultCount * instances)).toBe(true)
      expect(actual).toEqual(capture(component, { count: defaultCount, seed: 9 }))
      expect(actual).not.toEqual(capture(component, { count: defaultCount, seed: 10 }))
    })
  })
}
