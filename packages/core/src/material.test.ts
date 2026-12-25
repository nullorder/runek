import { Color, MeshBasicMaterial, MeshStandardMaterial } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  isSharedMaterial,
  lookMaterial,
  MATERIAL_SLOTS,
  type MaterialLook,
  materialKey,
  releaseMaterial,
  resolveSlot,
  retainMaterial,
  sharedMaterial,
  sharedMaterialCount,
  shareMaterial,
} from './material'

describe('materialKey', () => {
  it('compares colors by value', () => {
    expect(materialKey({ color: '#ffffff' })).toBe(materialKey({ color: 'white' }))
    expect(materialKey({ color: 0xff0000 })).toBe(materialKey({ color: '#f00' }))
    expect(materialKey({ color: '#7a5a40' })).not.toBe(materialKey({ color: '#7a5a41' }))
  })

  it('keeps brightness above 1 apart (#59)', () => {
    const white4 = materialKey({ kind: 'basic', color: new Color(4, 4, 4), toneMapped: false })
    const white20 = materialKey({ kind: 'basic', color: new Color(20, 20, 20), toneMapped: false })
    expect(white4).not.toBe(white20)
    expect(materialKey({ color: new Color(4, 0, 0) })).not.toBe(
      materialKey({ color: new Color(20, 0, 0) }),
    )
    expect(white4).not.toBe(materialKey({ kind: 'basic', color: '#ffffff', toneMapped: false }))
  })

  it('keys colors in range by their hex, as before', () => {
    expect(materialKey({ color: '#7a5a40' })).toBe('standard|color=7a5a40')
    expect(materialKey({ color: new Color(1, 1, 1) })).toBe('standard|color=ffffff')
  })

  it('ignores key order and unset fields', () => {
    expect(materialKey({ roughness: 0.5, color: '#123456', metalness: undefined })).toBe(
      materialKey({ color: '#123456', roughness: 0.5 }),
    )
  })

  it('separates kinds and settings', () => {
    expect(materialKey({ color: 'red' })).toBe(materialKey({ kind: 'standard', color: 'red' }))
    expect(materialKey({ color: 'red' })).not.toBe(materialKey({ kind: 'basic', color: 'red' }))
    expect(materialKey({ color: 'red' })).not.toBe(materialKey({ color: 'red', flatShading: true }))
  })
})

describe('sharedMaterial', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns one instance per look, of the right kind', () => {
    const a = sharedMaterial({ color: '#335577', roughness: 0.4 })
    const b = sharedMaterial({ roughness: 0.4, color: '#357' })
    expect(a).toBe(b)
    expect(a).toBeInstanceOf(MeshStandardMaterial)
    expect((a as MeshStandardMaterial).roughness).toBe(0.4)
    expect(sharedMaterial({ kind: 'basic', color: '#335577' })).toBeInstanceOf(MeshBasicMaterial)
  })

  it('disposes a material shortly after its last user lets go', () => {
    vi.useFakeTimers()
    const look = { color: '#010203' }
    const key = materialKey(look)
    const material = sharedMaterial(look, key)
    const dispose = vi.spyOn(material, 'dispose')
    retainMaterial(key)
    vi.advanceTimersByTime(10_000)
    expect(dispose).not.toHaveBeenCalled()

    releaseMaterial(key)
    retainMaterial(key) // a remount picks it straight back up
    vi.advanceTimersByTime(10_000)
    expect(dispose).not.toHaveBeenCalled()

    const before = sharedMaterialCount()
    releaseMaterial(key)
    vi.advanceTimersByTime(10_000)
    expect(dispose).toHaveBeenCalledOnce()
    expect(sharedMaterialCount()).toBe(before - 1)
    expect(sharedMaterial(look, key)).not.toBe(material)
  })

  it('disposes a material created but never retained', () => {
    vi.useFakeTimers()
    const material = sharedMaterial({ color: '#0a0b0c' })
    const dispose = vi.spyOn(material, 'dispose')
    vi.advanceTimersByTime(10_000)
    expect(dispose).toHaveBeenCalledOnce()
  })
})

describe('material slots (#62)', () => {
  const asphalt: MaterialLook = { slot: 'asphalt', color: '#3a3a3a', roughness: 1 }

  it('leaves the slot out of the key and off the built material', () => {
    expect(materialKey(asphalt)).toBe(materialKey({ color: '#3a3a3a', roughness: 1 }))
    const built = sharedMaterial(asphalt)
    expect(built).toBe(sharedMaterial({ color: '#3a3a3a', roughness: 1 }))
    expect('slot' in built).toBe(false)
    expect(isSharedMaterial(built)).toBe(true)
  })

  it('draws the look as given when the world has no answer', () => {
    expect(lookMaterial(asphalt, undefined)).toBe(sharedMaterial(asphalt))
    expect(lookMaterial(asphalt, { glass: new MeshBasicMaterial() })).toBe(sharedMaterial(asphalt))
    expect(lookMaterial({ color: '#3a3a3a', roughness: 1 }, { asphalt: () => wet() })).toBe(
      sharedMaterial(asphalt),
    )
  })

  it("answers a slot with the world's material", () => {
    const road = new MeshStandardMaterial({ name: 'app:asphalt' })
    expect(lookMaterial(asphalt, { asphalt: road })).toBe(road)
    expect(isSharedMaterial(road)).toBe(true)
  })

  it('makes one material per resolver, slot and look', () => {
    const make = vi.fn((look: MaterialLook) => new MeshStandardMaterial({ color: look.color }))
    const slots = { asphalt: make, concrete: make }
    const a = lookMaterial(asphalt, slots)
    expect(lookMaterial({ ...asphalt }, slots)).toBe(a)
    expect(make).toHaveBeenCalledOnce()
    expect(make).toHaveBeenCalledWith(asphalt)
    expect(isSharedMaterial(a)).toBe(true)

    expect(lookMaterial({ ...asphalt, slot: 'concrete' }, slots)).not.toBe(a)
    expect(lookMaterial({ ...asphalt, color: '#444444' }, slots)).not.toBe(a)
    expect(make).toHaveBeenCalledTimes(3)

    const other = vi.fn(() => new MeshStandardMaterial())
    expect(resolveSlot(other, asphalt)).not.toBe(a)
    expect(other).toHaveBeenCalledOnce()
  })
})

function wet() {
  return new MeshStandardMaterial({ roughness: 0.1 })
}

describe('shareMaterial', () => {
  it('lets the batcher take a material a component made itself', () => {
    const facade = new MeshBasicMaterial({ name: 'facade' })
    expect(isSharedMaterial(facade)).toBe(false)
    expect(shareMaterial(facade)).toBe(facade)
    expect(isSharedMaterial(facade)).toBe(true)
  })
})

describe('MATERIAL_SLOTS', () => {
  it('describes every slot a component can name', () => {
    for (const [slot, description] of Object.entries(MATERIAL_SLOTS)) {
      expect(description.length, slot).toBeGreaterThan(5)
      expect(description.endsWith('.'), slot).toBe(true)
    }
  })

  it('has a slot for automotive paint', () => {
    expect(MATERIAL_SLOTS['automotive.paint']).toMatch(/paint/i)
  })
})
