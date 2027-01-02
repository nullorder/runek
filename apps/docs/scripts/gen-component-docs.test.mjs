import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const componentDocs = new URL('../src/content/docs/components/', import.meta.url)

describe('component docs usage', () => {
  it.each([
    'sky',
    'lightrig',
    'glow-sky',
  ])('leaves position out of the usage of %s, which does not take one', (name) => {
    const doc = readFileSync(new URL(`${name}.md`, componentDocs), 'utf8')
    expect(doc).not.toContain('position=')
  })
})
