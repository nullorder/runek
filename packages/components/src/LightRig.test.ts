import { sunState } from '@runek/core'
import { describe, expect, it } from 'vitest'
import { lightLevels } from './LightRig'

// What the rig produced before it took night options, pinned so that passing none changes nothing.
const TODAY = {
  day: { hours: 12, color: '#fff4e0', intensity: 1.7, ambient: 0.4, hemisphere: 0.7 },
  dusk: {
    hours: 17.5,
    color: '#ffa975',
    intensity: 0.48273666910807217,
    ambient: 0.20871576228841135,
    hemisphere: 0.3087367864990232,
  },
  night: { hours: 23, color: '#9fb2e6', intensity: 0.08, ambient: 0.1, hemisphere: 0.15 },
}

describe('lightLevels', () => {
  it.each(Object.entries(TODAY))('keeps %s as it was with no options', (_, t) => {
    const sun = sunState(t.hours)
    const levels = lightLevels(sun, {})
    expect(levels.position).toEqual(sun.position)
    expect(levels.color).toBe(t.color)
    expect(levels.intensity).toBeCloseTo(t.intensity, 12)
    expect(levels.ambient).toBeCloseTo(t.ambient, 12)
    expect(levels.hemisphere).toBeCloseTo(t.hemisphere, 12)
    expect(levels.ambientColor).toBeUndefined()
  })

  it('lights the night from the moon, at a strength that follows its light', () => {
    const sun = sunState(23)
    const dim = lightLevels(sun, { moon: { direction: [0, 0.6, 0.8], light: 0 } })
    const full = lightLevels(sun, { moon: { direction: [0, 0.6, 0.8], light: 1 } })
    expect(full.position).toEqual([0, 60, 80])
    expect(full.color).toBe(TODAY.night.color)
    expect(dim.intensity).toBeCloseTo(0.06, 12)
    expect(full.intensity).toBeCloseTo(0.46, 12)
  })

  it('leaves the day alone when a moon is given', () => {
    for (const t of [TODAY.day, TODAY.dusk]) {
      const sun = sunState(t.hours)
      const withMoon = lightLevels(sun, { moon: { direction: [0, 1, 0], light: 1 } })
      expect(withMoon).toEqual(lightLevels(sun, {}))
    }
  })

  it('lets an explicit sun prop win over the moon', () => {
    const levels = lightLevels(sunState(23), {
      sunPosition: [1, 2, 3],
      sunIntensity: 0.9,
      moon: { direction: [0, 1, 0], light: 1 },
    })
    expect(levels.position).toEqual([1, 2, 3])
    expect(levels.intensity).toBe(0.9)
  })

  it('passes the ambient colour and hemisphere intensity through, at any hour', () => {
    for (const hours of [12, 23]) {
      const levels = lightLevels(sunState(hours), {
        ambientColor: '#334466',
        hemisphere: 0.33,
        ambient: 0.2,
      })
      expect(levels.ambientColor).toBe('#334466')
      expect(levels.hemisphere).toBe(0.33)
      expect(levels.ambient).toBe(0.2)
    }
  })
})
