// Build a JSON Schema (draft 2020-12) for world files from the prop schema, so editors and
// agents can validate a world.json and complete component names and props. Served at
// https://runek.nullorder.org/r/world.schema.json.
import { DEFAULT_LUMINANCE } from '../packages/core/src/luminance.ts'
import { DEFAULT_PALETTE } from '../packages/core/src/palette.ts'

const SCHEMA_URL = 'https://runek.nullorder.org/r/world.schema.json'
const vec3 = {
  type: 'array',
  prefixItems: Array(3).fill({ type: 'number' }),
  minItems: 3,
  maxItems: 3,
}

function propType(prop, component) {
  switch (prop.type) {
    case 'number':
    case 'boolean':
      return { type: prop.type }
    case 'string':
      return prop.suggestions?.length
        ? { type: 'string', examples: prop.suggestions }
        : { type: 'string' }
    case 'color':
      return { type: 'string', examples: ['#7a5a40'] }
    case 'enum':
      return { enum: prop.options }
    case 'vec3':
      return vec3
    case 'tuple':
      return {
        type: 'array',
        prefixItems: prop.items.map((i) => propType(i, component)),
        minItems: prop.items.length,
        maxItems: prop.items.length,
      }
    case 'array':
      return { type: 'array', items: propType(prop.items, component) }
    case 'object':
      return { $ref: `#/$defs/${defKey(component, prop.ref)}` }
    case 'union':
      return { anyOf: prop.variants.map((v) => propType(v, component)) }
    default:
      return {}
  }
}

const defKey = (component, ref) => `${component}.${ref}`.replaceAll('/', '_')

function objectSchema(props, component) {
  const properties = {}
  const required = []
  for (const [name, prop] of Object.entries(props)) {
    if (['function', 'node', 'instance'].includes(prop.type)) continue
    properties[name] = {
      ...propType(prop, component),
      ...(prop.doc ? { description: prop.doc } : {}),
      ...(prop.default !== undefined ? { default: prop.default } : {}),
    }
    if (!prop.optional) required.push(name)
  }
  return {
    type: 'object',
    properties,
    ...(required.length ? { required } : {}),
    additionalProperties: false,
  }
}

