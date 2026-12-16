import type { DialogueChoice } from './state'

/** The conversation that's open, as an app reads it to draw its own (`useConversation`,
 *  `<World onConversation>`). */
export interface Conversation {
  /** Who is talking: the figure's `label`, or null. */
  speaker: string | null
  /** What they're saying now. */
  say: string
  /** The answers to pick from; empty when the line just waits to go on. */
  choices: readonly DialogueChoice[]
  /** The answer that led to this line, or null. */
  echo: string | null
  /** The key that goes on (its caption, e.g. `E`), or null when none is bound. */
  key: string | null
  /** Go on to the next line (does nothing while answers wait). */
  next: () => void
  /** Pick answer `index`. */
  choose: (index: number) => void
  /** Close it, as Escape does. */
  close: () => void
}

/** At most one conversation is open in a world: the hub holds it, by whose it is. */
export class DialogueHub {
  private owner: object | null = null
  private current: Conversation | null = null
  private listeners = new Set<() => void>()

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  readonly snapshot = (): Conversation | null => this.current

  /** Whether a conversation is open that isn't `who`'s: then nothing else offers or takes keys. */
  busy(who: object): boolean {
    return this.owner !== null && this.owner !== who
  }

  isOpen(who: object): boolean {
    return this.owner === who
  }

  /** Open or update `who`'s conversation. Refused (false) while someone else's is open. */
  show(who: object, conversation: Conversation): boolean {
    if (this.busy(who)) return false
    this.owner = who
    this.current = conversation
    this.emit()
    return true
  }

  /** Close `who`'s conversation, if it is the open one. */
  hide(who: object): void {
    if (this.owner !== who) return
    this.owner = null
    this.current = null
    this.emit()
  }

  private emit() {
    for (const listener of this.listeners) listener()
  }
}

export type { DialogueChoice }
