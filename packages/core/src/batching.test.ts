import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Raycaster,
  Scene,
  Vector3,
} from 'three'
import { describe, expect, it } from 'vitest'
import { BATCHED_LAYER, DYNAMIC_KEY, isBatchable, mergeInWorld, StaticBatcher } from './batching'
import { sharedMaterial } from './material'

const wood = () => sharedMaterial({ color: '#7a5a40', roughness: 0.85 })

function box(x: number, material = wood()) {
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), material)
  mesh.position.set(x, 0, 0)
  return mesh
}

function settle(batcher: StaticBatcher, scene: Scene, scans = 3) {
  for (let i = 0; i < scans; i++) {
    scene.updateMatrixWorld(true)
    batcher.scan(scene)
  }
}

describe('isBatchable', () => {
  it('takes plain meshes on shared, opaque materials only', () => {
    expect(isBatchable(box(0))).toBe(true)
    expect(isBatchable(box(0, new MeshStandardMaterial()))).toBe(false)
    expect(
      isBatchable(box(0, sharedMaterial({ color: 'red', transparent: true, opacity: 0.5 }))),
    ).toBe(false)
    expect(isBatchable(new InstancedMesh(new BoxGeometry(), wood(), 4))).toBe(false)
    expect(isBatchable(new Object3D())).toBe(false)
  })
})

describe('mergeInWorld', () => {
  it('carries positions into world space', () => {
    const a = box(-5)
    const b = box(5)
    a.updateMatrixWorld()
    b.updateMatrixWorld()
    const merged = mergeInWorld([a, b])
    const n = a.geometry.attributes.position.count
    expect(merged.attributes.position.count).toBe(2 * n)
    expect(merged.index?.count).toBe((a.geometry.index?.count ?? 0) * 2)
    merged.computeBoundingBox()
    expect(merged.boundingBox?.min.x).toBeCloseTo(-5.5)
    expect(merged.boundingBox?.max.x).toBeCloseTo(5.5)
  })

  it('keeps faces pointing out through a mirrored transform', () => {
    const plane = new Mesh(new PlaneGeometry(1, 1), wood())
    plane.scale.set(-1, 1, 1)
    plane.updateMatrixWorld()
    const merged = mergeInWorld([plane, plane])
    const pos = merged.attributes.position
    const idx = merged.index
    if (!idx) throw new Error('expected an index')
    const [a, b, c] = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(pos, idx.getX(k)))
    const face = b.clone().sub(a).cross(c.clone().sub(a)).normalize()
    const normal = new Vector3().fromBufferAttribute(merged.attributes.normal, idx.getX(0))
    expect(face.dot(normal)).toBeGreaterThan(0.99)
  })
})

describe('StaticBatcher', () => {
  it('batches meshes once they settle and hides the sources', () => {
    const scene = new Scene()
    const parts = [box(0), box(2), box(4)]
    scene.add(...parts)
    const batcher = new StaticBatcher(new Group())
    scene.add(batcher.root)

    scene.updateMatrixWorld(true)
    batcher.scan(scene)
    expect(batcher.stats.batches).toBe(0)

    settle(batcher, scene)
    expect(batcher.stats).toEqual({ batches: 1, members: 3 })
    expect(parts.every((p) => !p.layers.isEnabled(0))).toBe(true)
  })

  it('rebuilds when a part moves or leaves, and drops parts that keep moving', () => {
    const scene = new Scene()
    const parts = [box(0), box(2), box(4)]
    scene.add(...parts)
    const batcher = new StaticBatcher(new Group())
    scene.add(batcher.root)
    settle(batcher, scene)

    parts[0].position.y = 1
    settle(batcher, scene, 1)
    expect(parts[0].layers.isEnabled(0)).toBe(true)
    expect(batcher.stats.members).toBe(2)

    settle(batcher, scene)
    expect(batcher.stats.members).toBe(3)

    // A second move after settling marks it as animated: it renders itself from then on.
    parts[0].position.y = 2
    settle(batcher, scene)
    parts[0].position.y = 3
    settle(batcher, scene, 5)
    expect(parts[0].layers.isEnabled(0)).toBe(true)
    expect(batcher.stats.members).toBe(2)

    scene.remove(parts[2])
    settle(batcher, scene, 1)
    expect(parts[2].layers.isEnabled(0)).toBe(true)
    expect(batcher.stats.batches).toBe(0)
  })

  it('leaves <Dynamic> subtrees alone and keeps batched parts pickable', () => {
    const scene = new Scene()
    const dynamic = new Group()
    dynamic.userData[DYNAMIC_KEY] = true
    const moving = [box(0), box(1)]
    dynamic.add(...moving)
    const button = new Group()
    const parts = [box(2), box(3)]
    button.add(...parts)
    scene.add(dynamic, button)
    const batcher = new StaticBatcher(new Group())
    scene.add(batcher.root)
    settle(batcher, scene)
    expect(batcher.stats).toEqual({ batches: 1, members: 2 })
    expect(moving.every((m) => m.layers.isEnabled(0))).toBe(true)

    const ray = new Raycaster(new Vector3(2, 5, 0), new Vector3(0, -1, 0))
    expect(ray.intersectObject(button, true)).toHaveLength(0)
    ray.layers.enable(BATCHED_LAYER)
    expect(ray.intersectObject(button, true)[0]?.object).toBe(parts[0])
  })

  it('puts everything back when disposed', () => {
    const scene = new Scene()
    const parts = [box(0), box(2)]
    scene.add(...parts)
    const batcher = new StaticBatcher(new Group())
    scene.add(batcher.root)
    settle(batcher, scene)
    expect(batcher.root.children.length).toBe(1)
    batcher.dispose()
    expect(batcher.root.children.length).toBe(0)
    expect(parts.every((p) => p.layers.isEnabled(0))).toBe(true)
  })
})

