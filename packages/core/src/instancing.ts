import {
  type BufferGeometry,
  InstancedMesh,
  type Material,
  type Matrix4,
  type Object3D,
  Vector3,
} from 'three'

/** One part drawn as an instance. Hand it back to `PartInstancer.remove`. */
export interface InstanceHandle {
  group: string
  index: number
}

interface InstanceGroup {
  mesh: InstancedMesh
  handles: InstanceHandle[]
  dirty: boolean
}

const MIN_CAPACITY = 16
const at = new Vector3()

/**
 * Identical parts across many nodes, drawn as one `InstancedMesh` per geometry, material, shadow
 * flags and cell: a street of a thousand crates is a handful of draws, and adding or dropping one
 * crate writes a few matrices. Cells keep each mesh's bounds small, so off-screen streets are still
 * culled. Call `flush` once after a round of changes.
 */
export class PartInstancer {
  private readonly groups = new Map<string, InstanceGroup>()

  constructor(
    private readonly parent: Object3D,
    readonly cell: number,
  ) {}

  add(
    geometry: BufferGeometry,
    material: Material,
    matrix: Matrix4,
    castShadow: boolean,
    receiveShadow: boolean,
  ): InstanceHandle {
    at.setFromMatrixPosition(matrix)
    const cell = `${Math.floor(at.x / this.cell)},${Math.floor(at.z / this.cell)}`
    const key = `${geometry.uuid}|${material.uuid}|${castShadow ? 1 : 0}${receiveShadow ? 1 : 0}|${cell}`
    let group = this.groups.get(key)
    if (!group) {
      group = { mesh: this.mesh(geometry, material, MIN_CAPACITY), handles: [], dirty: true }
      group.mesh.castShadow = castShadow
      group.mesh.receiveShadow = receiveShadow
      this.parent.add(group.mesh)
      this.groups.set(key, group)
    }
    const { handles } = group
    if (handles.length === group.mesh.instanceMatrix.count) this.grow(group)
    const handle = { group: key, index: handles.length }
    handles.push(handle)
    group.mesh.setMatrixAt(handle.index, matrix)
    group.mesh.count = handles.length
    group.dirty = true
    return handle
  }

  /** Drop an instance; the last one in its mesh takes its slot. */
  remove(handle: InstanceHandle) {
    const group = this.groups.get(handle.group)
    if (!group || group.handles[handle.index] !== handle) return
    const { mesh, handles } = group
    const last = handles.length - 1
    if (handle.index !== last) {
      const moved = handles[last]
      mesh.instanceMatrix.array.copyWithin(handle.index * 16, last * 16, last * 16 + 16)
      moved.index = handle.index
      handles[handle.index] = moved
    }
    handles.pop()
    mesh.count = handles.length
    group.dirty = true
  }

  /** Upload the changed matrices and refit bounds; drop meshes left empty. */
  flush() {
    for (const [key, group] of this.groups) {
      if (!group.dirty) continue
      group.dirty = false
      if (group.handles.length === 0) {
        group.mesh.removeFromParent()
        group.mesh.dispose()
        this.groups.delete(key)
        continue
      }
      group.mesh.instanceMatrix.needsUpdate = true
      group.mesh.computeBoundingBox()
      group.mesh.computeBoundingSphere()
    }
  }

  /** How many meshes, and instances across them (for tests and tooling). */
  stats() {
    let instances = 0
    for (const group of this.groups.values()) instances += group.handles.length
    return { meshes: this.groups.size, instances }
  }

  dispose() {
    for (const group of this.groups.values()) {
      group.mesh.removeFromParent()
      group.mesh.dispose()
    }
    this.groups.clear()
  }

  private mesh(geometry: BufferGeometry, material: Material, capacity: number) {
    const mesh = new InstancedMesh(geometry, material, capacity)
    mesh.count = 0
    mesh.name = 'runek:instances'
    return mesh
  }

  /** Twice the room: a new mesh with the old matrices, in the old one's place. */
  private grow(group: InstanceGroup) {
    const old = group.mesh
    const mesh = this.mesh(old.geometry, old.material as Material, old.instanceMatrix.count * 2)
    mesh.instanceMatrix.array.set(old.instanceMatrix.array)
    mesh.count = old.count
    mesh.castShadow = old.castShadow
    mesh.receiveShadow = old.receiveShadow
    old.removeFromParent()
    old.dispose()
    this.parent.add(mesh)
    group.mesh = mesh
  }
}
