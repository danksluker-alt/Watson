// The agents room at the top of the dashboard's AI agents tab: a desk per AI with a little worker that
// grabs Watson's requests and works on them, and finds something to do when there's nothing (a nap, a
// game, a book, a coffee, your music). Click a desk to look at its computer: the AI's chats (the ones
// Watson used, and the ones its app lists), each request as a conversation, Watson's short take,
// estimated tokens, and one box to message it in the chat you're looking at or a new one.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  chatGroups,
  deskJobs,
  desks,
  formatTokens,
  jobTokens,
  lookOf,
  type Desk,
  type RoomJob,
} from "@shared/agentRoom";
import type { HistoryData, UIState } from "@shared/types";
import { AgentMark } from "./components/AgentMark";
import { Markdown } from "./components/Markdown";
import { FileChip } from "./components/FileChip";
import { Worker } from "./components/Worker";
import { AgentAskCard } from "./widgets/AgentAsk";
import { STATUS } from "./widgets/Delegation";

const LIVE_POSES = new Set([
  "grab",
  "thinking",
  "typing",
  "handing",
  "asking",
  "waitingOnYou",
]);
const LOGO_ON_SCREEN = new Set(["hello", "coffee", "reading"]);
const time = (ms?: number) =>
  ms
    ? new Date(ms).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      })
    : "";
const isLive = (s: string) => !["done", "failed"].includes(s);
type Agent = UIState["handTo"][number];

function ago(ms: number | undefined, now: number): string {
  if (!ms) return "";
  const m = Math.round((now - ms) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24
    ? `${h} h ago`
    : new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" });
}

/** Re-render every 2 s while something happens, else once a minute (activities change every 15 min). */
function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), active ? 2000 : 60_000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

/**
 * The room is awake while you're looking: the dashboard focused and the mouse or keys used in the last
 * 90 s. Asleep, idle workers hold still (working ones never stop), so an open dashboard costs nothing.
 */
function useAwake() {
  const [awake, setAwake] = useState(
    () => document.hasFocus() && !document.hidden,
  );
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poke = () => {
      clearTimeout(timer);
      const on = document.hasFocus() && !document.hidden;
      setAwake(on);
      if (on) timer = setTimeout(() => setAwake(false), 90_000);
    };
    let last = 0;
    const move = () => {
      const t = performance.now();
      if (t - last > 1000) {
        last = t;
        poke();
      }
    };
    const sleep = () => {
      clearTimeout(timer);
      setAwake(false);
    };
    poke();
    window.addEventListener("focus", poke);
    window.addEventListener("blur", sleep);
    document.addEventListener("visibilitychange", poke);
    window.addEventListener("pointermove", move);
    window.addEventListener("keydown", poke);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", poke);
      window.removeEventListener("blur", sleep);
      document.removeEventListener("visibilitychange", poke);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("keydown", poke);
    };
  }, []);
  return awake;
}

function DeskCard({
  d,
  now,
  onOpen,
}: {
  d: Desk;
  now: number;
  onOpen: () => void;
}) {
  const live = LIVE_POSES.has(d.pose);
  const total = d.tokens.sent + d.tokens.received;
  const status = !d.enabled
    ? "Turned off"
    : d.job && (live || d.pose === "cheer" || d.pose === "stuck")
      ? (STATUS[d.job.status] ?? d.job.status)
      : d.job
        ? ago(d.job.endedAt ?? d.job.at, now).replace(/^./, (c) =>
            c.toUpperCase(),
          )
        : "Ready";
  return (
    <button
      className={`desk pose-${d.pose}${d.activity ? ` act-${d.activity}` : ""}${live ? " live" : ""}${d.enabled ? "" : " off"}`}
      onClick={onOpen}
      aria-label={`${d.name}: ${status}. Open its computer`}
      data-agent={d.id}
    >
      <div className="desk-scene">
        {d.say && (
          <span className={`desk-bubble${d.pose === "idle" ? " quiet" : ""}`}>
            {d.say}
          </span>
        )}
        <Worker
          pose={d.pose}
          activity={d.activity}
          look={lookOf(d.id, d.name)}
          live={live}
        />
        {d.pose === "cheer" && <span className="desk-screen-mark done">✓</span>}
        {d.pose === "idle" && d.activity && LOGO_ON_SCREEN.has(d.activity) && (
          <span className="desk-screen-mark">
            <AgentMark name={d.name} size={18} />
          </span>
        )}
      </div>
      <div className="desk-plate">
        <AgentMark name={d.name} small />
        <div className="desk-text">
          <span className="desk-name">{d.name}</span>
          <span className="desk-status">{status}</span>
        </div>
        {d.today > 0 && (
          <span
            className="desk-count"
            title={`${d.today} today · about ${total} tokens (estimated from the text)`}
          >
            {d.today} · ≈{formatTokens(total)}
          </span>
        )}
        <span className="desk-open" aria-hidden>
          Open
        </span>
      </div>
    </button>
  );
}

