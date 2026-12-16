import { Box3, Frustum, Group, Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { ZoneSystem } from './zone-system'
import { OUTSIDE } from './zone-visibility'

function view(eye: Vector3, yaw: number) {
  const camera = new PerspectiveCamera(70, 16 / 9, 0.1, 500)
  camera.position.copy(eye)
  camera.lookAt(eye.x + Math.sin(yaw), eye.y, eye.z + Math.cos(yaw))
  camera.updateMatrixWorld()
  return new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  )
}

function twoRooms() {
  const zones = new ZoneSystem()
  const west = new Group()
  const east = new Group()
  zones.register({
    id: 'west',
    group: west,
    declared: [
      [-10, 0, -5],
      [0, 4, 5],
    ],
    portals: [{ to: 'east', at: [0, 1.5, 0], size: [2, 3], facing: Math.PI / 2 }],
    parent: null,
  })
  zones.register({ id: 'east', group: east, declared: null, portals: [], parent: null })
  zones.measure('east', new Box3(new Vector3(0, 0, -5), new Vector3(10, 4, 5)))
  return { zones, west, east }
}

describe('ZoneSystem', () => {
  it('hides a room whose doorway is out of view, and shows it again', () => {
    const { zones, east } = twoRooms()
    const heard: string[] = []
    zones.subscribe((id, visible) => heard.push(`${id}:${visible}`))
    const awake = zones.awakeRef('east')
    const eye = new Vector3(-5, 1.6, 0)
    zones.update(eye, view(eye, -Math.PI / 2))
    expect(zones.viewer).toBe('west')
    expect(east.visible).toBe(false)
    expect(awake.current).toBe(false)
    zones.update(eye, view(eye, Math.PI / 2))
    expect(east.visible).toBe(true)
    expect(awake.current).toBe(true)
    expect(heard).toEqual(['east:false', 'east:true'])
  })

  it("takes the avatar's zone when the camera is in none", () => {
    const { zones } = twoRooms()
    const eye = new Vector3(-5, 30, 0)
    zones.update(eye, view(eye, 0), new Vector3(5, 1, 0))
    expect(zones.viewer).toBe('east')
    expect(zones.sees(OUTSIDE)).toBe(false)
  })

  it('shows everything while disabled', () => {
    const { zones, east } = twoRooms()
    const eye = new Vector3(-5, 1.6, 0)
    zones.update(eye, view(eye, -Math.PI / 2))
    zones.enabled = false
    zones.update(eye, view(eye, -Math.PI / 2))
    expect(east.visible).toBe(true)
    expect(zones.active).toBe(false)
  })

  it('shows a zone again when it unmounts hidden', () => {
    const { zones, east } = twoRooms()
    const eye = new Vector3(-5, 1.6, 0)
    zones.update(eye, view(eye, -Math.PI / 2))
    zones.unregister('east', east)
    expect(east.visible).toBe(true)
    expect(zones.hidden()).toEqual([])
  })

  it("knows the viewer's own zone from one seen through a portal", () => {
    const { zones } = twoRooms()
    const eye = new Vector3(-5, 1.6, 0)
    zones.update(eye, view(eye, Math.PI / 2))
    expect(zones.holdsViewer('west')).toBe(true)
    expect(zones.holdsViewer('east')).toBe(false)
    expect(zones.sees('east')).toBe(true)
  })
})
