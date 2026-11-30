import { CuboidCollider, RigidBody } from '@react-three/rapier'
import {
  planeLadder,
  rng,
  useLadderBody,
  useMaterials,
  useWorld,
  type WorldComponentProps,
} from '@runek/core'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { type Group, type InstancedMesh, Matrix4 } from 'three'

export interface LadderProps extends WorldComponentProps {
  /** From the foot to the head, along the rails, in units: the head is where a climber steps off
   *  onto the landing behind it. */
  height?: number
  /** Between the rails, in units. */
  width?: number
  /** From one rung to the next, in units. */
  rung?: number
  /** How far the head leans back from upright, in radians, toward local −Z (a ladder propped
   *  against a wall). 0 stands it upright, as one fixed to a wall or a hull. */
  lean?: number
  /** How far the rails rise over the head, in units: handholds for stepping off and on. */
  rails?: number
  /** Steel tube, timber, or rope sides with wooden rungs. */
  kind?: 'metal' | 'wood' | 'rope'
  /** Rails and rungs; defaults to the world palette's `metal` or `wood`. */
  color?: string
  /** Solid, so it stands in the way. The ladder can be climbed either way. */
  collider?: boolean
}

const RAIL: Record<NonNullable<LadderProps['kind']>, number> = {
  metal: 0.025,
  wood: 0.035,
  rope: 0.018,
}
const RUNG_R = 0.017

/**
 * A ladder the `Player` climbs: push at it to take hold and climb, push away to go down, the jump
 * key to let go. At its head, with a landing behind it (a deck, a roof, a dock), the climber
 * steps over onto it, and from there walking out over the edge at the head steps back down onto
 * it. One that reaches into water is taken hold of from the water. The rungs are instanced; the
 * collider is one slab in the ladder's plane. The origin is the middle of the foot, the face
 * looks along local +Z, and the head leans back toward −Z by `lean`.
 */
export function Ladder({
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  seed = 1,
  height = 3,
  width = 0.5,
  rung = 0.3,
  lean = 0,
  rails = 0,
  kind = 'metal',
  color,
  collider = true,
}: LadderProps) {
  const { unit, palette } = useWorld()
  const H = height * unit
  const W = width * unit
  const R = Math.max(rung, 0.15) * unit
  const top = rails * unit
  const railR = RAIL[kind] * unit
  const rungR = RUNG_R * unit
  const metal = kind === 'metal'
  const m = useMaterials({
    rail:
      kind === 'rope'
        ? { slot: 'fabric', color: color ?? '#8a7350', roughness: 1 }
        : metal
          ? { slot: 'metal.bare', color: color ?? palette.metal, metalness: 0.7, roughness: 0.35 }
          : { slot: 'wood', color: color ?? palette.wood, roughness: 0.85 },
    rung: metal
      ? { slot: 'metal.bare', color: color ?? palette.metal, metalness: 0.7, roughness: 0.35 }
      : { slot: 'wood', color: color ?? palette.woodDark, roughness: 0.85 },
  })

  // Rungs from one rung up to under the head; on a rope ladder each one hangs a little askew.
  const rungs = useMemo(() => {
    const next = rng(seed)
    const out: Matrix4[] = []
    for (let y = R; y < H - 0.05 * unit; y += R) {
      const m4 = new Matrix4().makeRotationZ(Math.PI / 2)
      if (kind === 'rope') m4.premultiply(new Matrix4().makeRotationY((next() - 0.5) * 0.08))
      m4.setPosition(0, y, -rungR)
      out.push(m4)
    }
    return out
  }, [H, R, rungR, kind, seed, unit])

  const rungMesh = useRef<InstancedMesh>(null)
  useLayoutEffect(() => {
    const mesh = rungMesh.current
    if (!mesh) return
    rungs.forEach((m4, i) => {
      mesh.setMatrixAt(i, m4)
    })
    mesh.count = rungs.length
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [rungs])

  const frame = useRef<Group>(null)
  const body = useMemo(
    () => planeLadder(() => frame.current, { height: H, width: W, rung: R, lean }),
    [H, W, R, lean],
  )
  useLadderBody(body)

  const sides = H + top
  return (
    <RigidBody type="fixed" colliders={false} position={position} rotation={rotation}>
      <group ref={frame}>
        <group rotation={[-lean, 0, 0]}>
          {collider && (
            <CuboidCollider
              args={[W / 2 + railR, H / 2, Math.max(rungR, 0.02 * unit)]}
              position={[0, H / 2, -rungR]}
            />
          )}
          {[-1, 1].map((s) => (
            <mesh
              key={s}
              material={m.rail}
              castShadow
              position={[(s * (W + railR)) / 2, sides / 2, -rungR]}
            >
              {kind === 'wood' ? (
                <boxGeometry args={[railR * 1.2, sides, railR * 2]} />
              ) : (
                <cylinderGeometry args={[railR, railR, sides, 8]} />
              )}
            </mesh>
          ))}
          <instancedMesh
            ref={rungMesh}
            args={[undefined, undefined, Math.max(rungs.length, 1)]}
            material={m.rung}
            castShadow
          >
            {kind === 'rope' ? (
              <boxGeometry args={[rungR * 2, W, rungR * 3]} />
            ) : (
              <cylinderGeometry args={[rungR, rungR, W, 8]} />
            )}
          </instancedMesh>
        </group>
      </group>
    </RigidBody>
  )
}
