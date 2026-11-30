import { useRapier } from '@react-three/rapier'
import { useContext, useEffect, useRef } from 'react'
import {
  Color,
  Euler,
  Group,
  type Material,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  Vector3,
} from 'three'
import { type Built, type BuiltCollider, type BuiltPart, shapeGeometry } from './build'
import { WorldContext } from './context'
import { type InstanceHandle, PartInstancer } from './instancing'
import { type LightEmitter, LightPoolContext } from './light'
import {
  lookMaterial,
  materialKey,
  releaseMaterial,
  retainMaterial,
  slotResolver,
} from './material'
import type { Vec3 } from './types'

/** One node to mount from its build. */
export interface BuiltNode {
  key: string
  /** The full build: its colliders and lights, and its parts unless `parts` says otherwise. */
  built: Built
  /** What to draw, when it isn't the full build's parts: a cheaper tier's, or none at all. */
  parts?: BuiltPart[]
  position: Vec3
  rotation: Vec3
}

export interface BuiltNodesProps {
  items: BuiltNode[]
  /** Draw identical parts across nodes as one instanced mesh per cell. Default true. */
  instance?: boolean
  /** Side of the cells instances are grouped by, in world units. Default 20. */
  cell?: number
}

type RapierBody = { handle: number }

interface Mounted {
  group: Group
  /** The parts drawn now, to tell when a tier changes. */
  parts: BuiltPart[]
  materials: string[]
  instances: InstanceHandle[]
  body: RapierBody | null
  emitters: LightEmitter[]
}

const euler = new Euler()
const quaternion = new Quaternion()
const scale = new Vector3(1, 1, 1)
const offset = new Vector3()
const nodeMatrix = new Matrix4()
const partMatrix = new Matrix4()

const toQuaternion = (rotation: Vec3 | undefined) =>
  quaternion.setFromEuler(euler.set(...(rotation ?? [0, 0, 0])))

const colliderDesc = (rapier: ReturnType<typeof useRapier>['rapier'], c: BuiltCollider) =>
  'cuboid' in c
    ? rapier.ColliderDesc.cuboid(...c.cuboid)
    : rapier.ColliderDesc.cylinder(c.cylinder[0], c.cylinder[1])

/**
 * Mount nodes from their builds, without a React component per node: parts as instances of one
 * mesh per shape, material and cell across every node (or, with `instance` off, as plain meshes on
 * shared materials the static batcher takes as usual), colliders straight into the physics world,
 * lights into the world's light pool. Adding or dropping a node touches only that node, and a new
 * tier only its parts. What a streamed world uses for components that have a `build`.
 */
