import type { Color, Vector3, Vector4 } from 'three'
import {
  cameraPosition,
  cos,
  cross,
  distance,
  dot,
  float,
  max,
  modelWorldMatrix,
  normalize,
  positionLocal,
  sin,
  smoothstep,
  uniformArray,
  varying,
  vec3,
  vec4,
} from 'three/tsl'
import type { Node } from 'three/webgpu'
import { MAX_WAVES } from '../surfaces/gerstner'
import { follow } from './uniforms'
import { type WaterLook, waterShade } from './water'

/** The Gerstner swell's uniforms (`surfaces/gerstner.ts`'s `GERSTNER_UNIFORMS`): eight slots and
 *  a count, so one program carries every sea. */
export interface OceanUniforms {
  uTime: { value: number }
  uWaveSpeed: { value: number }
  /** Direction (x, z), angular wavenumber (1/m), angular frequency (rad/s). */
  uWaveDir: { value: Vector4[] }
  /** Amplitude (m), steepness, phase (rad), unused. */
  uWaveAmp: { value: Vector4[] }
  /** Where the near mesh's fade starts and ends (m from the camera), unused, unused. */
  uWaveFade: { value: Vector4[] }
  uWaveCount: { value: number }
  uWaveAmplitude: { value: number }
  uColorDeep: { value: Color }
  uColorShallow: { value: Color }
  uSunDir: { value: Vector3 }
  uFogColor?: { value: Color }
  uFogNear?: { value: number }
  uFogFar?: { value: number }
}

/**
 * The node (TSL) twin of `Ocean`'s GLSL water: the same Gerstner sum for displacement, the near
 * mesh's per-wave fade and the analytic normal, shaded as `Lake` is. The eight slots are
 * unrolled (each a constant index into the uniform array), and the slots past `uWaveCount` are
 * zeroed by the component, so no count is needed here.
 */
export function oceanMaterial(record: OceanUniforms, look: WaterLook) {
  const time = follow<Node<'float'>>(record.uTime)
  const waveSpeed = follow<Node<'float'>>(record.uWaveSpeed)
  const totalAmplitude = follow<Node<'float'>>(record.uWaveAmplitude)
  const dirs = uniformArray<'vec4'>(record.uWaveDir.value, 'vec4')
  const amps = uniformArray<'vec4'>(record.uWaveAmp.value, 'vec4')
  const fades = uniformArray<'vec4'>(record.uWaveFade.value, 'vec4')

  // The parameter point and the wave clock, shared by the displacement and the shading.
  const q = modelWorldMatrix.mul(vec4(positionLocal.x, positionLocal.y, 0, 1)).xz as Node<'vec2'>
  const t = time.mul(waveSpeed)
  const dist = distance(cameraPosition.xz, q)

  const phase = (i: number, at: Node<'vec2'>) => {
    const dir = dirs.element(i) as unknown as Node<'vec4'>
    return dir.z.mul(dot(dir.xy, at)).sub(dir.w.mul(t)).add(amps.element(i).z) as Node<'float'>
  }
  const fade = (i: number) => {
    const span = fades.element(i) as unknown as Node<'vec4'>
    return smoothstep(span.x, span.y, dist).oneMinus() as Node<'float'>
  }

  // The near mesh's share of the swell: each wave faded where this grid is too coarse to carry it.
  let height: Node<'float'> = float(0)
  let shiftX: Node<'float'> = float(0)
  let shiftZ: Node<'float'> = float(0)
  for (let i = 0; i < MAX_WAVES; i++) {
    const dir = dirs.element(i) as unknown as Node<'vec4'>
    const amp = amps.element(i) as unknown as Node<'vec4'>
    const theta = phase(i, q)
    const weight = fade(i)
    height = height.add(amp.x.mul(cos(theta)).mul(weight)) as Node<'float'>
    // Gerstner: `−Q A d sin θ` along the wave's own direction, which leans each crest over the
    // trough beside it. The plane is turned -90° about x, so local y runs along the world's -z.
    const lean = amp.y.mul(amp.x).mul(sin(theta)).mul(weight).negate()
    shiftX = shiftX.add(dir.x.mul(lean)) as Node<'float'>
    shiftZ = shiftZ.add(dir.y.mul(lean)) as Node<'float'>
  }
  const displaced = positionLocal.add(vec3(shiftX, shiftZ.negate(), height))
  const worldPos = varying(modelWorldMatrix.mul(vec4(displaced, 1)).xyz)
  // The shading's own share: the whole sum, per pixel, whatever the mesh's spacing is here.
  const pixelQ = varying(q)
  let pixelHeight: Node<'float'> = float(0)
  // The height's gradient and the horizontal shift's 2x2, for the surface's own tangents.
  let dhx: Node<'float'> = float(0)
  let dhz: Node<'float'> = float(0)
  let dxx: Node<'float'> = float(0)
  let dxz: Node<'float'> = float(0)
  let dzx: Node<'float'> = float(0)
  let dzz: Node<'float'> = float(0)
  for (let i = 0; i < MAX_WAVES; i++) {
    const dir = dirs.element(i) as unknown as Node<'vec4'>
    const amp = amps.element(i) as unknown as Node<'vec4'>
    const theta = phase(i, pixelQ)
    const sinTheta = sin(theta)
    const cosTheta = cos(theta)
    const ak = amp.x.mul(dir.z)
    const qa = amp.y.mul(ak).mul(cosTheta)
    pixelHeight = pixelHeight.add(amp.x.mul(cosTheta)) as Node<'float'>
    dhx = dhx.sub(ak.mul(sinTheta).mul(dir.x)) as Node<'float'>
    dhz = dhz.sub(ak.mul(sinTheta).mul(dir.y)) as Node<'float'>
    dxx = dxx.sub(qa.mul(dir.x).mul(dir.x)) as Node<'float'>
    dxz = dxz.sub(qa.mul(dir.x).mul(dir.y)) as Node<'float'>
    dzx = dzx.sub(qa.mul(dir.y).mul(dir.x)) as Node<'float'>
    dzz = dzz.sub(qa.mul(dir.y).mul(dir.y)) as Node<'float'>
  }
  const tx = vec3(float(1).add(dxx), dhx, dzx)
  const tz = vec3(dxz, dhz, float(1).add(dzz))
  const normal = normalize(cross(tz, tx)) as Node<'vec3'>
  const crest = smoothstep(
    -1,
    1,
    pixelHeight.div(max(totalAmplitude, float(1e-4))),
  ) as Node<'float'>

  return waterShade(record, { displaced, normal, worldPos, crest }, look)
}
