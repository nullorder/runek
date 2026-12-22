// Road's deck pattern as a TSL node material, for WebGPURenderer: the twin of the GLSL patch in
// Road.tsx and surfaces/street.ts. Both are written from the same constants and read the same
// per-road uniforms, so the two renderers draw the same lines, joints and wheel paths.

import type { Color, Vector2 } from 'three'
import {
  abs,
  attribute,
  clamp,
  cross,
  dFdx,
  dFdy,
  dot,
  float,
  floor,
  fract,
  fwidth,
  max,
  min,
  mix,
  normalize,
  normalViewGeometry,
  positionView,
  sign,
  sin,
  smoothstep,
  step,
  uniform,
  vec2,
} from 'three/tsl'
import { MeshStandardNodeMaterial, type Node } from 'three/webgpu'
import { STREET } from '../surfaces/street'

type F = Node<'float'>
type V2 = Node<'vec2'>
type V3 = Node<'vec3'>

/** The per-road values the GLSL uniforms and the node material share. Static for a given road. */
export interface RoadUniforms {
  uRoadLanes: { value: number }
  uRoadHalf: { value: number }
  uRoadJoints: { value: number }
  uRoadWear: { value: number }
  uRoadSeed: { value: Vector2 }
  uRoadPaint: { value: Color }
}

const hash21 = (p: V2, seed: V2): F =>
  fract(sin(dot(p.add(seed), vec2(127.1, 311.7))).mul(43758.5453)) as F

const noise = (p: V2, seed: V2): F => {
  const i = floor(p) as V2
  const f = fract(p) as V2
  const u = f.mul(f).mul(f.mul(-2).add(3)) as V2
  return mix(
    mix(hash21(i, seed), hash21(i.add(vec2(1, 0)) as V2, seed), u.x),
    mix(hash21(i.add(vec2(0, 1)) as V2, seed), hash21(i.add(vec2(1, 1)) as V2, seed), u.x),
    u.y,
  ) as F
}

/** Coverage of [a, b] over a pixel footprint `w`, as `roadBand` in the GLSL. */
const band = (x: F, a: F | number, b: F | number, w: F): F =>
  clamp(
    min(x.add(w.mul(0.5)), b)
      .sub(max(x.sub(w.mul(0.5)), a))
      .div(max(w, 1e-4)),
    0,
    1,
  ) as F

const pulseInt = (x: F, a: number, b: number): F =>
  floor(x)
    .mul(b - a)
    .add(clamp(fract(x), a, b))
    .sub(a) as F

const pulse = (x: F, a: number, b: number, w: F): F => {
  const ww = max(w, 1e-4) as F
  return pulseInt(x.add(ww.mul(0.5)) as F, a, b)
    .sub(pulseInt(x.sub(ww.mul(0.5)) as F, a, b))
    .div(ww) as F
}

/** `roadReliefNormal` from surfaces/street.ts: the normal tilted by a height's screen derivatives. */
const dfdx = dFdx as unknown as (x: F) => F
const dfdy = dFdy as unknown as (x: F) => F

const reliefNormal = (surfPos: V3, surfNorm: V3, dH: V2, face: F): V3 => {
  const sx = dFdx(surfPos) as V3
  const sy = dFdy(surfPos) as V3
  const r1 = cross(sy, surfNorm) as V3
  const r2 = cross(surfNorm, sx) as V3
  const det = dot(sx, r1).mul(face) as F
  const detAbs = abs(det) as F
  const grad = r1.mul(dH.x).add(r2.mul(dH.y)).mul(sign(det)) as V3
  const slope = grad.length() as F
  const limited = grad.mul(min(1, detAbs.mul(0.3).div(max(slope, 1e-12)))) as V3
  return normalize(detAbs.mul(surfNorm).sub(limited)) as V3
}

/**
 * Gives `material` the deck's pattern and returns the node that scales its reflection per pixel,
 * for the mirror's `node` hook. The GLSL twin is `roadSurface` in Road.tsx.
 */
