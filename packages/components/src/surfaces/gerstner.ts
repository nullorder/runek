// The ocean's swell in plain TS: the same Gerstner sum the vertex displacement, the per-pixel
// normal and the water body draw, so a swimmer rides the surface that is on screen. GLSL for it
// is below (`GERSTNER_GLSL`); the waves themselves come from the `waves` prop through
// `resolveWaves`, so one program carries every sea.

import { distanceOfStep, stepAt } from '../nearMesh'

/** One travelling wave of the swell. Speeds are the water's own (deep-water dispersion), so a
 *  wave's `length` is all that sets how fast it runs. */
export interface OceanWave {
  /** Crest-to-crest length, in units. */
  length: number
  /** Direction of travel in the world's XZ plane, in degrees: 0 runs toward +X, 90 toward -Z,
   *  the way a `rotation` about +Y turns. */
  direction: number
  /** Half the crest-to-trough height, in units at `waveHeight` 1. */
  amplitude: number
  /** Gerstner steepness, 0..1 (default 0.4): how far a crest leans over the trough beside it. */
  steepness?: number
  /** Phase offset in radians (default 0), so the crests don't all line up into one wall. */
  phase?: number
}

/** The most waves a sea carries; any beyond this are dropped. */
export const MAX_WAVES = 8
/** The steepness a wave keeps when it doesn't name one. */
export const DEFAULT_STEEPNESS = 0.4
/**
 * The steepest the sum may be, as Σ steepness · amplitude · k. At 1 a crest comes to a point (and
 * past it the surface folds over itself, so the inverse stops converging); every steepness is
 * scaled down together to stay under this.
 */
export const MAX_SLOPE = 0.9
/** Gravity, m/s², for the waves' own speeds. */
export const GRAVITY = 9.81
/**
 * Samples a wavelength at which the near mesh starts to fade a wave out of its vertices, and at
 * which it has gone: six is the usual floor for drawing a wave, and below 2.5 the grid aliases it.
 * Past the fade the geometry stands flat and the per-pixel normal carries the swell.
 */
export const LOD_NEAR_SAMPLES = 6
export const LOD_FAR_SAMPLES = 2.5

/** The near mesh a sea is drawn on, in metres: half its wider side, its quads per side, and
 *  whether its vertices are warped toward the camera (`follow`) or evenly spaced (pinned). */
export interface SeaGrid {
  half: number
  segments: number
  warped: boolean
}

/** A fade window past every vertex: the wave is never faded. */
const CARRIED = { near: 1e9, far: 2e9 }
/** A fade window before every vertex: the wave is faded everywhere. */
const DROPPED = { near: -2, far: -1 }

/**
 * Where, in metres from the camera, the near mesh fades a wave of `length` metres out, read off
 * the spacing the grid really has (`nearMesh.ts`) rather than off the wave alone.
 */
export function fadeWindow(length: number, { half, segments, warped }: SeaGrid) {
  const fine = length / LOD_NEAR_SAMPLES
  const coarse = length / LOD_FAR_SAMPLES
  if (!warped) {
    // Evenly spaced: the spacing is the same at every distance, so a wave is carried everywhere or
    // nowhere. The middle of the window decides, where a warped grid has it at half strength.
    return (2 * half) / segments <= (fine + coarse) / 2 ? CARRIED : DROPPED
  }
  // Six samples a wavelength even at the rim: the wave stays in the geometry all the way out.
  if (stepAt(1, half, segments) <= fine) return CARRIED
  const near = distanceOfStep(fine, half, segments)
  // `distanceOfStep` stops at the centre and at the rim; keep the window open for the smoothstep.
  return { near, far: Math.max(distanceOfStep(coarse, half, segments), near + 1e-3) }
}

