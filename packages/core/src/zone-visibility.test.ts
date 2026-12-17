import { Box3, Frustum, Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import {
  OUTSIDE,
  type PlacedPortal,
  placePortal,
  portalInView,
  portalsByZone,
  visibleZones,
  wideView,
  type ZoneShape,
  zoneAt,
} from './zone-visibility'

const box = (min: [number, number, number], max: [number, number, number]) =>
  new Box3(new Vector3(...min), new Vector3(...max))

// Two rooms side by side along x, a doorway between them at x = 0, and a closet inside the east
// room with a door onto it.
const zones = new Map<string, ZoneShape>([
  ['west', { id: 'west', box: box([-10, 0, -5], [0, 4, 5]), parent: null }],
  ['east', { id: 'east', box: box([0, 0, -5], [10, 4, 5]), parent: null }],
  ['closet', { id: 'closet', box: box([8, 0, 3], [10, 3, 5]), parent: 'east' }],
])

const doorway = placePortal('west', {
  to: 'east',
  at: [0, 1.5, 0],
  size: [2, 3],
  facing: Math.PI / 2,
})
const closetDoor = placePortal('closet', {
  to: 'east',
  at: [9, 1, 3],
  size: [1, 2],
  facing: Math.PI,
})
const portals = portalsByZone([doorway, closetDoor])

function view(eye: Vector3, yaw: number, fov = 70) {
  const camera = new PerspectiveCamera(fov, 16 / 9, 0.1, 500)
  camera.position.copy(eye)
  camera.lookAt(eye.x + Math.sin(yaw), eye.y, eye.z + Math.cos(yaw))
  camera.updateMatrixWorld()
  return new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  )
}

describe('zoneAt', () => {
  it('finds the smallest box holding the point', () => {
    expect(zoneAt(zones, new Vector3(-5, 1, 0))).toBe('west')
    expect(zoneAt(zones, new Vector3(5, 1, 0))).toBe('east')
    expect(zoneAt(zones, new Vector3(9, 1, 4))).toBe('closet')
    expect(zoneAt(zones, new Vector3(50, 1, 0))).toBe(OUTSIDE)
  })

  it('keeps the current zone on a shared wall', () => {
    const onWall = new Vector3(0, 1, 0)
    expect(zoneAt(zones, onWall, 'east')).toBe('east')
    expect(zoneAt(zones, onWall, 'west')).toBe('west')
    expect(zoneAt(zones, new Vector3(0.03, 1, 0), 'west')).toBe('west')
    expect(zoneAt(zones, new Vector3(0.2, 1, 0), 'west')).toBe('east')
  })

  it('steps into a zone nested in the current one', () => {
    expect(zoneAt(zones, new Vector3(9, 1, 4), 'east')).toBe('closet')
  })

  it('skips zones without a box yet', () => {
    const pending = new Map(zones)
    pending.set('late', { id: 'late', box: null, parent: null })
    expect(zoneAt(pending, new Vector3(-5, 1, 0))).toBe('west')
  })
})

describe('placePortal', () => {
  it('fills a slab around the opening, across the way through', () => {
    expect(doorway.through?.x).toBeCloseTo(1)
    expect(doorway.box.min.z).toBeCloseTo(-1)
    expect(doorway.box.max.z).toBeCloseTo(1)
    expect(doorway.box.min.x).toBeCloseTo(-0.3)
    expect(doorway.box.max.y).toBeCloseTo(3)
  })

  it('follows its zone through a matrix', () => {
    const moved = placePortal(
      'a',
      { to: 'b', at: [0, 1, 0], size: [2, 2], facing: 0 },
      new Matrix4().makeRotationY(Math.PI / 2).setPosition(5, 0, 0),
    )
    expect(moved.center.x).toBeCloseTo(5)
    expect(moved.through?.x).toBeCloseTo(1)
  })

  it('lists each opening from both sides', () => {
    const fromEast = portals.get('east') ?? []
    expect(fromEast.map((p: PlacedPortal) => p.to).sort()).toEqual(['closet', 'west'])
    expect(fromEast.find((p) => p.to === 'west')?.through?.x).toBeCloseTo(-1)
  })
})

