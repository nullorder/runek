import type { BufferAttribute } from 'three'
import { describe, expect, it } from 'vitest'
import { distanceOfStep, stepAt, WARP, warp, warpedPlane } from './nearMesh'
import { LOD_FAR_SAMPLES, LOD_NEAR_SAMPLES, lodWeight, resolveWaves } from './surfaces/gerstner'

/** `Ocean`'s default patch: 400 units a side in 160 steps, which is what the warp has to beat. */
const SIZE: [number, number] = [400, 400]
const HALF = SIZE[0] / 2
const SEGMENTS = 160
const COUNT = SEGMENTS + 1

/** The warp coordinate of a distance (m) out from the centre: `warp` inverted for a positive one. */
function warpCoordinate(metres: number, half = HALF, k = WARP): number {
  return metres === 0 ? 0 : Math.log(1 + (metres * (Math.exp(k) - 1)) / half) / k
}

describe('the warp', () => {
  it('spans the patch at its ends, is zero at the centre and symmetric', () => {
    expect(warp(-1, HALF)).toBeCloseTo(-HALF, 9)
    expect(warp(0, HALF)).toBe(0)
    expect(warp(1, HALF)).toBeCloseTo(HALF, 9)
    expect(warp(0.37, HALF)).toBeCloseTo(-warp(-0.37, HALF), 12)
    // Strictly increasing, so a quad never folds over itself.
    let last = -Infinity
    for (let i = 0; i <= 400; i++) {
      const value = warp(-1 + i / 200, HALF)
      expect(value).toBeGreaterThan(last)
      last = value
    }
  })

  it('thins out with distance: ~0.13 m between vertices at the camera, ~11 m at the rim', () => {
    expect(stepAt(0, HALF, SEGMENTS)).toBeCloseTo(0.126, 2)
    expect(stepAt(1, HALF, SEGMENTS)).toBeCloseTo(11.38, 1)
    expect(stepAt(warpCoordinate(100), HALF, SEGMENTS)).toBeCloseTo(5.75, 1)
    // What a uniform grid would have been, and the detail that buys instead.
    const uniform = SIZE[0] / SEGMENTS
    expect(stepAt(0, HALF, SEGMENTS) * 15).toBeLessThan(uniform)
    // A vertex interval's own step grows with its distance from the centre, either side of it.
    let last = 0
    for (let t = 0; t <= 1; t += 0.1) {
      const step = stepAt(t, HALF, SEGMENTS)
      expect(step).toBeGreaterThan(last)
      last = step
    }
    for (const t of [0.15, 0.4, 0.85]) {
      expect(stepAt(-t, HALF, SEGMENTS)).toBeCloseTo(stepAt(t, HALF, SEGMENTS), 12)
    }
  })

  it('has `stepAt` as the warp’s own difference quotient, and `distanceOfStep` as its inverse', () => {
    for (const t of [-0.95, -0.6, -0.2, 0, 0.1, 0.5, 0.9]) {
      const h = 1e-6
      const measured = ((warp(t + h, HALF) - warp(t, HALF)) / h) * (2 / SEGMENTS)
      expect(stepAt(t, HALF, SEGMENTS)).toBeCloseTo(Math.abs(measured), 2)
    }
    for (const spacing of [stepAt(0, HALF, SEGMENTS), 1, 3, stepAt(1, HALF, SEGMENTS)]) {
      const at = distanceOfStep(spacing, HALF, SEGMENTS)
      expect(stepAt(warpCoordinate(at), HALF, SEGMENTS)).toBeCloseTo(spacing, 2)
    }
  })

  it('gives the swell’s LOD window the spacing its rule assumes', () => {
    // A wave starts to fade by the time the grid is down to six samples a wavelength, and is gone
    // by the time it is down to 2.5: never later, on any size or segment count.
    for (const [half, segments] of [
      [HALF, SEGMENTS],
      [HALF, 64],
      [400, SEGMENTS],
    ] as const) {
      for (const length of [5, 9, 12, 49.36537, 110.21436]) {
        const [wave] = resolveWaves(
          [{ length, direction: 0, amplitude: 0.1 }],
          { unit: 1, waveHeight: 1 },
          {
            half,
            segments,
            warped: true,
          },
        )
        const near = distanceOfStep(length / LOD_NEAR_SAMPLES, half, segments)
        const far = distanceOfStep(length / LOD_FAR_SAMPLES, half, segments)
        if (stepAt(1, half, segments) <= length / LOD_NEAR_SAMPLES) {
          expect(lodWeight(wave, half * Math.SQRT2), `${length} m on ${half}/${segments}`).toBe(1)
          continue
        }
        expect(wave.near).toBeLessThanOrEqual(near + 1e-9)
        expect(lodWeight(wave, far + 1e-6), `${length} m on ${half}/${segments}`).toBe(0)
      }
    }
    // The default sea's swells are carried out to the rim of the default patch; only its 49 m chop
    // fades, ~144 m out, under the haze.
    for (const length of [110.21436, 100.30333]) {
      const [wave] = resolveWaves([{ length, direction: 0, amplitude: 0.25 }], {
        unit: 1,
        waveHeight: 1,
      })
      expect(lodWeight(wave, HALF * Math.SQRT2)).toBe(1)
    }
    const [chop] = resolveWaves([{ length: 49.36537, direction: 0, amplitude: 0.125 }], {
      unit: 1,
      waveHeight: 1,
    })
    expect(chop.near).toBeGreaterThan(140)
  })
})

