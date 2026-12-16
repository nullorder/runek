import { Box3, type Object3D, type Vector3 } from 'three'
import {
  OUTSIDE,
  type PlacedPortal,
  placePortal,
  portalsByZone,
  visibleZones,
  type ZonePortal,
  type ZoneShape,
  type ZoneView,
  zoneAt,
} from './zone-visibility'

/** A mounted `Zone` as the system keeps it. */
export interface ZoneRecord {
  id: string
  /** The zone's group: hidden with the zone. */
  group: Object3D
  /** Declared box `[min, max]` in the zone's frame, or null to take it from the contents. */
  declared: [[number, number, number], [number, number, number]] | null
  portals: readonly ZonePortal[]
  parent: string | null
}

type Listener = (id: string, visible: boolean) => void

/**
 * Which zones the viewer can see, kept per frame: a `Zone` registers here, `<World>` calls
 * `update` with the camera, and the system hides the groups of zones out of sight, flips their
 * `useZoneAwake` refs, and tells listeners (the static batcher hides their batches).
 */
export class ZoneSystem {
  private readonly records = new Map<string, ZoneRecord>()
  private readonly shapes = new Map<string, ZoneShape & { box: Box3 | null }>()
  private readonly measured = new Map<string, Box3>()
  private portals = new Map<string, PlacedPortal[]>()
  private readonly awake = new Map<string, { current: boolean }>()
  private readonly listeners = new Set<Listener>()
  private seen = new Set<string>([OUTSIDE])
  private warned = new Set<string>()
  /** False shows every zone (an editor's orbit camera, debugging). */
  enabled = true
  /** The zone the viewer is in. */
  viewer: string = OUTSIDE

  /** How many zones are mounted. */
  get size() {
    return this.records.size
  }

  register(record: ZoneRecord) {
    if (this.records.has(record.id) && this.records.get(record.id)?.group !== record.group) {
      if (!this.warned.has(record.id)) {
        this.warned.add(record.id)
        console.warn(`Zone "${record.id}" is declared twice; the second one is ignored.`)
      }
      return
    }
    this.records.set(record.id, record)
    // Shown until an update says otherwise.
    this.seen.add(record.id)
    this.shapes.set(record.id, { id: record.id, box: null, parent: record.parent })
  }

  unregister(id: string, group: Object3D) {
    if (this.records.get(id)?.group !== group) return
    this.records.delete(id)
    this.shapes.delete(id)
    this.measured.delete(id)
    group.visible = true
    if (!this.seen.has(id)) this.set(id, true)
    this.seen.delete(id)
  }

  /** Take a zone's box from its contents, in world space (for a zone without a declared box). */
  measure(id: string, box: Box3) {
    this.measured.set(id, box.clone())
  }

  /** Whether a zone was seen in the last update. `OUTSIDE` counts as seen only when reached. */
  sees(id: string | null | undefined): boolean {
    return this.seen.has(id ?? OUTSIDE)
  }

  /** Whether a zone is the viewer's own, or one around it. */
  holdsViewer(id: string | null | undefined): boolean {
    const zone = id ?? OUTSIDE
    if (zone === this.viewer) return true
    let at = this.shapes.get(this.viewer)?.parent ?? null
    for (let guard = 0; at && guard < 64; guard++) {
      if (at === zone) return true
      at = this.shapes.get(at)?.parent ?? null
    }
    return false
  }

  /** Whether zones are being culled at all right now. */
  get active() {
    return this.enabled && this.records.size > 0
  }

  /** A ref that is true while the zone is seen; `OUTSIDE` and unknown zones stay true. */
  awakeRef(id: string | null | undefined): { current: boolean } {
    if (!id || id === OUTSIDE) return ALWAYS
    let ref = this.awake.get(id)
    if (!ref) {
      ref = { current: !this.records.has(id) || this.seen.has(id) || !this.active }
      this.awake.set(id, ref)
    }
    return ref
  }

  /** Hear a zone shown or hidden. Returns the unsubscribe. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Every mounted zone out of sight right now. */
  hidden(): string[] {
    return [...this.records.keys()].filter((id) => !this.seen.has(id))
  }

  /** Every zone id seen in the last update. */
  get visible(): ReadonlySet<string> {
    return this.seen
  }

  /**
   * Work out the viewer's zone from `eye` (or `avatar`, when the eye is in no zone: a camera boom
   * through a wall), walk the portals in `view`, and show and hide zones to match.
   */
  update(eye: Vector3, view: ZoneView, avatar?: Vector3 | null) {
    const placed: PlacedPortal[] = []
    for (const [id, record] of this.records) {
      const shape = this.shapes.get(id)
      if (!shape) continue
      record.group.updateWorldMatrix(true, false)
      const matrix = record.group.matrixWorld
      if (record.declared) {
        const box = shape.box ?? new Box3()
        box.min.set(...record.declared[0])
        box.max.set(...record.declared[1])
        shape.box = box.applyMatrix4(matrix)
      } else {
        shape.box = this.measured.get(id) ?? null
      }
      for (const portal of record.portals) placed.push(placePortal(id, portal, matrix))
    }
    this.portals = portalsByZone(placed)

    let next: Set<string>
    if (!this.active) {
      this.viewer = OUTSIDE
      next = new Set([OUTSIDE, ...this.records.keys()])
    } else {
      let viewer = zoneAt(this.shapes, eye, this.viewer)
      if (viewer === OUTSIDE && avatar) viewer = zoneAt(this.shapes, avatar, this.viewer)
      this.viewer = viewer
      next = visibleZones(this.shapes, this.portals, viewer, eye, view)
    }

    for (const id of this.records.keys()) {
      const was = this.seen.has(id)
      const is = next.has(id)
      if (was !== is) this.set(id, is)
    }
    this.seen = next
  }

  private set(id: string, visible: boolean) {
    const record = this.records.get(id)
    if (record) record.group.visible = visible
    const ref = this.awake.get(id)
    if (ref) ref.current = visible
    for (const listener of this.listeners) listener(id, visible)
  }
}

const ALWAYS = Object.freeze({ current: true }) as { current: boolean }
