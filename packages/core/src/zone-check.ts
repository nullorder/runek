/** The zone of everything not inside a `Zone`. It is never hidden. */
export const OUTSIDE = 'outside'

type Path = (string | number)[]

/** A problem with a world's zones, in `validateWorld`'s shape. */
export interface ZoneIssue {
  path: Path
  message: string
  severity: 'error' | 'warning'
  key?: boolean
}

const ZONE_PROPS = ['id', 'box', 'portals', 'position', 'rotation']
const PORTAL_KEYS = ['to', 'at', 'size', 'facing']

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const isVec = (v: unknown, n: number) =>
  Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x))

/**
 * Check a world's `Zone` nodes: each has an `id` unique in the world, a box (`[[x, y, z], [x, y,
 * z]]`, min before max) or children to take one from, and portals (`{ to, at, size, facing? }`)
 * that lead to a zone the world declares or to `outside`. Zones inside composites aren't seen here
 * (each instance scopes its own).
 */
export function checkZones(nodes: unknown): ZoneIssue[] {
  const issues: ZoneIssue[] = []
  const ids = new Set<string>()
  const portals: { to: string; path: Path }[] = []
  const walk = (list: unknown, base: Path) => {
    if (!Array.isArray(list)) return
    list.forEach((node, i) => {
      const path = [...base, i]
      if (!isObj(node)) return
      if (node.type === 'Zone') check(node, path)
      walk(node.children, [...path, 'children'])
    })
  }
  const check = (node: Record<string, unknown>, path: Path) => {
    const props = isObj(node.props) ? node.props : {}
    for (const key of Object.keys(props)) {
      if (!ZONE_PROPS.includes(key))
        issues.push({
          path: [...path, 'props', key],
          key: true,
          message: `Zone has no prop "${key}" (it takes ${ZONE_PROPS.join(', ')}).`,
          severity: 'warning',
        })
    }
    const id = props.id
    if (typeof id !== 'string' || id === '') {
      issues.push({
        path: [...path, 'props'],
        message: 'A Zone needs an "id": the name its portals use.',
        severity: 'error',
      })
    } else if (id === OUTSIDE) {
      issues.push({
        path: [...path, 'props', 'id'],
        message: `"${OUTSIDE}" is the zone of everything not in a Zone; pick another id.`,
        severity: 'error',
      })
    } else if (ids.has(id)) {
      issues.push({
        path: [...path, 'props', 'id'],
        message: `Duplicate zone id "${id}".`,
        severity: 'error',
      })
    } else ids.add(id)

    const box = props.box
    if (box !== undefined) {
      const ok = Array.isArray(box) && box.length === 2 && isVec(box[0], 3) && isVec(box[1], 3)
      if (!ok)
        issues.push({
          path: [...path, 'props', 'box'],
          message: 'A zone box is [[minX, minY, minZ], [maxX, maxY, maxZ]].',
          severity: 'error',
        })
      else if ((box[0] as number[]).some((v, k) => v >= (box[1] as number[])[k]))
        issues.push({
          path: [...path, 'props', 'box'],
          message: "A zone box's first corner is its minimum, below the second on every axis.",
          severity: 'error',
        })
    } else if (!Array.isArray(node.children) || node.children.length === 0) {
      issues.push({
        path,
        message: 'This Zone has no box and nothing inside to measure one from.',
        severity: 'warning',
      })
    }

    if (props.portals === undefined) return
    if (!Array.isArray(props.portals)) {
      issues.push({
        path: [...path, 'props', 'portals'],
        message: 'Portals is a list of { "to", "at", "size", "facing" }.',
        severity: 'error',
      })
      return
    }
    props.portals.forEach((portal, k) => {
      const at = [...path, 'props', 'portals', k]
      if (!isObj(portal)) {
        issues.push({
          path: at,
          message: 'A portal is { "to", "at", "size", "facing" }.',
          severity: 'error',
        })
        return
      }
      for (const key of Object.keys(portal)) {
        if (!PORTAL_KEYS.includes(key))
          issues.push({
            path: [...at, key],
            key: true,
            message: `Unknown portal field "${key}" (a portal takes ${PORTAL_KEYS.join(', ')}).`,
            severity: 'warning',
          })
      }
      if (typeof portal.to !== 'string')
        issues.push({
          path: at,
          message: 'A portal needs "to": the zone it opens onto.',
          severity: 'error',
        })
      else portals.push({ to: portal.to, path: [...at, 'to'] })
      if (!isVec(portal.at, 3))
        issues.push({
          path: [...at, 'at'],
          message: 'A portal\'s "at" is its center [x, y, z].',
          severity: 'error',
        })
      if (!isVec(portal.size, 2) || !(portal.size as number[]).every((n) => n > 0))
        issues.push({
          path: [...at, 'size'],
          message: 'A portal\'s "size" is [width, height], both over 0.',
          severity: 'error',
        })
      if (
        portal.facing !== undefined &&
        typeof portal.facing !== 'number' &&
        portal.facing !== 'up' &&
        portal.facing !== 'down'
      )
        issues.push({
          path: [...at, 'facing'],
          message:
            'A portal\'s "facing" is a heading in radians, or "up" / "down" for a level opening.',
          severity: 'error',
        })
    })
  }
  walk(nodes, ['nodes'])
  for (const { to, path } of portals) {
    if (to !== OUTSIDE && !ids.has(to))
      issues.push({
        path,
        message: `No zone "${to}" to open onto (zones here: ${[...ids, OUTSIDE].join(', ')}).`,
        severity: 'warning',
      })
  }
  return issues
}