/** Where the box sends: everything (= the same chat as last time), a new chat, or one chat by name. */
type Pick = { kind: "all" } | { kind: "new" } | { kind: "chat"; title: string };

/** One request and its answer, as a conversation: your words, the AI's answer, Watson's take. */
function Exchange({ j, name }: { j: RoomJob; name: string }) {
  const live = isLive(j.status);
  const long = (j.reply?.length ?? 0) > 900;
  const [all, setAll] = useState(!long);
  const t = jobTokens(j);
  return (
    <div className={`ag-x ${j.status}`}>
      <div className="ag-msg you">
        <div className="ag-bubble">{j.prompt}</div>
        <div className="ag-msg-meta">
          {time(j.at ?? j.startedAt)} · Watson sent ≈{formatTokens(t.sent)}{" "}
          tokens
          {j.attachedFrom ? ` · + ${j.attachedFrom}’s answer` : ""}
          {j.screenshot ? ` · + screenshot of ${j.screenshot.of}` : ""}
          {j.context ? " · + context about you" : ""}
        </div>
        {j.files && j.files.length > 0 && (
          <div className="file-chips">
            {j.files.map((f) => (
              <FileChip
                key={f.path}
                name={f.name}
                kind={f.kind}
                size={f.size}
                state={
                  f.attached === true
                    ? "ok"
                    : f.attached === false
                      ? "failed"
                      : undefined
                }
              />
            ))}
          </div>
        )}
      </div>
      <div className="ag-msg ai">
        <AgentMark name={name} size={22} />
        <div className="ag-ai-body">
          {j.reply ? (
            <div
              className={`ag-answer${all ? "" : " clipped"}${live ? " live" : ""}`}
            >
              <Markdown text={j.reply} />
              {live && <span className="ag-caret" />}
            </div>
          ) : (
            <div className="ag-answer empty">
              {live
                ? j.status === "confirming"
                  ? "Waiting for your OK before Watson types it"
                  : j.status === "choosing"
                    ? "Waiting for you to pick a chat"
                    : `${name} is on it…`
                : j.error
                  ? ""
                  : "No answer was read."}
            </div>
          )}
          {!all && (
            <button className="ag-more" onClick={() => setAll(true)}>
              Show the whole answer
            </button>
          )}
          {j.error && <div className="job-error">{j.error}</div>}
          <div className="ag-msg-meta">
            {STATUS[j.status] ?? j.status}
            {t.received ? ` · ≈${formatTokens(t.received)} tokens` : ""}
          </div>
          {j.summary && (
            <div className="ag-take">
              <b>Watson’s take</b> {j.summary}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Computer({
  d,
  agent,
  jobs,
  s,
  onClose,
}: {
  d: Desk;
  agent: Agent | undefined;
  jobs: RoomJob[];
  s: UIState | null;
  onClose: () => void;
}) {
  const list = deskJobs(d.id, jobs);
  const groups = chatGroups(list);
  const [pick, setPick] = useState<Pick>({ kind: "all" });
  const [text, setText] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [appChats, setAppChats] = useState<{
    chats: { title: string; current?: boolean }[];
    note?: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const asks = (s?.asks ?? []).filter(
    (a) => a.agentId === d.id && (a.state === "open" || a.state === "sending"),
  );
  const app = agent?.kind === "app" && !agent.mode;
  const today = d.tokens.sent + d.tokens.received;
  const where =
    agent?.kind === "web"
      ? "the website"
      : agent?.mode
        ? d.name
        : `the ${d.name} app`;

  const loadChats = useCallback(() => {
    if (agent?.mode)
      return setAppChats({
        chats: [],
        note: `${d.name} works in one place of its own: no chats to pick.`,
      });
    setLoading(true);
    void window.watson
      .agentChats(d.id)
      .then(setAppChats)
      .catch(() => setAppChats({ chats: [], note: "Couldn't read its chats." }))
      .finally(() => setLoading(false));
  }, [d.id, d.name, agent?.mode]);
  useEffect(loadChats, [loadChats]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => box.current?.focus(), [pick]);

  // The conversation shown: everything, or one chat's requests (oldest first, like a chat).
  const shown = (
    pick.kind === "chat"
      ? list.filter((j) => j.chat === pick.title)
      : pick.kind === "new"
        ? []
        : list
  )
    .slice(0, 30)
    .reverse();
  const lastReply = shown[shown.length - 1]?.reply;
  useEffect(() => {
    const el = thread.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [pick, shown.length, lastReply]);

  const appOnly = (appChats?.chats ?? []).filter(
    (c) => !groups.some((g) => g.title === c.title),
  );
  const last = list[0];
  const target =
    pick.kind === "new" || (pick.kind === "all" && !last)
      ? { label: "a new chat", newChat: true as const }
      : pick.kind === "chat" && app
        ? {
            label: `“${pick.title}”`,
            newChat: false as const,
            title: pick.title,
          }
        : {
            label: last?.chat
              ? `“${last.chat}” (the last chat)`
              : "the same chat as last time",
            newChat: false as const,
          };

  const send = () => {
    const v = text.trim();
    if (!v || !d.enabled) return;
    window.watson.replyToAgent(
      d.id,
      v,
      target.newChat,
      "title" in target ? target.title : undefined,
    );
    setSent(`Sent to ${d.name} in ${target.label}`);
    setText("");
    if (pick.kind === "new") setPick({ kind: "all" });
    setTimeout(() => setSent(null), 3000);
  };

  const chatButton = (
    key: string,
    label: string,
    on: boolean,
    onClick: () => void,
    extra?: React.ReactNode,
    cls = "",
  ) => (
    <button
      key={key}
      className={`ag-chat${on ? " on" : ""}${cls ? ` ${cls}` : ""}`}
      onClick={onClick}
      title={label}
    >
      <span className="ag-chat-title">{label}</span>
      {extra}
    </button>
  );

  return (
    <div
      className="ag-computer"
      role="dialog"
      aria-label={`${d.name}'s computer`}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="ag-monitor"
        style={{ ["--agent" as string]: lookOf(d.id, d.name).hoodie }}
      >
        <header className="ag-titlebar">
          <span className="ag-lights">
            <button
              className="ag-light close"
              onClick={onClose}
              aria-label="Close"
              title="Close (Esc)"
            />
            <i />
            <i />
          </span>
          <AgentMark name={d.name} size={20} />
          <span className="ag-title">{d.name}’s computer</span>
          <span className={`ag-pill pose-${d.pose}`}>
            {d.say || (d.enabled ? "Ready" : "Turned off")}
          </span>
          {d.enabled && (
            <button
              className="btn small ag-open"
              onClick={() => window.watson.openAgent(d.id)}
              title={`Bring ${where} forward`}
            >
              Open {d.name}
            </button>
          )}
        </header>

        <div className="ag-body">
          <aside className="ag-side">
            <div className="ag-side-top">
              <div className="ag-worker-mini">
                <Worker
                  pose={d.pose}
                  activity={d.activity}
                  look={lookOf(d.id, d.name)}
                  live={LIVE_POSES.has(d.pose)}
                />
              </div>
              <div className="ag-meter">
                <div title="Requests today">
                  <b>{d.today}</b>
                  <span>today</span>
                </div>
                <div title="Estimated from the text Watson typed and read back (the apps don't show their own counts)">
                  <b>≈{formatTokens(today)}</b>
                  <span>tokens today</span>
                </div>
              </div>
            </div>

            <div className="ag-chats" role="list" aria-label="Chats">
              {chatButton(
                "new",
                "+ New chat",
                pick.kind === "new",
                () => setPick({ kind: "new" }),
                undefined,
                "new",
              )}
              {chatButton(
                "all",
                "All requests",
                pick.kind === "all",
                () => setPick({ kind: "all" }),
                list.length ? (
                  <span className="ag-chat-n">{list.length}</span>
                ) : undefined,
              )}
              {groups.length > 0 && <h4 className="ag-h">Chats Watson used</h4>}
              {groups.map((g) =>
                chatButton(
                  `g-${g.title}`,
                  g.title,
                  pick.kind === "chat" && pick.title === g.title,
                  () => setPick({ kind: "chat", title: g.title }),
                  g.live ? (
                    <i className="ag-chat-live" />
                  ) : (
                    <span className="ag-chat-n">{g.count}</span>
                  ),
                ),
              )}
              <h4 className="ag-h ag-h-row">
                In {agent?.kind === "web" ? "the website" : d.name}
                {!agent?.mode && (
                  <button
                    className="ag-refresh"
                    onClick={loadChats}
                    aria-label="Read its chats again"
                    title="Read its chats again"
                    disabled={loading}
                  >
                    {loading ? "…" : "↻"}
                  </button>
                )}
              </h4>
              {appOnly.map((c) =>
                chatButton(
                  `a-${c.title}`,
                  c.title,
                  pick.kind === "chat" && pick.title === c.title,
                  () => setPick({ kind: "chat", title: c.title }),
                  c.current ? (
                    <span className="ag-chat-open">open</span>
                  ) : undefined,
                  "app",
                ),
              )}
              {appChats && !appOnly.length && (
                <p className="ag-empty">
                  {appChats.note ??
                    (groups.length
                      ? "No other chats in its sidebar."
                      : "Its sidebar has no chats yet.")}
                </p>
              )}
            </div>
          </aside>

          <section className="ag-main">
            <div className="ag-main-head">
              <b>
                {pick.kind === "new"
                  ? "New chat"
                  : pick.kind === "chat"
                    ? pick.title
                    : "All requests"}
              </b>
              <span>
                {pick.kind === "new"
                  ? `Your message starts a new conversation in ${where}.`
                  : pick.kind === "chat"
                    ? shown.length
                      ? `${shown.length} from Watson in this chat`
                      : app
                        ? `Watson hasn't used this chat yet. What you write goes into it in ${d.name}.`
                        : `Open it in ${where} to continue there.`
                    : `Everything Watson asked ${d.name}, newest at the bottom`}
              </span>
            </div>
            <div className="ag-thread" ref={thread}>
              {asks.map((a) => (
                <AgentAskCard key={a.id} data={a} />
              ))}
              {shown.map((j) => (
                <Exchange key={j.jobId} j={j} name={d.name} />
              ))}
              {!shown.length && !asks.length && (
                <div className="ag-blank">
                  <Worker
                    pose={d.pose}
                    activity={d.activity}
                    look={lookOf(d.id, d.name)}
                    live={false}
                  />
                  <p>
                    {pick.kind === "all"
                      ? `${d.name} hasn’t had a request yet. Say hi below.`
                      : pick.kind === "new"
                        ? `What should ${d.name} work on?`
                        : "Nothing from Watson here yet."}
                  </p>
                </div>
              )}
            </div>
          </section>
        </div>

        <footer className="ag-compose">
          <textarea
            ref={box}
            rows={2}
            value={text}
            placeholder={
              d.enabled
                ? `Message ${d.name}…`
                : `${d.name} is turned off in Settings → AI apps`
            }
            disabled={!d.enabled}
            aria-label={`Message ${d.name}`}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          <div className="ag-compose-row">
            <span className="ag-sent-note" aria-live="polite">
              {sent ??
                (d.enabled
                  ? `Goes to ${d.name} in ${target.label} · Enter to send`
                  : "")}
            </span>
            <button
              className="btn small primary"
              disabled={!d.enabled || !text.trim()}
              onClick={send}
            >
              Send
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

export function AgentRoom({ h, s }: { h: HistoryData; s: UIState | null }) {
  const [open, setOpen] = useState<string | null>(null);
  const awake = useAwake();
  const asking = useMemo(
    () =>
      new Set(
        (s?.asks ?? []).filter((a) => a.state === "open").map((a) => a.agentId),
      ),
    [s?.asks],
  );
  const anyLive =
    (s?.jobs ?? []).some((j) => isLive(j.status)) ||
    h.jobs.some((j) => j.endedAt && Date.now() - j.endedAt < 70_000);
  const now = useNow(anyLive);
  const agents = s?.handTo?.length ? s.handTo : (s?.agents ?? []);
  const musicPlaying = Boolean(s?.nowPlaying?.playing);
  const room = useMemo(
    () => desks(agents, h.jobs, now, asking, s?.jobs ?? [], { musicPlaying }),
    [agents, h.jobs, now, asking, s?.jobs, musicPlaying],
  );
  const working = room.filter((d) => LIVE_POSES.has(d.pose)).length;
  const desk = room.find((d) => d.id === open);
  const close = useCallback(() => setOpen(null), []);
  const allJobs = useMemo(() => {
    const m = new Map<string, RoomJob>();
    for (const j of h.jobs) m.set(j.jobId, j);
    for (const j of s?.jobs ?? []) m.set(j.jobId, { ...m.get(j.jobId), ...j });
    return [...m.values()];
  }, [h.jobs, s?.jobs]);

  if (!room.length) return null;
  return (
    <section
      className={`agent-room${awake || open ? " room-awake" : ""}`}
      aria-label="Your AI team"
    >
      <h3 className="agents-title">
        Your AI team
        {working > 0 && (
          <span className="room-working">
            <span className="agents-dot live" /> {working} working
          </span>
        )}
      </h3>
      <div className="room-floor">
        {room.map((d) => (
          <DeskCard key={d.id} d={d} now={now} onOpen={() => setOpen(d.id)} />
        ))}
      </div>
      {desk && (
        <Computer
          d={desk}
          agent={agents.find((a) => a.id === desk.id)}
          jobs={allJobs}
          s={s}
          onClose={close}
        />
      )}
    </section>
  );
}
