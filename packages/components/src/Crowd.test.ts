import type { ReactElement } from 'react'
import { type BufferGeometry, Group, InstancedMesh, type Material, Matrix4, Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { Crowd } from './Crowd'

const harness = vi.hoisted(() => ({ unit: 1, wet: false, time: 0, frame: () => {} }))
vi.mock('@react-three/fiber', () => ({
  useFrame: (frame: () => void) => {
    harness.frame = frame
  },
}))
vi.mock('@runek/core', () => ({
  Dynamic: ({ children }: { children: unknown }) => children,
  rng: () => () => 0.5,
  skipMirrors: () => {},
  useWorld: () => ({
    unit: harness.unit,
    now: () => harness.time,
    waters: harness.wet ? new Set([1]) : undefined,
  }),
  useZoneAwake: () => ({ current: true }),
  waterAt: () => ({ level: 2 * harness.unit, swell: 0 }),
}))
vi.mock('./city/glow', () => ({
  useLadder: () => ({ signFace: [1] }),
  emissiveColor: () => '#ffffff',
}))
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useMemo: <T>(f: () => T): T => f(),
  useEffect: () => {},
  useRef: <T>(current: T) => ({ current }),
}))

type MeshProps = {
  args: [BufferGeometry, Material, number]
  ref: { current: InstancedMesh | null }
}
type GroupProps = {
  ref: { current: Group | null }
  children: ReactElement<MeshProps>[]
}

function snapshot(unit: number, wet: boolean, time: number) {
  harness.unit = unit
  harness.wet = wet
  harness.time = time
  const crowd = Crowd({ count: 1, spread: 0 }) as ReactElement<{
    children: ReactElement<GroupProps>
  }>
  const g = crowd.props.children.props
  g.ref.current = new Group()
  const meshes = g.children.map(({ props }) => {
    const mesh = new InstancedMesh(...props.args)
    props.ref.current = mesh
    return mesh
  })
  harness.frame()
  const matrix = new Matrix4()
  const v = new Vector3()
  const result = meshes.map((mesh) => {
    const vertices: number[] = []
    const pos = mesh.geometry.attributes.position
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix)
      for (let j = 0; j < pos.count; j++) {
        v.fromBufferAttribute(pos, j).applyMatrix4(matrix).divideScalar(unit)
        vertices.push(v.x, v.y, v.z)
      }
    }
    mesh.dispose()
    mesh.geometry.dispose()
    if (!Array.isArray(mesh.material)) mesh.material.dispose()
    return vertices
  })
  return result
}

describe('Crowd world-unit scaling', () => {
  it('exercises different poses on land and in deep water', () => {
    expect(snapshot(1, true, 0)[0]).not.toEqual(snapshot(1, false, 0)[0])
  })
  const units = [0.25, 0.5, 1.5, 2, 3]
  const times = [0, 250, 1000, 3000]
  const cases = [false, true].flatMap((wet) =>
    units.flatMap((unit) => times.map((time) => ({ wet, unit, time }))),
  )
  it.each(cases)('scales coat, legs and tag once (unit $unit, water $wet, t=$time)', ({
    wet,
    unit,
    time,
  }) => {
    const baseline = snapshot(1, wet, time)
    const scaled = snapshot(unit, wet, time)
    expect(scaled).toHaveLength(3)
    for (let i = 0; i < 3; i++) {
      expect(baseline[i].length).toBeGreaterThan(0)
      expect(scaled[i]).toHaveLength(baseline[i].length)
      const deviation = scaled[i].reduce(
        (max, value, j) => Math.max(max, Math.abs(value - baseline[i][j])),
        0,
      )
      expect(deviation).toBeLessThan(0.00001)
    }
  })
})
