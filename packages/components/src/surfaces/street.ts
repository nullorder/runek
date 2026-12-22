// Road's deck pattern in plain TS and GLSL: lane markings, concrete joints, tyre-polished wheel
// paths and the relief they cut into the surface. The functions here are what the tests measure;
// `nodes/street.ts` rebuilds the same pattern in TSL from the same constants, and both shaders
// read the per-road values from uniforms.
//
// The deck's own coordinates are `vStreet` (metres across from the centreline, and along), the
// same frame `WetStreet` uses, so the pattern survives batching.

import { rng } from '@runek/core'

/** The pattern's own sizes, in metres at the deck's scale. The GLSL and TSL are written from them. */
export const STREET = {
  /** A painted line's width. */
  line: 0.12,
  /** How far a solid edge line's centre sits in from the kerb. */
  edgeInset: 0.45,
  /** A dashed lane line is painted this long, every `dashPeriod` metres. */
  dash: 3,
  dashPeriod: 9,
  /** How far a panel's joint wanders from the panel's end, as a fraction of the panel. */
  jointWander: 0.03,
  /** A longitudinal joint's half-width. */
  laneJoint: 0.012,
  /** The tyre-polished bands either side of a lane's centre, as a fraction of the lane's width. */
  wheelAt: 0.28,
  /** How much of a lane either wheel path takes up, as a fraction of the lane's width. */
  wheel: 0.19,
} as const

export interface StreetProps {
  lanes?: number
  joints?: number
  wear?: number
  seed?: number
}

/** A road's pattern, resolved: the same props and seed always give the same numbers. */
export interface StreetPattern {
  /** Lanes marked across the deck, 0 for no markings. */
  lanes: number
  /** A concrete panel's length in metres, 0 for no joints. */
  joints: number
  /** How worn the deck is, 0 (as laid) to 1 (neglected). */
  wear: number
  seed: number
  /** The offsets every hash and noise lattice carries, so another seed is another road. */
  seedOffsets: [number, number]
}

export const STREET_DEFAULTS = { lanes: 0, joints: 0, wear: 0, seed: 0 } as const

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, Number.isFinite(value) ? value : low))

/** Fills in the defaults, clamps to what the shaders can draw, and seeds the lattice offsets. */
export function resolveStreet(props: StreetProps = {}): StreetPattern {
  const d = STREET_DEFAULTS
  const lanes = Math.max(
    0,
    Math.round(Number.isFinite(props.lanes) ? (props.lanes as number) : d.lanes),
  )
  const joints = clamp(props.joints ?? d.joints, 0, 1e6)
  const seed = Math.trunc(Number.isFinite(props.seed) ? (props.seed as number) : d.seed)
  const draw = rng(seed)
  return {
    lanes,
    // A panel shorter than half a metre is no panel at all; the shader would draw a wall of joints.
    joints: joints < 0.5 ? 0 : joints,
    wear: clamp(props.wear ?? d.wear, 0, 1),
    seed,
    seedOffsets: [draw() * 256, draw() * 256],
  }
}

/** A lane's width in metres, `lanes` of them across a deck `width` wide. */
export function laneWidth(width: number, lanes: number) {
  return lanes > 0 ? width / lanes : 0
}

/** The x of every interior lane line, from the deck's centre. The kerbs are not lane lines. */
export function laneLines(half: number, lanes: number) {
  if (lanes < 2) return []
  const width = (2 * half) / lanes
  return Array.from({ length: lanes - 1 }, (_, i) => -half + (i + 1) * width)
}

/** The x of every lane's centre. */
export function laneCentres(half: number, lanes: number) {
  if (lanes < 1) return []
  const width = (2 * half) / lanes
  return Array.from({ length: lanes }, (_, i) => -half + (i + 0.5) * width)
}

/** The solid edge line's inner and outer edges, as distances across from the deck's centre. */
export function edgeLine(half: number): [number, number] {
  const centre = half - STREET.edgeInset
  return [centre - STREET.line / 2, centre + STREET.line / 2]
}

