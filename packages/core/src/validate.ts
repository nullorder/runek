import { missingGlyphs } from './coverage.ts'
import { checkDialogue, type DialogueLine } from './dialogue/state.ts'
import { DEFAULT_LUMINANCE } from './luminance.ts'
import { DEFAULT_PALETTE } from './palette.ts'
import {
  type ComponentSchema,
  describeType,
  isCodeOnly,
  matches,
  type ObjectDef,
  type PropType,
  type SchemaMap,
} from './prop-schema.ts'
import {
  isWorldObject as isObj,
  type JsonValue,
  nodeShapeIssues,
  worldShapeIssues,
} from './world-data.ts'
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

/** Find the first mismatched element, rather than only checking a container's outer shape. */
function propMismatch(
  type: PropType,
  value: JsonValue | undefined,
  defs: Record<string, ObjectDef>,
  path: JsonPath,
): { type: PropType; path: JsonPath } | undefined {
  if (type.type === 'union') {
    let best: { type: PropType; path: JsonPath } | undefined
    for (const variant of type.variants) {
      const mismatch = propMismatch(variant, value, defs, path)
      if (!mismatch) return undefined
      if (!best || mismatch.path.length > best.path.length) best = mismatch
    }
    return best && best.path.length > path.length ? best : { type, path }
  }
  // JSON text can contain an exponent that overflows to Infinity. Reject it for numeric props
  // without changing the workshop inspector's shallow `matches` type selection.
  if (type.type === 'number' && typeof value === 'number' && !Number.isFinite(value))
    return { type, path }
  if (type.type === 'vec3' && Array.isArray(value) && value.length === 3) {
    for (const [index, item] of value.entries()) {
      if (typeof item !== 'number' || !Number.isFinite(item))
        return { type: { type: 'number' }, path: [...path, index] }
    }
    return undefined
  }
  if (!matches(type, value)) return { type, path }
  if (Array.isArray(value)) {
    if (type.type === 'array' || type.type === 'tuple') {
      for (const [index, item] of value.entries()) {
        const mismatch = propMismatch(
          type.type === 'array' ? type.items : type.items[index],
          item,
          defs,
          [...path, index],
        )
        if (mismatch) return mismatch
      }
    }
  }
  if (type.type === 'object' && isObj(value) && Object.hasOwn(defs, type.ref)) {
    for (const [key, prop] of Object.entries(defs[type.ref].props)) {
      const item = Object.hasOwn(value, key) ? (value[key] as JsonValue) : undefined
      if (item === undefined && prop.optional) continue
      const mismatch = propMismatch(prop, item, defs, [...path, key])
      if (mismatch) return mismatch
    }
  }
  return undefined
}

/** Check parsed world JSON against the component schemas. Structural problems are errors (the
 *  world can't load); prop problems are warnings (it still renders, just maybe not as meant). */
export function validateWorld(
  data: unknown,
  schema: SchemaMap,
  custom: string[] = [],
): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const types = [...Object.keys(schema), 'Group', 'Zone', ...custom]
  const shape = worldShapeIssues(data).map(
    (issue): ValidationIssue => ({ ...issue, severity: 'error' }),
  )
  issues.push(...shape.filter((issue) => issue.path[0] !== 'fonts' || issue.path.length === 1))
  if (!isObj(data)) return issues
  for (const key of Object.keys(data)) {
    if (!WORLD_KEYS.includes(key))
      issues.push({
        path: [key],
        key: true,
        message: `Unknown world field "${key}".${mean(key, WORLD_KEYS)}`,
        severity: 'warning',
      })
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
    for (const role of Object.keys(data.fonts)) {
      if (!roles.includes(role))
        issues.push({
          path: ['fonts', role],
          key: true,
          message: `Unknown font role "${role}".${mean(role, roles)}`,
          severity: 'warning',
        })
      issues.push(...shape.filter((issue) => issue.path[0] === 'fonts' && issue.path[1] === role))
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
      else if (typeof value === 'number' && value < 0)
        issues.push({
          path: ['luminance', level],
          message: 'A luminance level is a number, 0 or more (1 is face value).',
          severity: 'warning',
        })
    }
  }
  if (isObj(data.stream) && !shape.some((issue) => issue.path[0] === 'stream')) {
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
  issues.push(...checkZones(data.nodes))

  const ids = new Set<string>()
  const walk = (nodes: unknown[], base: JsonPath) => {
    nodes.forEach((node, i) => {
      const path = [...base, i]
      issues.push(
        ...nodeShapeIssues(node, path).map(
          (issue): ValidationIssue => ({ ...issue, severity: 'error' }),
        ),
      )
      if (!isObj(node) || typeof node.type !== 'string' || node.type === '') return
      for (const key of Object.keys(node)) {
        if (!NODE_KEYS.includes(key))
          issues.push({
            path: [...path, key],
            key: true,
            message: `Unknown node field "${key}".${mean(key, NODE_KEYS)} Component props go under "props".`,
            severity: 'warning',
          })
      }
      if (node.id === '') {
        issues.push({
          path: [...path, 'id'],
          message: 'Node "id" is empty.',
          severity: 'warning',
        })
      } else if (typeof node.id === 'string') {
        if (ids.has(node.id))
          issues.push({
            path: [...path, 'id'],
            message: `Duplicate id "${node.id}".`,
            severity: 'error',
          })
        ids.add(node.id)
      }
      if (!types.includes(node.type)) {
        issues.push({
          path: [...path, 'type'],
          message: `Unknown component "${node.type}".${mean(node.type, types)}`,
          severity: 'warning',
        })
      }
      const component: ComponentSchema | undefined =
        node.type === 'Group'
          ? {
              kind: 'component' as const,
              props: { position: { type: 'vec3' as const }, rotation: { type: 'vec3' as const } },
            }
          : Object.hasOwn(schema, node.type)
            ? schema[node.type]
            : undefined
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
      if (component && isObj(node.props)) {
        const known = Object.keys(component.props)
        for (const [key, value] of Object.entries(node.props)) {
          const prop = Object.hasOwn(component.props, key) ? component.props[key] : undefined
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
          } else if (key === 'dialogue' && Array.isArray(value)) {
            for (const issue of checkDialogue(value as DialogueLine[]))
              issues.push({ ...issue, path: [...path, 'props', 'dialogue', ...issue.path] })
          } else {
            const mismatch = propMismatch(prop, value as JsonValue, component.defs ?? {}, [])
            if (mismatch)
              issues.push({
                path: [...path, 'props', key, ...mismatch.path],
                message: `"${key}" expects ${describeType(mismatch.type)}.`,
                severity: 'warning',
              })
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
      if (Array.isArray(node.children)) walk(node.children, [...path, 'children'])
    })
  }
  if (Array.isArray(data.nodes)) walk(data.nodes, ['nodes'])
  return issues
}
