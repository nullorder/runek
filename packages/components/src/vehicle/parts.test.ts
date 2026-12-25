import { describe, expect, it } from 'vitest'
import type { MeshData } from './geom'
import { wheel } from './parts'

const R = 0.33
const W = 0.21

/** Each vertex as (x along the axle, its distance from the axle, its angle round it). */
function rings(mesh: MeshData) {
  const out: { x: number; r: number; a: number }[] = []
  for (let i = 0; i < mesh.position.length; i += 3) {
    const [x, y, z] = [mesh.position[i], mesh.position[i + 1], mesh.position[i + 2]]
    out.push({ x, r: Math.hypot(y, z), a: Math.atan2(z, y) })
  }
  return out
}

describe('a wheel', () => {
  it('closes the back of the tyre, so a far-side wheel is not a hollow ring', () => {
    const { tyre } = wheel(R, W)
    const back = rings(tyre).filter((v) => Math.abs(v.x + W / 2) < 1e-6)
    expect(Math.min(...back.map((v) => v.r))).toBeLessThan(1e-6)
  })

  it('fills the tyre’s opening with the rim, seen from the side, with no ring to see through', () => {
    const { tyre, rim } = wheel(R, W)
    // The tyre's opening: its innermost ring at the face.
    const face = rings(tyre).filter((v) => Math.abs(v.x - W / 2) < 1e-6)
    const opening = Math.min(...face.map((v) => v.r))
    // The rim's lip: its outermost ring, a polygon whose flats are nearer the axle than its corners.
    const all = rings(rim)
    const lipR = Math.max(...all.map((v) => v.r))
    const lip = [
      ...new Map(all.filter((v) => v.r > lipR - 1e-6).map((v) => [v.a.toFixed(6), v])).values(),
    ]
    lip.sort((p, q) => p.a - q.a)
    const gaps = lip.map(
      (p, i) => (i + 1 < lip.length ? lip[i + 1].a : lip[0].a + 2 * Math.PI) - p.a,
    )
    const flat = lipR * Math.cos(Math.max(...gaps) / 2)
    expect(lip.length).toBeGreaterThanOrEqual(6)
    expect(flat).toBeGreaterThanOrEqual(opening)
    // And it stays behind the sidewall's face.
    expect(Math.max(...all.filter((v) => v.r > lipR - 1e-6).map((v) => v.x))).toBeLessThanOrEqual(
      W / 2,
    )
  })
})
