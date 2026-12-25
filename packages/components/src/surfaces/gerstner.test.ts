import { describe, expect, it } from 'vitest'
import { distanceOfStep, stepAt, WARP } from '../nearMesh'
import {
  DEFAULT_WAVES,
  displacedAt,
  GERSTNER_GLSL,
  GERSTNER_UNIFORMS,
  heightAt,
  INVERSE_TOLERANCE,
  inverseAt,
  LOD_FAR_SAMPLES,
  LOD_NEAR_SAMPLES,
  lodWeight,
  MAX_SLOPE,
  MAX_WAVES,
  normalAt,
  type OceanWave,
  resolveWaves,
  type SeaWave,
  seaAmplitude,
  seaSlope,
  writeWaveSlots,
} from './gerstner'
import { type Swell, swellAt } from './water'

/** The sea the shader wrote before this change, for the default to be measured against. */
const TODAY: Swell = { freq: [0.045, 0.035, 0.018, 0.06, 0.09], chop: 1.4 }

/** `Ocean`'s default `waveHeight`, the multiplier on every amplitude. */
const WAVE_HEIGHT = 0.4

const defaultSea = () => resolveWaves(DEFAULT_WAVES, { unit: 1, waveHeight: WAVE_HEIGHT })

/** A sea steep enough that its crests lean hard: three short waves at half their steepness. */
const STEEP: OceanWave[] = [
  { length: 12, direction: 0, amplitude: 0.5, steepness: 0.5 },
  { length: 9, direction: 110, amplitude: 0.4, steepness: 0.5 },
  { length: 7, direction: -60, amplitude: 0.3, steepness: 0.45 },
]

const rms = (height: (x: number, z: number) => number) => {
  let sum = 0
  let n = 0
  for (let i = 0; i < 160; i++) {
    for (let j = 0; j < 160; j++) {
      const value = height(i * 5 - 400, j * 5 - 400)
      sum += value * value
      n++
    }
  }
  return Math.sqrt(sum / n)
}

/**
 * The energy-weighted mean wavelength of a height field, measured the same way for both seas: a
 * coarse 2-D periodogram over a patch of water, over a spread of directions. Its peak is the
 * wavelength the eye would call the swell's own.
 */
function meanWavelength(height: (x: number, z: number) => number) {
  const SPAN = 512
  const N = 32
  const samples: Array<[number, number]> = []
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      samples.push([(i + 0.5) * (SPAN / N) - SPAN / 2, (j + 0.5) * (SPAN / N) - SPAN / 2])
    }
  }
  const values = samples.map(([x, z]) => height(x, z))
  let total = 0
  let weighted = 0
  for (let length = 20; length <= 400; length *= 1.12) {
    const k = (2 * Math.PI) / length
    let energy = 0
    for (let degrees = 0; degrees < 180; degrees += 10) {
      const angle = (degrees * Math.PI) / 180
      let re = 0
      let im = 0
      for (let s = 0; s < values.length; s++) {
        const [x, z] = samples[s]
        const phase = k * (Math.cos(angle) * x + Math.sin(angle) * z)
        re += values[s] * Math.cos(phase)
        im += values[s] * Math.sin(phase)
      }
      energy += re * re + im * im
    }
    total += energy
    weighted += energy * length
  }
  return weighted / total
}

