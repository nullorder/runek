import { useMemo, useSyncExternalStore } from 'react'
import type { WorldFonts } from '../font'
import type { TouchInput } from '../touch/store'
import type { DialogueHub } from './store'

export interface DialoguePanelProps {
  hub: DialogueHub
  /** Lifts the panel clear of the touch controls while they show. */
  touch: TouchInput
  /** The panel's text is in the world's `body` font (and `fallback`, for glyphs it lacks). */
  fonts: WorldFonts
  /** The world palette's `accent`: the speaker's name and the answer numbers, when it reads well
   *  on the panel (otherwise white). */
  accent: string
}

/** Relative luminance of a `#rgb` / `#rrggbb` color, or null for anything else. */
function luminance(color: string): number | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())
  if (!m) return null
  const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The accent if it keeps 4.5:1 against the panel's near-black, else white. */
export function readableAccent(accent: string): string {
  const l = luminance(accent)
  return l !== null && (l + 0.05) / 0.06 >= 4.5 ? accent : '#ffffff'
}

const never = () => () => {}

/**
 * The open conversation, at the bottom of the world: who is speaking, the line, and the answers
 * to pick. Real text (selectable, read aloud by screen readers as each line arrives) that never
 * takes focus from the world, so keys keep working. A tap on the panel goes on.
 */
export function DialoguePanel({ hub, touch, fonts, accent }: DialoguePanelProps) {
  const c = useSyncExternalStore(hub.subscribe, hub.snapshot, hub.snapshot)
  const touching = useSyncExternalStore(
    touch?.subscribe ?? never,
    () => touch?.shown ?? false,
    () => false,
  )
  const css = useMemo(() => {
    const faces = [fonts.body, ...[fonts.fallback ?? []].flat()]
      .map(
        (url, i) =>
          `@font-face{font-family:"runek-talk-${i}";src:url(${JSON.stringify(url)});font-display:swap}`,
      )
      .join('')
    const family = [fonts.body, ...[fonts.fallback ?? []].flat()]
      .map((_, i) => `"runek-talk-${i}"`)
      .concat('ui-sans-serif', 'system-ui', 'sans-serif')
      .join(',')
    return faces + CSS.replace('$FONT', family).replaceAll('$ACCENT', readableAccent(accent))
  }, [fonts, accent])
  if (!c) return null
  const waiting = c.choices.length > 0
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: keys go on through the world's `interact`
    // biome-ignore lint/a11y/noStaticElementInteractions: a tap anywhere on the panel goes on
    <section
      className="runek-talk"
      data-touch={touching}
      aria-label={c.speaker ? `Conversation with ${c.speaker}` : 'Conversation'}
      onClick={() => {
        if (!waiting) c.next()
      }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <style>{css}</style>
      <button
        type="button"
        className="runek-talk-close"
        aria-label="Close conversation"
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          event.stopPropagation()
          c.close()
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
      {c.echo && <p className="runek-talk-echo">You: {c.echo}</p>}
      {c.speaker && <p className="runek-talk-name">{c.speaker}</p>}
      <p className="runek-talk-line" aria-live="polite">
        {c.say}
      </p>
      {waiting ? (
        <div className="runek-talk-choices">
          {c.choices.map((choice, i) => (
            <button
              key={choice.id}
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                event.stopPropagation()
                c.choose(i)
              }}
            >
              {i < 9 && <span aria-hidden="true">{i + 1}</span>}
              {choice.label}
            </button>
          ))}
        </div>
      ) : (
        <p className="runek-talk-on" aria-hidden="true">
          {touching ? 'Tap' : (c.key ?? 'Click')} to go on
        </p>
      )}
    </section>
  )
}

const CSS = `
.runek-talk{position:absolute;left:50%;bottom:max(20px,env(safe-area-inset-bottom));transform:translateX(-50%);width:min(640px,calc(100% - 32px));box-sizing:border-box;padding:16px 44px 14px 20px;border-radius:10px;background:rgba(8,10,14,.88);color:#f4f4f2;font:15px/1.45 $FONT;z-index:2;cursor:default;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.runek-talk[data-touch=true]{bottom:calc(max(20px,env(safe-area-inset-bottom)) + 150px)}
@media (max-width:600px){.runek-talk[data-touch=true]{bottom:auto;top:max(64px,env(safe-area-inset-top))}}
.runek-talk p{margin:0}
.runek-talk-echo{font-size:13px;opacity:.6;margin-bottom:6px!important}
.runek-talk-name{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:$ACCENT;margin-bottom:4px!important}
.runek-talk-line{font-size:16px}
.runek-talk-on{margin-top:8px!important;font-size:12px;opacity:.6;text-align:right}
.runek-talk-choices{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.runek-talk-choices button{display:flex;align-items:center;gap:8px;min-height:44px;padding:8px 14px;border-radius:8px;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:14px;text-align:left;cursor:pointer}
.runek-talk-choices button:hover{background:rgba(255,255,255,.14)}
.runek-talk-choices button span{color:$ACCENT;font-weight:700;font-size:13px}
.runek-talk-close{position:absolute;top:6px;right:6px;width:36px;height:36px;padding:8px;border:0;border-radius:6px;background:transparent;color:inherit;opacity:.6;cursor:pointer}
.runek-talk-close:hover{opacity:1}
.runek-talk-close svg{width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}
.runek-talk button:focus-visible{outline:2px solid #2aa7ff;outline-offset:2px}
`
