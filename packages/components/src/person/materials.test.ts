import { ShaderChunk } from 'three'
import { describe, expect, it } from 'vitest'
import { patchSkinDiffuse } from './materials'

const TARGET = 'reflectedLight.directDiffuse += irradiance *'
const WRAPPED = 'reflectedLight.directDiffuse += wrapNL * directLight.color *'

// The line as three.js r186 and r187 write it. The wrap must keep the energy term each adds.
const R186 = `${TARGET} BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - F );`
const R187 = `${TARGET} diffuseBRDF * ( 1.0 - F );`

const count = (text: string, part: string) => text.split(part).length - 1

function patch(chunk: string) {
  const out = patchSkinDiffuse(chunk)
  if (out === null) throw new Error('the chunk was not patched')
  return out
}

describe('patchSkinDiffuse', () => {
  it('patches the installed three.js chunk', () => {
    const chunk = ShaderChunk.lights_physical_pars_fragment
    const out = patch(chunk)
    expect(out).not.toBe(chunk)
    expect(count(out, WRAPPED)).toBe(1)
    expect(count(out, 'vec3 wrapW = vec3( 0.45, 0.2, 0.12 );')).toBe(1)
    expect(out).not.toContain(TARGET)
  })

  it('keeps r186’s energy term', () => {
    const out = patch(R186)
    expect(out).toContain(`${WRAPPED} BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - F );`)
    expect(count(out, WRAPPED)).toBe(1)
  })

  it('keeps r187’s energy term', () => {
    expect(patch(R187)).toContain(`${WRAPPED} diffuseBRDF * ( 1.0 - F );`)
  })

  it('changes nothing but the patched line', () => {
    const out = patch(`before\n${R186}\nafter`)
    expect(out.startsWith('before\n')).toBe(true)
    expect(out.endsWith('\nafter')).toBe(true)
  })

  it('returns null when three.js moved the line', () => {
    expect(patchSkinDiffuse('reflectedLight.directDiffuse += diffuseBRDF;')).toBeNull()
  })
})