/**
 * Today's sea, as the travelling waves it always was: the shader's old sum of sine products,
 * `sin a cos b = ½[sin(a + b) + sin(a − b)]` and `sin a sin b = ½[cos(a − b) − cos(a + b)]`,
 * split into its five plane waves. The 0.045x + t term against 0.035y + 0.8t gives the pair at
 * ±37.87° whose `|k| = √(0.045² + 0.035²)` is a 110.2 m length; 0.018x − 0.7t against
 * 0.06y + t gives the ±73.30° pair at 100.3 m; the 0.09 diagonal chop is 49.4 m. The amplitudes
 * are the products' own halves (0.25, and 0.125 for the chop) and the phases the cos-to-sin
 * shift of 3π/2 (π where the product subtracts), so at t = 0 this is the old surface to the
 * digits the lengths are rounded to. Only the speeds differ now: they follow from the lengths,
 * not from the old hand-tuned rates.
 */
export const DEFAULT_WAVES: OceanWave[] = [
  { length: 110.21436, direction: -37.87498, amplitude: 0.25, phase: (3 * Math.PI) / 2 },
  { length: 110.21436, direction: 37.87498, amplitude: 0.25, phase: (3 * Math.PI) / 2 },
  { length: 100.30333, direction: 73.30076, amplitude: 0.25, phase: 0 },
  { length: 100.30333, direction: -73.30076, amplitude: 0.25, phase: Math.PI },
  { length: 49.36537, direction: -45, amplitude: 0.125, phase: (3 * Math.PI) / 2 },
]

/** A wave of `DEFAULT_WAVES` resolved to metres and radians: what the shaders are handed. */
export interface SeaWave {
  /** Unit direction of travel, world XZ. */
  dx: number
  dz: number
  /** Angular wavenumber, 1/m (2π over the length in metres). */
  k: number
  /** Angular frequency, rad/s: deep-water dispersion, √(g k). */
  omega: number
  /** Amplitude in metres, `waveHeight` included: half the crest-to-trough height. */
  amplitude: number
  /** Gerstner steepness, 0..1, after the sum's slope clamp. */
  steepness: number
  /** Phase offset, radians. */
  phase: number
  /** The distances, in metres from the camera, between which the near mesh fades it out
   *  (`fadeWindow`). */
  near: number
  far: number
}

/** A vec4 uniform slot: three's `Vector4`, kept structural so this file stays free of three. */
interface Slot {
  set(x: number, y: number, z: number, w: number): unknown
}

/** The uniforms that carry the waves to both shaders: `MAX_WAVES` slots of each, and a count. */
export interface WaveSlots {
  uWaveDir: { value: Slot[] }
  uWaveAmp: { value: Slot[] }
  uWaveFade: { value: Slot[] }
  uWaveCount: { value: number }
}

/** Writes `sea` into the wave slots, so changing the waves never recompiles a shader. Unused
 *  slots carry no amplitude and fade from 0 to 1 m: the node shader evaluates every slot, not
 *  only the first `uWaveCount`, and `smoothstep` with equal edges is undefined. */
export function writeWaveSlots(slots: WaveSlots, sea: SeaWave[]): void {
  slots.uWaveCount.value = Math.min(sea.length, MAX_WAVES)
  for (let i = 0; i < MAX_WAVES; i++) {
    const wave = sea[i]
    slots.uWaveDir.value[i].set(wave?.dx ?? 0, wave?.dz ?? 0, wave?.k ?? 0, wave?.omega ?? 0)
    slots.uWaveAmp.value[i].set(wave?.amplitude ?? 0, wave?.steepness ?? 0, wave?.phase ?? 0, 0)
    slots.uWaveFade.value[i].set(wave?.near ?? 0, wave?.far ?? 1, 0, 0)
  }
}

/** The world's scale (`unit`, metres per unit) and `waveHeight`, which sizes every amplitude. */
export interface SeaScale {
  unit: number
  waveHeight: number
}

/**
 * The `waves` prop as the shaders and the surface maths want it: at most `MAX_WAVES` waves, in
 * metres, sorted as given, with every steepness scaled down together if the sum would fold, and
 * each faded out of `grid` (by default `Ocean`'s own 400-unit, 160-segment following mesh).
 */