/** Whether the dashed lane line is painted at `along` metres down the deck. */
export function dashOn(along: number) {
  const phase = ((along % STREET.dashPeriod) + STREET.dashPeriod) % STREET.dashPeriod
  return phase < STREET.dash
}

/** A transverse joint: its place, how far a point is from it, and its panel's own shade. */
export interface StreetJoint {
  /** The panel's index. */
  index: number
  /** The joint's place along the deck, in metres from its centre. */
  at: number
  /** How far `along` is from the joint, in metres. */
  distance: number
  /** The panel's tone, 0 to 1 (its deck colour is shaded 0.93 to 1.07 by it). */
  shade: number
}

/** GLSL's `fract`. */
const fract = (value: number) => value - Math.floor(value)

/** The shaders' hash: `fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453)`, over the seed offsets. */
const hash = (x: number, y: number, [ox, oy]: readonly [number, number]) =>
  fract(Math.sin((x + ox) * 127.1 + (y + oy) * 311.7) * 43758.5453)

/** The joint nearest `along` on a jointed deck, or null without joints. Mirrors the shader's
 *  `floor`/`fract` panel, including the seed's wander. */
export function jointAt(along: number, pattern: StreetPattern): StreetJoint | null {
  if (pattern.joints <= 0) return null
  const panel = along / pattern.joints
  const index = Math.floor(panel)
  const shade = hash(index, 7, pattern.seedOffsets)
  const f = fract(panel + (shade - 0.5) * STREET.jointWander)
  const distance = Math.min(f, 1 - f) * pattern.joints
  return {
    index,
    at: along + (f <= 0.5 ? -distance : distance),
    distance,
    shade,
  }
}

/** The x of the two tyre-polished wheel paths in every lane, or none at wear 0. */
export function wheelPaths(half: number, lanes: number, wear: number) {
  if (wear <= 0) return []
  const count = lanes > 0 ? lanes : 1
  const width = (2 * half) / count
  return laneCentres(half, count).flatMap((centre) => [
    centre - STREET.wheelAt * width,
    centre + STREET.wheelAt * width,
  ])
}

/** The three.js includes the patch replaces, in each shader: the test checks three still has them. */
export const STREET_INCLUDES = {
  vertex: ['common', 'begin_vertex'],
  fragment: ['common', 'color_fragment', 'roughnessmap_fragment', 'normal_fragment_maps'],
} as const

// A GLSL float literal: always with a decimal point, so `11` does not come out as an int.
const f = (value: number) => {
  const text = Number(value.toFixed(4)).toString()
  return /[.e]/.test(text) ? text : `${text}.0`
}

/** The deck's street coordinates: metres across from the centreline and along it. */
export const STREET_VERTEX_DECL = /* glsl */ `
attribute vec2 aStreet;
varying vec2 vStreet;
`

export const STREET_VERTEX_MAIN = /* glsl */ `
vStreet = aStreet;
`

// The edge line's band as distances across from the deck's centre, which the shader subtracts
// from `uRoadHalf` (it does not know the deck's width when this is written).
const edgeIn = STREET.edgeInset + STREET.line / 2
const edgeOut = STREET.edgeInset - STREET.line / 2