describe('the default sea', () => {
  it('is the sea the shader drew before, from its own expansion into travelling waves', () => {
    // Each sine product is two plane waves, and the phases are the cos-to-sin shift, so at t = 0
    // the sum is the old surface to the last digit the lengths are rounded to.
    const sea = defaultSea()
    let worst = 0
    for (let i = 0; i < 40; i++) {
      for (let j = 0; j < 40; j++) {
        const x = i * 13.7 - 260
        const z = j * 11.3 - 210
        worst = Math.max(
          worst,
          Math.abs(displacedAt(sea, [x, z], 0)[1] - swellAt(TODAY, x, z, 0) * WAVE_HEIGHT),
        )
      }
    }
    expect(worst).toBeLessThan(1e-6)
  })

  it('keeps that sea’s height and size as the waves run: RMS and dominant wavelength within 15%', () => {
    const sea = defaultSea()
    const today = (t: number) => Math.abs(rms((x, z) => swellAt(TODAY, x, z, t) * WAVE_HEIGHT))
    const mine = (t: number) => rms((x, z) => displacedAt(sea, [x, z], t)[1])
    for (const t of [0, 1.3, 7.1, 11.9]) {
      expect(mine(t)).toBeGreaterThan(today(t) * 0.85)
      expect(mine(t)).toBeLessThan(today(t) * 1.15)
    }
    for (const t of [0, 7.1]) {
      const dominant = meanWavelength((x, z) => swellAt(TODAY, x, z, t) * WAVE_HEIGHT)
      const ours = meanWavelength((x, z) => displacedAt(sea, [x, z], t)[1])
      expect(ours).toBeGreaterThan(dominant * 0.85)
      expect(ours).toBeLessThan(dominant * 1.15)
    }
  })

  it('is five waves, all inside the eight the shader carries', () => {
    expect(DEFAULT_WAVES.length).toBeLessThanOrEqual(MAX_WAVES)
    expect(defaultSea()).toHaveLength(DEFAULT_WAVES.length)
    // The old sea was two 110 m and two 100 m swells and a 49 m chop, and it still is.
    expect(defaultSea().map((wave) => Math.round(wave.k * 1e6))).toEqual(
      [0.057009, 0.057009, 0.062642, 0.062642, 0.127279].map((k) => Math.round(k * 1e6)),
    )
  })
})

