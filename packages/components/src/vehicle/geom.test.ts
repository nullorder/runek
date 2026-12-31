import { describe, expect, it } from 'vitest'
import { archStations, type Station } from './geom'

const sill = 0.3
const at = (z: number): Station => ({ z, y0: sill, yT: 1.2, half: 0.86, yW: 0.9 })

describe('a body with round wheel arches cut in', () => {
  it('raises every station inside an arch over it, its own stations included', () => {
    // The car and the cab have a body station inside the rear arch (`roofBack + 0.2`).
    const arch = { z: -1.25, cy: 0.33, r: 0.36 }
    const body = [at(2), at(0.5), at(-1.12), at(-2)]
    const cut = archStations(body, [arch])
    // Inside the arch the floor clears the wheel's centre: nothing is left down at the sill.
    const inside = cut.filter((s) => Math.abs(s.z - arch.z) < arch.r - 0.01)
    for (const s of inside) expect(s.y0, `station at z ${s.z}`).toBeGreaterThan(arch.cy)
    // The body's own station follows the arch exactly.
    const own = cut.find((s) => s.z === -1.12)
    expect(own?.y0).toBeCloseTo(arch.cy + Math.sqrt(arch.r ** 2 - (-1.12 - arch.z) ** 2), 9)
    // Stations clear of the arch keep the sill.
    expect(cut.find((s) => s.z === 0.5)?.y0).toBe(sill)
  })
})
