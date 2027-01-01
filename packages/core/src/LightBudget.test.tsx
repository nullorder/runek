import { advance, createRoot } from '@react-three/fiber'
import { act, lazy, StrictMode, Suspense } from 'react'
import { Object3D, PointLight, Scene } from 'three'
import { expect, it, vi } from 'vitest'
import { LightBudget } from './LightBudget'
import { useLight } from './light'

function Lamp() {
  const light = useLight({ intensity: 2 })
  return <primitive object={new Object3D()} ref={light.ref} />
}

it('keeps a lamp lit when StrictMode replays effects after suspension', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const scene = new Scene()
  const root = createRoot({} as HTMLCanvasElement)
  const gl = { render: vi.fn(), setSize: vi.fn(), setPixelRatio: vi.fn() }
  const LazyLamp = lazy(async () => ({ default: Lamp }))

  try {
    await root.configure({ scene, gl, frameloop: 'never' })
    await act(async () => {
      root.render(
        <StrictMode>
          <Suspense fallback={null}>
            <LightBudget>
              <LazyLamp />
            </LightBudget>
          </Suspense>
        </StrictMode>,
      )
    })
    advance(0.1)
    const lights = scene.getObjectsByProperty('isPointLight', true)
    expect(lights).toHaveLength(6)
    expect(lights.some((light) => light instanceof PointLight && light.intensity > 0)).toBe(true)
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
  expect(scene.getObjectByName('runek:lights')).toBeUndefined()
})
