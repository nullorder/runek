import { BoxGeometry, Group, type InstancedMesh, Matrix4, MeshStandardMaterial } from 'three'
import { describe, expect, it } from 'vitest'
import { PartInstancer } from './instancing'

const geometry = new BoxGeometry(1, 1, 1)
const material = new MeshStandardMaterial()
const at = (x: number, z = 0) => new Matrix4().makeTranslation(x, 0, z)
const meshes = (parent: Group) => parent.children as InstancedMesh[]

describe('PartInstancer (#64)', () => {
  it('draws identical parts in one cell as one instanced mesh', () => {
    const parent = new Group()
    const parts = new PartInstancer(parent, 20)
    for (let i = 0; i < 40; i++) parts.add(geometry, material, at(i * 0.4), true, true)
    parts.flush()
    expect(meshes(parent)).toHaveLength(1)
    expect(meshes(parent)[0].count).toBe(40)
    expect(meshes(parent)[0].castShadow).toBe(true)
    expect(parts.stats()).toEqual({ meshes: 1, instances: 40 })
  })

  it('splits by cell, shadow flags and material', () => {
    const parent = new Group()
    const parts = new PartInstancer(parent, 20)
    parts.add(geometry, material, at(1), true, true)
    parts.add(geometry, material, at(25), true, true)
    parts.add(geometry, material, at(2), false, true)
    parts.add(geometry, new MeshStandardMaterial(), at(3), true, true)
    parts.flush()
    expect(parts.stats()).toEqual({ meshes: 4, instances: 4 })
  })

  it('fills a dropped slot from the end, and drops a mesh left empty', () => {
    const parent = new Group()
    const parts = new PartInstancer(parent, 20)
    const handles = [1, 2, 3].map((x) => parts.add(geometry, material, at(x), false, false))
    parts.remove(handles[0])
    parts.flush()
    const mesh = meshes(parent)[0]
    expect(mesh.count).toBe(2)
    const m = new Matrix4()
    mesh.getMatrixAt(0, m)
    expect(m.elements[12]).toBe(3)
    expect(handles[2].index).toBe(0)
    // A stale handle does nothing.
    parts.remove(handles[0])
    parts.remove(handles[1])
    parts.remove(handles[2])
    parts.flush()
    expect(parent.children).toHaveLength(0)
  })

  it('grows past its room, keeping every matrix', () => {
    const parent = new Group()
    const parts = new PartInstancer(parent, 1000)
    for (let i = 0; i < 100; i++) parts.add(geometry, material, at(i), false, false)
    parts.flush()
    const mesh = meshes(parent)[0]
    expect(parent.children).toHaveLength(1)
    expect(mesh.instanceMatrix.count).toBeGreaterThanOrEqual(100)
    const m = new Matrix4()
    mesh.getMatrixAt(99, m)
    expect(m.elements[12]).toBe(99)
    expect(mesh.boundingSphere?.radius).toBeGreaterThan(40)
  })
})