describe('visibleZones', () => {
  it('sees through a doorway in view', () => {
    const eye = new Vector3(-5, 1.6, 0)
    expect(
      [...visibleZones(zones, portals, 'west', eye, view(eye, Math.PI / 2), 1)].sort(),
    ).toEqual(['east', 'west'])
    // Two deep, the closet door is in view across the east room.
    expect(visibleZones(zones, portals, 'west', eye, view(eye, Math.PI / 2)).has('closet')).toBe(
      true,
    )
  })

  it('hides a room whose doorway is behind the viewer', () => {
    const eye = new Vector3(-5, 1.6, 0)
    expect([...visibleZones(zones, portals, 'west', eye, view(eye, -Math.PI / 2))]).toEqual([
      'west',
    ])
  })

  it('walks two portals deep, and shows the parent of a seen zone', () => {
    const eye = new Vector3(-5, 1.6, 4)
    const seen = visibleZones(zones, portals, 'west', eye, view(eye, Math.PI / 2, 100))
    expect(seen.has('east')).toBe(true)
    // The closet's door faces -z from inside, so from the west room it opens away from the eye.
    const fromCloset = visibleZones(
      zones,
      portals,
      'closet',
      new Vector3(9, 1.5, 4),
      view(new Vector3(9, 1.5, 4), Math.PI),
    )
    expect([...fromCloset].sort()).toEqual(['closet', 'east'])
  })

  it('stops at the depth', () => {
    const eye = new Vector3(9, 1.5, 4)
    const seen = visibleZones(zones, portals, 'closet', eye, view(eye, Math.PI), 1)
    expect(seen.has('west')).toBe(false)
  })

  it('always sees through a portal the eye stands in', () => {
    const eye = new Vector3(0, 1.5, 0)
    expect(portalInView(doorway, eye, view(eye, -Math.PI / 2))).toBe(true)
  })

  it("doesn't lead on from the far side of a one-way opening", () => {
    const eye = new Vector3(5, 1.6, 0)
    // From the east room, looking back west at the doorway as the west room sees it.
    expect(portalInView(doorway, eye, view(eye, -Math.PI / 2))).toBe(false)
    expect(
      portalInView(
        portals.get('east')?.find((p) => p.to === 'west') as PlacedPortal,
        eye,
        view(eye, -Math.PI / 2),
      ),
    ).toBe(true)
  })
})

describe('level portals', () => {
  // A room open to the sky, looked through upward.
  const roof = placePortal('room', { to: 'outside', at: [0, 4, 0], size: [10, 10], facing: 'up' })
  const [fromRoom] = portalsByZone([roof]).get('room') ?? []
  const [fromOutside] = portalsByZone([roof]).get('outside') ?? []

  it('is a flat slab across the opening', () => {
    expect(roof.box.min.y).toBeCloseTo(3.7)
    expect(roof.box.max.x).toBeCloseTo(5)
    expect(roof.box.max.z).toBeCloseTo(5)
  })

  it('leads out from below and in only from above', () => {
    const below = new Vector3(0, 1.6, -4)
    expect(portalInView(fromRoom, below, view(below, 0, 120))).toBe(true)
    const beside = new Vector3(20, 1.6, 0)
    expect(portalInView(fromOutside, beside, view(beside, -Math.PI / 2, 120))).toBe(false)
    const above = new Vector3(20, 12, 0)
    expect(portalInView(fromOutside, above, view(above, -Math.PI / 2, 120))).toBe(true)
  })
})

describe('wideView', () => {
  it('holds what a 150 degree lens shows and drops what is behind', () => {
    const eye = new Vector3(0, 1.6, 0)
    const half = (75 * Math.PI) / 180
    const v = wideView(
      eye,
      new Vector3(0, 0, 1),
      new Vector3(Math.sin(half), 0, Math.cos(half)),
      new Vector3(-Math.sin(half), 0, Math.cos(half)),
    )
    expect(v.containsPoint(new Vector3(3, 1.6, 1.5))).toBe(true)
    expect(v.containsPoint(new Vector3(-3, 40, 1.5))).toBe(true)
    expect(v.containsPoint(new Vector3(3, 1.6, 0.3))).toBe(false)
    expect(v.containsPoint(new Vector3(0, 1.6, -2))).toBe(false)
  })
})
