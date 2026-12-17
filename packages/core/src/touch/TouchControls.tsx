import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { isEditableTarget } from '../input'
import type { WorldControls } from '../keyboard'
import { clampKnob, placeBase, pushStick, releaseStick, STICK_RADIUS } from './stick'
import {
  HeldKeys,
  keyForAction,
  type TouchButton,
  type TouchIcon,
  type TouchInput,
  touchHand,
  type WorldTouch,
} from './store'

export interface TouchControlsProps {
  input: TouchInput
  controls: WorldControls
  /** The world's key source: buttons press keys on it. */
  keys: EventTarget
  /** The world's `touch` setting. */
  touch?: WorldTouch
  /** False while the world takes no input (`input={false}`, `paused`): nothing shows. */
  enabled: boolean
}

const ICONS: Record<TouchIcon, string> = {
  jump: 'M12 19V5M5 12l7-7 7 7',
  dive: 'M12 5v14M19 12l-7 7-7-7',
  view: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6z',
}

/**
 * The on-screen controls `World` lays over its canvas on a touch screen: a stick that appears
 * under the thumb in the lower corner, and buttons that press the world's own `controls` actions
 * on its key source. Everything else on the canvas stays the canvas's (looking around is the
 * avatar's own drag). Shown once the screen is touched, hidden again by a key or a mouse.
 */