export function resolveWaves(
  waves: readonly OceanWave[],
  { unit, waveHeight }: SeaScale,
  grid: SeaGrid = { half: 200 * unit, segments: 160, warped: true },
): SeaWave[] {
  const sea: SeaWave[] = []
  for (const wave of waves.slice(0, MAX_WAVES)) {
    const length = wave.length * unit
    const amplitude = Math.max(0, wave.amplitude) * unit * waveHeight
    if (!(length > 0) || amplitude === 0) continue
    const k = (2 * Math.PI) / length
    const angle = (wave.direction * Math.PI) / 180
    sea.push({
      dx: Math.cos(angle),
      dz: -Math.sin(angle),
      k,
      omega: Math.sqrt(GRAVITY * k),
      amplitude,
      steepness: Math.min(1, Math.max(0, wave.steepness ?? DEFAULT_STEEPNESS)),
      phase: wave.phase ?? 0,
      ...fadeWindow(length, grid),
    })
  }
  const slope = sea.reduce((sum, wave) => sum + wave.steepness * wave.amplitude * wave.k, 0)
  if (slope > MAX_SLOPE) {
    const scale = MAX_SLOPE / slope
    for (const wave of sea) wave.steepness *= scale
  }
  return sea
}

/** The sum of the amplitudes (m): the height a crest would reach with every wave in phase. */
export const seaAmplitude = (sea: readonly SeaWave[]) =>
  sea.reduce((sum, wave) => sum + wave.amplitude, 0)

/** The sum's own steepness, Σ steepness · amplitude · k: below 1, the surface never folds. */
export const seaSlope = (sea: readonly SeaWave[]) =>
  sea.reduce((sum, wave) => sum + wave.steepness * wave.amplitude * wave.k, 0)

/** The wave's phase at the parameter point `q` and wave time `t`. */
const wavePhase = (wave: SeaWave, qx: number, qz: number, t: number) =>
  wave.k * (wave.dx * qx + wave.dz * qz) - wave.omega * t + wave.phase

/**
 * How much of a wave the near mesh's vertices carry `dist` metres from the camera: 1 close in,
 * 0 where the grid is too coarse for it. Shading and the water body carry the whole sum (`Infinity`).
 */
export function lodWeight(wave: SeaWave, dist: number): number {
  if (!Number.isFinite(dist)) return 1
  const x = Math.min(1, Math.max(0, (dist - wave.near) / (wave.far - wave.near)))
  return 1 - x * x * (3 - 2 * x)
}

/**
 * The surface at the parameter point `q` (world XZ) at wave time `t`, as [world x, height, world
 * z]: the Gerstner sum itself, `A cos θ` up and `−Q A d sin θ` sideways, each wave faded by
 * `lodWeight` when `lod` (metres from the camera) is given. The shift's sign is what sharpens a
 * crest: with it, the surface's map compresses where the height is at its peak.
 */
export function displacedAt(
  sea: readonly SeaWave[],
  q: readonly [number, number],
  t: number,
  lod = Number.POSITIVE_INFINITY,
): [number, number, number] {
  return displaceInto(sea, q[0], q[1], t, lod, [0, 0, 0])
}

/** `displacedAt` written into `out`: what a swimmer's per-frame height asks for, without
 *  allocating. */
function displaceInto(
  sea: readonly SeaWave[],
  qx: number,
  qz: number,
  t: number,
  lod: number,
  out: [number, number, number],
): [number, number, number] {
  let height = 0
  let dx = 0
  let dz = 0
  for (const wave of sea) {
    const fade = lodWeight(wave, lod)
    const theta = wavePhase(wave, qx, qz, t)
    height += wave.amplitude * Math.cos(theta) * fade
    const shift = -wave.steepness * wave.amplitude * Math.sin(theta) * fade
    dx += wave.dx * shift
    dz += wave.dz * shift
  }
  out[0] = qx + dx
  out[1] = height
  out[2] = qz + dz
  return out
}

/** The displaced surface's unit normal at `q`: the cross of its own tangents, so the crests
 *  lean as far as the geometry does rather than being read off a finite difference. */
