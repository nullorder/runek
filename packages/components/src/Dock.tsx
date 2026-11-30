import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { rng, useMaterials, useWorld, type WorldComponentProps } from '@runek/core'
import { useMemo } from 'react'
import { Ladder } from './Ladder'
import { dockSurface } from './surfaces/dock'

export interface DockProps extends WorldComponentProps {
  /** How far the jetty reaches out from the shore (local +Z), in units. */
  length?: number
  /** Walkway width (local X), in units. */
  width?: number
  /** How deep the pilings sink below the deck surface, in units. */
  depth?: number
  /** Deck color; defaults to the world palette's `wood`. */
  color?: string
  /** A steel ladder down the seaward end into the water, so a swimmer can climb back up. */
  ladder?: boolean
}

/** A plank jetty on pilings that reaches out over water. The deck is the gameplay surface
 *  (a few collider slabs, not one per plank, like `Bridge`); the pilings, side stringers, and
 *  the two seaward mooring posts are decorative, and a `Ladder` goes down the seaward end into
 *  the water. The local origin sits at the deck surface on the shore end, so `position` is where
 *  the jetty meets land and it runs out along local +Z. */
export function Dock({
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  seed = 1,
  length = 10,
  width = 3,
  depth = 4,
  color,
  ladder = true,
}: DockProps) {
  const { unit, palette } = useWorld()
  const m = useMaterials({
    deck: { slot: 'wood', color: color ?? palette.wood, roughness: 0.85 },
    stringer: { slot: 'wood', color: palette.woodDark, roughness: 0.85 },
    post: { slot: 'wood', color: palette.woodDark, roughness: 0.9 },
  })
  const L = length * unit
  const W = width * unit
  const D = depth * unit
  const deckT = 0.12 * unit
  const deckY = -deckT / 2
  const postX = W / 2 - 0.25 * unit
  const postR = 0.16 * unit

  const plankCount = Math.max(6, Math.round(length / 0.4))
  const planks = useMemo(() => {
    const next = rng(seed)
    const pd = L / plankCount
    return Array.from({ length: plankCount }, (_, i) => ({
      z: (i + 0.5) * pd,
      d: pd * (0.84 + next() * 0.1),
    }))
  }, [L, plankCount, seed])

  const SLABS = 5
  const slabLen = L / SLABS

  // rows of pilings ("bents") along the jetty, including both ends
  const bents = useMemo(() => {
    const n = Math.max(2, Math.round(length / 3))
    return Array.from({ length: n + 1 }, (_, i) => (i / n) * L)
  }, [length, L])

  // Down the seaward end far enough to reach water a meter or so under the deck.
  const reach = Math.min(depth, 2.6)
  return (
    <group position={position} rotation={rotation}>
      {ladder && (
        <Ladder position={[0, -reach * unit, L + 0.06 * unit]} height={reach} rails={0.9} />
      )}
      <RigidBody type="fixed" colliders={false}>
        {/* deck collider slabs */}
        {Array.from({ length: SLABS }, (_, i) => (i + 0.5) * slabLen).map((z) => (
          <CuboidCollider
            key={`col-${z.toFixed(3)}`}
            args={[W / 2, deckT / 2, slabLen / 2]}
            position={[0, deckY, z]}
          />
        ))}

        {/* cross planks */}
        {planks.map((p) => (
          <mesh
            key={`plank-${p.z.toFixed(3)}`}
            material={m.deck}
            castShadow
            receiveShadow
            position={[0, deckY, p.z]}
          >
            <boxGeometry args={[W, deckT, p.d]} />
          </mesh>
        ))}

        {/* side stringers under the deck */}
        {[-1, 1].map((s) => (
          <mesh
            key={`stringer-${s}`}
            material={m.stringer}
            position={[s * (W / 2 - 0.1 * unit), deckY - deckT, L / 2]}
          >
            <boxGeometry args={[0.12 * unit, 0.2 * unit, L]} />
          </mesh>
        ))}

        {/* pilings, sunk into the water */}
        {bents.map((z) =>
          [-1, 1].map((s) => (
            <mesh
              key={`pile-${z.toFixed(3)}-${s}`}
              material={m.post}
              castShadow
              position={[s * postX, -D / 2, z]}
            >
              <cylinderGeometry args={[postR, postR, D, 8]} />
            </mesh>
          )),
        )}

        {/* seaward mooring posts */}
        {[-1, 1].map((s) => (
          <mesh
            key={`bollard-${s}`}
            material={m.post}
            castShadow
            position={[s * postX, 0.25 * unit, L - 0.3 * unit]}
          >
            <cylinderGeometry args={[0.18 * unit, 0.2 * unit, 0.8 * unit, 8]} />
          </mesh>
        ))}
      </RigidBody>
    </group>
  )
}

Dock.surface = dockSurface
