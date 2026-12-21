import { type SunState, useSun, type Vec3 } from '@runek/core'
import { Color } from 'three'

export interface LightRigProps {
  /** Accepted for the component contract; this component has no seeded variation yet. */
  seed?: number
  sunPosition?: Vec3
  sunColor?: string
  sunIntensity?: number
  ambient?: number
  /** Colour of the ambient light, to tint the fill that keeps shadowed faces from going flat black. */
  ambientColor?: string
  /** Intensity of the hemisphere light. By default it follows the time of day. */
  hemisphere?: number
  skyColor?: string
  groundColor?: string
  shadows?: boolean
  /** Half-extent of the shadow camera frustum, in units. */
  shadowRange?: number
  /**
   * The night's light source. After dark the directional light shines from `direction` (a
   * unit vector toward the moon) instead of from the sun below the horizon, at a strength
   * that follows `light` (0 to 1, say by the moon's phase and height). Moonlight keeps its
   * tint. By day it does nothing.
   */
  moon?: { direction: Vec3; light: number }
}

// Sun tint across the day: warm at the horizon, near-white at noon, cool moonlight at night.
const NOON = new Color('#fff4e0')
const HORIZON = new Color('#ff9a55')
const MOON = new Color('#9fb2e6')

function sunTint(day: boolean, elevation: number): string {
  if (!day) return `#${MOON.getHexString()}`
  return `#${HORIZON.clone().lerp(NOON, elevation).getHexString()}`
}

/** What the rig lights the scene with, for a sun and the props that override it. */
export function lightLevels(
  sun: SunState,
  { sunPosition, sunColor, sunIntensity, ambient, ambientColor, hemisphere, moon }: LightRigProps,
) {
  const e = sun.elevation
  const byMoon = moon && !sun.day
  return {
    position: sunPosition ?? (byMoon ? (moon.direction.map((c) => c * 100) as Vec3) : sun.position),
    color: sunColor ?? sunTint(sun.day, e),
    intensity: sunIntensity ?? (sun.day ? 0.3 + 1.4 * e : byMoon ? 0.06 + 0.4 * moon.light : 0.08),
    ambient: ambient ?? (sun.day ? 0.18 + 0.22 * e : 0.1),
    ambientColor,
    hemisphere: hemisphere ?? (sun.day ? 0.25 + 0.45 * e : 0.15),
  }
}

/**
 * A drop-in sun + sky/ground fill rig. Pair with `<World lights={false}>`. With no
 * explicit sun props it tracks the world's time-of-day: the sun's position, tint,
 * and intensity follow `<World time>` / `timezone` (golden hour, blue hour, dim
 * moonlight). Any prop you set wins over the time-derived value.
 */
export function LightRig({
  sunPosition,
  sunColor,
  sunIntensity,
  ambient,
  ambientColor,
  hemisphere,
  skyColor = '#bcd4ff',
  groundColor = '#4a4030',
  shadows = true,
  shadowRange = 30,
  moon,
}: LightRigProps) {
  const sun = useSun()
  const levels = lightLevels(sun, {
    sunPosition,
    sunColor,
    sunIntensity,
    ambient,
    ambientColor,
    hemisphere,
    moon,
  })

  return (
    <>
      <hemisphereLight color={skyColor} groundColor={groundColor} intensity={levels.hemisphere} />
      <ambientLight color={levels.ambientColor} intensity={levels.ambient} />
      <directionalLight
        position={levels.position}
        color={levels.color}
        intensity={levels.intensity}
        castShadow={shadows}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={1}
        shadow-camera-far={120}
        shadow-camera-left={-shadowRange}
        shadow-camera-right={shadowRange}
        shadow-camera-top={shadowRange}
        shadow-camera-bottom={-shadowRange}
      />
    </>
  )
}

// Mounted wherever the viewer is when a world streams.
LightRig.stream = false
