// A built figure made small enough to keep: positions, normals, colors and weights in 16 bits where
// the GPU gets 32. Steps of a 65,535th of a part are under a thirtieth of a millimetre, so one
// unpacked looks like the one that was packed, at half the size.
import type { BuiltFigure, BuiltPart } from './build'

const MAX = 65535

interface PackedPart {
  name: string
  material: BuiltPart['material']
  /** The box positions are measured in: its low corner, and its size. */
  low: [number, number, number]
  size: [number, number, number]
  /** The brightest color channel (lit seams are written far over 1). */
  bright: number
  positions: Uint16Array
  normals: Int16Array
  colors: Uint16Array
  indices: Uint16Array | Uint32Array
  skinIndex: Uint8Array
  skinWeight: Uint16Array
}

export interface PackedFigure extends Omit<BuiltFigure, 'parts'> {
  parts: PackedPart[]
}

export function pack(figure: BuiltFigure): PackedFigure {
  return { ...figure, parts: figure.parts.map(packPart) }
}

export function unpack(figure: PackedFigure): BuiltFigure {
  return { ...figure, parts: figure.parts.map(unpackPart) }
}

/** What a packed figure takes up, in bytes (its arrays; the rest is a few hundred). */
export function sizeOf(figure: PackedFigure): number {
  let bytes = 0
  for (const part of figure.parts)
    for (const value of Object.values(part))
      if (ArrayBuffer.isView(value)) bytes += value.byteLength
  return bytes
}

function packPart(p: BuiltPart): PackedPart {
  const low: [number, number, number] = [0, 0, 0]
  const size: [number, number, number] = [0, 0, 0]
  for (let axis = 0; axis < 3; axis++) {
    let lo = Number.POSITIVE_INFINITY
    let hi = Number.NEGATIVE_INFINITY
    for (let i = axis; i < p.positions.length; i += 3) {
      lo = Math.min(lo, p.positions[i])
      hi = Math.max(hi, p.positions[i])
    }
    low[axis] = lo
    size[axis] = hi - lo || 1
  }
  let bright = 1
  for (const c of p.colors) bright = Math.max(bright, c)
  const count = p.positions.length / 3
  return {
    name: p.name,
    material: p.material,
    low,
    size,
    bright,
    positions: fill(new Uint16Array(p.positions.length), p.positions, (v, i) =>
      Math.round(((v - low[i % 3]) / size[i % 3]) * MAX),
    ),
    normals: fill(new Int16Array(p.normals.length), p.normals, (v) => Math.round(v * 32767)),
    colors: fill(new Uint16Array(p.colors.length), p.colors, (v) =>
      Math.round((Math.max(v, 0) / bright) * MAX),
    ),
    indices: count <= MAX ? new Uint16Array(p.indices) : p.indices.slice(),
    skinIndex: new Uint8Array(p.skinIndex),
    skinWeight: fill(new Uint16Array(p.skinWeight.length), p.skinWeight, (v) =>
      Math.round(v * MAX),
    ),
  }
}

function unpackPart(p: PackedPart): BuiltPart {
  const { low, size, bright } = p
  return {
    name: p.name,
    material: p.material,
    positions: fill(
      new Float32Array(p.positions.length),
      p.positions,
      (v, i) => low[i % 3] + (v / MAX) * size[i % 3],
    ),
    normals: fill(new Float32Array(p.normals.length), p.normals, (v) => v / 32767),
    colors: fill(new Float32Array(p.colors.length), p.colors, (v) => (v / MAX) * bright),
    indices: new Uint32Array(p.indices),
    skinIndex: new Uint16Array(p.skinIndex),
    skinWeight: fill(new Float32Array(p.skinWeight.length), p.skinWeight, (v) => v / MAX),
  }
}

type Numbers = { length: number; [i: number]: number }

/** `TypedArray.from` with a mapper, as a loop: these run to hundreds of thousands. */
function fill<T extends Numbers>(out: T, from: Numbers, f: (value: number, i: number) => number) {
  for (let i = 0; i < from.length; i++) out[i] = f(from[i], i)
  return out
}
