// The mock model's part for connections (src/main/connect.ts): inbox triage (its one Haiku call),
// Mail drafts and the user's local MCP servers through use_tool_server. Called first by mock-api's
// respond(); null = not ours.

const resultText = (results) => results.map((x) => (typeof x.content === 'string' ? x.content : JSON.stringify(x.content))).join('\n')

export function connectReply(body, text, results) {
  const offered = new Set((body.tools ?? []).map((t) => t.name))
  const call = (name, input) => (offered.has(name) ? { text: '', tools: [{ name, input }] } : { text: `(mock: ${name} not offered)`, tools: [] })
  // The triage call: numbered messages in, groups out.
  if (typeof body.system === 'string' && body.system.startsWith("You sort a person's unread email")) {
    const user = typeof body.messages[0].content === 'string' ? body.messages[0].content : body.messages[0].content[0].text
    const items = [...user.matchAll(/^(\d+)\. From: ([^|]*)\| Subject: ([^|]*)\|/gm)].map(([, n, from, subject]) => ({
      n: Number(n),
      group: /weekly|news/i.test(from) ? 'newsletter' : /\?|moved|can we/i.test(subject) ? 'reply' : 'fyi',
      summary: /lunch/i.test(subject) ? 'Wants to move lunch to 1:30' : /invoice/i.test(subject) ? 'November invoice, due in 30 days' : subject.trim(),
    }))
    return { text: JSON.stringify({ items }), tools: [] }
  }
  const t = text.toLowerCase()
  const r = resultText(results)
  const failed = results.some((x) => x.is_error)

  if (/^triage my inbox/.test(t)) {
    if (!results.length) return call('mail_triage', {})
    if (failed) return { text: `Sorry, that didn't work: ${r.slice(0, 120)}`, tools: [] }
    return { text: /Needs reply: 1 \(Ana Lima/.test(r) ? 'One email needs a reply: Ana wants to move lunch to 1:30.' : `(mock triage: ${r.slice(0, 120)})`, tools: [] }
  }
  const draft = /^draft a reply to ana saying (.*)$/i.exec(text.trim())
  if (draft) {
    if (!results.length) return call('mail_draft', { to: 'Ana', reply: true, body: `Hi Ana,\n\n${draft[1].replace(/^./, (c) => c.toUpperCase())}. I'll send the notes after.\n\nDan` })
    return { text: failed ? `Sorry, that didn't work: ${r.slice(0, 120)}` : 'Your reply to Ana is ready in Mail for you to send.', tools: [] }
  }
  // Tools from other apps: list first, then call.
  const find = /^find (.+) with my notes tool$/i.exec(text.trim())
  const send = /^send (\w+) a hello with my notes tool$/i.exec(text.trim())
  if (find || send) {
    if (!results.length) return call('use_tool_server', { server: 'Test notes', action: 'list' })
    if (failed) return { text: `Sorry, that didn't work: ${r.slice(0, 160)}`, tools: [] }
    if (/ tools( matching [^:]*)?:\n/.test(r) && !r.includes('<tool_output')) {
      return find
        ? call('use_tool_server', { server: 'Test notes', action: 'call', tool: 'search_notes', arguments: { query: find[1] } })
        : call('use_tool_server', { server: 'Test notes', action: 'call', tool: 'send_message', arguments: { to: send[1], text: 'Hello!' } })
    }
    if (r.includes('said no')) return { text: "Okay, I didn't send it.", tools: [] }
    const out = /<tool_output[^>]*>\n([\s\S]*?)\n<\/tool_output>/.exec(r)?.[1] ?? r.slice(0, 80)
    return { text: find ? `Your notes say: ${out}` : `Done: ${out}`, tools: [] }
  }
  // Notifications.
  if (/^what did i miss\??$/i.test(text.trim().split('\n')[0])) {
    if (!results.length) return call('notifications', { action: 'list' })
    const first = /\n1\. [^·]*· ([^\n]*)/.exec(r)?.[1] ?? r.slice(0, 120)
    return { text: `Latest: ${first}`, tools: [] }
  }
  // Clipboard history.
  if (/^what did i copy earlier\??$/i.test(text.trim().split('\n')[0])) {
    if (!results.length) return call('clipboard_history', { action: 'list' })
    return { text: `You copied: ${r.split('\n')[0].replace(/^1\. /, '').slice(0, 160)}`, tools: [] }
  }
  // Windows (arrange_windows).
  const win = /^(put claude and safari side by side|move safari to my other screen|save this layout as coding|restore my coding layout)$/i.exec(text.trim().split('\n')[0])
  if (win) {
    const w = win[1].toLowerCase()
    const input = w.startsWith('put') ? { action: 'arrange', apps: ['Claude', 'Safari'], layout: 'side_by_side' } : w.startsWith('move') ? { action: 'arrange', apps: ['Safari'], layout: 'full', display: 'other' } : w.startsWith('save') ? { action: 'save', name: 'coding' } : { action: 'restore', name: 'coding' }
    if (!results.length) return call('arrange_windows', input)
    return { text: r.split('\n')[0].replace(/^UNVERIFIED: /, '').slice(0, 160), tools: [] }
  }
  // Menu commands (menu_command): plain text in the app the user was in; closing asks first.
  const menu = /^(make this plain text|close this document|copy this)$/i.exec(text.trim().split('\n')[0])
  if (menu) {
    const command = /plain/i.test(menu[1]) ? 'Make Plain Text' : /close/i.test(menu[1]) ? 'Close' : 'Copy'
    if (!results.length) return call('menu_command', { command })
    if (r.includes('said no')) return { text: "Okay, I left it open.", tools: [] }
    return { text: /Done:/.test(r) ? `Done: ${command}.` : /greyed out/.test(r) ? "Copy is greyed out: nothing's selected." : `(mock: ${r.slice(0, 120)})`, tools: [] }
  }
  // A web connection (Connections scenario): the turn's note already lists Tracker's tools, so it calls straight away.
  const ticket = /^create a ticket in tracker for (the [a-z ]+? bug)/i.exec(text.trim())
  if (ticket) {
    const noted = JSON.stringify(body.messages ?? []).includes('create_ticket(title: string')
    if (!results.length) return noted ? call('use_tool_server', { server: 'Tracker', action: 'call', tool: 'create_ticket', arguments: { title: ticket[1], priority: 'high' } }) : { text: '(mock: Tracker tools not noted)', tools: [] }
    if (r.includes('said no')) return { text: "Okay, I didn't create it.", tools: [] }
    if (failed) return { text: `Sorry, that didn't work: ${r.slice(0, 160)}`, tools: [] }
    const out = /<tool_output[^>]*>\n([\s\S]*?)\n<\/tool_output>/.exec(r)?.[1] ?? r.slice(0, 80)
    return { text: out, tools: [] }
  }
  return null
}
