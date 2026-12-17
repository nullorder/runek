// What the touch overlay draws and what it sends. Components inside the world ask for buttons
// (`useTouchButton`); the overlay, outside the canvas, subscribes and draws them. A button press
// is a key press on the world's key source, so every keyboard listener hears it unchanged.
import type { WorldControls } from '../keyboard'
import { createStick, type TouchStick } from './stick'

/** Which thumb a world expects on the stick. `right`-handed (the default) puts the stick on the
 *  left and the buttons on the right; `left` mirrors them. */
export type TouchHand = 'left' | 'right'

/** A world's touch setting: `true` always shows the controls, `false` never does, and an object
 *  (or nothing) shows them once the screen is touched, with the stick on the given side. */
export type WorldTouch = boolean | { hand?: TouchHand }

/** Glyphs the overlay can draw on a button. A button without one shows its label. */
export type TouchIcon = 'jump' | 'dive' | 'view'

/** Where a button sits: `main` round buttons under the thumb, `action` labelled pills above them
 *  (an interaction's verbs), `corner` small buttons in the top corner. */
export type TouchSlot = 'main' | 'action' | 'corner'

export interface TouchButton {
  /** The world `controls` action it presses (its first bound key). */
  action: string
  label: string
  icon?: TouchIcon
  slot?: TouchSlot
  /** Lower comes first within its slot (nearest the corner). Default 0. */
  order?: number
}

export interface TouchSnapshot {
  /** Whether the controls are on screen. */
  shown: boolean
  /** The buttons asked for, in drawing order (slot, then `order`, then when they were asked). */
  buttons: readonly TouchButton[]
  /** Whether anything reads the stick (a mounted `Player`). No reader, no stick drawn. */
  stick: boolean
}

/** The world's touch input: the stick the overlay writes and the buttons components ask for. */
export class TouchInput {
  readonly stick: TouchStick = createStick()
  private entries = new Map<object, { button: TouchButton; seq: number }>()
  private seq = 0
  private listeners = new Set<() => void>()
  private stickUsers = 0
  private snap: TouchSnapshot = { shown: false, buttons: [], stick: false }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  readonly snapshot = (): TouchSnapshot => this.snap

  get shown(): boolean {
    return this.snap.shown
  }

  setShown(shown: boolean): void {
    if (shown === this.snap.shown) return
    this.publish({ ...this.snap, shown })
  }

  /** Say something reads the stick until `release` is called. Returns `release`. */
  claimStick(): () => void {
    this.stickUsers++
    if (this.stickUsers === 1) this.publish({ ...this.snap, stick: true })
    let released = false
    return () => {
      if (released) return
      released = true
      this.stickUsers--
      if (this.stickUsers === 0) this.publish({ ...this.snap, stick: false })
    }
  }

  /** Ask for a button until `remove` is called. Returns `remove`. */
  add(button: TouchButton): () => void {
    const key = {}
    this.entries.set(key, { button, seq: this.seq++ })
    this.refresh()
    return () => {
      if (this.entries.delete(key)) this.refresh()
    }
  }

  private refresh() {
    const slots: Record<TouchSlot, number> = { main: 0, action: 1, corner: 2 }
    const buttons = [...this.entries.values()]
      .sort(
        (a, b) =>
          slots[a.button.slot ?? 'main'] - slots[b.button.slot ?? 'main'] ||
          (a.button.order ?? 0) - (b.button.order ?? 0) ||
          a.seq - b.seq,
      )
      .map((e) => e.button)
    this.publish({ ...this.snap, buttons })
  }

  private publish(next: TouchSnapshot) {
    this.snap = next
    for (const listener of this.listeners) listener()
  }
}

/** `KeyboardEvent.key` for a `KeyboardEvent.code`, as near as a code says: `KeyT` → `t`,
 *  `Digit1` → `1`, `Space` → ` `; anything else keeps its code. */
export function keyForCode(code: string): string {
  if (code === 'Space') return ' '
  const m = /^(?:Key|Digit|Numpad)(.)$/.exec(code)
  return m ? m[1].toLowerCase() : code
}

/** The key a button for `action` presses: the first bound to it, or null when it has none. */
export function keyForAction(controls: WorldControls, action: string): string | null {
  return controls[action]?.[0] ?? null
}

/** Dispatch a key event on the world's key source, as `useKeySource` forwards real ones. */
export function sendKey(source: EventTarget, type: 'keydown' | 'keyup', code: string): void {
  const key = keyForCode(code)
  const event =
    typeof KeyboardEvent === 'function'
      ? new KeyboardEvent(type, { key, code })
      : Object.assign(new Event(type), { key, code })
  source.dispatchEvent(event)
}

/** Buttons held down, by pointer, so each sends exactly one keyup however it is let go. */
export class HeldKeys {
  private held = new Map<number, string>()

  constructor(private source: EventTarget) {}

  press(pointer: number, code: string): void {
    if (this.held.has(pointer)) return
    this.held.set(pointer, code)
    sendKey(this.source, 'keydown', code)
  }

  release(pointer: number): void {
    const code = this.held.get(pointer)
    if (code === undefined) return
    this.held.delete(pointer)
    sendKey(this.source, 'keyup', code)
  }

  releaseAll(): void {
    for (const pointer of [...this.held.keys()]) this.release(pointer)
  }

  isHeld(code: string): boolean {
    for (const held of this.held.values()) if (held === code) return true
    return false
  }
}

/** The hand a world's `touch` setting asks for. */
export function touchHand(touch: WorldTouch | undefined): TouchHand {
  return typeof touch === 'object' && touch.hand === 'left' ? 'left' : 'right'
}
