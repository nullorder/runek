// Ladders as something the world can be asked about: where each one stands and which way it
// faces, so whatever climbs (the `Player`) can find one within reach and hold to it.
import { useEffect } from 'react'
import { Matrix4, type Object3D, Vector3 } from 'three'
import { useWorld } from './useWorld'

/** Where a ladder is right now, in world coordinates and world units. */
export interface LadderSpan {
  /** The middle of the lowest rung's front edge. */
  bottom: Vector3
  /** The middle of the ladder's head: where a climber's feet are as they step off onto the
   *  landing behind it (a deck, a roof, a dock). */
  top: Vector3
  /** Level and of unit length: out of the ladder's face, the side a climber hangs on. A climber
   *  faces the other way. */
  out: Vector3
  /** Between the rails. */
  width: number
  /** From one rung to the next. */
  rung: number
}

/** A ladder a figure can climb, published by a component (`Ladder`, a `Ship`'s side, a `Pool`)
 *  while it is mounted. */
export interface LadderBody {
  /** Writes where the ladder is now into `out` and returns it, or null while it can't say. */
  span(out: LadderSpan): LadderSpan | null
}

export const createLadderSpan = (): LadderSpan => ({
  bottom: new Vector3(),
  top: new Vector3(),
  out: new Vector3(0, 0, 1),
  width: 0.5,
  rung: 0.3,
})

export interface PlaneLadderOptions {
  /** From the foot to the head, along the rails, in world units. */
  height: number
  width?: number
  rung?: number
  /** How far the head leans back from upright, in radians, toward the object's local −Z. */
  lean?: number
}

/**
 * The `LadderBody` of a ladder standing at `object`'s origin: its rails rise along local +Y,
 * leaning back toward −Z by `lean`, and its face looks along local +Z. `object` is read when
 * asked, so pass a ref's getter.
 */
export function planeLadder(
  object: () => Object3D | null,
  { height, width = 0.5, rung = 0.3, lean = 0 }: PlaneLadderOptions,
): LadderBody {
  const at = new Matrix4()
  const head = new Vector3(0, height * Math.cos(lean), -height * Math.sin(lean))
  const scaled = new Vector3()
  return {
    span(out) {
      const o = object()
      if (!o) return null
      o.updateWorldMatrix(true, false)
      at.copy(o.matrixWorld)
      out.bottom.set(0, 0, 0).applyMatrix4(at)
      out.top.copy(head).applyMatrix4(at)
      out.out.set(0, 0, 1).transformDirection(at)
      out.out.y = 0
      if (out.out.lengthSq() < 1e-8) out.out.set(0, 0, 1)
      out.out.normalize()
      // A scaled parent scales the ladder: take the width and rungs with it.
      const scale = scaled.setFromMatrixScale(at).x
      out.width = width * scale
      out.rung = rung * scale
      return out
    },
  }
}

/** Where a point stands to a ladder: up it, out from its face, and across it. */
export interface LadderReach {
  /** Height over the ladder's foot, in world units. */
  up: number
  /** How far out from the line of the rungs at that height, along `out` (negative behind it). */
  away: number
  /** How far to one side of the ladder's middle (positive to its own left, seen from the front:
   *  +x for a ladder facing +z). */
  across: number
}

/**
 * How a world point (`x`, `y`, `z`) stands to the ladder `span`: its height up the ladder (from
 * the foot), and its distance out from the rungs and across from their middle at that height.
 */
export function ladderReach(
  span: LadderSpan,
  x: number,
  y: number,
  z: number,
  out: LadderReach = { up: 0, away: 0, across: 0 },
): LadderReach {
  const { bottom, top } = span
  const rise = top.y - bottom.y
  const up = y - bottom.y
  const k = rise > 1e-6 ? up / rise : 0
  // The rung line at this height (a leaning ladder's moves back as it rises).
  const lx = bottom.x + (top.x - bottom.x) * k
  const lz = bottom.z + (top.z - bottom.z) * k
  const dx = x - lx
  const dz = z - lz
  out.up = up
  out.away = dx * span.out.x + dz * span.out.z
  out.across = dx * span.out.z - dz * span.out.x
  return out
}

/** Publish a ladder to the world while the component is mounted, so figures can climb it. Keep
 *  `ladder` stable (memoize it); null publishes nothing. */
export function useLadderBody(ladder: LadderBody | null) {
  const { ladders } = useWorld()
  useEffect(() => {
    if (!ladders || !ladder) return
    ladders.add(ladder)
    return () => {
      ladders.delete(ladder)
    }
  }, [ladders, ladder])
}
