/**
 * The shapes a parked vehicle is made of, as raw vertex data: a loft for a body, lathes for the
 * wheels, extruded profiles for the glass. Plain maths with no three.js, so a vehicle builds in a
 * worker and its result survives a structured clone (CONTRACT §3, §4).
 *
 * Positions are metres in the vehicle's own frame: y up, z forward, x to its left, the origin on
 * the road at the middle of the body. Normals are smooth across a loft or a lathe (the shoulder of
 * a body catches light round its curve) and flat across a box or a slab (an edge stays an edge).
 */

export type V3 = [number, number, number]
/** A profile point: (z, y) for a section, (x, r) for a lathe. */
export type P2 = [number, number]

/** Vertex data in the form `BuiltShape.arrays` takes. */
export interface MeshData {
  position: Float32Array
  normal: Float32Array
  index: Uint32Array
}

/** 0.1 mm: the tolerance at which a loft's two sections share a vertex. */
const WELD = 1e4

const normalOf = (a: V3, b: V3, c: V3): V3 => {
  const [u0, u1, u2] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const [v0, v1, v2] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  return [u1 * v2 - u2 * v1, u2 * v0 - u0 * v2, u0 * v1 - u1 * v0]
}

/** Accumulates triangles into one part's worth of vertices, smooth or flat shaded. */
class Mesher {
  private readonly vertices: number[] = []
  private readonly normals: number[] = []
  private readonly faces: number[] = []
  private readonly welded = new Map<string, number>()

  constructor(private readonly smooth: boolean) {}

  /** A triangle, wound so its own normal agrees with `outward` (which the caller knows best). */
  tri(a: V3, b: V3, c: V3, outward: V3): void {
    const n = normalOf(a, b, c)
    const length = Math.hypot(n[0], n[1], n[2])
    // Zero area draws nothing and shades as a seam: a lathe's pole, an arch landing on a station.
    if (length < 1e-12) return
    const flip = n[0] * outward[0] + n[1] * outward[1] + n[2] * outward[2] < 0
    const face: V3 = flip
      ? [-n[0] / length, -n[1] / length, -n[2] / length]
      : [n[0] / length, n[1] / length, n[2] / length]
    for (const v of flip ? [a, c, b] : [a, b, c]) this.vertex(v, face)
  }

  private vertex(v: V3, face: V3): void {
    let index: number
    if (this.smooth) {
      const key = `${Math.round(v[0] * WELD)},${Math.round(v[1] * WELD)},${Math.round(v[2] * WELD)}`
      const found = this.welded.get(key)
      if (found === undefined) {
        index = this.vertices.length / 3
        this.welded.set(key, index)
        this.vertices.push(v[0], v[1], v[2])
        this.normals.push(0, 0, 0)
      } else index = found
      this.normals[index * 3] += face[0]
      this.normals[index * 3 + 1] += face[1]
      this.normals[index * 3 + 2] += face[2]
    } else {
      index = this.vertices.length / 3
      this.vertices.push(v[0], v[1], v[2])
      this.normals.push(face[0], face[1], face[2])
    }
    this.faces.push(index)
  }

  build(): MeshData {
    const normals = this.normals
    for (let i = 0; i < normals.length; i += 3) {
      const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1
      normals[i] /= length
      normals[i + 1] /= length
      normals[i + 2] /= length
    }
    return {
      position: Float32Array.from(this.vertices),
      normal: Float32Array.from(normals),
      index: Uint32Array.from(this.faces),
    }
  }
}

/** Merge meshes that share a look into one part. */
export function merge(...meshes: MeshData[]): MeshData {
  const position = new Float32Array(meshes.reduce((n, m) => n + m.position.length, 0))
  const normal = new Float32Array(position.length)
  const index = new Uint32Array(meshes.reduce((n, m) => n + m.index.length, 0))
  let at = 0
  let face = 0
  let vertex = 0
  for (const mesh of meshes) {
    position.set(mesh.position, at)
    normal.set(mesh.normal, at)
    at += mesh.position.length
    for (let i = 0; i < mesh.index.length; i++) index[face + i] = mesh.index[i] + vertex
    face += mesh.index.length
    vertex += mesh.position.length / 3
  }
  return { position, normal, index }
}