export function worldSchema(components) {
  const types = Object.keys(components).sort()
  const $defs = {}
  for (const [name, component] of Object.entries(components)) {
    $defs[`props.${name}`] = {
      ...(component.description ? { description: component.description } : {}),
      ...objectSchema(component.props, name),
    }
    for (const [ref, def] of Object.entries(component.defs ?? {})) {
      $defs[defKey(name, ref)] = objectSchema(def.props, name)
    }
  }

  $defs.node = {
    type: 'object',
    required: ['type'],
    properties: {
      type: {
        description:
          'Component name (PascalCase registry key), `Group` for a plain transform, `Zone` for a room the world hides while out of sight, or one of your own components.',
        anyOf: [{ enum: ['Group', 'Zone', ...types] }, { type: 'string' }],
      },
      id: { type: 'string', description: 'Stable identity; the editor fills it in.' },
      anchor: {
        enum: ['ground', 'surface'],
        description:
          'Measure position[1] as an offset above the ground (`ground`) or the highest surface (`surface`).',
      },
      props: { type: 'object' },
      children: { type: 'array', items: { $ref: '#/$defs/node' } },
    },
    additionalProperties: false,
    allOf: [...types, 'Zone'].map((type) => ({
      if: { properties: { type: { const: type } }, required: ['type'] },
      // biome-ignore lint/suspicious/noThenProperty: JSON Schema's if/then keyword
      then: { properties: { props: { $ref: `#/$defs/props.${type}` } } },
    })),
  }

  const vec3 = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }
  $defs['props.Zone'] = {
    type: 'object',
    description:
      "A space hidden while it can't be seen: the viewer sees its own zone, and through each portal in view the zone beyond (two portals deep).",
    required: ['id'],
    properties: {
      id: { type: 'string', description: 'Unique in the world; portals name it in `to`.' },
      box: {
        type: 'array',
        items: vec3,
        minItems: 2,
        maxItems: 2,
        description:
          "[[minX, minY, minZ], [maxX, maxY, maxZ]] in the zone's frame. Left out, the box of what's inside.",
      },
      portals: {
        type: 'array',
        description: 'Openings onto other zones; declare each once, on either side.',
        items: {
          type: 'object',
          required: ['to', 'at', 'size'],
          properties: {
            to: { type: 'string', description: 'The zone it opens onto, or "outside".' },
            at: { ...vec3, description: "The opening's center, in the zone's frame." },
            size: {
              type: 'array',
              items: { type: 'number', exclusiveMinimum: 0 },
              minItems: 2,
              maxItems: 2,
              description: '[width, height] upright, or [width, depth] for a level opening.',
            },
            facing: {
              anyOf: [{ type: 'number' }, { enum: ['up', 'down'] }],
              description:
                'The way you look through it from this zone: a heading in radians (0 looks along +z), or "up" / "down" for a level opening such as an open roof. Left out, seen from either side.',
            },
          },
          additionalProperties: false,
        },
      },
      position: vec3,
      rotation: vec3,
    },
    additionalProperties: false,
  }

  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: SCHEMA_URL,
    title: 'Runek world',
    description:
      'A Runek world as data: world settings plus a tree of component nodes. See https://runek.nullorder.org/docs/worlds-as-data',
    type: 'object',
    required: ['version', 'nodes'],
    properties: {
      $schema: { type: 'string' },
      version: { const: 1 },
      meta: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          description: { type: 'string' },
          authors: {
            type: 'array',
            items: {
              type: 'object',
              required: ['name'],
              properties: { name: { type: 'string' }, url: { type: 'string' } },
              additionalProperties: false,
            },
          },
          license: { type: 'string' },
          source: {
            type: 'object',
            required: ['url'],
            properties: {
              url: { type: 'string' },
              path: { type: 'string' },
              branch: { type: 'string' },
            },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      },
      unit: { type: 'number', description: 'Meters per unit.', default: 1 },
      gravity: { ...vec3, default: [0, -9.81, 0] },
      ground: { type: 'number', description: 'Baseline ground level (Y).', default: 0 },
      time: {
        type: 'string',
        pattern: '^\\d{1,2}:\\d{2}$',
        description: 'Pinned time of day, "HH:MM" (24h).',
      },
      timezone: { type: 'string', description: 'IANA zone for a live, clock-driven day/night.' },
      avatar: { enum: ['first', 'third', 'overhead'], description: 'Default player camera view.' },
      controls: {
        type: 'object',
        description: 'Input remap: action to KeyboardEvent.code values.',
        additionalProperties: { type: 'array', items: { type: 'string' } },
      },
      touch: {
        description:
          'On-screen touch controls: true always, false never, { hand } for the side the stick is on. Unset, they appear once the screen is touched.',
        oneOf: [
          { type: 'boolean' },
          {
            type: 'object',
            properties: { hand: { enum: ['left', 'right'] } },
            additionalProperties: false,
          },
        ],
      },
      palette: {
        type: 'object',
        description: 'Color-slot overrides for every component.',
        properties: Object.fromEntries(
          Object.entries(DEFAULT_PALETTE).map(([slot, color]) => [
            slot,
            { type: 'string', default: color },
          ]),
        ),
        additionalProperties: false,
      },
      fonts: {
        type: 'object',
        description: 'Font URLs by role, and fallback fonts for characters a role lacks.',
        properties: {
          display: { type: 'string' },
          body: { type: 'string' },
          fallback: {
            description: 'Fonts tried in order for characters the role font lacks.',
            anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
          },
        },
        additionalProperties: false,
      },
      stream: {
        description:
          'Mount only the nodes near the viewer, for dense worlds: true, or { radius, cell, build, instance }.',
        anyOf: [
          { type: 'boolean' },
          {
            type: 'object',
            properties: {
              radius: { type: 'number', exclusiveMinimum: 0, default: 80 },
              cell: { type: 'number', exclusiveMinimum: 0, default: 20 },
              build: {
                type: 'boolean',
                default: true,
                description: 'Mount components that have a build function without React.',
              },
              lod: {
                type: 'number',
                minimum: 0,
                deprecated: true,
                description: "Moved to the world's own `lod` setting.",
              },
              budget: {
                type: 'number',
                exclusiveMinimum: 0,
                deprecated: true,
                description: "Moved to the world's own `lod` setting (`{ budget }`).",
              },
              instance: {
                type: 'boolean',
                default: true,
                description:
                  'Draw identical built parts across nodes as one instanced mesh per cell.',
              },
            },
            additionalProperties: false,
          },
        ],
      },
      lod: {
        description:
          'How finely things with detail tiers draw by distance: a scale on their declared distances (0 draws everything at full detail), or { scale, budget }.',
        anyOf: [
          { type: 'number', minimum: 0, default: 1 },
          {
            type: 'object',
            properties: {
              scale: { type: 'number', minimum: 0, default: 1 },
              budget: {
                type: 'number',
                exclusiveMinimum: 0,
                description: 'The most drawn at full detail at once, nearest first.',
              },
            },
            additionalProperties: false,
          },
        ],
      },
      luminance: {
        type: 'object',
        description:
          'How bright glowing surfaces are, per kind, relative to diffuse white (1 is face value).',
        properties: Object.fromEntries(
          Object.keys(DEFAULT_LUMINANCE).map((level) => [
            level,
            { type: 'number', minimum: 0, default: DEFAULT_LUMINANCE[level] },
          ]),
        ),
        additionalProperties: false,
      },
      fog: {
        type: 'object',
        required: ['color', 'near', 'far'],
        properties: {
          color: { type: 'string' },
          near: { type: 'number' },
          far: { type: 'number' },
        },
        additionalProperties: false,
      },
      nodes: { type: 'array', items: { $ref: '#/$defs/node' } },
    },
    additionalProperties: false,
    $defs,
  }
}