describe('resolving the `waves` prop', () => {
  it('reads lengths in units, directions in degrees and speeds off deep water', () => {
    const [wave] = resolveWaves(
      [{ length: 10, direction: 90, amplitude: 1, steepness: 0.3, phase: 1.2 }],
      { unit: 2, waveHeight: 0.5 },
    )
    // 10 units at 2 m a unit: a 20 m length, so k = 2π/20 and ω = √(g k).
    expect(wave.k).toBeCloseTo((2 * Math.PI) / 20, 12)
    expect(wave.omega).toBeCloseTo(Math.sqrt(9.81 * ((2 * Math.PI) / 20)), 12)
    // 90 degrees runs toward -Z, the way `rotation` turns +X about +Y; the amplitude is the
    // prop's, in metres, times waveHeight.
    expect(wave.dx).toBeCloseTo(0, 12)
    expect(wave.dz).toBeCloseTo(-1, 12)
    expect(wave.amplitude).toBeCloseTo(1, 12)
    expect(wave.phase).toBeCloseTo(1.2, 12)
    expect(wave.steepness).toBeCloseTo(0.3, 12)
    const scaled = resolveWaves([{ length: 10, direction: 0, amplitude: 1 }], {
      unit: 1,
      waveHeight: 0.25,
    })
    expect(scaled[0].amplitude).toBeCloseTo(0.25, 12)
  })

  it('is a gentle 0.4 steepness and no phase by default, and drops the waves past the eighth', () => {
    const sea = resolveWaves([{ length: 20, direction: 0, amplitude: 1 }], {
      unit: 1,
      waveHeight: 1,
    })
    expect(sea[0].steepness).toBeCloseTo(0.4, 12)
    expect(sea[0].phase).toBe(0)
    const many = Array.from({ length: 12 }, (_, i) => ({
      length: 40 + i,
      direction: 30,
      amplitude: 0.1,
    }))
    const resolved = resolveWaves(many, { unit: 1, waveHeight: 1 })
    expect(resolved).toHaveLength(MAX_WAVES)
    expect(resolved.map((wave) => wave.amplitude)).toEqual(many.slice(0, MAX_WAVES).map(() => 0.1))
  })

  it('fades a wave out of the near mesh where its grid gets too coarse to carry it', () => {
    // The default mesh, 400 m a side in 160 steps, for a 5-unit wave at unit 2: 10 m long.
    const [wave] = resolveWaves([{ length: 5, direction: 0, amplitude: 0.2 }], {
      unit: 2,
      waveHeight: 1,
    })
    const half = 400
    expect(wave.near).toBeCloseTo(distanceOfStep(10 / LOD_NEAR_SAMPLES, half, 160), 9)
    expect(wave.far).toBeCloseTo(distanceOfStep(10 / LOD_FAR_SAMPLES, half, 160), 9)
    expect(lodWeight(wave, 0)).toBe(1)
    expect(lodWeight(wave, wave.near)).toBe(1)
    expect(lodWeight(wave, wave.far)).toBe(0)
    expect(lodWeight(wave, 1e6)).toBe(0)
    expect(lodWeight(wave, Number.POSITIVE_INFINITY)).toBe(1)
    let last = 1
    for (let dist = 0; dist <= 400; dist += 5) {
      const weight = lodWeight(wave, dist)
      expect(weight).toBeLessThanOrEqual(last + 1e-12)
      last = weight
    }
    // The fade is a smoothstep: half way along, it is half way down.
    expect(lodWeight(wave, (wave.near + wave.far) / 2)).toBeCloseTo(0.5, 12)
  })

  it('has a short wave gone from the default mesh before its grid drops below 2.5 samples a wavelength', () => {
    // A 9 m wave: the default mesh's vertices are 1.5 m apart ~24 m out and 3.6 m ~62 m out.
    const [wave] = resolveWaves([{ length: 9, direction: 0, amplitude: 0.2 }], {
      unit: 1,
      waveHeight: 1,
    })
    const step = (metres: number) =>
      stepAt(Math.log(1 + (metres * (Math.exp(WARP) - 1)) / 200) / WARP, 200, 160)
    expect(step(wave.near)).toBeCloseTo(9 / LOD_NEAR_SAMPLES, 6)
    expect(step(wave.far)).toBeCloseTo(9 / LOD_FAR_SAMPLES, 6)
    expect(lodWeight(wave, 78)).toBe(0)
  })

  it('reads the fade off the mesh it is given: fewer segments fade a wave sooner', () => {
    const waves = [{ length: 49.36537, direction: 0, amplitude: 0.2 }]
    const scale = { unit: 1, waveHeight: 1 }
    const [fine] = resolveWaves(waves, scale, { half: 200, segments: 160, warped: true })
    const [coarse] = resolveWaves(waves, scale, { half: 200, segments: 64, warped: true })
    expect(coarse.near).toBeLessThan(fine.near)
    expect(coarse.near).toBeCloseTo(distanceOfStep(49.36537 / LOD_NEAR_SAMPLES, 200, 64), 9)
    expect(lodWeight(coarse, 150)).toBe(0)
  })

  it('never fades a wave the grid carries out to its rim', () => {
    const [swell] = resolveWaves([{ length: 110.21436, direction: 0, amplitude: 0.25 }], {
      unit: 1,
      waveHeight: 1,
    })
    // At the rim of the default mesh the vertices are ~11.4 m apart: six a wavelength and more.
    expect(stepAt(1, 200, 160)).toBeLessThan(110.21436 / LOD_NEAR_SAMPLES)
    for (const dist of [0, 150, 200, 200 * Math.SQRT2]) expect(lodWeight(swell, dist)).toBe(1)
  })

  it('carries a wave everywhere or nowhere on a pinned ocean, whose grid is evenly spaced', () => {
    // 400 m in 160 steps: a vertex every 2.5 m, at the camera as at the rim.
    const grid = { half: 200, segments: 160, warped: false }
    const scale = { unit: 1, waveHeight: 1 }
    const [held] = resolveWaves([{ length: 20, direction: 0, amplitude: 0.2 }], scale, grid)
    const [lost] = resolveWaves([{ length: 5, direction: 0, amplitude: 0.2 }], scale, grid)
    for (const dist of [0, 10, 100, 280]) {
      expect(lodWeight(held, dist)).toBe(1)
      expect(lodWeight(lost, dist)).toBe(0)
    }
  })
})

