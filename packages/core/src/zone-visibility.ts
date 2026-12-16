import { Box3, Frustum, type Matrix4, Plane, Vector3 } from 'three'
import type { Vec3 } from './types'
import { OUTSIDE } from './zone-check'

export { OUTSIDE }

/** Marks a `Zone`'s group, holding its id (the batcher and tooling read it). */
export const ZONE_KEY = 'runekZone'

/** How many portals deep visibility reaches from the viewer's zone. */
export const PORTAL_DEPTH = 2

/** How far the viewer must be inside another zone before it counts as there, in world units. */
export const ZONE_MARGIN = 0.05

/** The thickness a portal's box gets on each side of its plane, in world units, so a viewer
 *  standing in a doorway is inside it. */
const PORTAL_SLAB = 0.3

/**
 * An opening from a zone onto another: a doorway, a window, an atrium's open edge, an open roof.
 * A rectangle `size` centered at `at`, in the zone's frame. `facing` is the way you look through
 * it from this zone: a heading in radians for an upright opening (`size` is `[width, height]`; 0
 * looks along +z, the same heading a `Player`'s `yaw` uses), or `"up"` / `"down"` for a level one
 * (`size` is `[width along x, depth along z]`). Left out, an upright opening is seen from either
 * side. Declare an opening once: the zone it leads to sees back through it.
 */
export interface ZonePortal {
  to: string
  at: Vec3
  size: [number, number]
  facing?: number | 'up' | 'down'
}

/** A portal placed in the world: the box it fills, and the way through it (null: either way). */
export interface PlacedPortal {
  from: string
  to: string
  center: Vector3
  /** Unit direction of looking through it from `from` into `to`, or null. */
  through: Vector3 | null
  box: Box3
}

/** A zone as the visibility walk sees it, in world space. */
export interface ZoneShape {
  id: string
  /** Where the zone is, or null while it hasn't one yet (its contents haven't settled). */
  box: Box3 | null
  /** The nearest zone around this one in the scene tree, or null at the top. */
  parent: string | null
}

const corner = new Vector3()

/** Place a portal declared in a zone's frame into the world through the zone's matrix. */
export function placePortal(from: string, portal: ZonePortal, matrix?: Matrix4): PlacedPortal {
  const [w, h] = portal.size
  const center = new Vector3(...portal.at)
  const facing = portal.facing
  const level = facing === 'up' || facing === 'down'
  const through =
    facing === undefined
      ? null
      : level
        ? new Vector3(0, facing === 'up' ? 1 : -1, 0)
        : new Vector3(Math.sin(facing), 0, Math.cos(facing))
  // Across the opening: perpendicular to the way through, or a square when either way.
  const across = through && !level ? new Vector3(through.z, 0, -through.x) : null
  const box = new Box3()
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        if (level) {
          corner.set(center.x + (sx * w) / 2, center.y + sy * PORTAL_SLAB, center.z + (sz * h) / 2)
          if (matrix) corner.applyMatrix4(matrix)
          box.expandByPoint(corner)
          continue
        }
        if (across && through) {
          corner
            .copy(center)
            .addScaledVector(across, (sx * w) / 2)
            .addScaledVector(through, sz * PORTAL_SLAB)
        } else {
          corner.set(center.x + (sx * w) / 2, center.y, center.z + (sz * w) / 2)
        }
        corner.y = center.y + (sy * h) / 2
        if (matrix) corner.applyMatrix4(matrix)
        box.expandByPoint(corner)
      }
    }
  }
  if (matrix) {
    center.applyMatrix4(matrix)
    if (through) through.transformDirection(matrix)
  }
  return { from, to: portal.to, center, through, box }
}

/** The same opening seen from the zone it leads to. */
export function reversePortal(p: PlacedPortal): PlacedPortal {
  return {
    from: p.to,
    to: p.from,
    center: p.center,
    through: p.through ? p.through.clone().negate() : null,
    box: p.box,
  }
}

const volume = (b: Box3) => {
  const s = b.getSize(corner)
  return s.x * s.y * s.z
}

const expanded = new Box3()

/** Whether `inner` sits inside `outer` in the zone tree. */
function nestedIn(zones: ReadonlyMap<string, ZoneShape>, inner: string, outer: string): boolean {
  let at = zones.get(inner)?.parent ?? null
  for (let guard = 0; at && guard < 64; guard++) {
    if (at === outer) return true
    at = zones.get(at)?.parent ?? null
  }
  return false
}

/**
 * The zone the viewer at `point` is in: the smallest box that contains it, or `OUTSIDE`. The
 * viewer stays in `current` while it is still within `ZONE_MARGIN` of it, unless a zone inside
 * `current` holds the point, so standing on a shared wall's plane doesn't flip between two.
 */