export function BuiltNodes({ items, instance = true, cell = 20 }: BuiltNodesProps) {
  const root = useRef<Group>(null)
  const { world, rapier } = useRapier()
  const slots = useContext(WorldContext).materials
  const emitterSet = useContext(LightPoolContext)
  const mounted = useRef(new Map<string, Mounted>())
  const instancer = useRef<PartInstancer | null>(null)

  useEffect(() => {
    const group = root.current
    if (!group) return
    const live = mounted.current
    const wanted = new Map(items.map((item) => [item.key, item]))
    // Switching between instanced and plain meshes (or the cell size) starts over.
    let instances = instancer.current
    if (instances && (!instance || instances.cell !== cell)) {
      for (const [key, node] of live) {
        unmount(node)
        live.delete(key)
      }
      instances.dispose()
      instances = null
    }
    if (instance && !instances) instances = new PartInstancer(group, cell)
    instancer.current = instances

    for (const [key, node] of live) {
      if (wanted.has(key)) continue
      unmount(node)
      live.delete(key)
    }
    for (const item of items) {
      const node = live.get(item.key)
      if (!node) live.set(item.key, mount(item, group))
      else if (node.parts !== (item.parts ?? item.built.parts)) {
        // A new tier: only what is drawn changes.
        clearParts(node)
        drawParts(node, item)
      }
    }
    instances?.flush()

    function drawParts(
      node: Mounted,
      { built, parts = built.parts, position, rotation }: BuiltNode,
    ) {
      node.parts = parts
      if (instances) nodeMatrix.compose(offset.set(...position), toQuaternion(rotation), scale)
      for (const part of parts) {
        const key = materialKey(part.look)
        const material = lookMaterial(part.look, slots, key) as Material
        if (!slotResolver(part.look, slots)) {
          retainMaterial(key)
          node.materials.push(key)
        }
        const geometry = shapeGeometry(part.shape)
        if (instances) {
          partMatrix.compose(
            offset.set(...(part.position ?? [0, 0, 0])),
            toQuaternion(part.rotation),
            scale,
          )
          node.instances.push(
            instances.add(
              geometry,
              material,
              partMatrix.premultiply(nodeMatrix),
              !!part.castShadow,
              !!part.receiveShadow,
            ),
          )
          continue
        }
        const mesh = new Mesh(geometry, material)
        if (part.position) mesh.position.set(...part.position)
        if (part.rotation) mesh.rotation.set(...part.rotation)
        mesh.castShadow = !!part.castShadow
        mesh.receiveShadow = !!part.receiveShadow
        mesh.userData.runekPart = true
        node.group.add(mesh)
      }
    }

    function clearParts(node: Mounted) {
      for (const handle of node.instances) instances?.remove(handle)
      node.instances.length = 0
      for (const child of [...node.group.children]) {
        if (child.userData.runekPart) child.removeFromParent()
      }
      for (const key of node.materials) releaseMaterial(key)
      node.materials.length = 0
    }

    function mount(item: BuiltNode, parent: Group): Mounted {
      const { built, position, rotation } = item
      const node = new Group()
      node.position.set(...position)
      node.rotation.set(...rotation)
      const self: Mounted = {
        group: node,
        parts: [],
        materials: [],
        instances: [],
        body: null,
        emitters: [],
      }
      drawParts(self, item)
      parent.add(node)

      if (built.colliders?.length) {
        const q = toQuaternion(rotation)
        const created = world.createRigidBody(
          rapier.RigidBodyDesc.fixed()
            .setTranslation(...position)
            .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }),
        )
        for (const c of built.colliders) {
          const cq = toQuaternion(c.rotation)
          const desc = colliderDesc(rapier, c)
            .setTranslation(...(c.position ?? [0, 0, 0]))
            .setRotation({ x: cq.x, y: cq.y, z: cq.z, w: cq.w })
          world.createCollider(desc, created)
        }
        self.body = created
      }

      const emitters = self.emitters
      for (const light of built.lights ?? []) {
        const at = new Object3D()
        at.position.set(...light.position)
        node.add(at)
        let target: Object3D | null = null
        if (light.target) {
          target = new Object3D()
          target.position.set(...light.target)
          node.add(target)
        }
        const look = light.look
        const emitter: LightEmitter = {
          ref: { current: at },
          target: { current: target },
          kind: look.kind ?? 'point',
          color: new Color(look.color ?? '#ffffff'),
          intensity: look.intensity ?? 1,
          distance: look.distance ?? 0,
          decay: look.decay ?? 2,
          angle: look.angle ?? Math.PI / 3,
          penumbra: look.penumbra ?? 0,
          enabled: true,
        }
        emitterSet?.add(emitter)
        emitters.push(emitter)
      }
      return self
    }

    function unmount(node: Mounted) {
      clearParts(node)
      node.group.removeFromParent()
      if (node.body) world.removeRigidBody(node.body as never)
      for (const emitter of node.emitters) emitterSet?.delete(emitter)
    }
  }, [items, instance, cell, world, rapier, slots, emitterSet])

  useEffect(
    () => () => {
      for (const node of mounted.current.values()) {
        node.group.removeFromParent()
        for (const key of node.materials) releaseMaterial(key)
        if (node.body) world.removeRigidBody(node.body as never)
        for (const emitter of node.emitters) emitterSet?.delete(emitter)
      }
      mounted.current.clear()
      instancer.current?.dispose()
      instancer.current = null
    },
    [world, emitterSet],
  )

  return <group ref={root} />
}
