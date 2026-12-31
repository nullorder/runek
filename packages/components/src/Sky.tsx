import { Sky as DreiSky, Stars } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { lazyModule, useNodeRenderer, useSun, type Vec3 } from '@runek/core'
import { type ComponentRef, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  type BufferGeometry,
  ConstantAlphaFactor,
  CustomBlending,
  OneMinusConstantAlphaFactor,
  type Points,
  type ShaderMaterial,
} from 'three'

// The WebGPU (TSL) twins of drei's Sky and Stars, loaded only under a node renderer.
const skyNodes = lazyModule(() => import('./nodes/sky'))
type SkyNodes = Awaited<ReturnType<typeof skyNodes>>

export interface SkyProps {
  /** Accepted for the component contract; this component has no seeded variation yet. */
  seed?: number
  /** Direction of the sun; also where the bright spot appears. Set this to pin the
   *  sky to a fixed sun and bypass the world's day/night cycle. */
  sunPosition?: Vec3
  turbidity?: number
  rayleigh?: number
  /** Background when the sun is below the horizon. */
  nightColor?: string
  /**
   * Seconds the day dome and the stars take to crossfade when the time of day crosses the
   * horizon. The fade only moves values the sky's materials already read, so no material is
   * rebuilt and no shader recompiled. `0` swaps them in one frame.
   */
  crossfade?: number
}

/**
 * Procedural atmospheric sky (no textures). With no explicit `sunPosition` it
 * follows the world's time-of-day (`<World time>` / `timezone`): the sun arcs
 * overhead by day, and at night the dome swaps to a dark sky with a procedural
 * starfield, crossfading between the two as the sun crosses the horizon. Pass
 * `sunPosition` to pin a fixed sun and opt out of the cycle.
 */
export function Sky({
  sunPosition,
  turbidity = 8,
  rayleigh = 1.4,
  nightColor = '#04060e',
  crossfade = 1.5,
}: SkyProps) {
  const sun = useSun()
  const nodes = useNodeRenderer() ? skyNodes() : null
  const pinned = sunPosition !== undefined
  const [dome, dark] = useCrossfade(!pinned && !sun.day, crossfade)
  const position = sunPosition ?? sun.position

  if (pinned) {
    if (nodes) {
      return <NodeSky nodes={nodes} sun={position} turbidity={turbidity} rayleigh={rayleigh} />
    }
    return <DreiSky sunPosition={position} turbidity={turbidity} rayleigh={rayleigh} />
  }

  // The stars and the dome are both mounted and the dome fades over them, so the time of day
  // only moves `dome`: no material is made or rebuilt. The night colour shows through the
  // fading dome, so it is the background for as long as any of the night is on screen.
  return (
    <>
      {dark && <color attach="background" args={[nightColor]} />}
      {nodes ? (
        <>
          <NodeStars nodes={nodes} dome={dome} />
          <NodeSky
            nodes={nodes}
            sun={position}
            turbidity={turbidity}
            rayleigh={rayleigh}
            dome={dome}
          />
        </>
      ) : (
        <>
          <StarDome dome={dome} />
          <WebGLSky sun={position} turbidity={turbidity} rayleigh={rayleigh} dome={dome} />
        </>
      )}
    </>
  )
}

/** Moves `progress` toward `toward` (0 or 1) by `dt` seconds of a `seconds`-long fade. */
export function crossfadeStep(
  progress: number,
  toward: number,
  dt: number,
  seconds: number,
): number {
  if (seconds <= 0) return toward
  const step = dt / seconds
  return toward > progress ? Math.min(toward, progress + step) : Math.max(toward, progress - step)
}

/** The eased share of the night shown, for a crossfade's linear `progress`. */
export function nightShare(progress: number): number {
  return progress * progress * (3 - 2 * progress)
}

/**
 * Eases toward night or day over `seconds`, from wherever it is (it starts settled on the
 * current side, so a world loads without a fade). Returns the share of the day dome still
 * drawn, as a record the materials read, and whether any night is showing.
 */
function useCrossfade(night: boolean, seconds: number): [{ value: number }, boolean] {
  const progress = useRef(night ? 1 : 0)
  const [dome] = useState(() => ({ value: night ? 0 : 1 }))
  const [dark, setDark] = useState(night)
  useFrame(({ invalidate }, dt) => {
    const toward = night ? 1 : 0
    if (progress.current !== toward) {
      progress.current = crossfadeStep(progress.current, toward, dt, seconds)
      dome.value = 1 - nightShare(progress.current)
      invalidate()
    }
    const showing = progress.current > 0
    if (showing !== dark) setDark(showing)
  })
  return [dome, night || dark]
}

