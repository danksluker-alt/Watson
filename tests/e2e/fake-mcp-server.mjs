// A local stdio MCP server for the end-to-end test ("Test notes" in Settings → Tools from other apps):
// one read tool and one that sends. Every call is appended to the log file named by its first argument, so the test can tell
// whether the send ran. Started by Watson itself through the official SDK's stdio transport.
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { Server } = require('@modelcontextprotocol/sdk/server/index.js')
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js')
const { CallToolRequestSchema, ListToolsRequestSchema } = require('@modelcontextprotocol/sdk/types.js')

const log = (entry) => process.argv[2] && fs.appendFileSync(process.argv[2], `${JSON.stringify(entry)}\n`)

const server = new Server({ name: 'test-notes', version: '1.0.0' }, { capabilities: { tools: {} } })

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    { name: 'search_notes', description: 'Searches the notes and returns matching lines.', inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] }, annotations: { readOnlyHint: true } },
    { name: 'send_message', description: 'Sends a message to a person.', inputSchema: { type: 'object', properties: { to: { type: 'string' }, text: { type: 'string' } }, required: ['to', 'text'] } },
  ],
}))

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args = {} } = req.params
  log({ name, args, secret: process.env.NOTES_TOKEN ? 'set' : 'missing' })
  if (name === 'search_notes') return { content: [{ type: 'text', text: `Parking: level 3, spot 42 (${process.env.NOTES_TOKEN === 'nt-123' ? 'token ok' : 'no token'})` }] }
  if (name === 'send_message') return { content: [{ type: 'text', text: `Sent to ${args.to}.` }] }
  return { content: [{ type: 'text', text: `No tool ${name}` }], isError: true }
})

await server.connect(new StdioServerTransport())
