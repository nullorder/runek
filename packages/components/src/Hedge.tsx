import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMaterial, useWorld, type Vec3 } from '@runek/core'
import { useEffect, useMemo } from 'react'
import { FOLIAGE_LOOK, foliageGeometry, hedgeTufts } from './foliage'

export interface HedgeProps {
  position?: Vec3
  rotation?: Vec3
  /** Length along local X, in units. */
  length?: number
  height?: number
  depth?: number
  /** Defaults to the world palette's `foliage` slot. */
  color?: string
  seed?: number
}

/** A trimmed green wall: a solid clipped box dressed with seeded surface tufts.
 *  It blocks like a Wall, so it owns a cuboid collider. Fence's vegetation cousin.
 *  The tufts share one mesh and one look, with the shades in the geometry, so the world's
 *  batcher can merge it with neighbouring hedges and bushes. */
export function Hedge({
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  length = 4,
  height = 1.2,
  depth = 0.6,
  color,
  seed = 1,
}: HedgeProps) {
  const { unit, palette } = useWorld()
  const foliage = color ?? palette.foliage
  const L = length * unit
  const H = height * unit
  const D = depth * unit

  const geometry = useMemo(
    () => foliageGeometry(hedgeTufts({ length, height, depth, unit, seed }), foliage),
    [length, height, depth, unit, seed, foliage],
  )
  useEffect(() => () => geometry.dispose(), [geometry])

  const body = useMaterial({ slot: 'foliage', color: foliage, roughness: 0.95, flatShading: true })
  const tufts = useMaterial(FOLIAGE_LOOK)

  return (
    <RigidBody type="fixed" colliders={false} position={position} rotation={rotation}>
      <CuboidCollider args={[L / 2, H / 2, D / 2]} position={[0, H / 2, 0]} />
      <mesh material={body} castShadow receiveShadow position={[0, H / 2, 0]}>
        <boxGeometry args={[L, H, D]} />
      </mesh>
      <mesh geometry={geometry} material={tufts} castShadow receiveShadow />
    </RigidBody>
  )
}

Hedge.groundSitting = true
