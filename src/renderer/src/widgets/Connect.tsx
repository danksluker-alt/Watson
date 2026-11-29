// Cards for connections (src/main/connect.ts): inbox triage, a Mail draft (never sent by Watson) and
// the quiet "a new version is available" notice.
import { TRIAGE_LABELS, shortVersion, type MailDraftData, type TriageData, type TriageGroup, type UpdateInfo } from '@shared/connect'

const messageLink = (id: string) => `message:%3C${encodeURIComponent(id).replace(/%40/g, '@')}%3E`

const MailGlyph = () => (
  <span className="mail-glyph">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
      <rect x="2.5" y="5" width="19" height="14" rx="3" fill="#fff" />
      <path d="M3.5 6.5l8.5 6.5 8.5-6.5" stroke="#0a84ff" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </span>
)

const ORDER: TriageGroup[] = ['reply', 'fyi', 'newsletter']

export function TriageCard({ data }: { data: TriageData }) {
  const total = ORDER.reduce((n, g) => n + data.groups[g].length, 0)
  return (
    <div className="aw mail-w triage-card">
      <div className="mail-head">
        <MailGlyph />
        <div className="mail-head-main">
          <span className="mail-title">Inbox</span>
          <span className="muted small">{total ? `${data.groups.reply.length} need${data.groups.reply.length === 1 ? 's' : ''} a reply` : 'No unread mail'}</span>
        </div>
        <span className="mail-count">{data.unread}</span>
      </div>
      {ORDER.filter((g) => data.groups[g].length).map((g) => (
        <section key={g} className={`triage-group g-${g}`} data-group={g}>
          <h4>
            {TRIAGE_LABELS[g]} <span>{data.groups[g].length}</span>
          </h4>
          {data.groups[g].map((m, i) => (
            <button key={m.id || i} className="mail-row triage-row" disabled={!m.id} onClick={() => m.id && window.watson.openExternal(messageLink(m.id))} title={m.id ? 'Open in Mail' : undefined}>
              <div className="mail-main">
                <div className="mail-line">
                  <span className="mail-sender">{m.sender}</span>
                </div>
                <div className="mail-subject">{m.summary}</div>
              </div>
            </button>
          ))}
        </section>
      ))}
    </div>
  )
}

export function MailDraftCard({ data }: { data: MailDraftData }) {
  return (
    <div className="aw mail-w draft-card">
      <div className="mail-head">
        <MailGlyph />
        <div className="mail-head-main">
          <span className="mail-title">Draft</span>
          <span className="muted small">Not sent</span>
        </div>
      </div>
      <div className="draft-fields">
        <div>
          <span>To</span>
          {data.toName ? `${data.toName} <${data.to}>` : data.to}
        </div>
        {data.subject && (
          <div>
            <span>Subject</span>
            {data.subject}
          </div>
        )}
      </div>
      <div className="draft-body">{data.body}</div>
      <div className="chore-actions">
        <button className="chore-btn primary draft-open" onClick={() => window.watson.connect.openMail()}>
          Open in Mail
        </button>
      </div>
    </div>
  )
}

export function UpdateCard({ data }: { data: UpdateInfo }) {
  return (
    <div className="card update-card">
      <div className="update-title">Watson {shortVersion(data.version)} is available</div>
      {data.notes && <div className="update-notes">{data.notes}</div>}
      <div className="chore-actions">
        <button
          className="chore-btn update-skip"
          onClick={() => {
            window.watson.connect.skipUpdate()
            window.watson.dismiss()
          }}
        >
          Skip
        </button>
        <button
          className="chore-btn primary update-download"
          onClick={() => {
            window.watson.connect.downloadUpdate()
            window.watson.dismiss()
          }}
        >
          Download
        </button>
      </div>
    </div>
  )
}
