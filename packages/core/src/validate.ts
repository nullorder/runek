import { missingGlyphs } from './coverage.ts'
import { checkDialogue, type DialogueLine } from './dialogue/state.ts'
import { isLodSetting, LOD_SETTING_HINT } from './lod-setting.ts'
import { DEFAULT_LUMINANCE } from './luminance.ts'
import { DEFAULT_PALETTE } from './palette.ts'
import { describeType, isCodeOnly, matches, type SchemaMap } from './prop-schema.ts'
import { isStreamSetting, STREAM_SETTING_HINT } from './stream-setting.ts'
import { isWorldTouch } from './world-data.ts'
import { checkZones } from './zone-check.ts'

export type JsonPath = (string | number)[]

export interface ValidationIssue {
  path: JsonPath
  message: string
  severity: 'error' | 'warning'
  /** Point at the key rather than the value (unknown keys). */
  key?: boolean
}

const WORLD_KEYS = [
  '$schema',
  'version',
  'meta',
  'unit',
  'gravity',
  'ground',
  'time',
  'timezone',
  'avatar',
  'controls',
  'touch',
  'palette',
  'fonts',
  'luminance',
  'fog',
  'stream',
  'lod',
  'nodes',
]
const NODE_KEYS = ['type', 'id', 'anchor', 'props', 'children']

function distance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) dp[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    }
  }
  return dp[a.length][b.length]
}

/** The closest name, if it is close enough to be a typo. */
export function suggest(name: string, candidates: string[]): string | undefined {
  let best: string | undefined
  let bestD = Infinity
  for (const c of candidates) {
    const d = distance(name.toLowerCase(), c.toLowerCase())
    if (d < bestD) {
      bestD = d
      best = c
    }
  }
  return best && bestD <= Math.max(2, Math.floor(name.length / 3)) ? best : undefined
}

