// Figures kept in the browser (IndexedDB) between visits, so a second one needs no building. Only a
// worker uses this, and every failure (storage refused, full, or slow) just means building.
//
// The source of a `Person` is the app's own, so a version number can't say whether a kept figure is
// still right: an edit to `shape.ts` has to miss it. Figures are kept under a hash of the code that
// built them instead, read back from the scripts the worker itself loaded.
import type { BuiltFigure } from './build'
import { type PackedFigure, pack, sizeOf, unpack } from './pack'

/** Most to keep, in bytes: some fifty detailed figures. Past it the ones unused longest go. Set it
 *  to 0 to keep nothing on the visitor's device. */
const LIMIT = 200_000_000
/** A browser that takes longer than this over its storage, in milliseconds, is not worth waiting
 *  for: a figure takes a second or two to build. */
const PATIENCE = 1000

export interface FigureStore {
  recall(key: string): Promise<BuiltFigure | null>
  /** Copies what it needs before it returns: the figure may be given away straight after. */
  remember(key: string, figure: BuiltFigure): Promise<void>
}

/** What is known of a kept figure without reading it. */
export interface Kept {
  key: string
  bytes: number
  /** When it was last wanted, in epoch milliseconds. */
  at: number
}

/** Which figures to drop to come back under `limit`, longest unused first. */
export function overflow(kept: Kept[], limit: number): string[] {
  let total = kept.reduce((sum, k) => sum + k.bytes, 0)
  const drop: string[] = []
  for (const k of [...kept].sort((a, b) => a.at - b.at)) {
    if (total <= limit) break
    total -= k.bytes
    drop.push(k.key)
  }
  return drop
}

/** A 53-bit hash of some text (cyrb53). `crypto.subtle` is missing on plain-http pages. */
export function hash(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

/**
 * A hash of the scripts a worker runs, or null when they can't be read or don't hold all of
 * `functions`. That check is what makes the hash safe: a bundler may start a worker from a stub
 * that stays the same while the code it loads changes, and a development server serves each module
 * on its own.
 */
export async function codeKey(
  functions: readonly { toString(): string }[],
  scripts: readonly string[],
  read: (url: string) => Promise<string>,
): Promise<string | null> {
  const texts = await Promise.all([...new Set(scripts)].sort().map(read))
  const held = functions.every((f) => texts.some((text) => text.includes(f.toString())))
  return held ? hash(texts.join('\n')) : null
}

/** Every script this worker has loaded so far: its own, and any that one went on to fetch. */
function loadedScripts(): string[] {
  const fetched = performance.getEntriesByType('resource').map((entry) => entry.name)
  return [globalThis.location.href, ...fetched].map((url) => url.split('#')[0])
}

const readScript = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${response.status} for ${url}`)
  return response.text()
}

/** The store for figures built by `functions`, or null where nothing can be kept. */
export async function openStore(
  functions: readonly { toString(): string }[],
): Promise<FigureStore | null> {
  if (LIMIT <= 0 || typeof indexedDB === 'undefined') return null
  try {
    const opened = Promise.all([codeKey(functions, loadedScripts(), readScript), openDatabase()])
    const [code, db] = (await soon(opened)) ?? [null, null]
    return code && db ? storeIn(db, code) : null
  } catch {
    return null
  }
}

/** Figures kept in `db` by the code `code` is the hash of. */
export function storeIn(db: IDBDatabase, code: string, limit = LIMIT): FigureStore {
  const named = (key: string) => `${code}:${hash(key)}`
  return {
    async recall(key) {
      try {
        const id = named(key)
        const tx = db.transaction('figures')
        const found = result<PackedFigure | undefined>(tx.objectStore('figures').get(id))
        // Not until the transaction has closed: a build begun inside it holds it open for as long
        // as it runs, and every other worker's save, and the next one's recall, waits behind it.
        const packed = await soon(closed(tx).then(() => found))
        if (!packed) return null
        const figure = unpack(packed)
        const uses = db.transaction('uses', 'readwrite').objectStore('uses')
        uses.put({ key: id, bytes: sizeOf(packed), at: Date.now() } satisfies Kept)
        return figure
      } catch {
        return null
      }
    },
    async remember(key, figure) {
      try {
        const id = named(key)
        const packed = pack(figure)
        const tx = db.transaction(['figures', 'uses'], 'readwrite')
        const figures = tx.objectStore('figures')
        const uses = tx.objectStore('uses')
        figures.put(packed, id)
        uses.put({ key: id, bytes: sizeOf(packed), at: Date.now() } satisfies Kept)
        for (const old of overflow(await result<Kept[]>(uses.getAll()), limit)) {
          figures.delete(old)
          uses.delete(old)
        }
      } catch {
        // Full, or refused: it will be built again next time.
      }
    },
  }
}

function openDatabase(): Promise<IDBDatabase> {
  const request = indexedDB.open('runek-figures', 1)
  request.onupgradeneeded = () => {
    request.result.createObjectStore('figures')
    request.result.createObjectStore('uses', { keyPath: 'key' })
  }
  return result(request)
}

const result = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const closed = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })

/** `work`, or null if it takes longer than `PATIENCE`. */
function soon<T>(work: Promise<T>): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(null), PATIENCE)
    work.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}
