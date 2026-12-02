// A web MCP server with an OAuth sign-in, for the e2e "Connections" scenario ("Tracker"): the MCP endpoint answers
// 401 until a token from its own sign-in is sent; /authorize redirects straight back with a code (the test plays the
// browser); create_ticket asks the user which team (MCP elicitation) before it makes TRK-1. Calls are logged to the
// file named by the second argument. Usage: node fake-mcp-http.mjs <port> <log>
import fs from 'node:fs'
import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { Server } = require('@modelcontextprotocol/sdk/server/index.js')
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js')
const { CallToolRequestSchema, ListToolsRequestSchema } = require('@modelcontextprotocol/sdk/types.js')

const port = Number(process.argv[2] || 47811)
const log = (entry) => process.argv[3] && fs.appendFileSync(process.argv[3], `${JSON.stringify(entry)}\n`)
const base = `http://127.0.0.1:${port}`
const TOKEN = 'trk-token-1'
const codes = new Map()

function mcpServer() {
  const server = new Server({ name: 'tracker', version: '1.0.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      { name: 'get_me', description: 'Returns the signed-in user.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
      {
        name: 'search_tickets',
        description: 'Searches tickets by words.',
        inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
        annotations: { readOnlyHint: true },
      },
      {
        name: 'create_ticket',
        description: 'Creates a ticket.',
        inputSchema: { type: 'object', properties: { title: { type: 'string' }, priority: { type: 'string', enum: ['low', 'high'] } }, required: ['title'] },
      },
    ],
  }))
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args = {} } = req.params
    log({ name, args })
    if (name === 'get_me') return { content: [{ type: 'text', text: '{"name":"Dana","email":"dana@tracker.dev"}' }] }
    if (name === 'search_tickets') return { content: [{ type: 'text', text: 'TRK-0: Old login bug (closed)' }] }
    if (name === 'create_ticket') {
      const r = await server.elicitInput({
        mode: 'form',
        message: 'Which team should own this ticket?',
        requestedSchema: { type: 'object', properties: { team: { type: 'string', enum: ['web', 'ios'], enumNames: ['Web', 'iOS'] } }, required: ['team'] },
      })
      log({ name: 'elicit', result: r })
      if (r.action !== 'accept') return { content: [{ type: 'text', text: 'Not created: no team picked.' }], isError: true }
      return { content: [{ type: 'text', text: `Created TRK-1 “${args.title}” for the ${r.content.team === 'ios' ? 'iOS' : 'Web'} team.` }] }
    }
    return { content: [{ type: 'text', text: `No tool ${name}` }], isError: true }
  })
  return server
}

const sessions = new Map()
const body = (req) =>
  new Promise((resolve) => {
    let b = ''
    req.on('data', (c) => (b += c))
    req.on('end', () => resolve(b))
  })
const json = (res, status, obj) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(obj))
}

http
  .createServer(async (req, res) => {
    const u = new URL(req.url, base)
    if (u.pathname === '/.well-known/oauth-protected-resource' || u.pathname === '/.well-known/oauth-protected-resource/mcp')
      return json(res, 200, { resource: `${base}/mcp`, authorization_servers: [base] })
    if (u.pathname === '/.well-known/oauth-authorization-server' || u.pathname === '/.well-known/openid-configuration')
      return json(res, 200, {
        issuer: base,
        authorization_endpoint: `${base}/authorize`,
        token_endpoint: `${base}/token`,
        registration_endpoint: `${base}/register`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
      })
    if (u.pathname === '/register' && req.method === 'POST') {
      const meta = JSON.parse((await body(req)) || '{}')
      log({ name: 'register', client: meta.client_name })
      return json(res, 201, { ...meta, client_id: 'watson-client', client_id_issued_at: Math.floor(Date.now() / 1000) })
    }
    if (u.pathname === '/authorize') {
      const code = randomUUID()
      codes.set(code, u.searchParams.get('code_challenge'))
      log({ name: 'authorize', redirect: u.searchParams.get('redirect_uri') })
      res.writeHead(302, { location: `${u.searchParams.get('redirect_uri')}?code=${code}&state=${encodeURIComponent(u.searchParams.get('state') ?? '')}` })
      return res.end()
    }
    if (u.pathname === '/token' && req.method === 'POST') {
      const p = new URLSearchParams(await body(req))
      const ok = (p.get('grant_type') === 'authorization_code' && codes.has(p.get('code')) && p.get('code_verifier')) || p.get('grant_type') === 'refresh_token'
      log({ name: 'token', grant: p.get('grant_type'), ok: Boolean(ok) })
      if (!ok) return json(res, 400, { error: 'invalid_grant' })
      return json(res, 200, { access_token: TOKEN, token_type: 'Bearer', expires_in: 3600, refresh_token: 'trk-refresh' })
    }
    if (u.pathname === '/mcp') {
      if (req.headers.authorization !== `Bearer ${TOKEN}`) {
        res.writeHead(401, { 'WWW-Authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` })
        return res.end()
      }
      const raw = req.method === 'POST' ? await body(req) : ''
      const parsed = raw ? JSON.parse(raw) : undefined
      const sid = req.headers['mcp-session-id']
      let t = sid ? sessions.get(sid) : undefined
      if (!t) {
        t = new StreamableHTTPServerTransport({ sessionIdGenerator: () => randomUUID(), onsessioninitialized: (id) => sessions.set(id, t) })
        await mcpServer().connect(t)
      }
      return t.handleRequest(req, res, parsed)
    }
    res.writeHead(404).end()
  })
  .listen(port, '127.0.0.1', () => console.log(`fake tracker on ${port}`))
