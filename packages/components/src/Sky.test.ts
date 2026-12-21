import {
  BackSide,
  ConstantAlphaFactor,
  CustomBlending,
  OneMinusConstantAlphaFactor,
  ShaderMaterial,
} from 'three'
import { describe, expect, it } from 'vitest'
import { skyMesh } from './nodes/sky'
import { crossfadeStep, nightShare, ownDomeMaterial, setDomeShare } from './Sky'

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
})

describe('the node (WebGPU) dome', () => {
  it('fades through an opacity node it already has, not a rebuilt material', () => {
    const dome = { value: 1 }
    const sky = skyMesh(1000, dome)
    const material = sky.material as { transparent: boolean; opacityNode: unknown }
    expect(material.transparent).toBe(true)
    expect(material.opacityNode).toBeTruthy()
    const before = sky.material
    dome.value = 0.3
    expect(sky.material).toBe(before)
  })
})
