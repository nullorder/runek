// A dependency-free MCP server over stdio, tools only. It speaks both eras of the protocol:
// modern (2026-07-28 on: stateless, the version in each request's `_meta`, `server/discover`)
// and legacy (2025-11-25 and earlier: an `initialize` handshake), choosing per request.
// Everything protocol-shaped lives here, so the tools never see JSON-RPC.
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'

export const MODERN_VERSIONS = ['2026-07-28']
export const LEGACY_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26']
export const SUPPORTED_VERSIONS = [...MODERN_VERSIONS, ...LEGACY_VERSIONS]

const META = 'io.modelcontextprotocol/'
/** How long a client may cache `server/discover` and `tools/list`: they change only with the CLI. */
const LIST_TTL_MS = 3_600_000

export const ErrorCode = {
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,
  UnsupportedProtocolVersion: -32022,
} as const

export type JsonObject = Record<string, unknown>

export type ToolResult = {
  /** The typed result; sent as `structuredContent` and, serialized, as the text block. */
  structured?: JsonObject
  /** Text for the model when there's no structured result (errors). */
  text?: string
  isError?: boolean
}

export type ToolAnnotations = {
  title?: string
  readOnlyHint?: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint?: boolean
}

export type ToolDefinition = {
  name: string
  title: string
  description: string
  inputSchema: JsonObject
  outputSchema?: JsonObject
  annotations?: ToolAnnotations
  call: (args: JsonObject) => Promise<ToolResult>
}

export type ServerSpec = {
  name: string
  title?: string
  version: string
  instructions?: string
  tools: ToolDefinition[]
}

type Id = string | number | null

export type Response =
  | { jsonrpc: '2.0'; id: Id; result: JsonObject }
  | { jsonrpc: '2.0'; id: Id; error: { code: number; message: string; data?: unknown } }

/** A tool's own failure: shown to the model as an `isError` result it can act on. */
export class ToolError extends Error {}

const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function failure(id: Id, code: number, message: string, data?: unknown): Response {
  return { jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } }
}

function toolList(spec: ServerSpec): JsonObject[] {
  return spec.tools.map(({ name, title, description, inputSchema, outputSchema, annotations }) => ({
    name,
    title,
    description,
    inputSchema,
    ...(outputSchema ? { outputSchema } : {}),
    ...(annotations ? { annotations } : {}),
  }))
}

type CallOutcome = { result: JsonObject } | { code: number; message: string }

async function callTool(spec: ServerSpec, params: JsonObject): Promise<CallOutcome> {
  const tool = spec.tools.find((t) => t.name === params.name)
  if (!tool)
    return { code: ErrorCode.InvalidParams, message: `Unknown tool: ${String(params.name)}` }
  const args = params.arguments ?? {}
  if (!isObject(args))
    return { code: ErrorCode.InvalidParams, message: 'arguments must be an object' }
  let result: ToolResult
  try {
    result = await tool.call(args)
  } catch (err) {
    result = { isError: true, text: err instanceof Error ? err.message : String(err) }
  }
  const text = result.text ?? JSON.stringify(result.structured ?? {})
  return {
    result: {
      content: [{ type: 'text', text }],
      ...(result.structured && !result.isError ? { structuredContent: result.structured } : {}),
      ...(result.isError ? { isError: true } : {}),
    },
  }
}

/**
 * The server as a function from one parsed message to its response (`undefined` for
 * notifications and stray responses). Stateless: `initialize` only picks the version echoed
 * back, so a legacy client and a modern one can share a process.
 */
export function createHandler(spec: ServerSpec) {
  const serverInfo = {
    name: spec.name,
    ...(spec.title ? { title: spec.title } : {}),
    version: spec.version,
  }
  const capabilities = { tools: { listChanged: false } }

  return async function handle(message: unknown): Promise<Response | undefined> {
    if (!isObject(message) || message.jsonrpc !== '2.0') {
      return failure(null, ErrorCode.InvalidRequest, 'Not a JSON-RPC 2.0 message')
    }
    const { method } = message
    if (typeof method !== 'string') return undefined // a response to us; we never ask
    if (!('id' in message)) return undefined // notifications: initialized, cancelled
    const id = message.id as Id
    const params = isObject(message.params) ? message.params : {}
    const meta = isObject(params._meta) ? params._meta : {}
    const version = meta[`${META}protocolVersion`]

    if (method === 'initialize') {
      const requested = params.protocolVersion
      const protocolVersion =
        typeof requested === 'string' && LEGACY_VERSIONS.includes(requested)
          ? requested
          : LEGACY_VERSIONS[0]
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities,
          serverInfo,
          ...(spec.instructions ? { instructions: spec.instructions } : {}),
        },
      }
    }

    const modern = version !== undefined
    if (modern && (typeof version !== 'string' || !MODERN_VERSIONS.includes(version))) {
      return failure(id, ErrorCode.UnsupportedProtocolVersion, 'Unsupported protocol version', {
        supported: SUPPORTED_VERSIONS,
        requested: version,
      })
    }
    const complete = (result: JsonObject, cacheable = false): Response => ({
      jsonrpc: '2.0',
      id,
      result: modern
        ? {
            resultType: 'complete',
            ...result,
            ...(cacheable ? { ttlMs: LIST_TTL_MS, cacheScope: 'public' } : {}),
            _meta: { [`${META}serverInfo`]: serverInfo },
          }
        : result,
    })

    switch (method) {
      case 'server/discover':
        return complete(
          {
            supportedVersions: SUPPORTED_VERSIONS,
            capabilities,
            ...(spec.instructions ? { instructions: spec.instructions } : {}),
          },
          true,
        )
      case 'ping':
        return complete({})
      case 'tools/list':
        return complete({ tools: toolList(spec) }, true)
      case 'tools/call': {
        const outcome = await callTool(spec, params)
        if ('code' in outcome) return failure(id, outcome.code, outcome.message)
        return complete(outcome.result)
      }
      default:
        return failure(id, ErrorCode.MethodNotFound, `Method not found: ${method}`)
    }
  }
}

/**
 * Serve over newline-delimited JSON-RPC until the input closes. Requests run concurrently;
 * each response is one line. Nothing but protocol messages goes to `output`.
 */
export function serveStdio(
  spec: ServerSpec,
  input: Readable = process.stdin,
  output: Writable = process.stdout,
  log: (line: string) => void = (line) => process.stderr.write(`${line}\n`),
): Promise<void> {
  const handle = createHandler(spec)
  const pending = new Set<Promise<void>>()
  const send = (response: Response | undefined) => {
    if (response) output.write(`${JSON.stringify(response)}\n`)
  }
  const lines = createInterface({ input, crlfDelay: Infinity })
  lines.on('line', (line) => {
    if (!line.trim()) return
    let message: unknown
    try {
      message = JSON.parse(line)
    } catch {
      send(failure(null, ErrorCode.ParseError, 'Parse error'))
      return
    }
    const work = handle(message)
      .then(send)
      .catch((err: unknown) => {
        const id = isObject(message) && 'id' in message ? (message.id as Id) : null
        log(`runek mcp: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
        send(failure(id, ErrorCode.InternalError, 'Internal error'))
      })
      .finally(() => pending.delete(work))
    pending.add(work)
  })
  return new Promise((done) => {
    lines.on('close', () => {
      Promise.allSettled([...pending]).then(() => done())
    })
  })
}
