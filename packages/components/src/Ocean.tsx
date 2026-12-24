import { useFrame } from '@react-three/fiber'
import { lazyModule, planeWater, useNodeRenderer, useWater, useWorld, type Vec3 } from '@runek/core'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { warpedPlane } from './nearMesh'
import type { WaterLook } from './nodes/water'
import {
  DEFAULT_WAVES,
  GERSTNER_GLSL,
  GERSTNER_UNIFORMS,
  heightAt,
  MAX_WAVES,
  type OceanWave,
  resolveWaves,
  type SeaWave,
  seaAmplitude,
} from './surfaces/gerstner'
import { UNDERSIDE } from './surfaces/water'

// The WebGPU (TSL) twin of the shader below, loaded only under a node renderer.
const oceanNodes = lazyModule(() => import('./nodes/ocean'))
const LOOK: WaterLook = { sky: 0.5, glint: [80, 0.8], crest: 0.35, alpha: [0.86, 0.14], fog: true }
/** How far a camera under the sea sees through it, in units. */
const CLARITY = 30

export interface OceanProps {
  position?: Vec3
  rotation?: Vec3
  /** Accepted for the component contract; this component has no seeded variation yet. */
  seed?: number
  /** Plane size `[width, depth]`, in units. With `follow` on (the default) this patch tracks
   *  the camera, so keep it large enough to reach past the world fog. */
  size?: [number, number]
  /** Defaults to the world palette's `waterDeep` slot. */
  colorDeep?: string
  /** Defaults to the world palette's `waterShallow` slot. */
  colorShallow?: string
  /** Direction the sun glint comes from; pair with your Sky's `sunPosition`. */
  sunPosition?: Vec3
  /** The swell, as travelling waves: `length` (crest to crest) and `amplitude` (half the crest to
   *  trough) in units, `direction` in degrees in the world's XZ plane (0 runs toward +X, 90
   *  toward -Z, as a `rotation` about +Y turns), `steepness` 0..1 (default 0.4) and a `phase` in
   *  radians (default 0). Speeds come from deep-water dispersion, and at most 8 waves are drawn.
   *  The default has the lengths, directions and heights of the sea this component always drew. */
  waves?: OceanWave[]
  /** A multiplier on every wave's amplitude (default 0.4). */
  waveHeight?: number
  /** A multiplier on the swell's clock (default 0.6): slows the sea without changing its shape. */
  waveSpeed?: number
  /** Quads per side of the near mesh (default 160). Its vertices are dense under the camera and
   *  coarse at the rim, where the far water is shaded instead. */
  segments?: number
  /** Track the camera horizontally for an endless sea (default true). Set false to pin it. */
  follow?: boolean
}

const VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uWaveSpeed;
  varying vec2 vQ;
  varying vec3 vWorldPos;

  ${GERSTNER_UNIFORMS}
  ${GERSTNER_GLSL}

  void main() {
    float t = uTime * uWaveSpeed;
    // The world XZ of the undisplaced vertex: the parameter point of the swell, which stays put
    // in the world even as the mesh follows the camera (no swimming).
    vec2 q = (modelMatrix * vec4(position.x, position.y, 0.0, 1.0)).xz;
    // Each wave fades out of the vertices where this grid is too coarse to carry it, so the
    // geometry never aliases; the per-pixel normal below carries the whole swell regardless.
    float dist = distance(cameraPosition.xz, q);
    float h = waveLodH(q, t, dist);

    // Gerstner: the surface also leans each crest over the trough beside it. The plane is turned
    // -90 deg about x, so a world +z shift is a local -y one.
    vec2 shift = waveShift(q, t, dist);
    vec3 p = position;
    p.x += shift.x;
    p.y -= shift.y;
    p.z += h;

    vQ = q;
    vWorldPos = (modelMatrix * vec4(p, 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorldPos, 1.0);
  }
`

const FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uWaveSpeed;
  uniform float uWaveAmplitude;
  uniform vec3 uColorDeep;
  uniform vec3 uColorShallow;
  uniform vec3 uSunDir;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  varying vec2 vQ;
  varying vec3 vWorldPos;

  ${GERSTNER_UNIFORMS}
  ${GERSTNER_GLSL}
  ${UNDERSIDE}

  void main() {
    float t = uTime * uWaveSpeed;
    // The swell at this pixel, from the same sum the near mesh's vertices carry: the analytic
    // Gerstner normal of the surface's own tangents, whatever the mesh's spacing is here.
    float h = waveH(vQ, t);
    vec3 n = waveNormal(vQ, t);
    vec3 viewDir = normalize(cameraPosition - vWorldPos);

    // How high the surface stands between a trough and a crest, 0 to 1.
    float m = smoothstep(-1.0, 1.0, h / max(uWaveAmplitude, 1e-4));
    vec3 col = mix(uColorDeep, uColorShallow, m);

    // sky tint at grazing angles
    float fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);
    col = mix(col, vec3(0.62, 0.78, 0.9), fresnel * 0.5);

    // sun glint
    vec3 r = reflect(-uSunDir, n);
    float glint = pow(max(dot(r, viewDir), 0.0), 80.0);
    col += vec3(1.0, 0.95, 0.85) * glint * 0.8;

    // crest brighten
    col += pow(max(m - 0.6, 0.0), 2.0) * 0.35;

    float alpha = 0.86 + fresnel * 0.14;

    // Blend into the world's distance fog so the far sea melts into the sky/horizon.
    float far = distance(cameraPosition, vWorldPos);
    float fogF = smoothstep(uFogNear, uFogFar, far);
    col = mix(col, uFogColor, fogF);
    alpha = mix(alpha, 1.0, fogF);

    gl_FragColor = gl_FrontFacing ? vec4(col, alpha) : underside(n, viewDir, m, far);
  }
`

/** Procedural animated ocean (no textures, no collider). It follows the camera horizontally so
 *  it reads as open sea to the horizon, with world-space swells that stay put as it moves and a
 *  fog blend that melts the far water into the sky. The surface sits at the world ground
 *  baseline by default (CONTRACT §10); an explicit `position` height wins. Its swell is a sum of
 *  Gerstner waves, drawn as a mesh that is dense under the camera and coarse at its rim while
 *  the normal is worked out per pixel, so the whole swell shows to the horizon. It is water a
 *  `Player` or a `Person` swims in, riding the swell that is drawn, and it has an underside: from
 *  below, the sky shows through a bright window overhead. */
export function Ocean({
  position,
  rotation = [0, 0, 0],
  size = [400, 400],
  colorDeep,
  colorShallow,
  sunPosition = [80, 30, 40],
  waves = DEFAULT_WAVES,
  waveHeight = 0.4,
  waveSpeed = 0.6,
  segments = 160,
  follow = true,
}: OceanProps) {
  const { unit, palette, ground } = useWorld()
  const deep = colorDeep ?? palette.waterDeep
  const shallow = colorShallow ?? palette.waterShallow
  const y = position?.[1] ?? ground
  const w = size[0] * unit
  const d = size[1] * unit
  const meshRef = useRef<THREE.Mesh>(null)

  // Each wave fades out of the mesh it is drawn on, read off that mesh's own spacing.
  const sea = useMemo(
    () =>
      resolveWaves(
        waves,
        { unit, waveHeight },
        { half: Math.max(w, d) / 2, segments, warped: follow },
      ),
    [waves, unit, waveHeight, w, d, segments, follow],
  )
  // The sea and the camera's place are read when a swimmer asks, not when this renders.
  const live = useRef<{ sea: SeaWave[]; x: number; z: number }>({ sea, x: 0, z: 0 })
  live.current.sea = sea

  // By its numbers: the default is a new array every render, and new uniforms restart the waves.
  const [sunX, sunY, sunZ] = sunPosition
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uWaveSpeed: { value: waveSpeed },
      uWaveDir: { value: Array.from({ length: MAX_WAVES }, () => new THREE.Vector4()) },
      uWaveAmp: { value: Array.from({ length: MAX_WAVES }, () => new THREE.Vector4()) },
      uWaveFade: { value: Array.from({ length: MAX_WAVES }, () => new THREE.Vector4()) },
      uWaveCount: { value: 0 },
      uWaveAmplitude: { value: 1 },
      uColorDeep: { value: new THREE.Color(deep) },
      uColorShallow: { value: new THREE.Color(shallow) },
      uSunDir: { value: new THREE.Vector3(sunX, sunY, sunZ).normalize() },
      uFogColor: { value: new THREE.Color('#ffffff') },
      uFogNear: { value: 1e6 },
      uFogFar: { value: 1e7 },
    }),
    [waveSpeed, deep, shallow, sunX, sunY, sunZ],
  )

  // Built here, not as a `<shaderMaterial>`: react-three-fiber copies the uniforms it is handed
  // into the material, so the clock and the fog range written each frame would never reach it.
  const nodes = useNodeRenderer() ? oceanNodes() : null
  const material = useMemo(
    () =>
      nodes?.oceanMaterial(uniforms, LOOK) ??
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        // Both sides in one draw: from below it is the surface a diver looks up at.
        side: THREE.DoubleSide,
        forceSinglePass: true,
      }),
    [nodes, uniforms],
  )
  useEffect(() => () => material.dispose(), [material])

  // The near mesh: dense where the camera sees the water, coarse under the haze at the rim.
  const near = useMemo(
    () => (follow ? warpedPlane([w, d], segments) : null),
    [follow, w, d, segments],
  )
  useEffect(() => () => near?.dispose(), [near])

  // The sea as figures find it: everywhere while it follows the camera, else its own patch. The
  // swell is the drawn one, near mesh's LOD fade and all, so a swimmer never floats off it.
  const water = useMemo(
    () =>
      planeWater(() => meshRef.current, follow ? null : [w, d], {
        wave: (_lx, _ly, x, z) =>
          heightAt(
            live.current.sea,
            x,
            z,
            uniforms.uTime.value * uniforms.uWaveSpeed.value,
            Math.hypot(x - live.current.x, z - live.current.z),
          ),
        color: deep,
        clarity: CLARITY * unit,
      }),
    [follow, w, d, uniforms, deep, unit],
  )
  useWater(water)

  useFrame((state, delta) => {
    uniforms.uTime.value += delta
    live.current.x = state.camera.position.x
    live.current.z = state.camera.position.z
    // One program for every sea: the waves are uniform slots, rewritten here rather than baked
    // into the shader, so changing `waves` never recompiles it. Unused slots are zeroed.
    const swell = live.current.sea
    uniforms.uWaveCount.value = swell.length
    for (let i = 0; i < MAX_WAVES; i++) {
      const wave = swell[i]
      uniforms.uWaveDir.value[i].set(wave?.dx ?? 0, wave?.dz ?? 0, wave?.k ?? 0, wave?.omega ?? 0)
      uniforms.uWaveAmp.value[i].set(
        wave?.amplitude ?? 0,
        wave?.steepness ?? 0,
        wave?.phase ?? 0,
        0,
      )
      uniforms.uWaveFade.value[i].set(wave?.near ?? 0, wave?.far ?? 0, 0, 0)
    }
    uniforms.uWaveAmplitude.value = Math.max(seaAmplitude(swell), 1e-4)
    // Mirror the world's distance fog so the ocean horizon matches everything else.
    const fog = state.scene.fog
    if (fog && 'near' in fog) {
      const linear = fog as THREE.Fog
      uniforms.uFogColor.value.copy(linear.color)
      uniforms.uFogNear.value = linear.near
      uniforms.uFogFar.value = linear.far
    }
    if (follow && meshRef.current) {
      meshRef.current.position.x = state.camera.position.x + (position?.[0] ?? 0)
      meshRef.current.position.z = state.camera.position.z + (position?.[2] ?? 0)
    }
  })

  const initX = follow ? 0 : (position?.[0] ?? 0)
  const initZ = follow ? 0 : (position?.[2] ?? 0)

  return (
    <mesh
      ref={meshRef}
      position={[initX, y, initZ]}
      rotation={[-Math.PI / 2 + rotation[0], rotation[1], rotation[2]]}
    >
      {near ? (
        <primitive object={near} attach="geometry" />
      ) : (
        <planeGeometry args={[w, d, segments, segments]} />
      )}
      <primitive object={material} attach="material" />
    </mesh>
  )
}

// Mounted wherever the viewer is when a world streams.
Ocean.stream = false
