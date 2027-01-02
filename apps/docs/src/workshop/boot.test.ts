import { afterEach, describe, expect, it, vi } from 'vitest'
import { importWorldText } from './actions'
import { boot } from './boot'

vi.mock('./actions', () => ({ importWorldText: vi.fn() }))
vi.mock('./scene/refs', () => ({ live: {} }))
vi.mock('./schema', () => ({ SCHEMA: {} }))
vi.mock('./share/codec', () => ({
  asMode: () => undefined,
  decodeShare: vi.fn(),
  parseHash: () => ({}),
}))
vi.mock('./share/persist', () => ({ loadSession: () => null, restoreSession: vi.fn() }))
vi.mock('./state/store', () => ({
  DEFAULT_LAB: {},
  DEFAULT_STUDIO: {},
  setLabType: vi.fn(),
  toast: vi.fn(),
  useWorkshop: { setState: vi.fn() },
}))
vi.mock('./templates', () => ({ templateById: () => undefined }))
vi.mock('@runek/core/data', () => ({
  assignNodeIds: (w: unknown) => w,
  parseWorld: (t: string) => t,
}))

const WORLD = '{"version":1,"nodes":[]}'

function visit(href: string) {
  const url = new URL(href)
  vi.stubGlobal('location', { href, hash: '', search: url.search })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(WORLD)),
  )
}

describe('boot ?src=', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('accepts a relative address and a full address', async () => {
    visit('https://runek.example/workshop?src=/my.world.json')
    await boot()
    expect(fetch).toHaveBeenCalledWith('/my.world.json')
    expect(importWorldText).toHaveBeenCalledWith(WORLD, 'runek.example')

    vi.clearAllMocks()
    visit('https://runek.example/workshop?src=https://worlds.example.org/a.world.json')
    await boot()
    expect(importWorldText).toHaveBeenCalledWith(WORLD, 'worlds.example.org')
  })
})
