import { Billboard } from '@react-three/drei'
import {
  controlOf,
  type DialogueEvent,
  type DialogueLine,
  type InteractionAction,
  keyLabel,
  useDialogue,
  useMaterial,
  useTouchShown,
  useWorld,
  type Vec3,
  type WorldComponentProps,
} from '@runek/core'
import { type ReactNode, useRef } from 'react'
import type { Group } from 'three'
import { Sign } from './Sign'

export interface InteractableProps extends WorldComponentProps {
  /** What the player can do here. Each is pressed with a world `controls` action: `interact` (E)
   *  unless it names another (declare that one in the world: `controls: { read: ['KeyR'] }`). */
  actions?: InteractionAction[]
  /** How close the avatar must come for the prompt to show, in units. */
  radius?: number
  /** Height of the prompt above the origin, in units. */
  promptHeight?: number
  onAction?: (id: string) => void
  /** Lines it says when talked to (a signpost, a terminal): as `Person`'s `dialogue`, shown in the
   *  world's panel, with a Talk action on `interact`. */
  dialogue?: DialogueLine[]
  /** The speaker's name in the panel. */
  speaker?: string
  /** An answer was picked in the conversation: its `id`. */
  onSelect?: (choiceId: string) => void
  /** Everything that happens in the conversation. */
  onDialogue?: (event: DialogueEvent) => void
  children?: ReactNode
}

export interface InteractionPromptProps {
  actions: InteractionAction[]
  position?: Vec3
  /** Cap height of the text, in units. */
  size?: number
}

const INK = '#f6f1e7'

/** The key-and-label rows over something you can act on: one row per action, its key cap showing
 *  the key the world binds to it (so a remap relabels it). Always faces the camera. While the touch
 *  controls are up the caps are left out: each action has its own button there. */
export function InteractionPrompt({ actions, position, size = 0.09 }: InteractionPromptProps) {
  const { unit, palette, controls } = useWorld()
  const touch = useTouchShown()
  const capMaterial = useMaterial({ kind: 'basic', color: palette.accent, toneMapped: false })
  const s = size * unit
  const row = s * 2.3
  return (
    <Billboard position={position}>
      {actions.map((action, i) => {
        const code = controls[controlOf(action)]?.[0]
        const key = code ? keyLabel(code) : '?'
        const cap = Math.max(1, key.length * 0.62) * s + s * 0.9
        const y = (actions.length - 1 - i) * row
        if (touch) {
          return (
            <group key={action.id} position={[0, y, 0]}>
              <Sign variant="body" size={size} color={INK} outline={palette.metal}>
                {action.label}
              </Sign>
            </group>
          )
        }
        return (
          <group key={action.id} position={[0, y, 0]}>
            <mesh material={capMaterial} position={[-cap / 2, 0, 0]} renderOrder={1}>
              <planeGeometry args={[cap, s * 1.75]} />
            </mesh>
            <Sign
              position={[-cap / 2, 0, 0.002 * unit]}
              variant="body"
              size={size}
              color={palette.metal}
            >
              {key}
            </Sign>
            <Sign
              position={[s * 0.6, 0, 0]}
              variant="body"
              size={size}
              color={INK}
              outline={palette.metal}
              anchorX="left"
            >
              {action.label}
            </Sign>
          </group>
        )
      })}
    </Billboard>
  )
}

/**
 * Wrap anything to make it something the player can act on: walk within `radius` and a prompt
 * appears over it (`E Use`), press the key and `onAction` gets the action's `id`. Of everything
 * in range only the nearest shows its prompt and takes the key, and keys already yield to text
 * fields on the page. The actions are plain JSON, so a world file can declare them; the callback
 * is the host's. No geometry or colliders of its own.
 *
 * ```tsx
 * <Interactable actions={[{ id: 'sit', label: 'Sit' }]} onAction={sitDown}>
 *   <Chair />
 * </Interactable>
 * ```
 */
export function Interactable({
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  actions = [],
  radius = 2,
  promptHeight = 1.4,
  onAction,
  dialogue,
  speaker,
  onSelect,
  onDialogue,
  children,
}: InteractableProps) {
  const { unit } = useWorld()
  const anchor = useRef<Group>(null)
  const {
    focused,
    talking,
    actions: offered,
  } = useDialogue(anchor, {
    dialogue,
    speaker: speaker ?? null,
    actions,
    radius,
    onAction,
    onSelect,
    onDialogue,
  })
  return (
    <group ref={anchor} position={position} rotation={rotation}>
      {children}
      {focused && !talking && offered.length > 0 && (
        <InteractionPrompt actions={offered} position={[0, promptHeight * unit, 0]} />
      )}
    </group>
  )
}
