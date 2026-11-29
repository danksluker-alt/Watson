// Where the running Watson listens for its MCP entry (mcp.ts), shared by both sides. No Electron here:
// the entry runs as plain Node (ELECTRON_RUN_AS_NODE). One JSON line per request and per answer:
//   → {"token": "…", "id": 1, "tool": "calendar", "args": {…}, "client": "Claude"}
//   ← {"id": 1, "ok": true, "text": "…"}  or  {"id": 1, "ok": false, "error": "…"}
import crypto from 'node:crypto'
import os from 'node:os'
import path from 'node:path'

export const TOKEN_FILE = 'mcp-token'

/** The socket in Watson's data folder; macOS limits socket paths to 104 bytes, so long ones move to the temp folder. */
export function socketPath(dir: string): string {
  const p = path.join(dir, 'mcp.sock')
  if (Buffer.byteLength(p) < 100) return p
  const tag = crypto.createHash('sha256').update(dir).digest('hex').slice(0, 12)
  return path.join(os.tmpdir(), `watson-${tag}.sock`)
}

/** Watson's data folder as the entry sees it: WATSON_MCP_DIR (tests, other profiles) or the usual place. */
export const defaultDataDir = () => process.env.WATSON_MCP_DIR || path.join(os.homedir(), 'Library', 'Application Support', 'Watson')

export type BridgeRequest = { token: string; id: number; tool: string; args: Record<string, unknown>; client?: string }
export type BridgeReply = { id: number; ok: boolean; text?: string; error?: string }