export function normalAt(
  sea: readonly SeaWave[],
  q: readonly [number, number],
  t: number,
  lod = Number.POSITIVE_INFINITY,
): [number, number, number] {
  // The height's gradient and the horizontal shift's 2×2, at the surface point `q`.
  let dhx = 0
  let dhz = 0
  let dxx = 0
  let dxz = 0
  let dzx = 0
  let dzz = 0
  for (const wave of sea) {
    const fade = lodWeight(wave, lod)
    const theta = wavePhase(wave, q[0], q[1], t)
    const sin = Math.sin(theta)
    const cos = Math.cos(theta)
    const ak = wave.amplitude * wave.k * fade
    const qa = wave.steepness * ak
    dhx -= ak * sin * wave.dx
    dhz -= ak * sin * wave.dz
    dxx -= qa * cos * wave.dx * wave.dx
    dxz -= qa * cos * wave.dx * wave.dz
    dzx -= qa * cos * wave.dz * wave.dx
    dzz -= qa * cos * wave.dz * wave.dz
  }
  // ∂P/∂x = (1 + ∂Dx/∂x, ∂h/∂x, ∂Dz/∂x) and ∂P/∂z = (∂Dx/∂z, ∂h/∂z, 1 + ∂Dz/∂z); their cross,
  // taken as cross(∂P/∂z, ∂P/∂x), is the up normal (−∂h/∂x, 1, −∂h/∂z) when there is no pinch.
  const tx = [1 + dxx, dhx, dzx]
  const tz = [dxz, dhz, 1 + dzz]
  const n = [
    tz[1] * tx[2] - tz[2] * tx[1],
    tz[2] * tx[0] - tz[0] * tx[2],
    tz[0] * tx[1] - tz[1] * tx[0],
  ]
  const length = Math.hypot(n[0], n[1], n[2])
  return [n[0] / length, n[1] / length, n[2] / length]
}

/** How many fixed-point steps `inverseAt` takes before it gives up. */
export const INVERSE_STEPS = 8
/** The residual, in metres, at which `inverseAt` stops. */
export const INVERSE_TOLERANCE = 1e-4

/**
 * The parameter point the surface shows at world (x, z), and how far its displacement missed it:
 * the fixed point of `q ← (x, z) − shift(q)`, since the Gerstner shift means the crest over a
 * point was displaced toward it from somewhere else. Converges because the sum's slope is held
 * under `MAX_SLOPE`.
 */
export function inverseAt(
  sea: readonly SeaWave[],
  x: number,
  z: number,
  t: number,
  lod = Number.POSITIVE_INFINITY,
): { q: [number, number]; residual: number } {
  const p = invertInto(sea, x, z, t, lod)
  return { q: [inverted[0], inverted[1]], residual: Math.hypot(p[0] - x, p[2] - z) }
}

/** The parameter point last found by `invertInto`, and the surface point it displaces to. */
const inverted: [number, number] = [0, 0]
const surface: [number, number, number] = [0, 0, 0]

/** Finds the parameter point over world (x, z) into `inverted` and leaves the surface there in
 *  `surface` (returned), with no allocation: `WaterBody.swell` runs this per figure per frame. */
function invertInto(
  sea: readonly SeaWave[],
  x: number,
  z: number,
  t: number,
  lod: number,
): [number, number, number] {
  let qx = x
  let qz = z
  for (let step = 0; step < INVERSE_STEPS; step++) {
    displaceInto(sea, qx, qz, t, lod, surface)
    if (Math.hypot(surface[0] - x, surface[2] - z) < INVERSE_TOLERANCE) break
    qx += x - surface[0]
    qz += z - surface[2]
  }
  inverted[0] = qx
  inverted[1] = qz
  return displaceInto(sea, qx, qz, t, lod, surface)
}

/** The height of the surface drawn at world (x, z) at wave time `t` (`lod` fades the near
 *  mesh's own share of it, as its vertices do). */
