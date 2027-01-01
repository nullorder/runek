import { Children, isValidElement, type ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Fence } from './Fence'

const world = vi.hoisted(() => ({ unit: 1, palette: { wood: '#654321' } }))

vi.mock('@runek/core', () => ({
  rng: () => () => 0.5,
  useMaterial: () => null,
  useWorld: () => world,
}))
vi.mock('@react-three/rapier', () => ({
  CuboidCollider: () => null,
  RigidBody: () => null,
}))
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useMemo: <T>(factory: () => T): T => factory(),
}))

type GeometryProps = { args: [number, number, number] }
type MeshProps = {
  position: [number, number, number]
  children: ReactElement<GeometryProps>
}

function railMeshes(rails: number, height: number, unit: number) {
  world.unit = unit
  const fence = Fence({ rails, height })
  return Children.toArray(fence.props.children).filter(
    (child): child is ReactElement<MeshProps> =>
      isValidElement<MeshProps>(child) &&
      child.type === 'mesh' &&
      String(child.key).includes('rail-'),
  )
}

describe('Fence rails', () => {
  it.each([0, 1, 2])('preserves existing layout with %i rails', (rails) => {
    const meshes = railMeshes(rails, 1.1, 1)
    expect(meshes.map((mesh) => mesh.props.position[1])).toEqual(
      Array.from({ length: rails }, (_, i) => 1.1 * (0.85 - i * 0.42)),
    )
  })

  const cases = [0.5, 1.1, 2.5].flatMap((height) =>
    [0.5, 1, 2].flatMap((unit) =>
      Array.from({ length: 8 }, (_, i) => ({ height, unit, rails: i + 3 })),
    ),
  )

  it.each(cases)('keeps $rails evenly spaced rails inside height $height (unit $unit)', ({
    height,
    unit,
    rails,
  }) => {
    const meshes = railMeshes(rails, height, unit)
    expect(meshes).toHaveLength(rails)
    const ys = meshes.map((mesh) => {
      const y = mesh.props.position[1]
      const half = mesh.props.children.props.args[1] / 2
      expect(y - half).toBeGreaterThanOrEqual(0)
      expect(y + half).toBeLessThanOrEqual(height * unit)
      return y
    })
    expect(ys[0]).toBeCloseTo(height * unit * 0.85)
    const gap = ys[0] - ys[1]
    expect(gap).toBeGreaterThan(0)
    for (let i = 1; i < ys.length; i++) {
      expect(ys[i - 1] - ys[i]).toBeCloseTo(gap)
    }
  })
})
