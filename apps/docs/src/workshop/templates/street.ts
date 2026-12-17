import type { WorldNode } from '@runek/core/data'

type Vec3 = [number, number, number]

const HALF_PI = Math.PI / 2
const PI = Math.PI

// The House composite is 9 by 7 with its front at +z: a door and two windows in front, one window
// on each side, the same again upstairs (from y 3), and a stairwell at the back right.
const GROUND_WINDOW = [1.3, 1.2] as [number, number]
const UPPER_WINDOW = [1.3, 1.1] as [number, number]

/** The way into one floor of a house, in the house's own frame. */
const windows = (y: number, size: [number, number]) => [
  { to: 'outside', at: [-3, y, 3.5] as Vec3, size, facing: 0 },
  { to: 'outside', at: [3, y, 3.5] as Vec3, size, facing: 0 },
  { to: 'outside', at: [-4.5, y, 0] as Vec3, size, facing: -HALF_PI },
  { to: 'outside', at: [4.5, y, 0] as Vec3, size, facing: HALF_PI },
]

const at = (type: string, position: Vec3, props: Record<string, unknown> = {}): WorldNode => ({
  type,
  props: { position, ...props },
})

/** A living room and kitchen downstairs; the house number picks the furnishing. */
function groundFloor(n: number): WorldNode[] {
  const seed = 100 + n * 7
  return [
    at('Rug', [-1.6, 0.01, 0.2], { size: [3, 2], seed }),
    at('Sofa', [-1.6, 0, 2.2], { rotation: [0, PI, 0], seats: 2 + (n % 2), seed }),
    at('Tv', [-1.6, 0, -3.1], { seed: seed + 1 }),
    at('Table', [1.4, 0, 1.3], { width: 1.1, depth: 0.8, seed }),
    at('Chair', [1.4, 0, 0.6], { seed }),
    at('Chair', [1.4, 0, 2], { rotation: [0, PI, 0], seed: seed + 1 }),
    at('KitchenUnits', [0.6, 0, -3.15], { length: 2, sink: 1, hob: n % 3 === 0 ? 0 : 1, seed }),
    at('Fridge', [2.3, 0, -3.1], { seed }),
    at('Bookshelf', [-4.25, 0, -2.3], {
      rotation: [0, HALF_PI, 0],
      fill: 0.5 + (n % 4) * 0.1,
      seed,
    }),
    n % 2 === 0
      ? at('Lamp', [-3.8, 0, 2.7], { seed })
      : at('CeilingLight', [0, 2.9, 0.5], { kind: 'pendant', drop: 0.5, seed }),
    at('Plant', [3.8, 0, 2.8], { seed }),
    ...(RESIDENTS[n] ?? []),
  ]
}

// Who's home: a reader on the sofa, a cook at the counter. They rest while their room is unseen.
const RESIDENTS: Record<number, WorldNode[]> = {
  3: [at('Person', [-1.6, 0, 2.1], { rotation: [0, PI, 0], pose: 'sit', seed: 61 })],
  8: [at('Person', [0.6, 0, -2.4], { rotation: [0, PI, 0], pose: 'work', seed: 73 })],
}

/** A bedroom with a desk upstairs. */
function upperFloor(n: number): WorldNode[] {
  const seed = 300 + n * 11
  return [
    at('Bed', [-2.6, 3, -2.4], { width: n % 3 === 0 ? 1 : 1.4, seed }),
    at('Rug', [-2.6, 3.01, 0], { size: [2.2, 1.4], seed }),
    at('Desk', [0.9, 3, -3.1], { width: 1.2, seed }),
    at('Chair', [0.9, 3, -2.4], { rotation: [0, PI, 0], seed }),
    at('DeskLamp', [1.3, 3.75, -3.25], { seed }),
    at('Shelf', [0, 3, 3.3], { rotation: [0, PI, 0], height: 1.6, seed }),
    at('Plant', [-4, 3, 3], { height: 0.5, seed }),
  ]
}

/**
 * One house: the shell stays outside (so it's always on the street), and each floor's contents
 * are a zone, seen through its door and windows, the upper one also up the stairwell.
 */
function house(n: number, x: number, z: number, faceNorth: boolean): WorldNode {
  const id = `house-${n}`
  return {
    type: 'Group',
    props: { position: [x, 0, z], rotation: [0, faceNorth ? PI : 0, 0] },
    children: [
      { type: 'House', props: { seed: n } },
      {
        type: 'Zone',
        props: {
          id,
          box: [
            [-4.5, 0, -3.5],
            [4.5, 3, 3.5],
          ],
          portals: [
            { to: 'outside', at: [0, 1.05, 3.5], size: [1, 2.1], facing: 0 },
            ...windows(1.6, GROUND_WINDOW),
            { to: `${id}-up`, at: [3.7, 3, -1.95], size: [1.4, 3.1], facing: 'up' },
          ],
        },
        children: groundFloor(n),
      },
      {
        type: 'Zone',
        props: {
          id: `${id}-up`,
          box: [
            [-4.5, 3, -3.5],
            [4.5, 5.6, 3.5],
          ],
          portals: windows(4.45, UPPER_WINDOW),
        },
        children: upperFloor(n),
      },
    ],
  }
}

const SPACING = 12
const COLUMNS = [-2, -1, 0, 1, 2]

/** Twenty houses on a block: a row each side of the high street (z 0), and behind each a row
 *  facing the back lanes (z ±32), whose blank backs face the high street. */
export function streetNodes(): WorldNode[] {
  const rows: { z: number; faceNorth: boolean }[] = [
    { z: -9, faceNorth: false },
    { z: 9, faceNorth: true },
    { z: -23, faceNorth: true },
    { z: 23, faceNorth: false },
  ]
  const houses = rows.flatMap((row, r) =>
    COLUMNS.map((c, i) => house(r * COLUMNS.length + i + 1, c * SPACING, row.z, row.faceNorth)),
  )
  const length = COLUMNS.length * SPACING + 6
  const road = (z: number, width: number, seed: number): WorldNode =>
    at('Road', [0, 0.02, z], { rotation: [0, HALF_PI, 0], length, width, seed })
  return [
    road(0, 7, 1),
    road(-32, 5, 2),
    road(32, 5, 3),
    ...[-1, 1].flatMap((side) =>
      COLUMNS.map((c) =>
        at('Hedge', [c * SPACING, 0, side * 16], { length: 9, seed: c + 10 + side }),
      ),
    ),
    ...[-1.5, -0.5, 0.5, 1.5].map((c, i) =>
      at('StreetLamp', [c * SPACING + 6, 0, i % 2 ? 4.2 : -4.2], {
        rotation: [0, i % 2 ? PI : 0, 0],
        height: 6,
        arm: 1.6,
        seed: i,
      }),
    ),
    ...houses,
    at('Person', [3, 0, 1.8], { wander: 4, seed: 29 }),
  ]
}