/**
 * A material the dome can fade through. drei's `Sky` draws with one material shared by every
 * sky, so this copy (the same program) takes the fade without touching the others: it blends
 * with the scene behind it by a constant, which `setDomeShare` moves.
 */
export function ownDomeMaterial(shared: ShaderMaterial): ShaderMaterial {
  const own = shared.clone()
  own.transparent = true
  own.blending = CustomBlending
  own.blendSrc = ConstantAlphaFactor
  own.blendDst = OneMinusConstantAlphaFactor
  own.blendAlpha = 1
  return own
}

/**
 * How much of the dome draws over what is behind it, 0 to 1: a blend constant, not a recompile.
 * Whole, the dome draws with the opaque objects, so a refractive material still sees the sky
 * behind it (three's transmission pass draws only those); it is transparent only to fade. Its
 * blending is custom either way, so switching passes changes no program.
 */
export function setDomeShare(material: ShaderMaterial, share: number): void {
  material.blendAlpha = share
  material.transparent = share < 1
}

/**
 * Lets the stars draw only while the dome is not whole, by their draw range: a whole dome covers
 * them. They stay visible either way, because three skips hidden objects, and a field hidden all
 * day would have its program linked at the first dusk.
 */
export function syncStars(geometry: BufferGeometry, share: number): void {
  const count = share < 1 ? Number.POSITIVE_INFINITY : 0
  if (geometry.drawRange.count !== count) geometry.setDrawRange(0, count)
}

// The stars draw first and the dome over them, before anything else transparent: fading the dome
// brings the stars up, and the sea, clouds and glows still draw over both. A whole dome draws with
// the opaque objects, so the stars are hidden while it is: they would draw over it otherwise.
const STARS_ORDER = -1001
const SKY_ORDER = -1000

function WebGLSky({
  sun,
  turbidity,
  rayleigh,
  dome,
}: {
  sun: Vec3
  turbidity: number
  rayleigh: number
  dome: { value: number }
}) {
  const ref = useRef<ComponentRef<typeof DreiSky>>(null)
  const material = useRef<ShaderMaterial | null>(null)
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    const shared = mesh.material as ShaderMaterial
    const own = ownDomeMaterial(shared)
    mesh.material = own
    mesh.renderOrder = SKY_ORDER
    setDomeShare(own, dome.value)
    material.current = own
    return () => {
      mesh.material = shared
      material.current = null
      own.dispose()
    }
  }, [dome])
  useFrame(() => {
    const own = material.current
    if (own && (own.blendAlpha !== dome.value || own.transparent !== dome.value < 1)) {
      setDomeShare(own, dome.value)
    }
  })
  return <DreiSky ref={ref} sunPosition={sun} turbidity={turbidity} rayleigh={rayleigh} />
}

function StarDome({ dome }: { dome: { value: number } }) {
  const ref = useRef<Points>(null)
  // drei's Stars takes no render order of its own.
  useLayoutEffect(() => {
    if (ref.current) ref.current.renderOrder = STARS_ORDER
  }, [])
  useFrame(() => {
    if (ref.current) syncStars(ref.current.geometry, dome.value)
  })
  return (
    <Stars
      ref={ref}
      radius={80}
      depth={50}
      count={2500}
      factor={4}
      saturation={0}
      fade
      speed={0.4}
    />
  )
}

function NodeSky({
  nodes,
  sun,
  turbidity,
  rayleigh,
  dome,
}: {
  nodes: SkyNodes
  sun: Vec3
  turbidity: number
  rayleigh: number
  dome?: { value: number }
}) {
  const sky = useMemo(() => nodes.skyMesh(1000, dome), [nodes, dome])
  useEffect(() => () => (sky.material as { dispose(): void }).dispose(), [sky])
  useFrame(() => {
    if (dome) nodes.syncDome(sky, dome.value)
  })
  sky.turbidity.value = turbidity
  sky.rayleigh.value = rayleigh
  sky.sunPosition.value.set(...sun)
  return <primitive object={sky} />
}

function NodeStars({ nodes, dome }: { nodes: SkyNodes; dome: { value: number } }) {
  const stars = useMemo(
    () => nodes.starField({ radius: 80, depth: 50, count: 2500, factor: 4, fade: true }),
    [nodes],
  )
  useEffect(() => () => stars.dispose(), [stars])
  useFrame(({ clock }) => {
    stars.time.value = clock.elapsedTime * 0.4
    syncStars(stars.mesh.geometry, dome.value)
  })
  return <primitive object={stars.mesh} />
}

// Mounted wherever the viewer is when a world streams.
Sky.stream = false
