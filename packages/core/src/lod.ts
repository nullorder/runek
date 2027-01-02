import { useFrame, useThree } from '@react-three/fiber'
import { type RefObject, useEffect, useState } from 'react'
import { type Object3D, Vector3 } from 'three'
import { type LodSpec, type LodTier, lodTier } from './build'
import { DEFAULT_LOD, type LodOptions } from './lod-setting'
import { useWorld } from './useWorld'
import { useZoneId } from './zone-context'
import type { ZoneSystem } from './zone-system'

export type { LodSpec, LodTier } from './build'

/** Something drawn by tier: where it is, what it offers, what it is drawn at now. */
export interface LodSubject {
  readonly ref: RefObject<Object3D | null>
  readonly spec: LodSpec
  readonly zone: string
  tier: LodTier
  /** Ground-plane distance to the viewer at the last check, in world units. */
  distance: number
  readonly set: (tier: LodTier) => void
}

/** Seconds between distance checks. */
export const LOD_EVERY = 0.25

const at = new Vector3()

/**
 * Detail tiers by distance for components mounted through React: each `useLod` registers a
 * subject, and a few times a second the tracker measures every one against the viewer, applies
 * its declared tiers (scaled by the world's `lod`), holds the world's full-detail `budget`, and
 * tells the component only when its tier changes. Subjects in a zone out of sight keep theirs.
 */
export class LodTracker {
  readonly subjects = new Set<LodSubject>()
  /** The world's setting, in units. */
  options: LodOptions = DEFAULT_LOD
  /** Meters per unit. */
  unit = 1
  private since = LOD_EVERY

  add(subject: LodSubject) {
    this.subjects.add(subject)
  }

  delete(subject: LodSubject) {
    this.subjects.delete(subject)
  }

  /** The tier a new subject starts at, measured now when it can be. */
  measure(subject: LodSubject, viewer: Vector3 | null) {
    const object = subject.ref.current
    if (!object || !viewer) return subject.tier
    object.getWorldPosition(at)
    subject.distance = Math.hypot(at.x - viewer.x, at.z - viewer.z)
    return lodTier(subject.spec, subject.distance, subject.tier, this.options.scale * this.unit)
  }

  /** Advance by `dt` seconds; every `LOD_EVERY`, re-tier every subject against `viewer`. */
  update(viewer: Vector3, dt: number, zones?: ZoneSystem | null) {
    this.since += dt
    if (this.since < LOD_EVERY) return
    this.since = 0
    const scale = this.options.scale * this.unit
    const full: LodSubject[] = []
    const next = new Map<LodSubject, LodTier>()
    for (const s of this.subjects) {
      if (zones?.active && !zones.sees(s.zone)) continue
      const object = s.ref.current
      if (!object) continue
      object.getWorldPosition(at)
      s.distance = Math.hypot(at.x - viewer.x, at.z - viewer.z)
      const tier = lodTier(s.spec, s.distance, s.tier, scale)
      next.set(s, tier)
      if (tier === 'full' && s.spec.simple !== undefined) full.push(s)
    }
    const budget = Math.floor(this.options.budget)
    if (full.length > budget) {
      full.sort((a, b) => a.distance - b.distance)
      for (let k = budget; k < full.length; k++) next.set(full[k], 'simple')
    }
    for (const [s, tier] of next) {
      if (tier === s.tier) continue
      s.tier = tier
      s.set(tier)
    }
  }
}

const viewerAt = new Vector3()

/**
 * The detail tier to draw a component at, by its distance from the viewer (the avatar, or the
 * camera without one): pass a ref on the component's root and its declared tiers, the same
 * `Component.lod = { simple, none }` (in units) a streamed `build` uses. `'none'` means draw
 * nothing; colliders, interactions and lights stay whatever the tier. `initial` is the tier before
 * the first measurement (`'simple'` for something costly to build at full detail).
 */
export function useLod(
  ref: RefObject<Object3D | null>,
  spec: LodSpec | undefined,
  initial: LodTier = 'full',
): LodTier {
  const { lod, player } = useWorld()
  const zone = useZoneId()
  const camera = useThree((s) => s.camera)
  const [tier, setTier] = useState<LodTier>(initial)
  const simple = spec?.simple
  const none = spec?.none

  useEffect(() => {
    if (!lod || (simple === undefined && none === undefined)) {
      setTier('full')
      return
    }
    const subject: LodSubject = {
      ref,
      spec: { simple, none },
      zone,
      tier: initial,
      distance: 0,
      set: setTier,
    }
    const viewer = player?.current
      ? player.current.getWorldPosition(viewerAt)
      : camera.getWorldPosition(viewerAt)
    const first = lod.measure(subject, viewer)
    if (first !== subject.tier) {
      subject.tier = first
      setTier(first)
    }
    lod.add(subject)
    return () => lod.delete(subject)
  }, [lod, ref, simple, none, zone, initial, player, camera])

  return tier
}

/** Runs the world's LOD tracker each frame (mounted by `<World>`). */
export function LodTracking({ tracker }: { tracker: LodTracker }) {
  const { player, zones } = useWorld()
  useFrame(({ camera }, dt) => {
    if (tracker.subjects.size === 0) return
    const viewer = player?.current
      ? player.current.getWorldPosition(viewerAt)
      : camera.getWorldPosition(viewerAt)
    tracker.update(viewer, dt, zones)
  })
  return null
}
