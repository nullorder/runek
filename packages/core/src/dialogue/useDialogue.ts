import { useFrame } from '@react-three/fiber'
import { type RefObject, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { type Object3D, Vector3 } from 'three'
import { controlOf, DEFAULT_INTERACT, type InteractionAction, useInteraction } from '../interaction'
import { keyLabel } from '../keyboard'
import { useWorld } from '../useWorld'
import {
  chooseLine,
  type DialogueCloseReason,
  type DialogueEvent,
  type DialogueLine,
  type DialogueState,
  lineAt,
  nextLine,
} from './state'
import type { Conversation } from './store'

/** The id of the Talk action a conversation adds to a prompt. */
export const TALK_ACTION = '$talk'

/** How much farther than its reach a conversation lets the avatar wander before it closes. */
export const DIALOGUE_LEASH = 1.5

export interface DialogueOptions {
  /** What the figure says (see `DialogueLine`). Empty or unset: no Talk action. */
  dialogue?: readonly DialogueLine[]
  /** Shown as the speaker. */
  speaker?: string | null
  /** Other actions to offer beside Talk; as for `useInteraction`. */
  actions?: InteractionAction[]
  /** How close the avatar must come, in units. Default 2. */
  radius?: number
  /** For the other actions. */
  onAction?: (id: string) => void
  /** An answer was picked: its `id`. */
  onSelect?: (choiceId: string) => void
  /** Everything that happens in the conversation. */
  onDialogue?: (event: DialogueEvent) => void
  /** Default true. */
  enabled?: boolean
}

export interface DialogueBinding {
  /** This one's prompt is the focused one (draw it, unless `talking`). */
  focused: boolean
  /** A conversation with it is open. */
  talking: boolean
  /** The same, for reading in `useFrame`. */
  talkingRef: RefObject<boolean>
  /** What the prompt offers now (Talk or Next first, when there's a conversation). */
  actions: InteractionAction[]
}

const NO_ACTIONS: InteractionAction[] = []
const DIGITS = [
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Digit5',
  'Digit6',
  'Digit7',
  'Digit8',
  'Digit9',
]

/**
 * Offer `actions` near `anchor` (as `useInteraction` does) and, when there is `dialogue`, a Talk
 * action that opens a conversation: the world's panel shows each line, `interact` (E) or a tap goes
 * on, digits or taps pick answers, Escape or walking away closes it. Only one conversation is open
 * in a world; while it is, nothing else offers or takes keys. A conversation closed early picks up
 * where it was when reopened; a finished one starts over.
 */
export function useDialogue(
  anchor: RefObject<Object3D | null>,
  {
    dialogue: lines,
    speaker = null,
    actions = NO_ACTIONS,
    radius = 2,
    onAction,
    onSelect,
    onDialogue,
    enabled = true,
  }: DialogueOptions,
): DialogueBinding {
  const { dialogue: hub, controls, keyboard, player, unit } = useWorld()
  const token = useMemo(() => ({}), [])
  const talks = !!hub && !!lines && lines.length > 0
  const script = talks ? (lines as readonly DialogueLine[]) : null
  const scriptKey = useMemo(() => (script ? JSON.stringify(script) : ''), [script])

  const [talking, setTalking] = useState(false)
  const talkingRef = useRef(false)
  const state = useRef<DialogueState | null>(null)
  const resume = useRef({ key: scriptKey, index: 0 })
  if (resume.current.key !== scriptKey) resume.current = { key: scriptKey, index: 0 }
  const [waiting, setWaiting] = useState(false)

  // Everything the callbacks below read, current every render, so none goes stale.
  const live = useRef({ script, speaker, onSelect, onDialogue, controls })
  live.current = { script, speaker, onSelect, onDialogue, controls }

  const api = useMemo(() => {
    const emit = (event: DialogueEvent) => live.current.onDialogue?.(event)
    const publish = () => {
      const st = state.current
      const { script, speaker, controls } = live.current
      if (!st || !script || !hub) return
      const line = lineAt(script, st.index)
      if (!line) return
      const code = controls[DEFAULT_INTERACT]?.[0]
      const conversation: Conversation = {
        speaker,
        say: line.say,
        choices: line.choices,
        echo: st.echo,
        key: code ? keyLabel(code) : null,
        next: () => api.next(),
        choose: (i) => api.choose(i),
        close: () => api.close('cancel'),
      }
      hub.show(token, conversation)
      setWaiting(line.choices.length > 0)
    }
    const at = (st: DialogueState) => {
      const line = live.current.script && lineAt(live.current.script, st.index)
      emit({ type: 'line', index: st.index, ...(line?.id ? { id: line.id } : {}) })
    }
    return {
      open() {
        const { script } = live.current
        if (!script || !hub || state.current || hub.busy(token)) return
        const index = Math.min(resume.current.index, script.length - 1)
        state.current = { index, echo: null }
        talkingRef.current = true
        setTalking(true)
        publish()
        emit({ type: 'open', index })
        at(state.current)
      },
      next() {
        const { script } = live.current
        const st = state.current
        if (!script || !st) return
        const step = nextLine(script, st)
        if (step === 'end') api.close('end')
        else if (step !== st) {
          state.current = step
          publish()
          at(step)
        }
      },
      choose(i: number) {
        const { script } = live.current
        const st = state.current
        if (!script || !st) return
        const step = chooseLine(script, st, i)
        if (!step) return
        live.current.onSelect?.(step.picked.id)
        emit({ type: 'choice', id: step.picked.id, index: st.index })
        if (step.next === 'end') api.close('end')
        else {
          state.current = step.next
          publish()
          at(step.next)
        }
      },
      close(reason: DialogueCloseReason) {
        const st = state.current
        if (!st) return
        resume.current.index = reason === 'end' ? 0 : st.index
        state.current = null
        talkingRef.current = false
        setTalking(false)
        setWaiting(false)
        hub?.hide(token)
        emit({ type: 'close', reason })
      },
      republish: () => publish(),
    }
  }, [hub, token])

  // A new script, or none, while talking: close quietly. Leaving the world: let go of the panel.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `scriptKey` is the trigger
  useEffect(() => {
    if (state.current) api.close('cancel')
  }, [scriptKey, api])
  useEffect(() => () => hub?.hide(token), [hub, token])
  // A remap or a new speaker shows straight away.
  useEffect(() => {
    if (state.current) api.republish()
  }, [controls, speaker, api])

  // While talking: digits answer, Escape closes. Through the world's keys, so text fields keep them.
  useEffect(() => {
    if (!talking || !keyboard) return
    const down = new Set<string>()
    const onDown = (event: Event) => {
      const { code } = event as KeyboardEvent
      if (down.has(code)) return
      down.add(code)
      if (code === 'Escape') api.close('cancel')
      const digit = DIGITS.indexOf(code)
      if (digit >= 0) api.choose(digit)
    }
    const onUp = (event: Event) => down.delete((event as KeyboardEvent).code)
    keyboard.addEventListener('keydown', onDown)
    keyboard.addEventListener('keyup', onUp)
    return () => {
      keyboard.removeEventListener('keydown', onDown)
      keyboard.removeEventListener('keyup', onUp)
    }
  }, [talking, keyboard, api])

  // Walking away closes it, a little past reach so it doesn't flicker at the edge.
  const v = useMemo(() => ({ at: new Vector3(), from: new Vector3() }), [])
  useFrame(({ camera }) => {
    if (!talkingRef.current) return
    const node = anchor.current
    if (!node) return
    node.getWorldPosition(v.at)
    const avatar = player?.current
    if (avatar) avatar.getWorldPosition(v.from)
    else v.from.copy(camera.position)
    if (Math.hypot(v.at.x - v.from.x, v.at.z - v.from.z) > radius * DIALOGUE_LEASH * unit) {
      api.close('away')
    }
  })

  // The prompt: Talk (Next while talking, nothing while answers wait) beside the other actions; a
  // conversation takes `interact`, so another action on it is left out.
  const warned = useRef(false)
  const others = useMemo(() => {
    if (!script) return actions
    const kept = actions.filter((a) => controlOf(a) !== DEFAULT_INTERACT)
    if (kept.length < actions.length && !warned.current) {
      warned.current = true
      console.warn(
        'useDialogue: an action on `interact` was left out; a conversation uses that key for Talk.',
      )
    }
    return kept
  }, [actions, script])
  const offered = useMemo<InteractionAction[]>(() => {
    if (!script) return others
    if (talking && waiting) return others
    return [{ id: TALK_ACTION, label: talking ? 'Next' : 'Talk' }, ...others]
  }, [script, others, talking, waiting])
  const latest = useRef(onAction)
  latest.current = onAction
  const focused = useInteraction(anchor, {
    actions: offered,
    radius,
    enabled,
    owner: token,
    onAction: (id) => {
      if (id !== TALK_ACTION) latest.current?.(id)
      else if (state.current) api.next()
      else api.open()
    },
  })

  return { focused, talking, talkingRef, actions: offered }
}

/** The open conversation in this world, or null: for drawing one's own panel inside the canvas.
 *  Outside it, use `<World onConversation>`. */
export function useConversation(): Conversation | null {
  const { dialogue: hub } = useWorld()
  return useSyncExternalStore(
    hub?.subscribe ?? never,
    () => hub?.snapshot() ?? null,
    () => null,
  )
}

const never = () => () => {}
