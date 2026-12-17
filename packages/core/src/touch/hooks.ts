import { useEffect, useSyncExternalStore } from 'react'
import { useWorld } from '../useWorld'
import type { TouchStick } from './stick'
import type { TouchIcon, TouchSlot } from './store'

const never = () => () => {}

/**
 * Put a button on the touch controls while `visible`, pressing the world `controls` action
 * `action` (its first bound key), so on a phone it does what that key does. An action with no
 * key bound gets no button. Draws nothing until the screen is touched, and nothing at all under a
 * world with `touch={false}`.
 */
export function useTouchButton(
  action: string,
  options: { label: string; icon?: TouchIcon; slot?: TouchSlot; order?: number },
  visible = true,
): void {
  const { touch } = useWorld()
  const { label, icon, slot, order } = options
  useEffect(() => {
    if (!touch || !visible) return
    return touch.add({ action, label, icon, slot, order })
  }, [touch, visible, action, label, icon, slot, order])
}

/** Whether the touch controls are on screen, e.g. to leave key caps out of a prompt. */
export function useTouchShown(): boolean {
  const { touch } = useWorld()
  return useSyncExternalStore(
    touch?.subscribe ?? never,
    () => touch?.shown ?? false,
    () => false,
  )
}

/** The touch stick, for whatever moves with it (read it in `useFrame`), or null outside a world
 *  that has one. Mounting this is what puts the stick on screen. */
export function useTouchStick(): TouchStick | null {
  const { touch } = useWorld()
  useEffect(() => touch?.claimStick(), [touch])
  return touch?.stick ?? null
}
