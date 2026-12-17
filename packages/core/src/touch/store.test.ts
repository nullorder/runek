import { describe, expect, it } from 'vitest'
import { validateWorld } from '../validate'
import { isWorldTouch, parseWorld, serializeWorld } from '../world-data'
import { HeldKeys, keyForAction, keyForCode, sendKey, TouchInput, touchHand } from './store'

function recorder() {
  const source = new EventTarget()
  const seen: string[] = []
  for (const type of ['keydown', 'keyup'])
    source.addEventListener(type, (e) => {
      const { code, key } = e as KeyboardEvent
      seen.push(`${type} ${code} ${JSON.stringify(key)}`)
    })
  return { source, seen }
}

describe('TouchInput', () => {
  it('orders buttons by slot, then order, then when they were asked for', () => {
    const input = new TouchInput()
    input.add({ action: 'view', label: 'View', slot: 'corner' })
    const removeTalk = input.add({ action: 'talk', label: 'Talk', slot: 'action' })
    input.add({ action: 'dive', label: 'Dive', order: 1 })
    input.add({ action: 'jump', label: 'Jump' })
    expect(input.snapshot().buttons.map((b) => b.action)).toEqual(['jump', 'dive', 'talk', 'view'])
    removeTalk()
    removeTalk()
    expect(input.snapshot().buttons.map((b) => b.action)).toEqual(['jump', 'dive', 'view'])
  })

  it('tells subscribers when the controls show, and only on a change', () => {
    const input = new TouchInput()
    let calls = 0
    const stop = input.subscribe(() => calls++)
    input.setShown(true)
    input.setShown(true)
    expect(input.shown).toBe(true)
    expect(calls).toBe(1)
    stop()
    input.setShown(false)
    expect(calls).toBe(1)
  })

  it('draws the stick while anything reads it', () => {
    const input = new TouchInput()
    const a = input.claimStick()
    const b = input.claimStick()
    a()
    a()
    expect(input.snapshot().stick).toBe(true)
    b()
    expect(input.snapshot().stick).toBe(false)
  })
})

describe('virtual keys', () => {
  it('names keys the way a keyboard would', () => {
    expect(keyForCode('Space')).toBe(' ')
    expect(keyForCode('KeyT')).toBe('t')
    expect(keyForCode('Digit1')).toBe('1')
    expect(keyForCode('ArrowUp')).toBe('ArrowUp')
    expect(keyForAction({ jump: ['Space', 'KeyJ'], none: [] }, 'jump')).toBe('Space')
    expect(keyForAction({ none: [] }, 'none')).toBeNull()
    expect(keyForAction({}, 'missing')).toBeNull()
  })

  it('sends a key event the world hears like a real one', () => {
    const { source, seen } = recorder()
    sendKey(source, 'keydown', 'KeyC')
    expect(seen).toEqual(['keydown KeyC "c"'])
  })

  it('sends one keyup per press, however a button is let go', () => {
    const { source, seen } = recorder()
    const held = new HeldKeys(source)
    held.press(1, 'Space')
    held.press(1, 'Space')
    held.press(2, 'KeyC')
    expect(held.isHeld('KeyC')).toBe(true)
    held.release(1)
    held.release(1)
    held.releaseAll()
    expect(held.isHeld('KeyC')).toBe(false)
    expect(seen).toEqual([
      'keydown Space " "',
      'keydown KeyC "c"',
      'keyup Space " "',
      'keyup KeyC "c"',
    ])
  })
})

describe('the world touch key', () => {
  it('takes a boolean or a hand, and nothing else', () => {
    for (const ok of [true, false, {}, { hand: 'left' }, { hand: 'right' }]) {
      expect(isWorldTouch(ok)).toBe(true)
    }
    for (const bad of [null, 'auto', { hand: 'up' }, { hand: 'left', size: 2 }, []]) {
      expect(isWorldTouch(bad)).toBe(false)
    }
    expect(touchHand(undefined)).toBe('right')
    expect(touchHand({ hand: 'left' })).toBe('left')
    expect(touchHand(true)).toBe('right')
  })

  it('round-trips through a world file after controls, and is checked', () => {
    const text = serializeWorld({ version: 1, touch: { hand: 'left' }, controls: {}, nodes: [] })
    expect(text.indexOf('"controls"')).toBeLessThan(text.indexOf('"touch"'))
    expect(parseWorld(text).touch).toEqual({ hand: 'left' })
    expect(() => parseWorld('{"version":1,"touch":"yes","nodes":[]}')).toThrow(/touch/)
    expect(validateWorld({ version: 1, touch: { hand: 'up' }, nodes: [] }, {})).toEqual([
      expect.objectContaining({ path: ['touch'], severity: 'error' }),
    ])
    expect(validateWorld({ version: 1, touch: false, nodes: [] }, {})).toEqual([])
  })
})
