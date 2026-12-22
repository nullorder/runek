import { useMaterial, useWorld, type Vec3 } from '@runek/core'
import { useEffect, useMemo } from 'react'
import { bushBlobs, FOLIAGE_LOOK, foliageGeometry } from './foliage'

export interface BushProps {
  position?: Vec3
  rotation?: Vec3
  /** Overall radius, in units. */
  radius?: number
  /** Number of foliage blobs. */
  blobs?: number
  /** Defaults to the world palette's `foliage` slot. */
  color?: string
  seed?: number
}

/** A clustered shrub of overlapping foliage blobs: the mid-height density between
 *  Grass and Trees. Soft, so decorative (no collider). Every blob shares one mesh, one
 *  material and one look, with the shades riding in the geometry, so the world's batcher can
 *  merge it with its neighbours. */
export function Bush({
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  radius = 0.6,
  blobs = 7,
  color,
  seed = 1,
}: BushProps) {
  const { unit, palette } = useWorld()
  const foliage = color ?? palette.foliage

  const blobList = useMemo(
    () => bushBlobs({ radius, blobs, unit, seed }),
    [radius, blobs, unit, seed],
  )
  const geometry = useMemo(() => foliageGeometry(blobList, foliage), [blobList, foliage])
  useEffect(() => () => geometry.dispose(), [geometry])
  const material = useMaterial(FOLIAGE_LOOK)

  return (
    <group position={position} rotation={rotation}>
      {blobList.length > 0 && (
        <mesh geometry={geometry} material={material} castShadow receiveShadow />
      )}
    </group>
  )
}

Bush.groundSitting = true