const mean = (name: string, candidates: string[]) => {
  const s = suggest(name, candidates)
  return s ? ` Did you mean "${s}"?` : ''
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Check parsed world JSON against the component schemas. Structural problems are errors (the
 *  world can't load); prop problems are warnings (it still renders, just maybe not as meant). */
export function validateWorld(
  data: unknown,
  schema: SchemaMap,
  custom: string[] = [],
): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const types = [...Object.keys(schema), 'Group', 'Zone', ...custom]
  if (!isObj(data))
    return [
      {
        path: [],
        message: 'A world is a JSON object: { "version": 1, "nodes": [...] }.',
        severity: 'error',
      },
    ]
  if (data.version !== 1)
    issues.push({ path: ['version'], message: 'Expected "version": 1.', severity: 'error' })
  if (!Array.isArray(data.nodes))
    issues.push({ path: ['nodes'], message: 'Expected a "nodes" array.', severity: 'error' })
  for (const key of Object.keys(data)) {
    if (!WORLD_KEYS.includes(key))
      issues.push({
        path: [key],
        key: true,
        message: `Unknown world field "${key}".${mean(key, WORLD_KEYS)}`,
        severity: 'warning',
      })
  }
  if (
    data.time !== undefined &&
    (typeof data.time !== 'string' || !/^\d{1,2}:\d{2}$/.test(data.time))
  ) {
    issues.push({
      path: ['time'],
      message: 'Time is "HH:MM" (24h), e.g. "18:30".',
      severity: 'error',
    })
  }
  if (
    data.avatar !== undefined &&
    !['first', 'third', 'overhead'].includes(data.avatar as string)
  ) {
    issues.push({
      path: ['avatar'],
      message: 'Avatar is "first", "third" or "overhead".',
      severity: 'error',
    })
  }
  if (data.touch !== undefined && !isWorldTouch(data.touch)) {
    issues.push({
      path: ['touch'],
      message: 'Touch is true, false, or { "hand": "left" } (or "right").',
      severity: 'error',
    })
  }
  for (const key of ['unit', 'ground'] as const) {
    if (data[key] !== undefined && typeof data[key] !== 'number')
      issues.push({ path: [key], message: `"${key}" is a number.`, severity: 'error' })
  }
  if (isObj(data.palette)) {
    const slots = Object.keys(DEFAULT_PALETTE)
    for (const [slot, value] of Object.entries(data.palette)) {
      if (!slots.includes(slot))
        issues.push({
          path: ['palette', slot],
          key: true,
          message: `Unknown palette slot "${slot}".${mean(slot, slots)}`,
          severity: 'warning',
        })
      else if (typeof value !== 'string')
        issues.push({
          path: ['palette', slot],
          message: 'A palette slot is a color string.',
          severity: 'warning',
        })
    }
  }
  const fonts = isObj(data.fonts) ? data.fonts : {}
  if (isObj(data.fonts)) {
    const roles = ['display', 'body', 'fallback']
    for (const [role, value] of Object.entries(data.fonts)) {
      if (!roles.includes(role))
        issues.push({
          path: ['fonts', role],
          key: true,
          message: `Unknown font role "${role}".${mean(role, roles)}`,
          severity: 'warning',
        })
      else if (
        typeof value !== 'string' &&
        !(role === 'fallback' && Array.isArray(value) && value.every((v) => typeof v === 'string'))
      )
        issues.push({
          path: ['fonts', role],
          message:
            role === 'fallback'
              ? 'Fallback is a font URL or a list of them.'
              : 'A font role is a font URL.',
          severity: 'error',
        })
    }
  }
  if (isObj(data.luminance)) {
    const levels = Object.keys(DEFAULT_LUMINANCE)
    for (const [level, value] of Object.entries(data.luminance)) {
      if (!levels.includes(level))
        issues.push({
          path: ['luminance', level],
          key: true,
          message: `Unknown luminance level "${level}".${mean(level, levels)}`,
          severity: 'warning',
        })
      else if (typeof value !== 'number' || !(value >= 0))
        issues.push({
          path: ['luminance', level],
          message: 'A luminance level is a number, 0 or more (1 is face value).',
          severity: 'warning',
        })
    }
  }
  if (data.stream !== undefined && !isStreamSetting(data.stream))
    issues.push({ path: ['stream'], message: STREAM_SETTING_HINT, severity: 'error' })
  else if (isObj(data.stream)) {
    const stream = data.stream as Record<string, unknown>
    for (const key of ['lod', 'budget'])
      if (stream[key] !== undefined)
        issues.push({
          path: ['stream', key],
          key: true,
          message: `"stream.${key}" moved to the world's own "lod" setting${key === 'budget' ? ' ({ "budget" })' : ''}.`,
          severity: 'warning',
        })
  }
  if (data.lod !== undefined && !isLodSetting(data.lod))
    issues.push({ path: ['lod'], message: LOD_SETTING_HINT, severity: 'error' })
  issues.push(...checkZones(data.nodes))
  if (data.fog !== undefined) {
    const fog = data.fog
    if (
      !isObj(fog) ||
      typeof fog.color !== 'string' ||
      typeof fog.near !== 'number' ||
      typeof fog.far !== 'number'
    ) {
      issues.push({
        path: ['fog'],
        message: 'Fog is { "color": "#…", "near": n, "far": n }.',
        severity: 'error',
      })
    }
  }

  const ids = new Set<string>()
  const walk = (nodes: unknown[], base: JsonPath) => {
    nodes.forEach((node, i) => {
      const path = [...base, i]
      if (!isObj(node)) {
        issues.push({ path, message: 'A node is an object with a "type".', severity: 'error' })
        return
      }
      if (typeof node.type !== 'string') {
        issues.push({
          path,
          message: 'A node needs a "type" (a component name).',
          severity: 'error',
        })
        return
      }
      for (const key of Object.keys(node)) {
        if (!NODE_KEYS.includes(key))
          issues.push({
            path: [...path, key],
            key: true,
            message: `Unknown node field "${key}".${mean(key, NODE_KEYS)} Component props go under "props".`,
            severity: 'warning',
          })
      }
      if (typeof node.id === 'string') {
        if (ids.has(node.id))
          issues.push({
            path: [...path, 'id'],
            message: `Duplicate id "${node.id}".`,
            severity: 'error',
          })
        ids.add(node.id)
      }
      if (node.anchor !== undefined && node.anchor !== 'ground' && node.anchor !== 'surface') {
        issues.push({
          path: [...path, 'anchor'],
          message: 'Anchor is "ground" or "surface".',
          severity: 'error',
        })
      }
      if (!types.includes(node.type)) {
        issues.push({
          path: [...path, 'type'],
          message: `Unknown component "${node.type}".${mean(node.type, types)}`,
          severity: 'warning',
        })
      }
      const component = schema[node.type]
      if (
        data.stream &&
        base.length === 1 &&
        component?.kind === 'composite' &&
        !component.bounds
      ) {
        issues.push({
          path: [...path, 'type'],
          message: `${node.type} has no "bounds", so this streamed world loads it as a point at its position. Give the composite a footprint.`,
          severity: 'warning',
        })
      }
      if (node.props !== undefined && !isObj(node.props)) {
        issues.push({
          path: [...path, 'props'],
          message: '"props" is an object.',
          severity: 'error',
        })
      } else if (component && isObj(node.props)) {
        const known = Object.keys(component.props)
        for (const [key, value] of Object.entries(node.props)) {
          const prop = component.props[key]
          if (!prop) {
            issues.push({
              path: [...path, 'props', key],
              key: true,
              message: `${node.type} has no prop "${key}".${mean(key, known)}`,
              severity: 'warning',
            })
          } else if (isCodeOnly(prop) && !(prop.type === 'node' && key === 'children')) {
            issues.push({
              path: [...path, 'props', key],
              key: true,
              message: `"${key}" only works in code (App.tsx), not in a world file.`,
              severity: 'warning',
            })
          } else if (
            prop.type === 'color' &&
            typeof value === 'string' &&
            value.startsWith('#') &&
            !/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)
          ) {
            issues.push({
              path: [...path, 'props', key],
              message: `"${value}" is not a hex color.`,
              severity: 'warning',
            })
          } else if (!matches(prop, value as never)) {
            issues.push({
              path: [...path, 'props', key],
              message: `"${key}" expects ${describeType(prop)}.`,
              severity: 'warning',
            })
          } else if (key === 'dialogue' && Array.isArray(value)) {
            for (const issue of checkDialogue(value as DialogueLine[]))
              issues.push({ ...issue, path: [...path, 'props', 'dialogue', ...issue.path] })
          }
        }
      }
      if (
        node.type === 'Sign' &&
        isObj(node.props) &&
        typeof node.props.children === 'string' &&
        node.props.font === undefined
      ) {
        const role = node.props.variant === 'body' ? 'body' : 'display'
        if (fonts[role] === undefined && fonts.fallback === undefined) {
          const missing = missingGlyphs(node.props.children)
          if (missing.length)
            issues.push({
              path: [...path, 'props', 'children'],
              message: `The bundled font has no ${missing
                .slice(0, 6)
                .map((ch) => `"${ch}"`)
                .join(
                  ', ',
                )}${missing.length > 6 ? ' (and more)' : ''}: they draw as boxes. Declare a font that has them in "fonts" (the "${role}" role, or "fallback").`,
              severity: 'warning',
            })
        }
      }
      if (node.children !== undefined) {
        if (!Array.isArray(node.children))
          issues.push({
            path: [...path, 'children'],
            message: '"children" is an array of nodes.',
            severity: 'error',
          })
        else walk(node.children, [...path, 'children'])
      }
    })
  }
  if (Array.isArray(data.nodes)) walk(data.nodes, ['nodes'])
  return issues
}