export const STREET_FRAGMENT_DECL = /* glsl */ `
varying vec2 vStreet;
uniform float uRoadLanes;
uniform float uRoadHalf;
uniform float uRoadJoints;
uniform float uRoadWear;
uniform vec2 uRoadSeed;
uniform vec3 uRoadPaint;

float roadHash( vec2 p ) {
  p += uRoadSeed;
  return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
}

float roadNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( roadHash( i ), roadHash( i + vec2( 1.0, 0.0 ) ), u.x ), mix( roadHash( i + vec2( 0.0, 1.0 ) ), roadHash( i + vec2( 1.0, 1.0 ) ), u.x ), u.y );
}

// Coverage of [a, b] over a pixel footprint w: a box-filtered band, so lines never shimmer.
float roadBand( float x, float a, float b, float w ) {
  return clamp( ( min( x + 0.5 * w, b ) - max( x - 0.5 * w, a ) ) / max( w, 1e-4 ), 0.0, 1.0 );
}

float roadPulseInt( float x, float a, float b ) { return floor( x ) * ( b - a ) + clamp( fract( x ), a, b ) - a; }
float roadPulse( float x, float a, float b, float w ) {
  w = max( w, 1e-4 );
  return ( roadPulseInt( x + 0.5 * w, a, b ) - roadPulseInt( x - 0.5 * w, a, b ) ) / w;
}

// Relief in metres, from a height the fragment shader differentiates: Mikkelsen's bump, slope
// limited so a one-pixel cut cannot ask for a flickering bright (or black) pixel.
#ifndef ROAD_RELIEF_NORMAL
#define ROAD_RELIEF_NORMAL
vec3 roadReliefNormal( vec3 surfPos, vec3 surfNorm, vec2 dH, float faceDirection ) {
  vec3 sx = dFdx( surfPos );
  vec3 sy = dFdy( surfPos );
  vec3 r1 = cross( sy, surfNorm );
  vec3 r2 = cross( surfNorm, sx );
  float det = dot( sx, r1 ) * faceDirection;
  vec3 grad = sign( det ) * ( dH.x * r1 + dH.y * r2 );
  grad *= min( 1.0, 0.3 * abs( det ) / max( length( grad ), 1e-12 ) );
  return normalize( abs( det ) * surfNorm - grad );
}
#endif
`