describe('the wave slots the shaders read', () => {
  const slot = () => {
    const v = { x: 9, y: 9, z: 9, w: 9 }
    return Object.assign(v, {
      set(x: number, y: number, z: number, w: number) {
        Object.assign(v, { x, y, z, w })
      },
    })
  }
  const slots = () => ({
    uWaveDir: { value: Array.from({ length: MAX_WAVES }, slot) },
    uWaveAmp: { value: Array.from({ length: MAX_WAVES }, slot) },
    uWaveFade: { value: Array.from({ length: MAX_WAVES }, slot) },
    uWaveCount: { value: 9 },
  })

  it('carries each wave in its slot, fade window included', () => {
    const sea = resolveWaves(DEFAULT_WAVES, { unit: 1, waveHeight: 1 })
    const u = slots()
    writeWaveSlots(u, sea)
    expect(u.uWaveCount.value).toBe(sea.length)
    sea.forEach((wave, i) => {
      expect(u.uWaveDir.value[i]).toMatchObject({
        x: wave.dx,
        y: wave.dz,
        z: wave.k,
        w: wave.omega,
      })
      expect(u.uWaveAmp.value[i]).toMatchObject({ x: wave.amplitude, y: wave.steepness })
      expect(u.uWaveFade.value[i]).toMatchObject({ x: wave.near, y: wave.far })
    })
  })

  it('leaves the unused slots still, with a fade smoothstep can evaluate', () => {
    // The node shader runs every slot, not only the first uWaveCount; smoothstep with equal
    // edges is undefined, and its distance is 0 right under the camera.
    const sea = resolveWaves(DEFAULT_WAVES.slice(0, 2), { unit: 1, waveHeight: 1 })
    const u = slots()
    writeWaveSlots(u, sea)
    for (let i = sea.length; i < MAX_WAVES; i++) {
      expect(u.uWaveAmp.value[i].x, `slot ${i} amplitude`).toBe(0)
      const fade = u.uWaveFade.value[i]
      expect(fade.y, `slot ${i} fade`).toBeGreaterThan(fade.x)
    }
  })
})

describe('the steepness clamp', () => {
  const tooSteep: OceanWave[] = [
    { length: 10, direction: 0, amplitude: 1, steepness: 1 },
    { length: 8, direction: 80, amplitude: 0.8, steepness: 1 },
    { length: 6, direction: -40, amplitude: 0.6, steepness: 1 },
  ]
  const sea = resolveWaves(tooSteep, { unit: 1, waveHeight: 1 })

  it('scales every steepness down together until the sum can no longer fold', () => {
    expect(seaSlope(sea)).toBeLessThanOrEqual(MAX_SLOPE + 1e-12)
    expect(seaSlope(sea)).toBeCloseTo(MAX_SLOPE, 9)
    // The proportion between the waves is the one asked for, and nothing else moved.
    expect(sea[1].steepness / sea[0].steepness).toBeCloseTo(1, 12)
    expect(sea.map((wave) => wave.amplitude)).toEqual(tooSteep.map((wave) => wave.amplitude))
    expect(sea.map((wave) => wave.k)).toEqual(tooSteep.map((wave) => (2 * Math.PI) / wave.length))
  })

  it('keeps the surface from folding over itself: its Jacobian stays positive', () => {
    const at = (x: number, z: number) => displacedAt(sea, [x, z], 0)
    let worst = Infinity
    for (let i = 0; i < 60; i++) {
      for (let j = 0; j < 60; j++) {
        const [x, z] = [i * 0.7, j * 0.7]
        const delta = 1e-4
        const [xp, , zp] = at(x + delta, z)
        const [xm, , zm] = at(x - delta, z)
        const [xq, , zq] = at(x, z + delta)
        const [xr, , zr] = at(x, z - delta)
        const det =
          ((xp - xm) / (2 * delta)) * ((zq - zr) / (2 * delta)) -
          ((xq - xr) / (2 * delta)) * ((zp - zm) / (2 * delta))
        worst = Math.min(worst, det)
      }
    }
    expect(worst).toBeGreaterThan(0)
    // And the normal stays up: a folded surface would turn its tangents' cross over.
    for (let i = 0; i < 40; i++) {
      for (let j = 0; j < 40; j++) {
        expect(normalAt(sea, [i * 1.1, j * 1.3], 0)[1]).toBeGreaterThan(0)
      }
    }
  })
})

