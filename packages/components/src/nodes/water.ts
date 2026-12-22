import { type Color, DoubleSide, type Vector3 } from 'three'
import {
  cameraPosition,
  cos,
  distance,
  dot,
  float,
  frontFacing,
  max,
  min,
  mix,
  modelWorldMatrix,
  normalize,
  positionLocal,
  pow,
  reflect,
  refract,
  select,
  sin,
  smoothstep,
  sRGBTransferEOTF,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu'
import { follow } from './uniforms'

/** How a body of water is lit, whatever its surface is made of. */
export interface WaterLook {
  /** How much sky tints the water at grazing angles. */
  sky: number
  /** Sun glint exponent and strength. */
  glint: [number, number]
  /** Crest brightening. */
  crest: number
  /** Base opacity, and what grazing angles add. */
  alpha: [number, number]
  /** Blend into distance fog (needs the fog uniforms). */
  fog: boolean
}

/** What one body of water's waves and shading look like (the numbers its GLSL shader uses). */
export interface WaterShape extends WaterLook {
  /** Wave frequencies: first wave x and y, second wave x and y, the diagonal chop. */
  freq: [number, number, number, number, number]
  /** How fast the diagonal chop runs against the clock. */
  chop: number
  /** Finite-difference step for the normal. */
  eps: number
  /** Waves in world XZ (they stay put while the mesh follows the camera) or in the mesh's own. */
  world: boolean
}

export interface WaterUniforms {
  uTime: { value: number }
  uWaveHeight: { value: number }
  uWaveSpeed: { value: number }
  uColorDeep: { value: Color }
  uColorShallow: { value: Color }
  uSunDir: { value: Vector3 }
  uFogColor?: { value: Color }
  uFogNear?: { value: number }
  uFogFar?: { value: number }
}

/** The node (TSL) twin of `Lake`'s GLSL water, for `WebGPURenderer`. */
export function waterMaterial(record: WaterUniforms, shape: WaterShape) {
  const time = follow<Node<'float'>>(record.uTime)
  const waveHeight = follow<Node<'float'>>(record.uWaveHeight)
  const waveSpeed = follow<Node<'float'>>(record.uWaveSpeed)
  const [fx1, fy1, fx2, fy2, fd] = shape.freq

  const waveH = (q: Node<'vec2'>, t: Node<'float'>): Node<'float'> => {
    const w1 = sin(q.x.mul(fx1).add(t)).mul(cos(q.y.mul(fy1).add(t.mul(0.8))))
    const w2 = sin(q.x.mul(fx2).sub(t.mul(0.7))).mul(sin(q.y.mul(fy2).add(t)))
    const w3 = sin(q.x.add(q.y).mul(fd).add(t.mul(shape.chop))).mul(0.25)
    return w1.add(w2).add(w3).mul(0.5) as Node<'float'>
  }

  const t = time.mul(waveSpeed)
  const q = (
    shape.world
      ? modelWorldMatrix.mul(vec4(positionLocal.x, positionLocal.y, 0, 1)).xz
      : positionLocal.xy
  ) as Node<'vec2'>
  const h = waveH(q, t)
  const hx = waveH(q.add(vec2(shape.eps, 0)), t)
  const hy = waveH(q.add(vec2(0, shape.eps)), t)
  const slope = waveHeight.div(shape.eps)
  const n = normalize(vec3(hx.sub(h).mul(slope).negate(), hy.sub(h).mul(slope).negate(), 1))
  const displaced = positionLocal.add(vec3(0, 0, h.mul(waveHeight)))

  const worldNormal = varying(normalize(modelWorldMatrix.mul(vec4(n, 0)).xyz))
  const worldPos = varying(modelWorldMatrix.mul(vec4(displaced, 1)).xyz)
  const wave = varying(h)

  return waterShade(
    record,
    {
      displaced,
      normal: normalize(worldNormal),
      worldPos,
      crest: smoothstep(-1, 1, wave) as Node<'float'>,
    },
    shape,
  )
}

/** What the shading is handed: the displaced surface, its unit normal, where it is in the world,
 *  and how high it stands between a trough (0) and a crest (1). */
export interface WaterSurface {
  displaced: Node<'vec3'>
  normal: Node<'vec3'>
  worldPos: Node<'vec3'>
  crest: Node<'float'>
}

/** What the shading reads off a uniforms record: the water's colours, the sun and the fog. */
export type ShadeUniforms = Pick<
  WaterUniforms,
  'uColorDeep' | 'uColorShallow' | 'uSunDir' | 'uFogColor' | 'uFogNear' | 'uFogFar'
>

/** The shading both water node materials share (`Lake`'s sine swell and `Ocean`'s Gerstner one):
 *  the same colours, fresnel, glint, crest brighten, opacity, fog blend and underside. */
export function waterShade(
  record: ShadeUniforms,
  { displaced, normal, worldPos, crest }: WaterSurface,
  shape: WaterLook,
) {
  const deep = follow<Node<'vec3'>>(record.uColorDeep)
  const shallow = follow<Node<'vec3'>>(record.uColorShallow)
  const sunDir = follow<Node<'vec3'>>(record.uSunDir)
  const viewDir = normalize(cameraPosition.sub(worldPos))
  const fresnel = pow(float(1).sub(max(dot(normal, viewDir), 0)), 3)
  const glint = pow(max(dot(reflect(sunDir.negate(), normal), viewDir), 0), shape.glint[0])
  let color = mix(deep, shallow, crest) as Node<'vec3'>
  color = mix(color, vec3(0.62, 0.78, 0.9), fresnel.mul(shape.sky)) as Node<'vec3'>
  color = color.add(vec3(1, 0.95, 0.85).mul(glint).mul(shape.glint[1])) as Node<'vec3'>
  color = color.add(pow(max(crest.sub(0.6), 0), 2).mul(shape.crest)) as Node<'vec3'>
  let alpha = float(shape.alpha[0]).add(fresnel.mul(shape.alpha[1])) as Node<'float'>
  const far = distance(cameraPosition, worldPos)
  const fog =
    record.uFogNear && record.uFogFar
      ? smoothstep(
          follow<Node<'float'>>(record.uFogNear),
          follow<Node<'float'>>(record.uFogFar),
          far,
        )
      : null
  if (shape.fog && fog && record.uFogColor) {
    color = mix(color, follow<Node<'vec3'>>(record.uFogColor), fog) as Node<'vec3'>
    alpha = mix(alpha, float(1), fog) as Node<'float'>
  }

  // From below (`UNDERSIDE` in `surfaces/water.ts`): the sky's light through a window straight
  // overhead, a shade of the deep water past it, the sun where its light comes down through
  // the surface, and nothing by the distance the fog closes at.
  const window = smoothstep(0.6, 0.8, max(dot(viewDir.negate(), normal), 0))
  const sun = pow(max(dot(viewDir, refract(sunDir.negate(), normal, 0.75)), 0), 60)
  const under = mix(deep.mul(0.5), mix(shallow, vec3(0.62, 0.78, 0.9), 0.7), window)
    .mul(crest.mul(0.2).add(0.9))
    .add(vec3(1, 0.95, 0.85).mul(sun).mul(0.7))
  const shown = min(mix(float(0.4), float(0.8), window).add(sun.mul(0.2)), 1)
  color = select(frontFacing, color, under) as Node<'vec3'>
  alpha = select(frontFacing, alpha, fog ? shown.mul(float(1).sub(fog)) : shown) as Node<'float'>

  // Both sides in one draw.
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    side: DoubleSide,
    forceSinglePass: true,
  })
  material.positionNode = displaced
  // The GLSL shader writes its color as is (no tone mapping, no output conversion); undoing the
  // node pipeline's sRGB output conversion here shows the same color.
  material.colorNode = vec4(sRGBTransferEOTF(color) as Node<'vec3'>, alpha)
  material.toneMapped = false
  material.fog = false
  return material
}
