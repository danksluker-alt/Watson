// The Conversation page is a feed: Watson's answers, and posts from your personal agents (Claude Duet, ChatGPT, Grok Bot,
// Muse…): what they answered when you asked through Watson, and what they wrote on their own in their chats. Coding
// tools (Claude Code, Codex) never post here: their long logs stay on the AI agents page.
import { useState } from 'react'
import type { HistoryTurn } from '@shared/types'
import { partnerOf } from '@shared/partner'
import { AgentMark } from './components/AgentMark'
import { Markdown } from './components/Markdown'
import { CardCopy } from './widgets/Blocks'

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

/** A post longer than this shows its start and folds the rest behind "Show more". */
const FOLD = 900

export function AgentPost({ t, fresh }: { t: HistoryTurn; fresh: boolean }) {
  const p = partnerOf(t.agent)
  const name = p?.name ?? 'Agent'
  const long = t.watson.length > FOLD
  const [more, setMore] = useState(false)
  return (
    <article className={fresh ? 'post fresh' : 'post'}>
      <header className="post-head">
        <button className="post-who" title={`Open ${name}`} onClick={() => p && window.watson.partnerToggle(p.id)}>
          {p ? <AgentMark name={p.mark} size={22} /> : null}
          <span className="post-name">{name}</span>
        </button>
        <span className="post-time">{time(t.at)}</span>
      </header>
      {t.you && <div className="post-asked">{t.you}</div>}
      <div className="post-body">
        <Markdown text={long && !more ? `${t.watson.slice(0, FOLD).replace(/\s+\S*$/, '')}…` : t.watson} />
        {long && (
          <button className="post-more" onClick={() => setMore(!more)}>
            {more ? 'Show less' : 'Show more'}
          </button>
        )}
        <CardCopy text={t.watson} min={140} />
      </div>
      {p && (
        <footer className="post-actions">
          <button onClick={() => window.watson.showAgentPost(p.id, t.watson, t.you)}>Reply in the notch</button>
          <button onClick={() => window.watson.partnerToggle(p.id)}>Open {name}</button>
        </footer>
      )}
    </article>
  )
}
