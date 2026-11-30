/**
 * Streaming for a dense world: only the nodes near the viewer are mounted. A world file turns it
 * on with `"stream": true` or an object of the options below.
 */
export type StreamSetting =
  | boolean
  | {
      /** Mount a node once its footprint is within this many units of the viewer. Default 80. */
      radius?: number
      /** Side of the index's grid cells, in units. Default 20. */
      cell?: number
      /** Mount components that have a `build` from it, without React. Default true. */
      build?: boolean
      /** Stretch every component's declared LOD distances by this much; 0 draws all at full
       *  detail. Default 1. */
      lod?: number
      /** The most built nodes drawn at full detail, nearest first; past it, those that offer a
       *  `simple` tier draw it. Default unlimited. */
      budget?: number
      /** Draw identical built parts across nodes as one instanced mesh per cell. Default true. */
      instance?: boolean
    }

const POSITIVE = new Set(['radius', 'cell', 'budget'])
const FLAGS = new Set(['build', 'instance'])

/** Whether a value is a valid `stream` setting. */
export function isStreamSetting(value: unknown): value is StreamSetting {
  if (typeof value === 'boolean') return true
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  return Object.entries(value).every(([k, v]) =>
    FLAGS.has(k)
      ? typeof v === 'boolean'
      : POSITIVE.has(k)
        ? typeof v === 'number' && v > 0
        : k === 'lod' && typeof v === 'number' && v >= 0,
  )
}

/** How a bad `stream` setting is described to an author. */
export const STREAM_SETTING_HINT =
  'Stream is true, false, or { "radius", "cell", "budget" (numbers over 0), "lod" (0 or more), "build", "instance" (true/false) }.'