export function TouchControls({ input, controls, keys, touch, enabled }: TouchControlsProps) {
  const snap = useSyncExternalStore(input.subscribe, input.snapshot, input.snapshot)
  const hand = touchHand(touch)
  const auto = touch !== true && touch !== false
  const visible =
    enabled && touch !== false && snap.shown && (snap.stick || snap.buttons.length > 0)
  const held = useMemo(() => new HeldKeys(keys), [keys])
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (touch === true) input.setShown(true)
    else if (touch === false) input.setShown(false)
  }, [touch, input])

  // A key or a mouse means the screen isn't being touched: get out of the way until it is.
  useEffect(() => {
    if (!auto) return
    const onKey = (event: KeyboardEvent) => {
      if (event.isTrusted && !isEditableTarget(event.target)) input.setShown(false)
    }
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && (event.movementX || event.movementY)) {
        input.setShown(false)
      }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointermove', onMove)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointermove', onMove)
    }
  }, [auto, input])

  // Nothing stays pressed once the controls go, and the page scrolls again where they were.
  useEffect(() => {
    const wrapper = root.current?.parentElement
    if (wrapper) wrapper.style.touchAction = visible ? 'none' : ''
    if (visible) return
    held.releaseAll()
    releaseStick(input.stick)
  }, [visible, held, input])
  useEffect(() => {
    const release = () => {
      held.releaseAll()
      releaseStick(input.stick)
    }
    window.addEventListener('blur', release)
    document.addEventListener('visibilitychange', release)
    return () => {
      window.removeEventListener('blur', release)
      document.removeEventListener('visibilitychange', release)
      release()
    }
  }, [held, input])

  const buttons = snap.buttons.filter((b) => keyForAction(controls, b.action) !== null)
  const main = buttons.filter((b) => (b.slot ?? 'main') === 'main')
  const actions = buttons.filter((b) => b.slot === 'action')
  const corner = buttons.filter((b) => b.slot === 'corner')

  return (
    <div ref={root} className="runek-touch" data-hand={hand} hidden={!visible}>
      <style>{CSS}</style>
      {visible && snap.stick && <Stick input={input} />}
      {visible && (
        <>
          <div className="runek-touch-cluster">
            {actions.length > 0 && (
              <div className="runek-touch-actions">
                {actions.map((b) => (
                  <Key key={`${b.action}:${b.label}`} button={b} controls={controls} held={held} />
                ))}
              </div>
            )}
            <div className="runek-touch-main">
              {main.map((b, i) => (
                <Key
                  key={`${b.action}:${b.label}`}
                  button={b}
                  controls={controls}
                  held={held}
                  big={i === 0}
                />
              ))}
            </div>
          </div>
          {corner.length > 0 && (
            <div className="runek-touch-corner">
              {corner.map((b) => (
                <Key key={`${b.action}:${b.label}`} button={b} controls={controls} held={held} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** The stick: a zone in the lower corner; the base lands under the thumb, the knob follows it. */
function Stick({ input }: { input: TouchInput }) {
  const base = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)
  const grab = useRef<{ pointer: number; x: number; y: number } | null>(null)
  const [active, setActive] = useState(false)

  const move = (event: ReactPointerEvent) => {
    const g = grab.current
    if (!g || g.pointer !== event.pointerId) return
    const dx = event.clientX - g.x
    const dy = event.clientY - g.y
    const stick = pushStick(input.stick, dx, dy)
    const [kx, ky] = clampKnob(dx, dy)
    if (knob.current) knob.current.style.transform = `translate(${kx}px, ${ky}px)`
    if (base.current) base.current.dataset.run = stick.run ? 'true' : 'false'
  }

  const end = (event: ReactPointerEvent) => {
    if (grab.current?.pointer !== event.pointerId) return
    grab.current = null
    releaseStick(input.stick)
    setActive(false)
    if (knob.current) knob.current.style.transform = ''
    if (base.current) {
      base.current.style.left = ''
      base.current.style.top = ''
      base.current.dataset.run = 'false'
    }
  }

  useEffect(
    () => () => {
      releaseStick(input.stick)
    },
    [input],
  )

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a thumb zone; keyboards have WASD
    <div
      className="runek-touch-zone"
      onPointerDown={(event) => {
        if (grab.current || event.pointerType === 'mouse') return
        event.preventDefault()
        capture(event)
        const rect = event.currentTarget.getBoundingClientRect()
        const [bx, by] = placeBase(
          event.clientX - rect.left,
          event.clientY - rect.top,
          rect.width,
          rect.height,
        )
        grab.current = { pointer: event.pointerId, x: rect.left + bx, y: rect.top + by }
        if (base.current) {
          base.current.style.left = `${bx}px`
          base.current.style.top = `${by}px`
        }
        setActive(true)
        move(event)
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div ref={base} className="runek-touch-base" data-active={active} data-run="false">
        <div ref={knob} className="runek-touch-knob" />
      </div>
    </div>
  )
}

/** One button: holds its key down for as long as it is held. */
function Key({
  button,
  controls,
  held,
  big = false,
}: {
  button: TouchButton
  controls: WorldControls
  held: HeldKeys
  big?: boolean
}) {
  const code = keyForAction(controls, button.action) ?? ''
  const up = (event: ReactPointerEvent<HTMLButtonElement>) => {
    held.release(event.pointerId)
    delete event.currentTarget.dataset.down
  }
  return (
    <button
      type="button"
      className={`runek-touch-key${button.icon ? '' : ' runek-touch-pill'}${big ? ' runek-touch-big' : ''}`}
      aria-label={button.label}
      onPointerDown={(event) => {
        event.preventDefault()
        event.stopPropagation()
        capture(event)
        event.currentTarget.dataset.down = 'true'
        held.press(event.pointerId, code)
        navigator.vibrate?.(8)
      }}
      onPointerUp={up}
      onPointerCancel={up}
      onLostPointerCapture={up}
      onContextMenu={(event) => event.preventDefault()}
      // A keyboard or switch user activating it: one press and release.
      onClick={(event) => {
        if (event.detail !== 0) return
        held.press(-1, code)
        held.release(-1)
      }}
    >
      {button.icon ? (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d={ICONS[button.icon]} />
        </svg>
      ) : (
        button.label
      )}
    </button>
  )
}

/** Keep a pointer's moves and its release on the element it pressed, wherever it goes. A browser
 *  may refuse (a pointer that has already gone): the press still counts. */
function capture(event: ReactPointerEvent<Element>) {
  try {
    event.currentTarget.setPointerCapture(event.pointerId)
  } catch {}
}

const CSS = `
.runek-touch{position:absolute;inset:0;pointer-events:none;z-index:1;font:600 13px/1 ui-sans-serif,system-ui,-apple-system,sans-serif;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}
.runek-touch[hidden]{display:none}
.runek-touch *{touch-action:none;box-sizing:border-box}
.runek-touch-zone{position:absolute;bottom:0;left:0;width:45%;height:60%;pointer-events:auto}
.runek-touch[data-hand=left] .runek-touch-zone{left:auto;right:0}
.runek-touch-base{position:absolute;left:calc(${STICK_RADIUS}px + max(24px,env(safe-area-inset-left)));top:calc(100% - ${STICK_RADIUS}px - max(24px,env(safe-area-inset-bottom)));width:${STICK_RADIUS * 2}px;height:${STICK_RADIUS * 2}px;margin:-${STICK_RADIUS}px 0 0 -${STICK_RADIUS}px;border-radius:50%;border:2px dashed rgba(255,255,255,.3);display:flex;align-items:center;justify-content:center}
.runek-touch[data-hand=left] .runek-touch-base:not([data-active=true]){left:calc(100% - ${STICK_RADIUS}px - max(24px,env(safe-area-inset-right)))}
.runek-touch-base[data-active=true]{border:2px solid rgba(255,255,255,.55);background:rgba(10,14,20,.3)}
.runek-touch-base[data-run=true]{border:4px solid #2aa7ff;background:rgba(42,167,255,.16)}
.runek-touch-knob{width:48px;height:48px;border-radius:50%;background:rgba(255,255,255,.16)}
.runek-touch-base[data-active=true] .runek-touch-knob{background:rgba(255,255,255,.85)}
.runek-touch-base[data-run=true] .runek-touch-knob{background:#2aa7ff}
.runek-touch-base:not([data-active=true]) .runek-touch-knob{transform:none!important}
.runek-touch-cluster{position:absolute;right:max(22px,env(safe-area-inset-right));bottom:max(20px,env(safe-area-inset-bottom));display:flex;flex-direction:column;align-items:flex-end;gap:14px}
.runek-touch[data-hand=left] .runek-touch-cluster{right:auto;left:max(22px,env(safe-area-inset-left));align-items:flex-start}
.runek-touch-main{display:flex;flex-direction:row-reverse;align-items:flex-end;gap:14px}
.runek-touch[data-hand=left] .runek-touch-main{flex-direction:row}
.runek-touch-actions{display:flex;flex-direction:column;align-items:inherit;gap:10px}
.runek-touch-corner{position:absolute;top:max(14px,env(safe-area-inset-top));right:max(16px,env(safe-area-inset-right));display:flex;gap:10px}
.runek-touch[data-hand=left] .runek-touch-corner{right:auto;left:max(16px,env(safe-area-inset-left))}
.runek-touch-key{pointer-events:auto;width:56px;height:56px;padding:0;border-radius:50%;border:2px solid rgba(255,255,255,.45);background:rgba(10,14,20,.45);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer}
.runek-touch-key svg{width:22px;height:22px}
.runek-touch-big{width:68px;height:68px}
.runek-touch-big svg{width:26px;height:26px}
.runek-touch-corner .runek-touch-key{width:44px;height:44px;border-width:1px}
.runek-touch-corner .runek-touch-key svg{width:20px;height:20px}
.runek-touch-pill{width:auto;min-width:56px;height:48px;padding:0 18px;border-radius:24px;letter-spacing:.02em}
.runek-touch-key[data-down=true]{background:rgba(255,255,255,.85);color:#0a0e14;border-color:#fff}
.runek-touch-key:focus-visible{outline:2px solid #2aa7ff;outline-offset:2px}
`
