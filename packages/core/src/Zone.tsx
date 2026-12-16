import { useFrame, useThree } from '@react-three/fiber'
import { type ReactNode, useContext, useLayoutEffect, useMemo, useRef } from 'react'
import { Box3, Frustum, type Group, Matrix4, type PerspectiveCamera, Vector2, Vector3 } from 'three'
import type { Vec3 } from './types'
import { useWorld } from './useWorld'
import { useZoneId, ZoneContext } from './zone-context'
import type { ZoneSystem } from './zone-system'
import { OUTSIDE, wideView, ZONE_KEY, type ZonePortal, type ZoneView } from './zone-visibility'

/**
 * A ref that is false while this component's zone is out of sight (behind walls, through no
 * portal in view). Per-frame work that only matters while seen returns early on it:
 *
 * ```tsx
 * const awake = useZoneAwake()
 * useFrame(() => { if (!awake.current) return; ... })
 * ```
 *
 * Outside every zone, or in a world without zones, it stays true.
 */
export function useZoneAwake(): { readonly current: boolean } {
  const zone = useZoneId()
  const zones = useWorld().zones
  return useMemo(() => zones?.awakeRef(zone) ?? { current: true }, [zones, zone])
}

/**
 * Gives zones declared inside a composite instance ids of their own (`<prefix>/<id>`), with
 * `outside` meaning the zone around the instance. `WorldNodes` wraps each composite in one.
 */
export function ZoneScopeProvider({ prefix, children }: { prefix: string; children?: ReactNode }) {
  const outer = useContext(ZoneContext)
  const value = useMemo(
    () => ({ zone: outer.zone, prefix: `${outer.prefix}${prefix}/`, around: outer.zone }),
    [outer, prefix],
  )
  return <ZoneContext.Provider value={value}>{children}</ZoneContext.Provider>
}

export interface ZoneProps {
  /** The zone's name, unique in the world; portals name it in `to`. */
  id: string
  /** The zone's box `[[minX, minY, minZ], [maxX, maxY, maxZ]]` in its own frame. Left out, it is
   *  the box of what's inside, measured once things settle. The viewer is in the smallest zone
   *  whose box holds the camera. */
  box?: [Vec3, Vec3]
  /** Its openings onto other zones (doorways, windows): see `ZonePortal`. Declare each opening
   *  once, on either side; `to: "outside"` leads out of every zone. */
  portals?: ZonePortal[]
  position?: Vec3
  rotation?: Vec3
  children?: ReactNode
}

// How often an unboxed zone measures its contents, and after how many unchanged measurements it
// stops.
const MEASURE_EVERY = 0.5
const MEASURE_SETTLED = 3

/**
 * A space the world hides while it can't be seen: a room, a floor, a house's interior. The
 * viewer sees its own zone, and through each portal in view the zone beyond it (two portals deep).
 * A hidden zone isn't drawn, casts no shadow, lends its lamps no light, and its `useZoneAwake`
 * components skip their per-frame work; it stays mounted, with its colliders, so stepping back in
 * shows it in the same frame. What isn't in a zone is `outside`, which is never hidden.
 */
export function Zone({ id, box, portals, position, rotation, children }: ZoneProps) {
  const outer = useContext(ZoneContext)
  const zones = useWorld().zones
  const group = useRef<Group>(null)
  const scoped = `${outer.prefix}${id}`
  const resolved = useMemo(
    () =>
      (portals ?? []).map((p) => ({
        ...p,
        to: p.to === OUTSIDE ? outer.around : `${outer.prefix}${p.to}`,
      })),
    [portals, outer],
  )
  const boxKey = box ? JSON.stringify(box) : ''

  useLayoutEffect(() => {
    const g = group.current
    if (!zones || !g) return
    g.userData[ZONE_KEY] = scoped
    zones.register({
      id: scoped,
      group: g,
      declared: boxKey ? (JSON.parse(boxKey) as [Vec3, Vec3]) : null,
      portals: resolved,
      parent: outer.zone === OUTSIDE ? null : outer.zone,
    })
    return () => zones.unregister(scoped, g)
  }, [zones, scoped, boxKey, resolved, outer.zone])

  const measure = useRef({ since: MEASURE_EVERY, same: 0, last: new Box3(), box: new Box3() })
  useFrame((_, dt) => {
    const m = measure.current
    const g = group.current
    if (boxKey || !zones || !g || m.same >= MEASURE_SETTLED) return
    m.since += dt
    if (m.since < MEASURE_EVERY) return
    m.since = 0
    m.box.makeEmpty().expandByObject(g)
    if (m.box.isEmpty()) return
    m.same = m.box.equals(m.last) ? m.same + 1 : 0
    m.last.copy(m.box)
    zones.measure(scoped, m.box)
  })

  const value = useMemo(
    () => ({ zone: scoped, prefix: outer.prefix, around: outer.around }),
    [scoped, outer],
  )
  return (
    <group ref={group} position={position} rotation={rotation}>
      <ZoneContext.Provider value={value}>{children}</ZoneContext.Provider>
    </group>
  )
}

const eye = new Vector3()
const avatarAt = new Vector3()
const forward = new Vector3()
const ndc = new Vector2()
const left = new Vector3()
const right = new Vector3()
const viewProjection = new Matrix4()

/**
 * Runs the world's zone system each frame: mounted by `<World>` after its children, so it sees
 * the camera where the `Player` just put it, and before the light pool scores lamps.
 */
export function ZoneCulling({ zones }: { zones: ZoneSystem }) {
  const { player, lens } = useWorld()
  const camera = useThree((s) => s.camera)
  const view = useMemo<ZoneView>(() => new Frustum(), [])

  useFrame(() => {
    if (zones.size === 0) return
    camera.updateMatrixWorld()
    camera.getWorldPosition(eye)
    const optics = lens?.current
    if (optics) {
      // A curved lens shows wider than the camera's own frustum: bound it by its left and right
      // edges instead.
      camera.getWorldDirection(forward)
      optics.unproject(ndc.set(-1, 0), left).transformDirection(camera.matrixWorld)
      optics.unproject(ndc.set(1, 0), right).transformDirection(camera.matrixWorld)
      wideView(eye, forward, left, right, view)
    } else {
      const cam = camera as PerspectiveCamera
      viewProjection.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
      view.setFromProjectionMatrix(viewProjection)
    }
    const avatar = player?.current ? player.current.getWorldPosition(avatarAt) : null
    zones.update(eye, view, avatar)
  })

  return null
}
