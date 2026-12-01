// Online accounts Watson can't reach itself (Google Calendar, Gmail, Drive, Notion, Slack…) but the user's Claude or
// ChatGPT can, through its connector. Watson writes the exact instructions, names the account it saw on screen, and the
// AI checks its connector is signed in to that same account before changing anything; if it isn't connected (or it's
// another account), Watson shows how to connect it. Pure, unit-tested.

export type Service = { id: string; name: string; /** What the AIs call the connector. */ connector: string; /** Seen on screen: a page address or title. */ page: RegExp }

export const SERVICES: Service[] = [
  { id: 'google_calendar', name: 'Google Calendar', connector: 'Google Calendar', page: /calendar\.google\.com|Google Calendar/i },
  { id: 'gmail', name: 'Gmail', connector: 'Gmail', page: /mail\.google\.com|Gmail/i },
  { id: 'google_drive', name: 'Google Drive', connector: 'Google Drive', page: /drive\.google\.com|docs\.google\.com|Google Drive|Google Docs|Google Sheets/i },
  { id: 'notion', name: 'Notion', connector: 'Notion', page: /notion\.so|Notion/ },
  { id: 'slack', name: 'Slack', connector: 'Slack', page: /app\.slack\.com|Slack/ },
  { id: 'asana', name: 'Asana', connector: 'Asana', page: /app\.asana\.com|Asana/ },
  { id: 'linear', name: 'Linear', connector: 'Linear', page: /linear\.app|Linear/ },
]

export const serviceOf = (id: string): Service | undefined => {
  const k = id.trim().toLowerCase().replace(/[\s-]+/g, '_')
  const alias: Record<string, string> = { calendar: 'google_calendar', gcal: 'google_calendar', drive: 'google_drive', google_docs: 'google_drive', google_sheets: 'google_drive' }
  return SERVICES.find((s) => s.id === k || s.name.toLowerCase() === id.trim().toLowerCase() || s.id === alias[k])
}

/** The AIs that have connectors, best first, and where the user connects one. */
export const CONNECT_PAGES: Record<string, { url: string; steps: string[] }> = {
  claude: {
    url: 'https://claude.ai/settings/connectors',
    steps: ['Open Claude’s Connectors (the button below).', 'Find {connector} and press Connect.', 'Sign in with {account}, then allow access.'],
  },
  chatgpt: {
    url: 'https://chatgpt.com/#settings/Connectors',
    steps: ['Open ChatGPT’s Connectors (the button below).', 'Pick {connector} and press Connect.', 'Sign in with {account}, then allow access.'],
  },
}
export const CONNECTOR_AIS = Object.keys(CONNECT_PAGES)

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i

/**
 * The signed-in account a Google (or other) page shows: Google puts it on the account button ("Google Account: Dana
 * Smith (dana@work.com)"); otherwise the only address near "account" or "signed in".
 */
export function accountOnScreen(lines: string[]): string | undefined {
  const text = lines.join('\n')
  const google = /Google Account:[^\n(]*\(([^)\s]+@[^)\s]+)\)/i.exec(text)
  if (google) return google[1].toLowerCase()
  for (const l of lines) {
    if (/\b(account|signed in|logged in)\b/i.test(l)) {
      const m = EMAIL.exec(l)
      if (m) return m[0].toLowerCase()
    }
  }
  return undefined
}

/** The marker an AI answers with when its connector can't do it as asked. */
export const NOT_CONNECTED = 'NOT CONNECTED'

/** What goes to the AI: the exact change, and the account check before anything is changed. */
export function connectorPrompt(service: Service, request: string, account?: string): string {
  return [
    `Using your ${service.connector} connector, please do this for me:`,
    request.trim(),
    '',
    account
      ? `Before changing anything, check that your ${service.connector} connector is signed in as ${account} (that's the account I'm looking at). If ${service.connector} isn't connected, or it's a different account, change nothing and reply with "${NOT_CONNECTED}" followed by the account you can see (if any).`
      : `If ${service.connector} isn't connected, change nothing and reply with "${NOT_CONNECTED}".`,
    'When you are done, list exactly what you changed (titles, dates and times, links).',
  ].join('\n')
}

/** The AI's answer: not connected (and which account it has, if it said)? */
export function notConnected(reply: string): { account?: string } | null {
  if (
    // The marker we asked for (in capitals), or the AI plainly saying it can't reach the service itself.
    !new RegExp(`\\b${NOT_CONNECTED}\\b`).test(reply) &&
    !/\b(don['’]t|do not) have (access to|a connection to) your (google calendar|gmail|google drive|notion|slack|asana|linear)\b|\bno (google calendar|gmail|google drive|notion|slack|asana|linear) (connector|connection|access|integration)\b|\b(connector|integration) (isn['’]t|is not) (connected|enabled|available)\b/i.test(
      reply,
    )
  )
    return null
  const m = EMAIL.exec(reply)
  return m ? { account: m[0].toLowerCase() } : {}
}

export type ConnectCard = { agent: string; agentId: string; service: string; account?: string; seen?: string; url: string; steps: string[]; /** Another way that needs no AI. */ alt?: string }

export function connectCard(agentId: string, agentName: string, service: Service, account?: string, seen?: string): ConnectCard {
  const page = CONNECT_PAGES[agentId] ?? CONNECT_PAGES.claude
  return {
    agent: agentName,
    agentId,
    service: service.name,
    ...(account ? { account } : {}),
    ...(seen ? { seen } : {}),
    url: page.url,
    steps: page.steps.map((s) => s.replace('{connector}', service.connector).replace('{account}', account ?? 'your account')),
    ...(service.id === 'google_calendar' ? { alt: `Or add ${account ?? 'that Google account'} to this Mac (System Settings → Internet Accounts) and Watson can change its calendar itself.` } : {}),
  }
}

/** Only these pages are opened from a connect card. */
export const isConnectPage = (url: string) => Object.values(CONNECT_PAGES).some((p) => p.url === url)