export function zoneAt(
  zones: ReadonlyMap<string, ZoneShape>,
  point: Vector3,
  current?: string,
): string {
  let best: ZoneShape | null = null
  let bestVolume = Number.POSITIVE_INFINITY
  for (const zone of zones.values()) {
    if (!zone.box?.containsPoint(point)) continue
    const v = volume(zone.box)
    if (v < bestVolume) {
      best = zone
      bestVolume = v
    }
  }
  const held = current !== undefined && current !== OUTSIDE ? zones.get(current) : undefined
  if (held?.box && expanded.copy(held.box).expandByScalar(ZONE_MARGIN).containsPoint(point)) {
    if (!best || best.id === held.id || !nestedIn(zones, best.id, held.id)) return held.id
  }
  if (best) return best.id
  // Just out of every box: on the margin of one it was in, it stays.
  return OUTSIDE
}

/**
 * The view the walk tests portals against: a frustum, or a lens's horizontal extent (left and
 * right edges plus the plane through the eye) for a curved view wider than a flat one can hold.
 */
export type ZoneView = Frustum

const OPEN = new Plane(new Vector3(0, 1, 0), 1e9)
const UP = new Vector3(0, 1, 0)
const nLeft = new Vector3()
const nRight = new Vector3()
const nBack = new Vector3()

/**
 * A view volume bounded only left, right and behind: for a curved lens, whose left and right
 * edges are planes through the eye's vertical axis but whose top and bottom aren't planes at all.
 * `left` and `right` are the edge directions in world space; `forward` the view's.
 */
export function wideView(
  eye: Vector3,
  forward: Vector3,
  left: Vector3,
  right: Vector3,
  target = new Frustum(),
): Frustum {
  const [pLeft, pRight, pBack, ...open] = target.planes
  // Normals point into the view.
  nLeft.crossVectors(UP, left).normalize()
  if (nLeft.dot(forward) < 0) nLeft.negate()
  nRight.crossVectors(right, UP).normalize()
  if (nRight.dot(forward) < 0) nRight.negate()
  pLeft.setFromNormalAndCoplanarPoint(nLeft, eye)
  pRight.setFromNormalAndCoplanarPoint(nRight, eye)
  pBack.setFromNormalAndCoplanarPoint(nBack.copy(forward).normalize(), eye)
  for (const p of open) p.copy(OPEN)
  return target
}

const toPortal = new Vector3()

/** Whether a portal can be looked through from `eye` in `view`. */
export function portalInView(p: PlacedPortal, eye: Vector3, view: ZoneView): boolean {
  if (p.box.containsPoint(eye)) return true
  if (p.through) {
    // From the far side of the opening, looking back, it doesn't lead on.
    toPortal.subVectors(p.center, eye)
    if (toPortal.dot(p.through) < -PORTAL_SLAB) return false
  }
  return view.intersectsBox(p.box)
}

/**
 * Every zone seen from `start`: itself, the zones its portals lead to while a portal is in view
 * (up to `depth` portals deep), and every zone around a seen one (a parent can't be hidden
 * without hiding what is inside it). `OUTSIDE` is in the set when it is reached.
 */
export function visibleZones(
  zones: ReadonlyMap<string, ZoneShape>,
  portals: ReadonlyMap<string, readonly PlacedPortal[]>,
  start: string,
  eye: Vector3,
  view: ZoneView,
  depth = PORTAL_DEPTH,
): Set<string> {
  const seen = new Set([start])
  let frontier = [start]
  for (let d = 0; d < depth && frontier.length > 0; d++) {
    const next: string[] = []
    for (const id of frontier) {
      for (const p of portals.get(id) ?? []) {
        if (seen.has(p.to) || !portalInView(p, eye, view)) continue
        seen.add(p.to)
        next.push(p.to)
      }
    }
    frontier = next
  }
  for (const id of [...seen]) {
    let at = zones.get(id)?.parent ?? null
    for (let guard = 0; at && guard < 64; guard++) {
      seen.add(at)
      at = zones.get(at)?.parent ?? null
    }
  }
  return seen
}

/** Portals by the zone they are looked through from, each opening listed from both sides. */
export function portalsByZone(placed: readonly PlacedPortal[]): Map<string, PlacedPortal[]> {
  const out = new Map<string, PlacedPortal[]>()
  const add = (p: PlacedPortal) => {
    const list = out.get(p.from)
    if (list) list.push(p)
    else out.set(p.from, [p])
  }
  for (const p of placed) {
    add(p)
    add(reversePortal(p))
  }
  return out
}
