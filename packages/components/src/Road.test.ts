import { Color, ShaderLib, Vector2 } from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { roadNodes } from './nodes/street'
import { deckLook, roadDeck, roadPattern, roadSurface } from './Road'
import { STREET_INCLUDES } from './surfaces/street'

const uniforms = () => ({
  uRoadLanes: { value: 2 },
  uRoadHalf: { value: 3.5 },
  uRoadJoints: { value: 4.5 },
  uRoadWear: { value: 0.6 },
  uRoadSeed: { value: new Vector2(11.7, 23.9) },
  uRoadPaint: { value: new Color('#ece6da') },
})

describe('a road at the defaults', () => {
  it('is today’s plain slab: no pattern, the plain deck geometry, the same deck look', () => {
    const { pattern, active } = roadPattern({})
    expect(pattern.lanes).toBe(0)
    expect(pattern.joints).toBe(0)
    expect(pattern.wear).toBe(0)
    expect(active).toBe(false)
    expect(roadDeck(3, 12, active)).toBeNull()
    expect(deckLook('#8d8b86', 0)).toEqual({
      slot: 'asphalt',
      color: '#8d8b86',
      roughness: 1,
    })
  })

  it('draws the pattern as soon as any one of lanes, joints or wear is set', () => {
    expect(roadPattern({ lanes: 2 }).active).toBe(true)
    expect(roadPattern({ joints: 4.5 }).active).toBe(true)
    expect(roadPattern({ wear: 0.4 }).active).toBe(true)
    expect(roadPattern({ paint: '#ffffff' }).active).toBe(false)
  })

  it('reads a panel length in units, as Road documents it, and hands the shader metres', () => {
    expect(roadPattern({ joints: 4.5 }).pattern.joints).toBe(4.5)
    expect(roadPattern({ joints: 4.5 }, 2).pattern.joints).toBe(9)
    // The half-metre floor is in metres too: 0.3 units at a unit of 2 is a 0.6 m panel.
    expect(roadPattern({ joints: 0.3 }, 2).pattern.joints).toBeCloseTo(0.6)
    expect(roadPattern({ joints: 0.3 }).pattern.joints).toBe(0)
  })

  it('gives a patterned deck its street coordinates in metres, across and along', () => {
    const deck = roadDeck(3, 12, true)
    expect(deck).not.toBeNull()
    expect(Array.from(deck?.getAttribute('aStreet').array ?? [])).toEqual([
      -1.5, 6, 1.5, 6, 1.5, -6, -1.5, -6,
    ])
    expect(Array.from(deck?.getAttribute('position').array ?? [])).toEqual([
      -1.5, 0, 6, 1.5, 0, 6, 1.5, 0, -6, -1.5, 0, -6,
    ])
  })
})

describe('the road shader patch', () => {
  it('replaces includes that three’s standard material still has', () => {
    for (const include of STREET_INCLUDES.vertex) {
      expect(ShaderLib.standard.vertexShader).toContain(`#include <${include}>`)
    }
    for (const include of STREET_INCLUDES.fragment) {
      expect(ShaderLib.standard.fragmentShader).toContain(`#include <${include}>`)
    }
  })

  it('hooks its edits and uniforms into the standard shader', () => {
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: ShaderLib.standard.vertexShader,
      fragmentShader: ShaderLib.standard.fragmentShader,
    }
    const surface = roadSurface(uniforms(), null)
    expect(surface.key).toBe('road')
    surface.compile?.(shader as never)
    expect(shader.vertexShader).toContain('attribute vec2 aStreet;')
    expect(shader.vertexShader).toContain('vStreet = aStreet;')
    expect(shader.fragmentShader).toContain('varying vec2 vStreet;')
    expect(shader.fragmentShader).toContain('float roadPaint = 0.0;')
    expect(shader.fragmentShader).toContain('roughnessFactor = clamp( roughnessFactor - roadGloss')
    expect(shader.fragmentShader).toContain('roadReliefNormal( -vViewPosition, normal, roadD')
    expect(shader.uniforms.uRoadHalf).toBeDefined()
    for (const include of [...STREET_INCLUDES.vertex, ...STREET_INCLUDES.fragment]) {
      expect(`${shader.vertexShader}\n${shader.fragmentShader}`).toContain(`#include <${include}>`)
    }
  })
})

describe('the node (TSL) twin', () => {
  it('sets the standard node material’s colour, roughness and normal, and returns a strength', () => {
    const material = new MeshStandardNodeMaterial()
    const strength = roadNodes(material, uniforms())
    expect(material.colorNode).toBeTruthy()
    expect(material.roughnessNode).toBeTruthy()
    expect(material.normalNode).toBeTruthy()
    expect(strength).toBeTruthy()
  })

  it('takes each wheel path’s distance from its own line, as the GLSL does', () => {
    // GLSL: abs( abs( across ) - wheelAt * lw ). An abs straight around another abs means the
    // outer one closed too early, and the two wheel paths of a lane merge into one band.
    const material = new MeshStandardNodeMaterial()
    roadNodes(material, uniforms())
    type N = {
      isNode?: boolean
      isVarNode?: boolean
      node?: N
      method?: string
      aNode?: N
      getChildren?: () => Iterable<N>
    }
    // TSL keeps intermediate values in variables; look through them to the value itself.
    const value = (node?: N) => {
      let n = node
      while (n?.isVarNode) n = n.node
      return n
    }
    const seen = new Set<N>()
    let nested = 0
    const walk = (node: N | null | undefined) => {
      if (!node?.isNode || seen.has(node)) return
      seen.add(node)
      if (node.method === 'abs' && value(node.aNode)?.method === 'abs') nested++
      for (const child of node.getChildren?.() ?? []) walk(child)
    }
    for (const root of [material.colorNode, material.roughnessNode, material.normalNode])
      walk(root as unknown as N)
    expect(seen.size).toBeGreaterThan(50)
    expect(nested).toBe(0)
  })
})