describe('the analytic normal', () => {
  const angle = (a: readonly number[], b: readonly number[]) =>
    (Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180) / Math.PI

  /** The displaced surface's normal by a fine central difference of `displacedAt`. */
  function numeric(sea: readonly SeaWave[], x: number, z: number, t: number, delta = 1e-3) {
    const at = (px: number, pz: number) => displacedAt(sea, [px, pz], t)
    const [xp, yp, zp] = at(x + delta, z)
    const [xm, ym, zm] = at(x - delta, z)
    const [xq, yq, zq] = at(x, z + delta)
    const [xr, yr, zr] = at(x, z - delta)
    const tx = [(xp - xm) / (2 * delta), (yp - ym) / (2 * delta), (zp - zm) / (2 * delta)]
    const tz = [(xq - xr) / (2 * delta), (yq - yr) / (2 * delta), (zq - zr) / (2 * delta)]
    const n = [
      tz[1] * tx[2] - tz[2] * tx[1],
      tz[2] * tx[0] - tz[0] * tx[2],
      tz[0] * tx[1] - tz[1] * tx[0],
    ]
    const length = Math.hypot(n[0], n[1], n[2])
    return n.map((value) => value / length)
  }

  it('is the surface’s own normal, to well under a degree, for the default and a steep sea', () => {
    for (const sea of [defaultSea(), resolveWaves(STEEP, { unit: 1, waveHeight: 1 })]) {
      let worst = 0
      for (let i = 0; i < 20; i++) {
        for (let j = 0; j < 20; j++) {
          const [x, z, t] = [i * 3.3 - 30, j * 2.9 - 25, i * 0.7]
          worst = Math.max(worst, angle(normalAt(sea, [x, z], t), numeric(sea, x, z, t)))
        }
      }
      expect(worst).toBeLessThan(0.5)
    }
  })

  it('stays up, and tilts with the sea: a hair for the default swell, hard for a steep one', () => {
    const tilt = (sea: readonly SeaWave[]) => {
      let steepest = 0
      for (let x = 0; x < 300; x += 2.5) {
        for (let z = -60; z <= 60; z += 6) {
          for (const t of [0, 1.7, 4.3]) {
            const n = normalAt(sea, [x, z], t)
            expect(n[1]).toBeGreaterThan(0.3)
            steepest = Math.max(steepest, (Math.acos(Math.min(1, n[1])) * 180) / Math.PI)
          }
        }
      }
      return steepest
    }
    // The sea this default reproduces was a very gentle one: its normals never lean two degrees.
    expect(tilt(defaultSea())).toBeLessThan(2)
    expect(tilt(defaultSea())).toBeGreaterThan(0)
    // Short steep waves do lean, and the surface never turns inside out doing it.
    expect(tilt(resolveWaves(STEEP, { unit: 1, waveHeight: 1 }))).toBeGreaterThan(20)
  })
})

describe('the inverse (the height a swimmer rides)', () => {
  const grid = function* () {
    for (let i = 0; i < 12; i++) {
      for (let j = 0; j < 12; j++) {
        for (const t of [0, 0.9, 3.7]) yield [i * 7.3 - 40, j * 6.1 - 35, t] as const
      }
    }
  }

  it('lands on the parameter point whose displaced x and z are the point asked for', () => {
    for (const sea of [defaultSea(), resolveWaves(STEEP, { unit: 1, waveHeight: 1 })]) {
      for (const [x, z, t] of grid()) {
        const { q, residual } = inverseAt(sea, x, z, t)
        expect(residual).toBeLessThan(1e-3)
        const [px, , pz] = displacedAt(sea, q, t)
        expect(Math.hypot(px - x, pz - z)).toBeCloseTo(residual, 12)
      }
    }
  })

  it('returns the height of the surface it found, not the height at (x, z)', () => {
    const sea = defaultSea()
    const { q } = inverseAt(sea, 7.5, -3.25, 1.1)
    expect(heightAt(sea, 7.5, -3.25, 1.1)).toBeCloseTo(displacedAt(sea, q, 1.1)[1], 12)
  })

  it('matters: without it, a steep sea’s height at a point is off by more than the tolerance', () => {
    const sea = resolveWaves(STEEP, { unit: 1, waveHeight: 1 })
    let worst = 0
    for (const [x, z, t] of grid()) {
      worst = Math.max(worst, Math.abs(displacedAt(sea, [x, z], t)[1] - heightAt(sea, x, z, t)))
    }
    expect(worst).toBeGreaterThan(10 * INVERSE_TOLERANCE)
    // The gentler default sea leans far less, but the inverse is still what is drawn.
    const gentle = defaultSea()
    let gentleWorst = 0
    for (const [x, z, t] of grid()) {
      gentleWorst = Math.max(
        gentleWorst,
        Math.abs(displacedAt(gentle, [x, z], t)[1] - heightAt(gentle, x, z, t)),
      )
    }
    expect(gentleWorst).toBeLessThan(worst)
  })

  it('is the near mesh’s own share of the swell when it is given a distance', () => {
    const sea = defaultSea()
    const near = heightAt(sea, 10, 10, 0.4, 0)
    const whole = heightAt(sea, 10, 10, 0.4)
    // Nothing has faded at the camera: the same surface.
    expect(near).toBeCloseTo(whole, 12)
    // A short wave far from the camera has faded out of the geometry, but not out of the shading.
    const chop = resolveWaves([{ length: 5, direction: 0, amplitude: 0.3 }], {
      unit: 1,
      waveHeight: 1,
    })
    expect(heightAt(chop, 2.5, 0, 0.3, 200)).toBeCloseTo(0, 12)
    expect(Math.abs(heightAt(chop, 2.5, 0, 0.3))).toBeGreaterThan(0.1)
  })
})