export function heightAt(
  sea: readonly SeaWave[],
  x: number,
  z: number,
  t: number,
  lod = Number.POSITIVE_INFINITY,
): number {
  return invertInto(sea, x, z, t, lod)[1]
}

/** The GLSL uniforms of `GERSTNER_GLSL`: eight slots and a count, so a sea of any size runs on
 *  one program. Slots past the count are zeroed. */
export const GERSTNER_UNIFORMS = /* glsl */ `
  #define MAX_WAVES ${MAX_WAVES}
  // direction (x, z), angular wavenumber (1/m), angular frequency (rad/s)
  uniform vec4 uWaveDir[MAX_WAVES];
  // amplitude (m), steepness, phase (rad), unused
  uniform vec4 uWaveAmp[MAX_WAVES];
  // where the near mesh's fade starts and ends (m from the camera), unused, unused
  uniform vec4 uWaveFade[MAX_WAVES];
  uniform float uWaveCount;
`

/**
 * The swell as GLSL: `waveH` (the whole sum, for the per-pixel shading), `waveLodH` and
 * `waveShift` (the near mesh's share of it, each wave faded where its grid is too coarse),
 * `waveJacobian` and `waveNormal` (the displaced surface's own normal, pinched and all).
 */
export const GERSTNER_GLSL = /* glsl */ `
  float wavePhase(int i, vec2 q, float t) {
    vec4 dir = uWaveDir[i];
    return dir.z * dot(dir.xy, q) - dir.w * t + uWaveAmp[i].z;
  }

  float waveFade(int i, float dist) {
    return 1.0 - smoothstep(uWaveFade[i].x, uWaveFade[i].y, dist);
  }

  float waveH(vec2 q, float t) {
    float h = 0.0;
    for (int i = 0; i < MAX_WAVES; i++) {
      if (float(i) >= uWaveCount) break;
      h += uWaveAmp[i].x * cos(wavePhase(i, q, t));
    }
    return h;
  }

  float waveLodH(vec2 q, float t, float dist) {
    float h = 0.0;
    for (int i = 0; i < MAX_WAVES; i++) {
      if (float(i) >= uWaveCount) break;
      h += uWaveAmp[i].x * cos(wavePhase(i, q, t)) * waveFade(i, dist);
    }
    return h;
  }

  vec2 waveShift(vec2 q, float t, float dist) {
    vec2 shift = vec2(0.0);
    for (int i = 0; i < MAX_WAVES; i++) {
      if (float(i) >= uWaveCount) break;
      shift += uWaveDir[i].xy * (-uWaveAmp[i].y * uWaveAmp[i].x * sin(wavePhase(i, q, t)) * waveFade(i, dist));
    }
    return shift;
  }

  // The height's gradient (dh) and the horizontal shift's own 2x2 (ddx and ddz are its columns'
  // x and z derivatives), for the tangents ∂P/∂x and ∂P/∂z of the displaced surface.
  void waveJacobian(vec2 q, float t, out vec2 dh, out vec2 ddx, out vec2 ddz) {
    dh = vec2(0.0); ddx = vec2(0.0); ddz = vec2(0.0);
    for (int i = 0; i < MAX_WAVES; i++) {
      if (float(i) >= uWaveCount) break;
      vec2 d = uWaveDir[i].xy;
      float theta = wavePhase(i, q, t);
      float s = sin(theta);
      float c = cos(theta);
      float ak = uWaveAmp[i].x * uWaveDir[i].z;
      float qa = uWaveAmp[i].y * ak;
      dh += -ak * s * d;
      ddx += -qa * c * vec2(d.x * d.x, d.x * d.y);
      ddz += -qa * c * vec2(d.y * d.x, d.y * d.y);
    }
  }

  vec3 waveNormal(vec2 q, float t) {
    vec2 dh, ddx, ddz;
    waveJacobian(q, t, dh, ddx, ddz);
    vec3 tx = vec3(1.0 + ddx.x, dh.x, ddz.x);
    vec3 tz = vec3(ddx.y, dh.y, 1.0 + ddz.y);
    return normalize(cross(tz, tx));
  }
`