/** The mesh moved by `at`. */
export function translate(mesh: MeshData, at: V3): MeshData {
  const position = Float32Array.from(mesh.position)
  for (let i = 0; i < position.length; i += 3) {
    position[i] += at[0]
    position[i + 1] += at[1]
    position[i + 2] += at[2]
  }
  return { position, normal: mesh.normal, index: mesh.index }
}

/** The mesh turned `angle` radians about the x axis. */
export function rotateX(mesh: MeshData, angle: number): MeshData {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const position = Float32Array.from(mesh.position)
  const normal = Float32Array.from(mesh.normal)
  for (let i = 0; i < position.length; i += 3) {
    const [y, z] = [position[i + 1], position[i + 2]]
    position[i + 1] = y * cos - z * sin
    position[i + 2] = y * sin + z * cos
    const [ny, nz] = [normal[i + 1], normal[i + 2]]
    normal[i + 1] = ny * cos - nz * sin
    normal[i + 2] = ny * sin + nz * cos
  }
  return { position, normal, index: mesh.index }
}

/** The mesh turned `angle` radians about the y axis. */
export function rotateY(mesh: MeshData, angle: number): MeshData {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const position = Float32Array.from(mesh.position)
  const normal = Float32Array.from(mesh.normal)
  for (let i = 0; i < position.length; i += 3) {
    const [x, z] = [position[i], position[i + 2]]
    position[i] = x * cos + z * sin
    position[i + 2] = -x * sin + z * cos
    const [nx, nz] = [normal[i], normal[i + 2]]
    normal[i] = nx * cos + nz * sin
    normal[i + 2] = -nx * sin + nz * cos
  }
  return { position, normal, index: mesh.index }
}

/** The mesh mirrored across x, its faces turned the other way so they still face out. */
export function mirrorX(mesh: MeshData): MeshData {
  const position = Float32Array.from(mesh.position)
  const normal = Float32Array.from(mesh.normal)
  for (let i = 0; i < position.length; i += 3) {
    position[i] = -position[i]
    normal[i] = -normal[i]
  }
  const index = new Uint32Array(mesh.index.length)
  for (let i = 0; i < index.length; i += 3) {
    index[i] = mesh.index[i]
    index[i + 1] = mesh.index[i + 2]
    index[i + 2] = mesh.index[i + 1]
  }
  return { position, normal, index }
}

/** Ear clipping: the triangle indices of a simple polygon, in the order given, either winding. */
export function earClip(poly: P2[]): number[] {
  const n = poly.length
  const out: number[] = []
  if (n < 3) return out
  let area = 0
  for (let i = 0; i < n; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % n]
    area += a[0] * b[1] - b[0] * a[1]
  }
  const ccw = area >= 0
  const left = Array.from({ length: n }, (_, i) => i)
  const cross = (a: number, b: number, c: number): number => {
    const [ax, ay] = poly[a]
    const [bx, by] = poly[b]
    const [cx, cy] = poly[c]
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  }
  const inside = (a: number, b: number, c: number, p: number): boolean => {
    const [ax, ay] = poly[a]
    const [bx, by] = poly[b]
    const [cx, cy] = poly[c]
    const [px, py] = poly[p]
    const d1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax)
    const d2 = (cx - bx) * (py - by) - (cy - by) * (px - bx)
    const d3 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx)
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))
  }
  for (let guard = 0; guard < n * n && left.length > 3; guard++) {
    let clipped = false
    for (let k = 0; k < left.length; k++) {
      const [a, b, c] = [
        left[(k + left.length - 1) % left.length],
        left[k],
        left[(k + 1) % left.length],
      ]
      if (cross(a, b, c) === 0) {
        left.splice(k, 1)
        clipped = true
        break
      }
      if (cross(a, b, c) > 0 !== ccw) continue
      let ear = true
      for (const p of left) if (p !== a && p !== b && p !== c && inside(a, b, c, p)) ear = false
      if (!ear) continue
      out.push(a, b, c)
      left.splice(k, 1)
      clipped = true
      break
    }
    if (!clipped) break
  }
  if (left.length === 3) out.push(left[0], left[1], left[2])
  return out
}

