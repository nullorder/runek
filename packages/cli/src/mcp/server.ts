// `runek mcp`: the read-only MCP server, over stdio. Started by an agent client, never by hand.
import { cliVersion } from '../lib.ts'
import { Project, type ProjectOptions } from './context.ts'
import { serveStdio } from './protocol.ts'
import { createTools, INSTRUCTIONS } from './tools.ts'

export async function runMcp(options: ProjectOptions): Promise<void> {
  // stdout carries protocol messages only: anything a shared helper logs goes to stderr.
  console.log = console.error
  console.info = console.error
  const project = new Project(options)
  await serveStdio({
    name: 'runek',
    title: 'Runek',
    version: cliVersion(),
    instructions: INSTRUCTIONS,
    tools: createTools(project),
  })
}
