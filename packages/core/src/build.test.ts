import { describe, expect, it, vi } from 'vitest'
import {
  type Built,
  boundsOf,
  buildKey,
  buildOf,
  cachedBuild,
  lodOf,
  lodTier,
  recallBuild,
  rememberBuild,
  shapeGeometry,
  shapeKey,
} from './build'
import { DEFAULT_LUMINANCE } from './luminance'
import { DEFAULT_PALETTE } from './palette'
import type { Vec3 } from './types'

const ctx = { unit: 1, palette: DEFAULT_PALETTE }

describe('builds (#64)', () => {
  it('finds a component build, and nothing on a component without one', () => {
    const build = () => ({ parts: [] })
    expect(buildOf(Object.assign(() => null, { build }))).toBe(build)
    expect(buildOf(() => null)).toBeUndefined()
    expect(buildOf({ kind: 'composite', nodes: [] })).toBeUndefined()
  })

  it('shares one geometry per shape', () => {
    const a = shapeGeometry({ box: [1, 2, 3] })
    expect(shapeGeometry({ box: [1, 2, 3.0000001] })).toBe(a)
    expect(shapeGeometry({ box: [1, 2, 4] })).not.toBe(a)
    expect(shapeKey({ cylinder: [0.5, 0.5, 2] })).toBe('cylinder:0.5,0.5,2')
    const arrays = { position: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]) }
    const tri = shapeGeometry({ arrays })
    expect(shapeGeometry({ arrays })).toBe(tri)
    expect(tri.getAttribute('normal')).toBeDefined()
  })

  it('builds identical nodes once, placement aside', () => {
    const build = vi.fn((): Built => ({ parts: [] }))
    const one = cachedBuild('Thing', build, { size: 2, position: [0, 0, 0] }, ctx)
    const two = cachedBuild(
      'Thing',
      build,
      { size: 2, position: [9, 0, 9], rotation: [0, 1, 0] },
      ctx,
    )
    expect(two).toBe(one)
    expect(build).toHaveBeenCalledOnce()
    cachedBuild('Thing', build, { size: 3 }, ctx)
    cachedBuild('Thing', build, { size: 2 }, { ...ctx, unit: 2 })
    cachedBuild('Other', build, { size: 2 }, ctx)
    expect(build).toHaveBeenCalledTimes(4)
  })
})

describe('LOD tiers and footprints (#64)', () => {
  const spec = { simple: 20, none: 60 }

  it('picks a tier by distance, with hysteresis toward finer tiers', () => {
    expect(lodTier(spec, 10)).toBe('full')
    expect(lodTier(spec, 25)).toBe('simple')
    expect(lodTier(spec, 70)).toBe('none')
    // Coming back in, a node stays coarse until it is clearly nearer than the line.
    expect(lodTier(spec, 19, 'simple')).toBe('simple')
    expect(lodTier(spec, 17, 'simple')).toBe('full')
    expect(lodTier(spec, 58, 'none')).toBe('none')
    expect(lodTier(spec, 50, 'none')).toBe('simple')
  })

  it('scales distances, keeps everything full at scale 0 or without tiers', () => {
    expect(lodTier(spec, 25, 'full', 2)).toBe('full')
    expect(lodTier(spec, 25, 'full', 0.5)).toBe('simple')
    expect(lodTier(spec, 500, 'full', 0)).toBe('full')
    expect(lodTier(undefined, 500)).toBe('full')
    expect(lodTier({ none: 30 }, 25)).toBe('full')
    expect(lodTier({ none: 30 }, 35)).toBe('none')
  })

  it('reads declared tiers and bounds off a component', () => {
    const Thing = Object.assign(() => null, {
      lod: spec,
      bounds: (p: Record<string, unknown>) => [Number(p.length ?? 1), 1, 0.5] as Vec3,
    })
    expect(lodOf(Thing)).toBe(spec)
    expect(lodOf(() => null)).toBeUndefined()
    expect(boundsOf(Thing, { length: 3 })).toEqual([3, 1, 0.5])
    expect(boundsOf(Object.assign(() => null, { bounds: [2, 2, 2] }))).toEqual([2, 2, 2])
    expect(boundsOf(() => null)).toBeUndefined()
  })

  it('keys a simple tier apart from the full build', () => {
    const props = { size: 2, position: [1, 0, 1] }
    expect(buildKey('Thing', props, ctx)).toBe(buildKey('Thing', { size: 2 }, ctx))
    // A world's luminance levels change what a glow is drawn at, so they key the build too.
    const lamp = { ...DEFAULT_LUMINANCE, lamp: 3 }
    expect(buildKey('Thing', props, { ...ctx, luminance: DEFAULT_LUMINANCE })).toBe(
      buildKey('Thing', props, ctx),
    )
    expect(buildKey('Thing', props, { ...ctx, luminance: lamp })).not.toBe(
      buildKey('Thing', props, ctx),
    )
    expect(buildKey('Thing', props, { ...ctx, lod: 'full' })).toBe(buildKey('Thing', props, ctx))
    expect(buildKey('Thing', props, { ...ctx, lod: 'simple' })).not.toBe(
      buildKey('Thing', props, ctx),
    )
    const built: Built = { parts: [] }
    rememberBuild('remembered', built)
    expect(recallBuild('remembered')).toBe(built)
  })

  it('builds a torus shape', () => {
    const torus = shapeGeometry({ torus: [0.3, 0.02, 6, 14] })
    expect(torus.type).toBe('TorusGeometry')
    expect(shapeGeometry({ torus: [0.3, 0.02, 6, 14] })).toBe(torus)
  })
})