/** A convex solid from its triangles: the boxes, bumpers and lamp housings. */
function solid(points: V3[], faces: number[][]): MeshData {
  const centre = points.reduce(
    (c, p) =>
      [c[0] + p[0] / points.length, c[1] + p[1] / points.length, c[2] + p[2] / points.length] as V3,
    [0, 0, 0] as V3,
  )
  const mesh = new Mesher(false)
  for (const face of faces) {
    for (let k = 1; k + 1 < face.length; k++) {
      const [a, b, c] = [points[face[0]], points[face[k]], points[face[k + 1]]]
      const outward: V3 = [
        (a[0] + b[0] + c[0]) / 3 - centre[0],
        (a[1] + b[1] + c[1]) / 3 - centre[1],
        (a[2] + b[2] + c[2]) / 3 - centre[2],
      ]
      mesh.tri(a, b, c, outward)
    }
  }
  return mesh.build()
}

const BOX_FACES = [
  [0, 1, 2, 3],
  [4, 5, 6, 7],
  [0, 1, 5, 4],
  [1, 2, 6, 5],
  [2, 3, 7, 6],
  [3, 0, 4, 7],
]

/** A box: `w` across x, `y0` to `y1` up, `l` along z, at (x, z). */
export function box(w: number, y0: number, y1: number, l: number, x = 0, z = 0): MeshData {
  const [hw, hl] = [w / 2, l / 2]
  return solid(
    [
      [x - hw, y0, z - hl],
      [x + hw, y0, z - hl],
      [x + hw, y0, z + hl],
      [x - hw, y0, z + hl],
      [x - hw, y1, z - hl],
      [x + hw, y1, z - hl],
      [x + hw, y1, z + hl],
      [x - hw, y1, z + hl],
    ],
    BOX_FACES,
  )
}

/** A box with its vertical edges chamfered, which is what makes a bumper or a lamp housing catch a
 *  highlight on its corner instead of ending in a razor edge. */
export function bevelBox(
  w: number,
  y0: number,
  y1: number,
  l: number,
  chamfer: number,
  x = 0,
  z = 0,
): MeshData {
  const [hw, hl] = [w / 2, l / 2]
  const c = Math.min(chamfer, w / 3, l / 3)
  if (c < 1e-4) return box(w, y0, y1, l, x, z)
  const plan: P2[] = [
    [-hw + c, -hl],
    [hw - c, -hl],
    [hw, -hl + c],
    [hw, hl - c],
    [hw - c, hl],
    [-hw + c, hl],
    [-hw, hl - c],
    [-hw, -hl + c],
  ]
  const points: V3[] = [
    ...plan.map(([px, pz]): V3 => [x + px, y0, z + pz]),
    ...plan.map(([px, pz]): V3 => [x + px, y1, z + pz]),
  ]
  const n = plan.length
  const faces: number[][] = [
    Array.from({ length: n }, (_, i) => i),
    Array.from({ length: n }, (_, i) => n + i),
  ]
  for (let i = 0; i < n; i++) faces.push([i, (i + 1) % n, n + ((i + 1) % n), n + i])
  return solid(points, faces)
}

