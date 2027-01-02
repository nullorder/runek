/**
 * How finely a world draws things by distance: a scale on every component's declared `lod`
 * distances (0 draws everything at full detail), or `{ scale, budget }` with `budget` the most
 * nodes drawn at full detail at once, nearest first. Default 1, no budget.
 */
export type LodSetting = number | { scale?: number; budget?: number }

/** A world's LOD setting with both parts filled. */
export interface LodOptions {
  scale: number
  budget: number
}

export const DEFAULT_LOD: LodOptions = { scale: 1, budget: Number.POSITIVE_INFINITY }

/** Fill in a world's `lod` setting. */
export function lodOptions(setting: LodSetting | undefined): LodOptions {
  if (setting === undefined) return DEFAULT_LOD
  if (typeof setting === 'number') return { ...DEFAULT_LOD, scale: setting }
  return {
    scale: setting.scale ?? DEFAULT_LOD.scale,
    budget: setting.budget ?? DEFAULT_LOD.budget,
  }
}

/** Whether a value is a valid `lod` setting. */
export function isLodSetting(value: unknown): value is LodSetting {
  if (typeof value === 'number') return value >= 0
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  return Object.entries(value).every(([k, v]) =>
    k === 'scale'
      ? typeof v === 'number' && v >= 0
      : k === 'budget' && typeof v === 'number' && Number.isInteger(v) && v > 0,
  )
}

/** How a bad `lod` setting is described to an author. */
export const LOD_SETTING_HINT =
  'Lod is a number (0 or more) or { "scale" (0 or more), "budget" (a whole number over 0) }. '
