// runek.lock.json: what `add` and `update` wrote, so `diff` and `update` can tell your edits
// from the registry's changes. Per component, the registry snapshot it came from and a hash of
// each file as the registry served it. Written by the CLI; commit it with your source.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Manifest } from './lib.ts'

export const LOCK_FILE = 'runek.lock.json'

export type LockEntry = {
  /** The snapshot the files came from; null for an unversioned registry. */
  registry: string | null
  /** The snapshot was guessed (no record, and no snapshot matched the files exactly). */
  assumed?: boolean
  /** File path (relative to the component directory) → hash of the registry's content. */
  files: Record<string, string>
}

export type Lock = { version: 1; components: Record<string, LockEntry> }

/** Text with line endings normalised, so a checkout with CRLF still matches the registry. */
export const normalize = (text: string) => text.replace(/\r\n?/g, '\n')

export function hashContent(text: string): string {
  return `sha256-${createHash('sha256').update(normalize(text)).digest('base64')}`
}

export function readLock(cwd: string): Lock {
  const path = join(cwd, LOCK_FILE)
  if (!existsSync(path)) return { version: 1, components: {} }
  const lock = JSON.parse(readFileSync(path, 'utf8')) as Lock
  if (lock.version !== 1) throw new Error(`${LOCK_FILE} is version ${lock.version}; update the CLI`)
  return { version: 1, components: lock.components ?? {} }
}

export function writeLock(cwd: string, lock: Lock): void {
  const components = Object.fromEntries(
    Object.entries(lock.components)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, entry]) => [
        name,
        {
          registry: entry.registry,
          ...(entry.assumed ? { assumed: true } : {}),
          files: Object.fromEntries(
            Object.entries(entry.files).sort(([a], [b]) => a.localeCompare(b)),
          ),
        },
      ]),
  )
  writeFileSync(join(cwd, LOCK_FILE), `${JSON.stringify({ version: 1, components }, null, 2)}\n`)
}

/** The entry for a component installed as `manifest` from `version`. */
export function lockEntry(manifest: Manifest, version: string | null): LockEntry {
  return {
    registry: version,
    files: Object.fromEntries(manifest.files.map((f) => [f.path, hashContent(f.content)])),
  }
}