describe('StaticBatcher zones', () => {
  function rooms() {
    const scene = new Scene()
    const west = new Group()
    west.userData.runekZone = 'west'
    const east = new Group()
    east.userData.runekZone = 'east'
    west.add(box(0), box(1))
    east.add(box(2), box(3))
    scene.add(west, east)
    return { scene, west, east }
  }

  const batchMesh = (batcher: StaticBatcher) => batcher.root.children[0] as Mesh
  /** The index ranges the batch draws, as [start, count]. */
  const ranges = (batcher: StaticBatcher) =>
    batchMesh(batcher).geometry.groups.map((g) => [g.start, g.count])
  // A box is 36 indices.

  it('merges across zones, each zone one stretch of the batch', () => {
    const { scene } = rooms()
    const batcher = new StaticBatcher(new Group())
    scene.add(batcher.root)
    settle(batcher, scene)
    expect(batcher.stats).toEqual({ batches: 1, members: 4 })
    expect(ranges(batcher)).toEqual([[0, 144]])
  })

  it('draws only the zones in sight, and keeps the batch for when they show', () => {
    const { scene, west, east } = rooms()
    const batcher = new StaticBatcher(new Group())
    scene.add(batcher.root)
    settle(batcher, scene)
    const before = batchMesh(batcher)
    east.visible = false
    batcher.setZoneVisible('east', false)
    settle(batcher, scene)
    expect(batcher.stats).toEqual({ batches: 1, members: 4 })
    expect(ranges(batcher)).toEqual([[0, 72]])
    // The bounds shrink to the west room's two boxes, so culling treats the batch as that room.
    expect(batchMesh(batcher).geometry.boundingSphere?.center.x).toBeCloseTo(0.5)
    west.visible = false
    batcher.setZoneVisible('west', false)
    expect(batchMesh(batcher).visible).toBe(false)
    west.visible = true
    east.visible = true
    batcher.setZoneVisible('west', true)
    batcher.setZoneVisible('east', true)
    settle(batcher, scene)
    // The same batch mesh: nothing was rebuilt.
    expect(batchMesh(batcher)).toBe(before)
    expect(before.visible).toBe(true)
    expect(ranges(batcher)).toEqual([[0, 144]])
    expect(before.geometry.boundingSphere?.center.x).toBeCloseTo(1.5)
  })

  it('splits the draw around a hidden zone between two in sight', () => {
    const { scene, east } = rooms()
    const north = new Group()
    north.userData.runekZone = 'north'
    north.add(box(5), box(6))
    scene.add(north)
    const batcher = new StaticBatcher(new Group())
    scene.add(batcher.root)
    settle(batcher, scene)
    east.visible = false
    batcher.setZoneVisible('east', false)
    expect(ranges(batcher)).toEqual([
      [0, 72],
      [144, 72],
    ])
  })

  it('keeps the outside first and in sight', () => {
    const { scene, west, east } = rooms()
    scene.add(box(8))
    const batcher = new StaticBatcher(new Group())
    scene.add(batcher.root)
    settle(batcher, scene)
    west.visible = false
    east.visible = false
    batcher.setZoneVisible('west', false)
    batcher.setZoneVisible('east', false)
    expect(ranges(batcher)).toEqual([[0, 36]])
  })

  it('keeps a hidden zone in its batch when the batch rebuilds for a change in sight', () => {
    const { scene, west, east } = rooms()
    const batcher = new StaticBatcher(new Group())
    scene.add(batcher.root)
    settle(batcher, scene)
    east.visible = false
    batcher.setZoneVisible('east', false)
    settle(batcher, scene)
    west.add(box(1.5))
    settle(batcher, scene)
    expect(batcher.stats).toEqual({ batches: 1, members: 5 })
    expect(ranges(batcher)).toEqual([[0, 108]])
    expect(east.children.every((m) => !m.layers.isEnabled(0))).toBe(true)
  })

  it('batches a zone that loaded out of sight, then stops walking it', () => {
    const { scene, east } = rooms()
    const batcher = new StaticBatcher(new Group())
    scene.add(batcher.root)
    east.visible = false
    batcher.setZoneVisible('east', false)
    settle(batcher, scene, 4)
    expect(batcher.stats).toEqual({ batches: 1, members: 4 })
    expect(ranges(batcher)).toEqual([[0, 72]])
    // Settled and hidden: a mesh added now isn't noticed until the zone shows.
    east.add(box(4))
    settle(batcher, scene)
    expect(batcher.stats).toEqual({ batches: 1, members: 4 })
    east.visible = true
    batcher.setZoneVisible('east', true)
    settle(batcher, scene)
    expect(batcher.stats).toEqual({ batches: 1, members: 5 })
  })

  it('drops a mesh that left while its zone was shown', () => {
    const { scene, east } = rooms()
    const batcher = new StaticBatcher(new Group())
    scene.add(batcher.root)
    settle(batcher, scene)
    east.remove(east.children[0])
    settle(batcher, scene)
    expect(batcher.stats).toEqual({ batches: 1, members: 3 })
  })
})
