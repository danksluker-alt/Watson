// The socket between a Claude Code run on the user's plan and the running Watson (claudePlan.ts ↔
// planTools.ts). No Electron here: planTools runs as plain Node. One JSON line per request and per answer:
//   → {"token": "…", "id": 1, "op": "list"}                     ← {"id": 1, "ok": true, "tools": [...]}
//   → {"token": "…", "id": 2, "op": "call", "tool": "x", "args": {…}}  ← {"id": 2, "ok": true, "content": [...]}
import crypto from 'node:crypto'
import os from 'node:os'
import path from 'node:path'

/** macOS limits socket paths to 104 bytes: long data folders put it in the temp folder. */
export function planSocketPath(dir: string): string {
  const p = path.join(dir, 'plan.sock')
  if (Buffer.byteLength(p) < 100) return p
  return path.join(os.tmpdir(), `watson-plan-${crypto.createHash('sha256').update(dir).digest('hex').slice(0, 12)}.sock`)
}

export type PlanToolDef = { name: string; description: string; inputSchema: Record<string, unknown> }
export type PlanContent = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
export type PlanRequest = { token: string; id: number; op: 'list' | 'call'; tool?: string; args?: Record<string, unknown> }
export type PlanReply = { id: number; ok: boolean; tools?: PlanToolDef[]; content?: PlanContent[]; error?: string }