export function roadNodes(material: MeshStandardNodeMaterial, u: RoadUniforms): F {
  const lanes = uniform(u.uRoadLanes.value) as F
  const half = uniform(u.uRoadHalf.value) as F
  const joints = uniform(u.uRoadJoints.value) as F
  const wear = uniform(u.uRoadWear.value) as F
  const seed = uniform(u.uRoadSeed.value) as V2
  const paintColor = uniform(u.uRoadPaint.value).rgb as V3
  const base = uniform(material.color).rgb as V3

  const sp = attribute<'vec2'>('aStreet', 'vec2')
  const fw = fwidth(sp) as V2
  const foot = max(fw.x, fw.y) as F
  const lw = half.mul(2).div(max(lanes, 1)) as F
  const laneU = sp.x.add(half).div(max(lw, 1e-3)) as F
  // The paint needs a lane count; the wear doesn't, and treats an unmarked deck as one lane.
  const marks = step(0.5, lanes) as F
  const onDeck = max(marks, step(1e-4, wear)) as F
  // Only the lines between lanes: a kerb is not a lane line.
  const interior = step(1.5, lanes)
    .mul(step(0.5, laneU))
    .mul(step(laneU, lanes.sub(0.5))) as F
  const lineX = abs(laneU.sub(floor(laneU.add(0.5)))).mul(lw) as F
  const onLaneLine = interior.mul(band(lineX, 0, STREET.line / 2, fw.x)) as F
  const dash = pulse(
    sp.y.div(STREET.dashPeriod) as F,
    0,
    STREET.dash / STREET.dashPeriod,
    fw.y.div(STREET.dashPeriod) as F,
  )
  const edge = band(
    abs(sp.x) as F,
    half.sub(STREET.edgeInset + STREET.line / 2),
    half.sub(STREET.edgeInset - STREET.line / 2),
    fw.x,
  ).mul(marks) as F
  const painted = max(edge, onLaneLine.mul(dash)) as F

  // Paint wears: faded along its length and chipped back to the deck in runs the seed moves.
  const wearNoise = noise(sp.yx.mul(vec2(1.3, 6)) as V2, vec2(19, 19).add(seed) as V2)
  const chip = smoothstep(
    0.62,
    0.9,
    noise(sp.yx.mul(vec2(0.5, 2.7)) as V2, vec2(43, 43).add(seed) as V2),
  ).mul(float(1).sub(smoothstep(0.02, 0.1, foot))) as F
  const paint = painted
    .mul(mix(1, float(0.55).add(wearNoise.mul(0.4)), wear))
    .mul(float(1).sub(wear.mul(chip).mul(0.85))) as F

  // Tyre-polished wheel paths either side of each lane's centre, rubber laid along them, oil between.
  const across = fract(laneU).sub(0.5).mul(lw) as F
  const wheel = float(1)
    .sub(
      smoothstep(
        lw.mul(STREET.wheel * 0.5),
        lw.mul(STREET.wheel * 0.7),
        abs(abs(across) as F).sub(lw.mul(STREET.wheelAt)) as F,
      ),
    )
    .mul(float(1).sub(smoothstep(0.08, 0.25, foot)))
    .mul(wear)
    .mul(onDeck) as F
  const rubber = sin(sp.x.mul(113).add(sin(sp.y.mul(0.9).add(sp.x.mul(7))).mul(2.5)))
    .mul(sin(sp.y.mul(0.37).add(sp.x.mul(3.1))))
    .mul(0.5)
    .mul(float(1).sub(smoothstep(0.05, 0.3, foot.mul(18))))
    .mul(wheel) as F
  const oil = smoothstep(
    0.6,
    0.92,
    noise(sp.yx.mul(vec2(0.5, 2.6)) as V2, vec2(31, 31).add(seed) as V2),
  )
    .mul(float(1).sub(smoothstep(0.12, max(lw.mul(0.4), 0.13), abs(across) as F)))
    .mul(float(1).sub(smoothstep(0.05, 0.2, foot)))
    .mul(wear)
    .mul(onDeck) as F

  // Concrete panels: a transverse joint a panel, out of true, each panel a shade of its own, and
  // a longitudinal joint where two lanes meet.
  const jointed = step(1e-4, joints) as F
  const panelLength = max(joints, 0.5) as F
  const panel = sp.y.div(panelLength) as F
  const id = floor(panel) as F
  const h = hash21(vec2(id, 7) as V2, seed)
  const f = fract(panel.add(h.sub(0.5).mul(STREET.jointWander))) as F
  const toJoint = min(f, f.oneMinus()).mul(panelLength) as F
  const joint = float(1)
    .sub(smoothstep(0.0075, max(0.0125, fw.y.add(0.0075)), toJoint))
    .mul(float(1).sub(smoothstep(0.02, 0.1, fw.y)))
    .mul(jointed) as F
  const jointCut = float(1)
    .sub(smoothstep(0, max(0.014, foot.mul(2.5)), toJoint))
    .mul(float(1).sub(smoothstep(0.03, 0.15, foot)))
    .mul(jointed) as F
  const laneCut = band(lineX, 0, STREET.laneJoint, fw.x)
    .mul(interior)
    .mul(step(1.5, lanes))
    .mul(jointed) as F

  const gloss = wheel.mul(0.16).add(oil.mul(0.22)) as F
  const tone = mix(float(1), float(0.93).add(h.mul(0.14)), jointed)
  let color = mix(base, paintColor.mul(0.55), paint) as V3
  color = color.mul(float(1).sub(wheel.mul(float(1).add(rubber.mul(0.8))).mul(0.12)))
  color = color.mul(float(1).sub(oil.mul(0.2)))
  color = color.mul(tone)
  color = color.mul(float(1).sub(joint.mul(0.3)))
  color = color.mul(float(1).sub(laneCut.mul(0.35)))
  material.colorNode = color

  // Glossier where the tyres and the oil have been, as the GLSL's roughness injection.
  material.roughnessNode = clamp(uniform(material.roughness).sub(gloss), 0.2, 1) as F

  // Relief in metres: the paint stands proud, the joints are cut in. Nothing finer than a
  // pixel's footprint survives to shimmer.
  const height = paint.mul(0.0008).sub(jointCut.mul(0.0035)).sub(laneCut.mul(0.002)) as F
  const dH = vec2(dfdx(height), dfdy(height)) as V2
  // The geometry's own normal: reading `normalView` here would resolve to the normalNode being
  // built and recurse.
  material.normalNode = reliefNormal(positionView, normalViewGeometry, dH, float(1))

  return mix(float(1), float(0.4).add(clamp(gloss.mul(5), 0, 1).mul(0.6)), step(1e-4, wear)) as F
}

/** A dry patterned deck's own node material (no mirror to borrow): the same look, patterned. */
export function roadMaterial(color: string, u: RoadUniforms) {
  const material = new MeshStandardNodeMaterial({ color, roughness: 1 })
  roadNodes(material, u)
  return material
}