describe('the GLSL is that same sum', () => {
  it('carries the waves as eight uniform slots and a count, so one program serves every sea', () => {
    expect(GERSTNER_UNIFORMS).toContain('#define MAX_WAVES 8')
    for (const name of ['uWaveDir', 'uWaveAmp', 'uWaveFade']) {
      expect(GERSTNER_UNIFORMS).toContain(`uniform vec4 ${name}[MAX_WAVES]`)
    }
    expect(GERSTNER_UNIFORMS).toContain('uniform float uWaveCount')
    // The whole sum and the near mesh's faded share are separate entry points, and only the
    // geometry's share fades.
    for (const fn of [
      'float waveH(',
      'float waveLodH(',
      'vec2 waveShift(',
      'void waveJacobian(',
      'vec3 waveNormal(',
    ]) {
      expect(GERSTNER_GLSL).toContain(fn)
    }
    const full = GERSTNER_GLSL.slice(
      GERSTNER_GLSL.indexOf('float waveH('),
      GERSTNER_GLSL.indexOf('float waveLodH('),
    )
    expect(full).not.toContain('waveFade')
    expect(GERSTNER_GLSL).toMatch(/cos\(wavePhase\(i, q, t\)\) \* waveFade\(i, dist\)/)
    expect(GERSTNER_GLSL).toMatch(/float\(i\) >= uWaveCount\) break;/)
    // The Gerstner pinch is the negative sine the TS shift uses, and the normal comes from the
    // surface's own tangents rather than a finite difference.
    expect(GERSTNER_GLSL).toContain('-uWaveAmp[i].y * uWaveAmp[i].x * sin(wavePhase(i, q, t))')
    expect(GERSTNER_GLSL).toContain('normalize(cross(tz, tx))')
    expect(GERSTNER_GLSL).not.toContain('eps')
  })

  it('agrees with the TS: sum, shift and normal, at a point of the default sea', () => {
    // The GLSL cannot be run here, so it is checked against the source it mirrors: same arrays,
    // same terms, same signs.
    expect(GERSTNER_GLSL).toContain('h += uWaveAmp[i].x * cos(wavePhase(i, q, t));')
    expect(GERSTNER_GLSL).toContain('shift += uWaveDir[i].xy * (-uWaveAmp[i].y * uWaveAmp[i].x')
    expect(GERSTNER_GLSL).toContain('ddx += -qa * c * vec2(d.x * d.x, d.x * d.y);')
    expect(GERSTNER_GLSL).toContain('ddz += -qa * c * vec2(d.y * d.x, d.y * d.y);')
    expect(GERSTNER_GLSL).toContain('dh += -ak * s * d;')
    // The TS and the GLSL must agree on what a wave of the default sea is.
    const sea = defaultSea()
    expect(seaAmplitude(sea)).toBeCloseTo(1.125 * WAVE_HEIGHT, 12)
    expect(seaSlope(sea)).toBeLessThan(MAX_SLOPE)
  })
})
