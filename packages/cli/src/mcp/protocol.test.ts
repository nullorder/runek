import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createHandler, ErrorCode, type ServerSpec, ToolError } from './protocol.ts'

const spec: ServerSpec = {
  name: 'test',
  version: '1.2.3',
  instructions: 'be nice',
  tools: [
    {
      name: 'echo',
      title: 'Echo',
      description: 'Echo the arguments back',
      inputSchema: { type: 'object' },
      outputSchema: { type: 'object' },
      annotations: { readOnlyHint: true },
      call: async (args) => ({ structured: { args } }),
    },
    {
      name: 'fails',
      title: 'Fails',
      description: 'Always fails',
      inputSchema: { type: 'object' },
      call: async () => {
        throw new ToolError('nope')
      },
    },
  ],
}

const modern = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' }
const request = (id: number, method: string, params: object = {}) => ({
  jsonrpc: '2.0',
  id,
  method,
  params,
})

describe('modern requests (2026-07-28)', () => {
  const handle = createHandler(spec)

  it('answers server/discover with versions, capabilities, identity and caching', async () => {
    const res = await handle(request(1, 'server/discover', { _meta: modern }))
    expect(res).toMatchObject({
      id: 1,
      result: {
        resultType: 'complete',
        supportedVersions: expect.arrayContaining(['2026-07-28', '2025-11-25']),
        capabilities: { tools: {} },
        instructions: 'be nice',
        ttlMs: expect.any(Number),
        cacheScope: 'public',
        _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'test', version: '1.2.3' } },
      },
    })
  })

  it('lists tools in a fixed order, cacheable', async () => {
    const res = await handle(request(2, 'tools/list', { _meta: modern }))
    if (!res || !('result' in res)) throw new Error('expected a result')
    expect((res.result.tools as { name: string }[]).map((t) => t.name)).toEqual(['echo', 'fails'])
    expect(res.result).toMatchObject({ resultType: 'complete', cacheScope: 'public' })
  })

  it('calls a tool, returning structured content and the same JSON as text', async () => {
    const res = await handle(
      request(3, 'tools/call', { name: 'echo', arguments: { a: 1 }, _meta: modern }),
    )
    expect(res).toMatchObject({
      result: {
        resultType: 'complete',
        structuredContent: { args: { a: 1 } },
        content: [{ type: 'text', text: '{"args":{"a":1}}' }],
      },
    })
    if (!res || !('result' in res)) throw new Error('expected a result')
    expect(res.result.ttlMs).toBeUndefined()
  })

  it('turns a tool failure into an isError result the model can read', async () => {
    const res = await handle(request(4, 'tools/call', { name: 'fails', _meta: modern }))
    expect(res).toMatchObject({
      result: { isError: true, content: [{ type: 'text', text: 'nope' }] },
    })
    if (!res || !('result' in res)) throw new Error('expected a result')
    expect(res.result.structuredContent).toBeUndefined()
  })

  it('rejects an unsupported version, naming the supported ones', async () => {
    const res = await handle(
      request(5, 'tools/list', {
        _meta: { 'io.modelcontextprotocol/protocolVersion': '1900-01-01' },
      }),
    )
    expect(res).toMatchObject({
      id: 5,
      error: {
        code: ErrorCode.UnsupportedProtocolVersion,
        data: { requested: '1900-01-01', supported: expect.arrayContaining(['2026-07-28']) },
      },
    })
  })

  it('rejects an unknown tool and an unknown method', async () => {
    expect(await handle(request(6, 'tools/call', { name: 'nope', _meta: modern }))).toMatchObject({
      id: 6,
      error: { code: ErrorCode.InvalidParams },
    })
    expect(await handle(request(7, 'resources/list', { _meta: modern }))).toMatchObject({
      id: 7,
      error: { code: ErrorCode.MethodNotFound },
    })
  })
})

describe('legacy requests (initialize handshake)', () => {
  const handle = createHandler(spec)

  it('echoes a supported version and falls back to the newest legacy one', async () => {
    const init = (version: string) =>
      handle(
        request(1, 'initialize', {
          protocolVersion: version,
          capabilities: {},
          clientInfo: { name: 'c', version: '0' },
        }),
      )
    expect(await init('2025-06-18')).toMatchObject({
      result: {
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'test', version: '1.2.3' },
        instructions: 'be nice',
      },
    })
    expect(await init('2099-01-01')).toMatchObject({ result: { protocolVersion: '2025-11-25' } })
  })

  it('serves tools without the modern result fields', async () => {
    const res = await handle(request(2, 'tools/call', { name: 'echo', arguments: {} }))
    if (!res || !('result' in res)) throw new Error('expected a result')
    expect(res.result.structuredContent).toEqual({ args: {} })
    expect(res.result.resultType).toBeUndefined()
    expect(res.result._meta).toBeUndefined()
    expect(await handle(request(3, 'ping'))).toEqual({ jsonrpc: '2.0', id: 3, result: {} })
  })

  it('ignores notifications and responses', async () => {
    expect(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeUndefined()
    expect(
      await handle({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 1 } }),
    ).toBeUndefined()
    expect(await handle({ jsonrpc: '2.0', id: 9, result: {} })).toBeUndefined()
  })
})

describe('runek mcp over stdio', () => {
  const cli = fileURLToPath(new URL('../index.ts', import.meta.url))
  const registry = fileURLToPath(new URL('../../../../registry', import.meta.url))

  function exchange(messages: (object | string)[]): Promise<{ lines: string[]; code: number }> {
    return new Promise((done, fail) => {
      const child = spawn(process.execPath, [cli, 'mcp', '--registry', registry], {
        cwd: fileURLToPath(new URL('.', import.meta.url)),
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      let out = ''
      child.stdout.on('data', (chunk) => {
        out += chunk
      })
      child.on('error', fail)
      child.on('close', (code) => done({ lines: out.split('\n').filter(Boolean), code: code ?? 0 }))
      for (const m of messages)
        child.stdin.write(`${typeof m === 'string' ? m : JSON.stringify(m)}\n`)
      child.stdin.end()
    })
  }

  it('speaks only JSON-RPC on stdout, answers both eras, and exits when stdin closes', async () => {
    const { lines, code } = await exchange([
      request(1, 'initialize', { protocolVersion: '2025-11-25', capabilities: {} }),
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      request(2, 'tools/list'),
      request(3, 'tools/call', { name: 'get_component', arguments: { name: 'Bench' } }),
      request(4, 'server/discover', { _meta: modern }),
      request(5, 'tools/call', {
        name: 'search_components',
        arguments: { query: 'lamp', limit: 2 },
        _meta: modern,
      }),
      'not json',
    ])
    expect(code).toBe(0)
    const messages = lines.map((line) => JSON.parse(line))
    expect(messages.every((m) => m.jsonrpc === '2.0')).toBe(true)
    const byId = new Map(messages.map((m) => [m.id, m]))
    expect(byId.get(1).result.serverInfo.name).toBe('runek')
    expect(byId.get(2).result.tools.map((t: { name: string }) => t.name)).toEqual([
      'search_components',
      'get_component',
      'validate_world',
      'check_world',
      'preview_world',
      'read_docs',
      'project_status',
      'outdated',
    ])
    expect(byId.get(3).result.structuredContent.title).toBe('Bench')
    expect(byId.get(4).result.resultType).toBe('complete')
    expect(byId.get(5).result.structuredContent.items).toHaveLength(2)
    expect(byId.get(null).error.code).toBe(ErrorCode.ParseError)
  }, 20_000)
})
