/** A frame longer than this, in milliseconds, is a page already working hard (under 40 a second). */
const SLOW_MS = 25
/** Judge by the middle one of this many frames, so one hitch says nothing. */
const FRAMES = 15
/** A gap this long is a hidden tab or a page still loading, not a frame. */
const GAP_MS = 250

/** Watches how long the page's frames take, for as long as it's asked to. */
export class FramePace {
  private readonly frames: number[] = []
  private request = 0
  private last = 0

  /** Whether frames are slow right now. False until enough have been seen. */
  get slow() {
    if (this.frames.length < FRAMES) return false
    return [...this.frames].sort((a, b) => a - b)[FRAMES >> 1] > SLOW_MS
  }

  watch() {
    if (this.request || typeof requestAnimationFrame !== 'function') return
    this.request = requestAnimationFrame(this.frame)
  }

  rest() {
    if (this.request) cancelAnimationFrame(this.request)
    this.request = 0
    this.last = 0
    this.frames.length = 0
  }

  private readonly frame = (now: number) => {
    const took = now - this.last
    if (this.last && took < GAP_MS) {
      this.frames.push(took)
      if (this.frames.length > FRAMES) this.frames.shift()
    }
    this.last = now
    this.request = requestAnimationFrame(this.frame)
  }
}
