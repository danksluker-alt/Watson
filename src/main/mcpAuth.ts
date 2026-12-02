// Signing in to a web MCP server (Notion, Linear, Sentry…) with OAuth: the SDK finds the service's sign-in, registers
// Watson as a client, and we open the page in the user's browser and wait for its answer on a one-off local callback
// (127.0.0.1:43822, like Spotify's). Tokens and the client registration live in the Keychain (connectStore secrets),
// never in connect.json or the log. Without an interactive sign-in (a normal start) a missing sign-in is an error that
// Settings and the dashboard show as "Sign in".
import { randomBytes } from 'node:crypto'
import http from 'node:http'
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import type { ToolServer } from '@shared/connect'
import { OAUTH_CLIENT, OAUTH_TOKENS, serverSecret, setServerSecret } from './connectStore'

export const MCP_AUTH_PORT = Number(process.env.WATSON_MCP_AUTH_PORT || 43822)
export const MCP_REDIRECT = `http://127.0.0.1:${MCP_AUTH_PORT}/callback`

export class NeedsSignIn extends Error {
  constructor(name: string) {
    super(`${name} needs you to sign in. Open the dashboard’s Connections and press Sign in.`)
  }
}

const json = <T>(raw: string | null): T | undefined => {
  if (!raw) return undefined
  try {
    return JSON.parse(raw) as T
  } catch {
    return undefined
  }
}

export class WatsonOAuth implements OAuthClientProvider {
  private verifier = ''
  lastState = ''
  constructor(
    private s: ToolServer,
    /** Opens the sign-in page; null = not now (a normal start): a missing sign-in throws NeedsSignIn. */
    private open: ((url: string) => void) | null,
  ) {}
  get redirectUrl() {
    return MCP_REDIRECT
  }
  get clientMetadata(): OAuthClientMetadata {
    return { client_name: 'Watson', redirect_uris: [MCP_REDIRECT], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }
  }
  state() {
    this.lastState = randomBytes(12).toString('base64url')
    return this.lastState
  }
  clientInformation() {
    return json<OAuthClientInformationMixed>(serverSecret(this.s.id, OAUTH_CLIENT))
  }
  saveClientInformation(info: OAuthClientInformationMixed) {
    setServerSecret(this.s.id, OAUTH_CLIENT, JSON.stringify(info))
  }
  tokens() {
    return json<OAuthTokens>(serverSecret(this.s.id, OAUTH_TOKENS))
  }
  saveTokens(t: OAuthTokens) {
    setServerSecret(this.s.id, OAUTH_TOKENS, JSON.stringify(t))
  }
  redirectToAuthorization(url: URL) {
    if (!this.open) throw new NeedsSignIn(this.s.name)
    if (!/^https?:$/.test(url.protocol)) throw new Error('That sign-in page isn’t a web address.')
    this.open(url.toString())
  }
  saveCodeVerifier(v: string) {
    this.verifier = v
  }
  codeVerifier() {
    return this.verifier
  }
  invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery') {
    if (scope === 'all' || scope === 'tokens') setServerSecret(this.s.id, OAUTH_TOKENS, '')
    if (scope === 'all' || scope === 'client') setServerSecret(this.s.id, OAUTH_CLIENT, '')
  }
}

export const hasSignIn = (s: ToolServer) => Boolean(serverSecret(s.id, OAUTH_TOKENS))

let waiting: { cancel: () => void } | null = null

/**
 * Listens on the callback until the browser comes back with this sign-in's code (an answer for another state is
 * ignored), 5 minutes at most. One sign-in at a time: a new one cancels the old.
 */
export function waitForCode(provider: WatsonOAuth, service: string): { ready: Promise<void>; code: Promise<string>; cancel: () => void } {
  waiting?.cancel()
  let mine: { cancel: () => void } | null = null
  let ready!: () => void
  let failed!: (e: Error) => void
  const readyP = new Promise<void>((res, rej) => ((ready = res), (failed = rej)))
  const code = new Promise<string>((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url ?? '/', MCP_REDIRECT)
      if (u.pathname !== '/callback') return void res.writeHead(404).end()
      if (!provider.lastState || u.searchParams.get('state') !== provider.lastState) return void res.writeHead(400).end()
      const ok = u.searchParams.get('code')
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      const name = service.replace(/[<>&"]/g, '')
      res.end(
        `<!doctype html><meta charset="utf-8"><title>Watson</title><body style="font:16px -apple-system;background:#111;color:#eee;display:grid;place-items:center;height:90vh">${ok ? `${name} is connected to Watson. You can close this tab.` : `${name} didn’t connect. Go back to Watson and try again.`}</body>`,
      )
      finish(ok ? null : new Error(u.searchParams.get('error') === 'access_denied' ? `You didn’t allow it in ${service}.` : `${service} didn’t send Watson the sign-in.`), ok ?? '')
    })
    const timer = setTimeout(() => finish(new Error(`${service} sign-in timed out. Try again.`), ''), 5 * 60_000)
    const finish = (err: Error | null, value: string) => {
      clearTimeout(timer)
      server.close()
      if (waiting === me) waiting = null
      if (err) reject(err)
      else resolve(value)
    }
    const me = { cancel: () => finish(new Error('Another sign-in started.'), '') }
    mine = me
    waiting = me
    server.on('error', () => {
      const e = new Error(`Port ${MCP_AUTH_PORT} is busy on this Mac. Close what uses it and try again.`)
      failed(e)
      finish(e, '')
    })
    server.listen(MCP_AUTH_PORT, '127.0.0.1', () => ready())
  })
  code.catch(() => {})
  // Cancels this sign-in only (never a newer one that replaced it).
  return { ready: readyP, code, cancel: () => (waiting === mine ? mine?.cancel() : undefined) }
}
