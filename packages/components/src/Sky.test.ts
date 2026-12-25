import {
  BackSide,
  BufferGeometry,
  ConstantAlphaFactor,
  CustomBlending,
  OneFactor,
  OneMinusConstantAlphaFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  SrcAlphaFactor,
} from 'three'
import { describe, expect, it } from 'vitest'
import { skyMesh, syncDome } from './nodes/sky'
import { crossfadeStep, nightShare, ownDomeMaterial, setDomeShare, syncStars } from './Sky'

describe('crossfadeStep', () => {
  it('moves toward the target at a rate set by the duration', () => {
    expect(crossfadeStep(0, 1, 0.5, 2)).toBeCloseTo(0.25, 12)
    expect(crossfadeStep(1, 0, 0.5, 2)).toBeCloseTo(0.75, 12)
  })

  it('stops on the target without overshooting', () => {
    expect(crossfadeStep(0.9, 1, 5, 2)).toBe(1)
    expect(crossfadeStep(0.1, 0, 5, 2)).toBe(0)
    expect(crossfadeStep(1, 1, 0.016, 2)).toBe(1)
  })

  it('snaps when the duration is zero', () => {
    expect(crossfadeStep(0, 1, 0.016, 0)).toBe(1)
    expect(crossfadeStep(1, 0, 0.016, 0)).toBe(0)
  })
})

describe('nightShare', () => {
  it('eases between the ends and keeps them exact', () => {
    expect(nightShare(0)).toBe(0)
    expect(nightShare(1)).toBe(1)
    expect(nightShare(0.5)).toBe(0.5)
    expect(nightShare(0.25)).toBeLessThan(0.25)
  })
})

describe('the day dome while the time of day moves', () => {
  const shared = new ShaderMaterial({
    uniforms: { sunPosition: { value: [0, 1, 0] } },
    vertexShader: 'void main() { gl_Position = vec4(0.0); }',
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
    side: BackSide,
    depthWrite: false,
  })

  it('gets a material of its own, so the shared one is left as it was', () => {
    const own = ownDomeMaterial(shared)
    expect(own).not.toBe(shared)
    expect(own.fragmentShader).toBe(shared.fragmentShader)
    expect(own.vertexShader).toBe(shared.vertexShader)
    expect(own.side).toBe(BackSide)
    expect(shared.transparent).toBe(false)
    expect(shared.blending).not.toBe(CustomBlending)
  })

  it('fades by a blend constant, not by anything that recompiles', () => {
    const own = ownDomeMaterial(shared)
    expect(own.blendSrc).toBe(ConstantAlphaFactor)
    expect(own.blendDst).toBe(OneMinusConstantAlphaFactor)
    const { version, fragmentShader } = own
    for (const share of [1, 0.6, 0.2, 0, 1]) {
      setDomeShare(own, share)
      expect(own.blendAlpha).toBe(share)
    }
    expect(own.version).toBe(version)
    expect(own.fragmentShader).toBe(fragmentShader)
  })

  it('stays opaque while it is whole, so refraction still sees the sky, and fades transparent', () => {
    // three's transmission pass draws only the background and the opaque objects into the buffer
    // a refractive material samples: a day dome in the transparent pass would leave glass skyless.
    const own = ownDomeMaterial(shared)
    const { version } = own
    setDomeShare(own, 1)
    expect(own.transparent).toBe(false)
    for (const share of [0.6, 0.2, 0]) {
      setDomeShare(own, share)
      expect(own.transparent).toBe(true)
    }
    setDomeShare(own, 1)
    expect(own.transparent).toBe(false)
    // CustomBlending either way, so switching passes changes no program.
    expect(own.blending).toBe(CustomBlending)
    expect(own.version).toBe(version)
  })
})

describe('the node (WebGPU) dome', () => {
  it('fades through an opacity node it already has, not a rebuilt material', () => {
    const dome = { value: 1 }
    const sky = skyMesh(1000, dome)
    const material = sky.material as { opacityNode: unknown }
    expect(material.opacityNode).toBeTruthy()
    const before = sky.material
    dome.value = 0.3
    syncDome(sky, dome.value)
    expect(sky.material).toBe(before)
  })

  it('stays opaque while it is whole, and goes transparent only to fade', () => {
    const dome = { value: 1 }
    const sky = skyMesh(1000, dome)
    const material = sky.material as { transparent: boolean }
    expect(material.transparent).toBe(false)
    for (const share of [0.6, 0]) {
      syncDome(sky, share)
      expect(material.transparent).toBe(true)
    }
    syncDome(sky, 1)
    expect(material.transparent).toBe(false)
  })

  it('blends the same way in both passes, so moving between them rebuilds nothing', () => {
    // An opaque material with normal blending compiles to another shader; custom blending
    // with the alpha factors keeps one shader for the whole dome and the fading one.
    const sky = skyMesh(1000, { value: 1 })
    const material = sky.material as unknown as ShaderMaterial
    expect(material.blending).toBe(CustomBlending)
    expect(material.blendSrc).toBe(SrcAlphaFactor)
    expect(material.blendDst).toBe(OneMinusSrcAlphaFactor)
    // Alpha as normal blending writes it, or the canvas turns see-through halfway through the fade.
    expect(material.blendSrcAlpha).toBe(OneFactor)
    expect(material.blendDstAlpha).toBe(OneMinusSrcAlphaFactor)
    const { version } = material
    for (const share of [0.6, 0, 1, 0.2, 1]) syncDome(sky, share)
    expect(material.version).toBe(version)
  })
})

describe('the stars while the dome is whole', () => {
  it('stay in the scene and draw nothing, so their program is linked before the first dusk', () => {
    const geometry = new BufferGeometry()
    for (const [share, count] of [
      [1, 0],
      [0.7, Number.POSITIVE_INFINITY],
      [0, Number.POSITIVE_INFINITY],
      [1, 0],
    ] as const) {
      syncStars(geometry, share)
      expect(geometry.drawRange.start).toBe(0)
      expect(geometry.drawRange.count).toBe(count)
    }
  })
})
