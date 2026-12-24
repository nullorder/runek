import { Color, Vector3, Vector4 } from 'three'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { DEFAULT_WAVES, MAX_WAVES, resolveWaves } from '../surfaces/gerstner'
import { oceanMaterial } from './ocean'
import { waterMaterial } from './water'

const slots = () => Array.from({ length: MAX_WAVES }, () => new Vector4())

/** The uniform record `Ocean` hands its node material, with the default sea written into it. */
function oceanUniforms() {
  const uniforms = {
    uTime: { value: 0 },
    uWaveSpeed: { value: 0.6 },
    uWaveDir: { value: slots() },
    uWaveAmp: { value: slots() },
    uWaveFade: { value: slots() },
    uWaveCount: { value: 0 },
    uWaveAmplitude: { value: 1 },
    uColorDeep: { value: new Color('#123456') },
    uColorShallow: { value: new Color('#65a9c4') },
    uSunDir: { value: new Vector3(80, 30, 40).normalize() },
    uFogColor: { value: new Color('#ffffff') },
    uFogNear: { value: 30 },
    uFogFar: { value: 300 },
  }
  const sea = resolveWaves(DEFAULT_WAVES, { unit: 1, waveHeight: 0.4 })
  uniforms.uWaveCount.value = sea.length
  sea.forEach((wave, i) => {
    uniforms.uWaveDir.value[i].set(wave.dx, wave.dz, wave.k, wave.omega)
    uniforms.uWaveAmp.value[i].set(wave.amplitude, wave.steepness, wave.phase, 0)
    uniforms.uWaveFade.value[i].set(wave.near, wave.far, 0, 0)
  })
  return uniforms
}

describe('the ocean node material', () => {
  it('builds without a renderer, displaced and shaded', () => {
    const material = oceanMaterial(oceanUniforms(), {
      sky: 0.5,
      glint: [80, 0.8],
      crest: 0.35,
      alpha: [0.86, 0.14],
      fog: true,
    })
    expect(material).toBeInstanceOf(MeshBasicNodeMaterial)
    expect(material.positionNode).toBeTruthy()
    expect(material.colorNode).toBeTruthy()
    expect(material.transparent).toBe(true)
    expect(material.toneMapped).toBe(false)
  })

  it('leaves Lake’s own material on its old path', () => {
    const material = waterMaterial(
      {
        uTime: { value: 0 },
        uWaveHeight: { value: 0.4 },
        uWaveSpeed: { value: 1 },
        uColorDeep: { value: new Color('#123456') },
        uColorShallow: { value: new Color('#65a9c4') },
        uSunDir: { value: new Vector3(80, 30, 40).normalize() },
      },
      {
        freq: [0.6, 0.4, 0.2, 0.8, 1.5],
        chop: 1.6,
        eps: 0.35,
        world: false,
        sky: 0.55,
        glint: [70, 0.7],
        crest: 0.4,
        alpha: [0.78, 0.18],
        fog: false,
      },
    )
    expect(material).toBeInstanceOf(MeshBasicNodeMaterial)
    expect(material.positionNode).toBeTruthy()
    expect(material.colorNode).toBeTruthy()
  })
})