/** A thin slab at x from a (z, y) polygon, across x: the window panes. */
export function slab(x: number, points: P2[], thickness: number): MeshData {
  const h = thickness / 2
  const n = points.length
  let area = 0
  for (let i = 0; i < n; i++)
    area += points[i][0] * points[(i + 1) % n][1] - points[(i + 1) % n][0] * points[i][1]
  const ccw = area >= 0
  const left = points.map(([z, y]): V3 => [x - h, y, z])
  const right = points.map(([z, y]): V3 => [x + h, y, z])
  const mesh = new Mesher(false)
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const [az, ay] = points[i]
    const [bz, by] = points[j]
    const outward: V3 = ccw ? [0, -(bz - az), by - ay] : [0, bz - az, -(by - ay)]
    mesh.tri(left[i], left[j], right[j], outward)
    mesh.tri(left[i], right[j], right[i], outward)
  }
  const tris = earClip(points)
  for (let k = 0; k + 2 < tris.length; k += 3) {
    mesh.tri(left[tris[k]], left[tris[k + 1]], left[tris[k + 2]], [-1, 0, 0])
    mesh.tri(right[tris[k]], right[tris[k + 1]], right[tris[k + 2]], [1, 0, 0])
  }
  return mesh.build()
}

/** A surface of revolution about the x axis from an (x, r) profile, `segs` around: tyres and rims.
 *  The profile runs over the outside, from the -x face to the +x face. */
export function latheX(profile: P2[], segs: number): MeshData {
  const mesh = new Mesher(true)
  const step = (2 * Math.PI) / segs
  const at = (i: number, k: number): V3 => {
    const [px, pr] = profile[i]
    const a = k * step
    return [px, Math.cos(a) * pr, Math.sin(a) * pr]
  }
  for (let i = 0; i + 1 < profile.length; i++) {
    const [x0, r0] = profile[i]
    const [x1, r1] = profile[i + 1]
    const [dx, dr] = [x1 - x0, r1 - r0]
    for (let k = 0; k < segs; k++) {
      const a = (k + 0.5) * step
      const outward: V3 = [-dr, dx * Math.cos(a), dx * Math.sin(a)]
      const p00 = at(i, k)
      const p01 = at(i, (k + 1) % segs)
      const p11 = at(i + 1, (k + 1) % segs)
      const p10 = at(i + 1, k)
      if (r0 > 1e-6 && r1 > 1e-6) {
        mesh.tri(p00, p01, p11, outward)
        mesh.tri(p00, p11, p10, outward)
      } else if (r1 <= 1e-6) mesh.tri(p00, p01, p10, outward)
      else mesh.tri(p00, p10, p11, outward)
    }
  }
  return mesh.build()
}

/** A cylinder across x, closed at both ends: the far form of a wheel. */
export function cylinderX(radius: number, width: number, segs = 8): MeshData {
  const w = width / 2
  return latheX(
    [
      [-w, 0],
      [-w, radius],
      [w, radius],
      [w, 0],
    ],
    segs,
  )
}

/** A ribbon along a polyline of centres, `width` across it: a door's shut line, a seal. */
export function ribbon(points: V3[], width: number, normal: V3): MeshData {
  const mesh = new Mesher(false)
  const [nx, ny, nz] = normal
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]
    const b = points[i + 1]
    const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const len = Math.hypot(dx, dy, dz) || 1
    const cross: V3 = [
      (dy * nz - dz * ny) / len,
      (dz * nx - dx * nz) / len,
      (dx * ny - dy * nx) / len,
    ]
    const h = width / 2
    const p = (q: V3, k: number): V3 => [
      q[0] + cross[0] * h * k + nx * 0.002,
      q[1] + cross[1] * h * k + ny * 0.002,
      q[2] + cross[2] * h * k + nz * 0.002,
    ]
    mesh.tri(p(a, 1), p(b, 1), p(b, -1), normal)
    mesh.tri(p(a, 1), p(b, -1), p(a, -1), normal)
  }
  return mesh.build()
}

/** A longitudinal station of a body: where it is (z), its bottom and top edges (y0, yT), its waist
 *  half-width and the height of that waist (yW). `roof` narrows the top to that fraction of the
 *  waist, `shoulder` is how many segments round the waist-to-roof chamfer, `sill` is the floor's
 *  inset as a fraction of the half-width. */