/** Paint, wear and joints on the deck's colour, and the height and gloss the other two injections read. */
export const STREET_ALBEDO = /* glsl */ `
float roadPaint = 0.0;
float roadGloss = 0.0;
float roadH = 0.0;
{
  vec2 sp = vStreet;
  vec2 fw = fwidth( sp );
  float foot = max( fw.x, fw.y );
  float lw = 2.0 * uRoadHalf / max( uRoadLanes, 1.0 );
  float laneU = ( sp.x + uRoadHalf ) / lw;
  // The paint needs a lane count; the wear doesn't, and treats an unmarked deck as one lane.
  float marks = step( 0.5, uRoadLanes );
  float onDeck = max( marks, step( 1e-4, uRoadWear ) );
  // Only the lines between lanes: a kerb is not a lane line.
  float interior = step( 1.5, uRoadLanes ) * step( 0.5, laneU ) * step( laneU, uRoadLanes - 0.5 );
  float onLaneLine = interior * roadBand( abs( laneU - floor( laneU + 0.5 ) ) * lw, 0.0, ${f(STREET.line / 2)}, fw.x );
  float dash = roadPulse( sp.y / ${f(STREET.dashPeriod)}, 0.0, ${f(STREET.dash / STREET.dashPeriod)}, fw.y / ${f(STREET.dashPeriod)} );
  float edge = roadBand( abs( sp.x ), uRoadHalf - ${f(edgeIn)}, uRoadHalf - ${f(edgeOut)}, fw.x ) * marks;
  float painted = max( edge, onLaneLine * dash );

  // Paint wears: faded along its length and chipped back to the deck in runs the seed moves.
  float wearNoise = roadNoise( vec2( sp.y * 1.3, sp.x * 6.0 ) + 19.0 );
  float chip = smoothstep( 0.62, 0.9, roadNoise( vec2( sp.y * 0.5, sp.x * 2.7 ) + 43.0 ) ) * ( 1.0 - smoothstep( 0.02, 0.1, foot ) );
  float paint = painted * mix( 1.0, 0.55 + 0.4 * wearNoise, uRoadWear ) * ( 1.0 - uRoadWear * chip * 0.85 );
  diffuseColor.rgb = mix( diffuseColor.rgb, uRoadPaint * 0.55, paint );
  roadPaint = paint;

  // Tyre-polished wheel paths either side of each lane's centre, rubber laid along them, oil between.
  float across = ( fract( laneU ) - 0.5 ) * lw;
  float wheel = ( 1.0 - smoothstep( ${f(STREET.wheel * 0.5)} * lw, ${f(STREET.wheel * 0.7)} * lw, abs( abs( across ) - ${f(STREET.wheelAt)} * lw ) ) ) * ( 1.0 - smoothstep( 0.08, 0.25, foot ) ) * uRoadWear * onDeck;
  float rubber = 0.5 * sin( sp.x * 113.0 + 2.5 * sin( sp.y * 0.9 + sp.x * 7.0 ) ) * sin( sp.y * 0.37 + sp.x * 3.1 );
  rubber *= 1.0 - smoothstep( 0.05, 0.3, foot * 18.0 );
  diffuseColor.rgb *= 1.0 - 0.12 * wheel * ( 1.0 + 0.8 * rubber );
  float oil = smoothstep( 0.6, 0.92, roadNoise( vec2( sp.y * 0.5, sp.x * 2.6 ) + 31.0 ) ) * ( 1.0 - smoothstep( 0.12, max( 0.4 * lw, 0.13 ), abs( across ) ) ) * ( 1.0 - smoothstep( 0.05, 0.2, foot ) ) * uRoadWear * onDeck;
  diffuseColor.rgb *= 1.0 - 0.2 * oil;
  roadGloss = 0.16 * wheel + 0.22 * oil;

  // Concrete panels: a transverse joint a panel, out of true, each panel a shade of its own, and
  // a longitudinal joint where two lanes meet.
  float jointCut = 0.0;
  float laneCut = 0.0;
  if ( uRoadJoints > 0.0 ) {
    float panel = sp.y / uRoadJoints;
    float id = floor( panel );
    float h = roadHash( vec2( id, 7.0 ) );
    float f = fract( panel + ( h - 0.5 ) * ${f(STREET.jointWander)} );
    float toJoint = min( f, 1.0 - f ) * uRoadJoints;
    float joint = ( 1.0 - smoothstep( 0.0075, max( 0.0125, 0.0075 + fw.y ), toJoint ) ) * ( 1.0 - smoothstep( 0.02, 0.1, fw.y ) );
    diffuseColor.rgb *= 0.93 + 0.14 * h;
    diffuseColor.rgb *= 1.0 - 0.3 * joint;
    jointCut = ( 1.0 - smoothstep( 0.0, max( 0.014, foot * 2.5 ), toJoint ) ) * ( 1.0 - smoothstep( 0.03, 0.15, foot ) );
  }
  if ( uRoadJoints > 0.0 && uRoadLanes > 1.0 ) {
    laneCut = roadBand( abs( laneU - floor( laneU + 0.5 ) ) * lw, 0.0, ${f(STREET.laneJoint)}, fw.x ) * interior;
    diffuseColor.rgb *= 1.0 - 0.35 * laneCut;
  }
  // Relief, in metres: the paint stands proud, the joints and lane joints are cut in. Nothing
  // finer than the pixel's own footprint survives to shimmer.
  roadH = 0.0008 * roadPaint - 0.0035 * jointCut - 0.002 * laneCut;
}
`

/** The polish and the oil are glossier, so a low sun catches them and a wet road mirrors them. */
export const STREET_ROUGHNESS = /* glsl */ `
roughnessFactor = clamp( roughnessFactor - roadGloss, 0.2, 1.0 );
`

export const STREET_RELIEF = /* glsl */ `
{
  vec2 roadD = vec2( dFdx( roadH ), dFdy( roadH ) );
  normal = roadReliefNormal( -vViewPosition, normal, roadD, faceDirection );
}
`

/** How much of the reflection each pixel keeps: as much as any wet road does until it is worn,
 *  then less on the rough asphalt and almost all of it on the polished wheel paths and the oil. */
export const STREET_STRENGTH =
  'mix( 1.0, 0.4 + 0.6 * clamp( 5.0 * roadGloss, 0.0, 1.0 ), step( 1e-4, uRoadWear ) )'