describe('the near mesh', () => {
  const geometry = warpedPlane(SIZE, SEGMENTS)
  const position = geometry.getAttribute('position')
  const index = geometry.getIndex() as BufferAttribute

  it('is the grid the shader is told it is: (segments + 1)² vertices, segments² quads, facing up', () => {
    expect(position.count).toBe(COUNT * COUNT)
    expect(index.count).toBe(SEGMENTS * SEGMENTS * 6)
    let flat = true
    for (let i = 0; i < position.count; i++) flat &&= position.getZ(i) === 0
    expect(flat).toBe(true)
    let maxIndex = 0
    for (let i = 0; i < index.count; i++) maxIndex = Math.max(maxIndex, index.getX(i))
    expect(maxIndex).toBeLessThan(position.count)
    // Wound counter-clockwise seen from the plane's own +z, so the mesh's -90° turn about x shows
    // three the front face: every triangle's own normal points +z. Sampled all over the grid.
    let worst = Infinity
    for (let t = 0; t < index.count; t += 3 * 211) {
      const [i0, i1, i2] = [index.getX(t), index.getX(t + 1), index.getX(t + 2)]
      expect(new Set([i0, i1, i2]).size).toBe(3)
      const ax = position.getX(i0)
      const ay = position.getY(i0)
      const z =
        (position.getX(i1) - ax) * (position.getY(i2) - ay) -
        (position.getY(i1) - ay) * (position.getX(i2) - ax)
      worst = Math.min(worst, z)
    }
    expect(worst).toBeGreaterThan(0)
  })

  it('is inside the patch and dense at its centre', () => {
    let min = Infinity
    let max = -Infinity
    let nearCentre = 0
    for (let i = 0; i < position.count; i++) {
      const [x, y] = [position.getX(i), position.getY(i)]
      min = Math.min(min, x, y)
      max = Math.max(max, x, y)
      if (Math.hypot(x, y) < 10) nearCentre++
    }
    expect(min).toBeCloseTo(-HALF, 6)
    expect(max).toBeCloseTo(HALF, 6)
    // A uniform 2.5 m grid would hold 16 vertices within 10 m of the centre; the warp holds hundreds.
    expect(nearCentre).toBeGreaterThan(200)
    const centre = (SEGMENTS / 2) * COUNT + SEGMENTS / 2
    const step = position.getX(centre + 1) - position.getX(centre)
    expect(step).toBeGreaterThan(stepAt(0, HALF, SEGMENTS) * 0.9)
    expect(step).toBeLessThan(0.2)
    expect(geometry.boundingSphere?.radius).toBeCloseTo(Math.hypot(HALF, HALF), 2)
  })

  it('puts its vertices where `warp` says, and keeps a rectangular patch rectangular', () => {
    for (const [i, j] of [
      [0, 0],
      [1, 1],
      [SEGMENTS / 2, SEGMENTS / 2],
      [SEGMENTS, 3],
      [COUNT - 1, COUNT - 1],
    ] as Array<[number, number]>) {
      const at = j * COUNT + i
      expect(position.getX(at)).toBeCloseTo(warp(-1 + (2 * i) / SEGMENTS, HALF), 5)
      expect(position.getY(at)).toBeCloseTo(warp(-1 + (2 * j) / SEGMENTS, HALF), 5)
    }
    const [w, d] = [120, 52]
    const wide = warpedPlane([w, d], SEGMENTS)
    const widePosition = wide.getAttribute('position')
    const corner = COUNT * COUNT - 1
    expect(widePosition.getX(corner)).toBeCloseTo(w / 2, 4)
    expect(widePosition.getY(corner)).toBeCloseTo(d / 2, 4)
  })
})