export interface Station {
  z: number
  y0: number
  yT: number
  half: number
  yW: number
  roof?: number
  sill?: number
  shoulder?: number
}

/** A station's closed cross-section, mirrored: floor centre, sill, flank, waist, a rounded
 *  shoulder, [roof], top. */
function ring(s: Station): P2[] {
  const { half } = s
  const sill = (s.sill ?? 0.62) * half
  const right: P2[] = [
    [0, s.y0],
    [sill, s.y0],
    [half * 0.985, s.y0 + (s.yW - s.y0) * 0.22],
    [half, s.y0 + (s.yW - s.y0) * 0.45],
    [half, s.yW],
  ]
  const top = s.roof !== undefined ? s.yT - 0.035 : s.yT
  const xTop = half * (s.roof ?? 0.96)
  const steps = Math.max(1, s.shoulder ?? 2)
  for (let k = 1; k <= steps; k++) {
    const a = (Math.PI / 2) * (k / steps)
    right.push([half - (half - xTop) * Math.sin(a), s.yW + (top - s.yW) * (1 - Math.cos(a))])
  }
  if (s.roof !== undefined) right.push([xTop, s.yT])
  right.push([0, s.yT])
  const out: P2[] = [...right]
  for (let i = right.length - 2; i >= 1; i--) out.push([-right[i][0], right[i][1]])
  return out
}

/** A body lofted from its stations, front to back: neighbouring sections joined by a quad an edge,
 *  the two ends capped. */
export function loft(stations: Station[]): MeshData {
  const rings = stations.map(ring)
  const mesh = new Mesher(true)
  const n = rings[0].length
  for (let k = 0; k + 1 < rings.length; k++) {
    const [a, b] = [rings[k], rings[k + 1]]
    const [za, zb] = [stations[k].z, stations[k + 1].z]
    for (let j = 0; j < n; j++) {
      const j2 = (j + 1) % n
      const [ax, ay] = a[j]
      const [bx, by] = a[j2]
      const outward: V3 = [by - ay, ax - bx, 0]
      mesh.tri([ax, ay, za], [bx, by, za], [b[j2][0], b[j2][1], zb], outward)
      mesh.tri([ax, ay, za], [b[j2][0], b[j2][1], zb], [b[j][0], b[j][1], zb], outward)
    }
  }
  const cap = (section: P2[], z: number, outward: V3) => {
    const tris = earClip(section)
    for (let k = 0; k + 2 < tris.length; k += 3) {
      mesh.tri(
        [section[tris[k]][0], section[tris[k]][1], z],
        [section[tris[k + 1]][0], section[tris[k + 1]][1], z],
        [section[tris[k + 2]][0], section[tris[k + 2]][1], z],
        outward,
      )
    }
  }
  cap(rings[0], stations[0].z, [0, 0, 1])
  cap(rings[rings.length - 1], stations[stations.length - 1].z, [0, 0, -1])
  return mesh.build()
}

/** The body's own section at `z`, interpolated from the stations either side of it. */
function sectionAt(stations: Station[], z: number): Station {
  const sorted = [...stations].sort((a, b) => a.z - b.z)
  let [lo, hi] = [sorted[0], sorted[sorted.length - 1]]
  for (let i = 0; i + 1 < sorted.length; i++) {
    if (sorted[i].z <= z && z <= sorted[i + 1].z) [lo, hi] = [sorted[i], sorted[i + 1]]
  }
  const k = hi.z === lo.z ? 0 : (z - lo.z) / (hi.z - lo.z)
  const mix = (a: number, b: number) => a + (b - a) * k
  return {
    z,
    y0: lo.y0,
    yT: mix(lo.yT, hi.yT),
    half: mix(lo.half, hi.half),
    yW: mix(lo.yW, hi.yW),
    roof: lo.roof ?? hi.roof,
    sill: lo.sill ?? hi.sill,
    shoulder: lo.shoulder ?? hi.shoulder,
  }
}

