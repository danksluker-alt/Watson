// Settings for connections (src/main/connect.ts): other AI apps using Watson (MCP server, "Add to Claude"),
// tools from other apps (local MCP servers, under Advanced) and About (version, update check).
import { useEffect, useState, type ReactNode } from 'react'
import { shortVersion, type ConnectStatus } from '@shared/connect'
import { Check, Sparkle, Warning } from './components/Icons'

type Tone = 'blue' | 'red' | 'pink' | 'purple' | 'orange' | 'green' | 'gray'
type UI = {
  Group: (p: { title?: string; icon?: ReactNode; tone?: Tone; children: ReactNode }) => ReactNode
  Row: (p: { label: string; hint?: ReactNode; icon?: ReactNode; children?: ReactNode }) => ReactNode
  Toggle: (p: { on: boolean; onChange: (v: boolean) => void }) => ReactNode
}

const plain = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

function useConnect() {
  const [st, setSt] = useState<ConnectStatus | null>(null)
  useEffect(() => {
    void window.watson.connect.status().then(setSt)
    const refresh = () => void window.watson.connect.status().then(setSt)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  return [st, setSt] as const
}

/** "Connect other AI apps": let them use Watson, and add Watson to Claude in one click. */
export function ConnectGroup({ ui }: { ui: UI }) {
  const { Group, Row, Toggle } = ui
  const [st, setSt] = useConnect()
  const [said, setSaid] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  if (!st) return null
  return (
    <Group title="Connect other AI apps" icon={<Sparkle size={11} />} tone="blue">
      <Row label="Let other AI apps use Watson" hint="Claude and other MCP apps can read your calendar, reminders, weather and widgets; anything they add asks you first">
        <Toggle on={st.mcpServer} onChange={(v) => void window.watson.connect.setMcpServer(v).then(setSt)} />
      </Row>
      <Row label="Claude" hint="Writes Watson into Claude’s settings after you OK the change (a backup is kept)">
        <span className="connect-actions">
          {st.inClaude ? (
            <span className="saved connect-added">
              <Check size={12} /> Added
            </span>
          ) : (
            <button
              className="btn small primary connect-add-claude"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                setSaid('')
                try {
                  setSaid(await window.watson.connect.addToClaude())
                } catch (e) {
                  setSaid(plain(e))
                }
                setBusy(false)
                setSt(await window.watson.connect.status())
              }}
            >
              {busy ? 'Waiting for your OK…' : 'Add to Claude'}
            </button>
          )}
          <button
            className="btn small connect-copy"
            title="The JSON for other MCP apps"
            onClick={() => {
              window.watson.connect.copyEntry()
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        </span>
      </Row>
      {said && <div className="connect-said">{said}</div>}
    </Group>
  )
}

/** Advanced → "Tools from other apps": local MCP servers Watson may use. */
export function ToolServersGroup({ ui }: { ui: UI }) {
  const { Group, Row, Toggle } = ui
  const [st, setSt] = useConnect()
  const [name, setName] = useState('')
  const [line, setLine] = useState('')
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [checking, setChecking] = useState('')
  if (!st) return null
  const ok = name.trim() && line.trim()
  return (
    <Group title="Tools from other apps">
      <Row label="Web apps, sign-ins and more" hint="Notion, Linear, GitHub, apps your other AI apps use, and what each AI is connected to">
        <button className="btn small" onClick={() => window.watson.openWindow('connections')}>
          Open Connections
        </button>
      </Row>
      {st.toolServers.map((t) => (
        <Row key={t.id} label={t.name} hint={t.url ?? [t.command, ...t.args].join(' ')}>
          <span className="connect-actions tool-server" data-id={t.id}>
            {t.error ? (
              <span className="perm" title={t.error}>
                <Warning size={12} /> Didn’t start
              </span>
            ) : t.tools !== undefined ? (
              <span className="connect-dim">{t.tools} tools</span>
            ) : null}
            <button
              className="link"
              disabled={checking === t.id}
              onClick={async () => {
                setChecking(t.id)
                setSt(await window.watson.connect.checkToolServer(t.id))
                setChecking('')
              }}
            >
              {checking === t.id ? 'Checking…' : 'Check'}
            </button>
            <button className="link" onClick={async () => setSt(await window.watson.connect.removeToolServer(t.id))}>
              Remove
            </button>
            <Toggle on={t.enabled} onChange={async (v) => setSt(await window.watson.connect.setToolServerEnabled(t.id, v))} />
          </span>
        </Row>
      ))}
      <form
        className="tool-server-form"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!ok) return
          setError('')
          try {
            setSt(await window.watson.connect.addToolServer(name.trim(), line.trim(), key.trim() && value ? { key: key.trim(), value } : undefined))
            setName('')
            setLine('')
            setKey('')
            setValue('')
          } catch (err) {
            setError(plain(err))
          }
        }}
      >
        <input className="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />
        <input className="text" value={line} onChange={(e) => setLine(e.target.value)} placeholder="npx -y @org/mcp-server" spellCheck={false} />
        <input className="text" value={key} onChange={(e) => setKey(e.target.value)} placeholder="KEY (optional)" spellCheck={false} />
        <input className="text" type="password" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Value, kept in Keychain" autoComplete="off" />
        <button className="btn small primary" disabled={!ok}>
          Add
        </button>
        {error && (
          <span className="perm" role="alert">
            <Warning size={12} /> {error}
          </span>
        )}
      </form>
    </Group>
  )
}

/** About: the version and a manual update check. */
export function AboutGroup({ ui }: { ui: UI }) {
  const { Group, Row } = ui
  const [st, setSt] = useConnect()
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  if (!st) return null
  return (
    <Group title="About">
      <Row label="Version">
        <span className="connect-dim about-version">{st.version}</span>
      </Row>
      <Row label="Updates">
        <span className="connect-actions">
          {st.update ? (
            <button className="btn small primary about-download" onClick={() => window.watson.connect.downloadUpdate()}>
              Get Watson {shortVersion(st.update.version)}
            </button>
          ) : error ? (
            <span className="perm">
              <Warning size={12} /> {error}
            </span>
          ) : st.lastCheck ? (
            <span className="connect-dim about-uptodate">Up to date</span>
          ) : null}
          <button
            className="btn small about-check"
            disabled={checking}
            onClick={async () => {
              setChecking(true)
              setError('')
              try {
                setSt(await window.watson.connect.checkUpdates())
              } catch (e) {
                setError(plain(e))
              }
              setChecking(false)
            }}
          >
            {checking ? 'Checking…' : 'Check for updates'}
          </button>
        </span>
      </Row>
    </Group>
  )
}