const apart = (stations: Station[], z: number) => !stations.some((s) => Math.abs(s.z - z) < 1e-3)

/** The stations of a body with a round wheel arch cut into its floor for each wheel: a circle round
 *  the wheel's centre, its upper half sampled `segs` times, with the arch's two walls dropping to
 *  the sill either side. */
export function archStations(
  stations: Station[],
  arches: { z: number; cy: number; r: number }[],
  segs = 5,
): Station[] {
  // A body station that falls inside an arch is raised over it too, or its floor drops back to the
  // sill there and leaves a spike of bodywork over the tyre.
  const all: Station[] = stations.map((s) => {
    const arch = arches.find((o) => Math.abs(s.z - o.z) < o.r - 0.004)
    if (!arch) return s
    return { ...s, y0: Math.max(s.y0, arch.cy + Math.sqrt(arch.r ** 2 - (s.z - arch.z) ** 2)) }
  })
  for (const arch of arches) {
    for (const side of [1, -1]) {
      const wall = arch.z + side * arch.r
      const outer = wall + side * 0.004
      if (apart(all, outer)) all.push(sectionAt(stations, outer))
      const springing = arch.z + side * (arch.r - 0.004)
      if (apart(all, springing)) {
        const station = sectionAt(stations, springing)
        station.y0 = Math.max(station.y0, arch.cy + 0.02)
        all.push(station)
      }
    }
    for (let k = 1; k < segs; k++) {
      const a = (Math.PI * k) / segs
      const z = arch.z + Math.cos(a) * (arch.r - 0.004)
      if (!apart(all, z)) continue
      const station = sectionAt(stations, z)
      station.y0 = Math.max(station.y0, arch.cy + Math.sin(a) * arch.r)
      all.push(station)
    }
  }
  return all.sort((a, b) => b.z - a.z)
}

/** The stations of a body with a squared wheel opening cut into its floor for each wheel: the step
 *  up over the arch and down again either side. A bus's arches are squared off, which is also a
 *  tenth of the triangles a round one takes. */
export function openingStations(
  stations: Station[],
  openings: { z: number; cy: number; r: number }[],
): Station[] {
  const all: Station[] = [...stations]
  for (const opening of openings) {
    for (const side of [1, -1]) {
      const wall = opening.z + side * opening.r
      if (apart(all, wall)) all.push(sectionAt(stations, wall))
      const step = wall - side * 0.004
      if (apart(all, step)) {
        const station = sectionAt(stations, step)
        station.y0 = opening.cy + opening.r
        all.push(station)
      }
    }
  }
  return all.sort((a, b) => b.z - a.z)
}

/** The inside of a wheel arch: a tube round the axle facing the tyre and a back wall, so a wheel
 *  sits in a dark pocket instead of in front of a slab. */
export function wheelWell(
  x0: number,
  x1: number,
  z: number,
  cy: number,
  radius: number,
  segs = 8,
): MeshData {
  const mesh = new Mesher(false)
  const [lo, hi] = [Math.min(x0, x1), Math.max(x0, x1)]
  const open = Math.sign(x1 - x0) || 1
  const at = (x: number, a: number): V3 => [x, cy + Math.sin(a) * radius, z + Math.cos(a) * radius]
  for (let k = 0; k < segs; k++) {
    const [a0, a1] = [(Math.PI * k) / segs, (Math.PI * (k + 1)) / segs]
    const mid = (a0 + a1) / 2
    const inward: V3 = [0, -Math.sin(mid), -Math.cos(mid)]
    mesh.tri(at(lo, a0), at(hi, a0), at(hi, a1), inward)
    mesh.tri(at(lo, a0), at(hi, a1), at(lo, a1), inward)
    mesh.tri([x0, cy, z], at(x0, a0), at(x0, a1), [open, 0, 0])
  }
  return mesh.build()
}
