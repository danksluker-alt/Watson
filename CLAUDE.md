# Watson — working notes

- MISSION (the owner, Dec 16; read first, it decides what stays): **Watson is the notch for your AI agents.** Simple,
  intuitive, nothing to learn. Four jobs, nothing else:
  1. **See your agents**: who's working, who needs you, what they answered (notch notes, Conversation feed, AI agents room).
  2. **Reach your agents from anywhere**: the notch's doors, ⌥-keys, voice calls, drop a file or screenshot on the notch.
  3. **Keep you in control**: the watch light (an agent driving the Mac glows violet, one Stop; a private app = amber).
  4. **Your day at a glance + your brain**: the dashboard (song, weather, calendar, reminders, agents at work) and the
     brain/skills learned from every chat and handed to every agent (`forAgent`, `digestTurns`).
  Agents (Skydive, Claude Duet, Grok Bot, ChatGPT, Codex) do the thinking and the computer control; Watson never copies
  them. Watson doesn't talk (no voice of its own: sounds only); its own model paths remain only for someone with no
  agents. New features must fit one of the four jobs, or they don't go in.
- Watch light (`src/shared/agentWatch.ts`, pure + tests/agentWatch.test.ts): helper `AgentWatch` (`agents.watch {apps}`,
  every 1.5 s, an `{ev:"agentWindows", list, front}` only on change) reports AI apps' floating windows (layer > 0) and
  windows whose title says control; `controls()` = floating and ≥ 50 % of a screen, or such a title; ChatGPT in control
  reads "Skydive". Coding sessions count for `CODING_WATCH_MS` after a computer-use step (`usesMac` → `usingMac`).
  `syncWatch` (index.ts) → `UIState.watch` → pill tone `watch` (priority 97, never dismissable) with ■ (`stopWatch` →
  `stopWatcher`: helper `agents.stop` presses the app's own Stop-like button, else Escape to that app only; checks the
  overlay went, else brings the app forward and says so) and light mode `watch` (steady violet, nothing animates);
  `privateWhileWatched` (front app per `privateScreen`) = amber warning. A hidden Watson comes down (`atRest`). Setting
  `watchAgents`. CHECK ON THE MAC: helper `agents.windows` (read only) lists the windows while Skydive runs, to tune
  `controls()`. Fake helper POST `/agentWindows {list, front, stubborn}`; e2e "Watch light: …".
- Holistic pass (Dec 17): agents driving the Mac sit at their desk (`CONTROLLER_APPS[].desk` → `Watcher.desk` → `drivingFrom` →
  `RoomContext.driving`: pose typing, caption "Using your Mac") and lead Today's AI work card (`aiItems(..., watch.list)`, kind
  `watch`). "Stop Skydive" / "stop the agent" / "take back control" typed or said = `matchStopWatch` (quick path, before modes;
  no model call). Loose control words ("agent mode", "in control") count only on a floating window; helper exit clears the
  light. `connect_agent` and the hand-off prompt line (`hubLine`) list only the user's own agents (none = no tool, Watson
  answers). "Hey Claude" with words after it = an ask (`startAgentListen(agent, session)`); a bare one = a call
  (`bareAgentWake` on an empty final / nospeech). Each agent's ask has its own AbortController (`askCtl`): asking another
  agent never drops the first answer (it posts to the feed and the door). ⌥1 with agents = the live button (picker); an
  agent key pressed again sends what was heard. `openPartner` (notifications, desks, Connections' Sign in) only ever opens.
  Feed posts dedupe by text + question. Dock: Today, Conversation, AI agents | Calendar, Reminders, Automations (more since: see "The dock holds"); Library and
  Files are Conversation's sections. "Make it a skill" in a computer window = IPC `skills:from` (HomeFocus.skillIdea);
  Skills lists Claude Duet and "Use it now" goes to a personal agent's own chat when one sits at that desk. Automations:
  repeat `days` + `days[]` (`cleanDays`, `DAY_SHORT`, "Mondays at 9:00 AM"), `volumeLevel` (refuses "fifty"), `missedAt`
  ("Missed"), `setEnabled` returns why, past one-offs have no switch, `AutoDelete` asks twice for send/capture/shut down,
  scheduled asks run one at a time (`askChain`), `whenQuiet` gives up past its limit even if quiet after sleep, missed
  notices only for one-offs, a send whose time passed while its card waited goes at once, capture routines resolve the
  named AI (personal agents via `partnerPanel.ask`; unknown = asks) and the card says who wrote it; routine times and
  `sendTime` refuse impossible values; scheduled routine failures show a notice.
- The simpler Watson (Dec 16, follows the mission): no voice of his own by default (`muted: true`; an old profile is muted
  once via `voiceRetired`; sounds stay; Settings → Advanced → Voice turns it back on), so no natural-voice download
  (`syncNeural` returns while muted). The live button, the call picker and `CallSwitch` offer your agents only
  (`callChoices`; Watson's live talk only with no agents, or while already in it). Setup has no voice/talk/wake steps
  (`planSetup`). The dashboard dock is Today, Conversation, AI agents (sections: Hand-offs, Personal, Skills, Brain,
  Connections), Calendar, Reminders, Settings; the other pages still open by name (`watson:open-tab`, Today's cards, voice;
  e2e `openPlace`). Settings shows Your agents, Look, On the pill (with the Watch light switch) and Permissions; the rest
  is folded into Advanced. e2e: `reset()` turns the voice on (`muted: false`) because the voice scenarios cover the
  no-agent fallback; setup's e2e sets `inputMode: 'live'` after the setup for the same reason.
- Earlier role note (Dec 15): Thinking, research, writing, planning, homework/math and online accounts go to the user's
  agents (`connect_agent`). Watson-solves-it paths (math panel, `ask_free`, `plan_week`, `mail_triage`/`mail_draft`) exist
  only for a user with no agents.
- Two halves: Electron/TypeScript (`src/`) and a Swift helper (`helper/WatsonHelper.swift`) that
  talk over stdin/stdout JSON lines. The helper's command list is the `handle()` switch; the TS
  side of the protocol is `src/main/helper.ts` (`HelperEvent`).
- The Swift helper only builds on macOS (`npm run helper`). On Linux you can typecheck, test,
  build the Electron side and render screenshots, but not run voice or hand-offs.
- Models: `claude-haiku-5-5` by default, `claude-sonnet-5-5` for hard requests (`pickModel` in
  `src/main/brain.ts`). The owner is on a tight budget: keep context short, keep widgets local.
  Screenshots go to the model only from the `look` tool, only when the user's own words ask to
  look/see/screenshot (`asksToSee` in `src/main/chats.ts`), point at a specific thing on screen (`POINTS_AT`:
  "problem number 2", "this equation": then one picture of the whole screen, minus Watson, helper `screen.capture
  {display}`), or the window's text is too thin to answer from (`textTooThin`); one window, ≤1280 px JPEG q0.7, as an image block in that turn's tool result
  only (history keeps text), never logged. Screen text goes first and is clipped to ~7k chars, except a whole-page
  read (`look` `whole_page`, or the user's words per `wantsWholePage`: "all my homework on this page"): helper `screen.read
  {full}` (9 s, 9000 lines; scrolled-out parts are in the page's AX tree too), `WHOLE_PAGE_MAX` 60k chars, never a picture.
- Claude plan (`modelSource: 'plan'`, Settings → Claude → Thinks with; setup's key step has "Use my Claude plan"): every
  model call goes through Claude Code instead of the API (`src/main/claudePlan.ts` `planRun`: `claude -p --output-format
  stream-json` in an empty temp folder, `--system-prompt`, `--setting-sources ''`, `--tools ''` (WebSearch when web search
  is on), no session saved, API keys removed from its env). Watson's tools reach it as MCP (`planTools.ts`, built to
  out/main/planTools.js, run with ELECTRON_RUN_AS_NODE) over an owner-only socket with a per-run token (`planSocket.ts`);
  calls run through the same `runCall` as the API loop in `Brain.respond` (outcomes, secrets, gating). One-round calls go
  through `Brain.complete` (tool calls recorded, answered "Shown."). No budget applies; sign-in opens Claude's page via
  `claude auth login --claudeai` (`ensurePlanSignIn`). e2e: `WATSON_CLAUDE_BIN` = tests/e2e/fake-claude.mjs (log in
  `WATSON_FAKE_CLAUDE_LOG`). The iPhone app still uses its own key.
- Anything that sends, deletes, buys or publishes must go through `confirm()` in `src/main/index.ts`.
- Keys only via `setSecret`/`getSecret` (safeStorage). Never in code, logs or settings.json.
- Secrets in text are hidden (`hideSecrets`/`withoutSecrets`, src/shared/secrets.ts, from Coucou's mask.ts) before the
  model or disk: the user's words, tool results (`hideInResult` in brain.ts, logs kinds only), `oneShot`, hand-off
  summaries, the conversation memory and history.json turns.
- Agents are `AgentTarget`s: `kind: 'app'` (bundle id) or `kind: 'web'` (chat URL opened in the
  default browser). Reply reading is `replyFromWindows` in `src/main/extract.ts`.
- Widgets: `buildWidget` (`src/main/widgets.ts`) and `paramsOf` (`src/shared/tiles.ts`, re-exported by
  widgets.ts) are the single source for panel blocks, pinned widget windows (`src/main/pinned.ts`) and
  dashboard tiles.
- Test seams (env): `WATSON_HELPER_CMD`, `WATSON_FAKE_OS`, `WATSON_MOCK_DATA`, `WATSON_USER_DATA`,
  `WATSON_POLL_MS`, `ANTHROPIC_BASE_URL`/`ANTHROPIC_API_KEY`. Used by `tests/e2e/run.mjs`.
- Before committing: `npm run typecheck`, `npm test`, `npm run build`, and `npm run e2e`
  (`npm run e2e:linux` on Linux). Playwright is a dev dependency (only its Electron driver is used;
  no browser download).
- Build and test locally. The owner's GitHub Actions budget is limited: the workflows are
  `workflow_dispatch` only, so pushes to main don't start them.
- Keep the checkout out of iCloud Drive (Desktop/Documents sync): offloaded "dataless" files in
  `node_modules` make Node and Electron hang at startup. The owner's checkout is `~/Developer/Watson`.
- Signing: `scripts/sign-identity.sh` picks `$WATSON_SIGN_IDENTITY`, else the owner's free
  "Apple Development" cert, else ad hoc. A stable identity keeps TCC permissions across rebuilds.
- Log: `~/Library/Logs/Watson/watson.log` (tests write into their temp profile instead). Log
  states and errors only, never keys or conversation text.
- Audio uses two engines: `engine` (mic, voice processing = echo cancellation) and `outEngine`
  (Watson's voice). On macOS 27/M1, voice processing works on an input-only engine but any output
  on that same engine fails (-10875) or hangs. If voice processing still fails, the helper falls
  back to the plain mic (`voiceProcessingFailed`) and logs it.
- Diagnostics in the helper: `audio.probe` (tries engine set-ups) and `echo.test` (speaks a
  sentence while recognizing the mic, `vp` on/off). Never add a probe set-up that can hang:
  killing a hung `engine.start()` wedged coreaudiod until the Mac was restarted.
- Hand-offs (Claude desktop, checked on the real app): Chromium apps return an empty AX tree on
  the first read after `AXManualAccessibility` is set, so the helper retries. Busy = a "Stop" control
  or status text like "Claude is responding". New chat goes through named menu items
  (`AgentTarget.chatMenu`, then "New Chat"), never a blind ⌘N. No message box found = nothing is
  pasted. Each message also appears as a screen-reader copy ("You said: …"); `extract.ts` drops
  those and rejoins text split at bold words. Fixture: `tests/fixtures/claude-chat-ready.json`.
- `ax.menus` lists an app's menu items and shortcuts; `ax.inputs` lists text boxes and says which one
  `findInput` would pick (both read-only). `findInput` only accepts a text area or a field labelled
  like a chat box, never form fields (name, age, email, password, search): grok.com once showed an
  age form whose "Age" field would otherwise have received the prompt.
- Agents: one per assistant (`ASSISTANTS` in `src/shared/aiApps.ts`: ChatGPT, Claude, Gemini, Grok,
  Perplexity, Copilot, DeepSeek, Meta AI, Le Chat). Picking one (`chooseAssistant`, setup or Settings) uses its
  Mac app if installed (helper `apps.installed`), else its website. `foldAgents` (on load) merges old
  "X" + "X (web)" pairs into the `X` id (the enabled one wins, app on ties; default kept). Other AI apps:
  `addAppAgent`, `installedApps()` in `src/main/tools/apps.ts`. Grok Bot (`com.anysphere.sand`) has no New Chat menu;
  its assistant labels itself "Atlas". `extract.ts` drops sender labels (names seen in "<name>
  replied" or repeated), times and date separators. Fixture: `tests/fixtures/grok-bot-ready.json`.
- e2e sets `WATSON_INVISIBLE=1`: test windows are transparent and unfocusable, so test runs don't
  flash the purple test wallpaper on the owner's screen. They also ignore the real mouse (`makeWindow`),
  and the run stubs `screen.getCursorScreenPoint` (`pointer()` moves the stand-in): the owner working
  during a run once held the invisible pill into Move or reshape and broke every later scenario.
- e2e checks of sizes or positions wait for animations to end (Brain tiles glide to a new size via
  `layoutId` when areas are added).
- Pill placement: `pillPlace` (display id + fractions of its work area) and `pillShape` in settings;
  `overlayPlacement()` keeps the 760×720 overlay on screen and tells the renderer the island's centre
  and whether the panel opens up or down (`UIState.layout`). Hold-to-move: renderer `useHoldToMove`
  → `pill:drag` start/end; main follows the cursor and saves the spot.
- Pill: a circle at rest (`pillShape` default `circle`); `useLive` in `src/renderer/src/pill.tsx` turns it
  into a status pill for active/just-finished hand-offs, comparisons, timers and an event within 10 min.
  Hover shows `.pill-dismiss` (×): hides that note by its key (renderer memory) until it changes; never
  for `attention` notes, and it never cancels the timer/hand-off itself.
  `refreshGlance` only reads the next Calendar event each minute (no weather, no API calls).
- Several AIs at once: brain tool `ask_several` → `Delegations.startGroup` (jobs share `groupId`; typing
  is serialized by `oneAtATime`, waiting is parallel) → `brain.compare` (one Haiku call, JSON parsed by
  `parseComparison` in `src/main/handoffText.ts`) → `compare` block and `history.compares`.
  `include_previous_answer` on `delegate`/`ask_several` pastes the last answer (`previousAnswer()` in
  index.ts); `RISKY` checks only the user's request, never the attached answer.
- Watson window (`#home`, `Home.tsx`): history from `src/main/history.ts` (history.json, capped),
  live state, hand-offs, and the pending confirmation. Opens on confirmations if `openWindowOnConfirm`.
- Location: helper `location.get` (CoreLocation, one fix, ~1 km, 10 s; city via CLGeocoder; never asks
  by itself) → `locator` in `src/main/location.ts` (30 min cache, refreshed on wake and on the helper's
  `{ev:"location"}`). Order: `homeCity` override ('' = automatic) > device > `cityFromTimeZone()` (the old
  default; a saved homeCity equal to it migrates to ''). The fallback is mentioned once per run (weather
  tool `note`). "user is in Provo, Utah" goes on the per-turn note, never the cached system prompt; web
  search gets `user_location`. Log states only. Info.plist keys: helper/Info.plist, electron-builder.yml,
  patch-electron-plist.sh. Fake helper: `tests/fixtures/location-provo.json`, POST `/location` turns it on/off.
- Auto "Watson" tiles: `pickTiles` (`src/shared/tiles.ts`: widget kinds only, newest per city/symbol, max 8, minus
  `hiddenTiles`) → `tiles:get` rebuilds them live with `paramsOf`/`buildWidget` (cached per `REFRESH`); shown by Today's
  "Widget grid" card (`WidgetsCard`).
- Free data services (weather, stocks) go through `fetchRetry` (`src/main/tools/net.ts`): 6 s limit, three
  tries with growing pauses (Wi-Fi after wake), and a plain "can't reach the internet" message. A second hotkey press within 1.5 s of the one
  that sent a request is ignored (double press), not treated as cancel.
- Hold-to-move ends on a page-wide pointerup and when the pill turns into the panel mid-press; the main
  process also stops following the cursor after 30 s. (A lost release once left the window glued to
  the mouse.) Code lines in agent answers are never rejoined (`CODE` in `extract.ts`).
- Watson hearing itself: the voice plays on `outEngine`, which voice processing may not use as its echo
  reference, so the mic can hear Watson even with echo cancellation on. The helper never stops speech on
  its own: partials heard while speaking carry `speaking`/`voice` (sustained sound above an adaptive
  playback floor)/`echo`, and the app decides with `bargeIn` (`src/shared/echo.ts`: echo cancellation on,
  not in a sentence's first 600 ms, a voice above playback, ≥2 new words in the newest 8 that are ≥half of
  them, or one "stop"/"wait"). Without echo cancellation (`echoCancel`, from `{ev:"mic"}` and listen.start's
  `echo`) there is no talk-over listen at all: only the hotkey or a click interrupts. Words heard while
  Watson's voice could reach the mic (`echoWindow`) are stripped from the final (`stripEcho`, never more
  words than were heard then); nothing left = ignored and the follow-up listen restarts. `spokenLog` keeps
  the last minute of sentences. Voice processing that failed is retried when the mic next starts for a new
  listen (`vpRetryArmed`), backing off 0 → 5 → 30 → 60 min; a working start resets it.
- Interruptions keep the answer: barge-in and the hotkey while speaking leave `reply` on screen
  (`expanded`); turns are aborted with a reason (`stop` / `superseded` / `bargein`) and only `stop` calls
  off the turn's hand-offs still waiting for Send or a chat pick.
- Attention arbiter (`src/main/attention.ts`, `announce(spoken, panel, priority)`): nothing talks over
  Watson. `turn` (a "which chat?" question) and `urgent` (timers) follow the current answer; `answer`
  (hand-off and free answers, agents' questions) waits for the conversation to end + 4 s; `background`
  (scheduled routines, automations that speak, other apps' messages) + 20 s. A quiet follow-up listen is
  part of the conversation. The pill counts what waits (`UIState.queued`; `queuedFrom` = the AI when the one waiting thing is its
  answer, for "Claude answered · tap to hear"); a click says it now. Esc drops
  only `turn` items (all, if one was being read). Update notices and the Brain digest also wait for
  `attention.free('background')`. Automation shut-down cards are buttons-only (`quietCards`): a spoken
  "yes" never answers them.
- Claude Duet (Claude's agent mode; heard as "Claude Do It"/"Claude duet"): Claude 7.37095 has a sidebar
  Mode switch "Claude"/"Code" (Go menu items too); in the Claude view the sidebar has an AXButton "Claude
  Duet, Preview" that opens claude.ai/messages with a box "Message Claude Duet" (the Mode switch and Go →
  Claude disappear there; Go → Back returns). `ASSISTANTS[claude].modes` → `withModes()` adds agent
  `claude-duet` (`mode: {view, place}`, `aliases`, never stored); `matchAgent` resolves aliases. Hand-off:
  helper `openPlace` (view, then the sidebar entry, then `inPlace` = box label or page title) or nothing is
  pasted; a plain Claude hand-off sends `avoidPlaces` and leaves Duet first (Go → Back). Read-only
  diagnostics: `ax.modes`, `ax.place`, `ax.controls`, `ax.top`; `ax.setMode`/`ax.openPlace`/`ax.menu` switch
  views (restore after probing). A full-screen Claude on another Space shows no AX windows.
- Unprompted speech (heard in a `watch` listen: the follow-up seconds or talking over Watson) is sent with
  a note on the user message (not the system prompt, to keep the cache); the model answers `<silent>`
  when it wasn't meant for Watson, and then nothing is spoken, saved or listened for. At most
  `MAX_UNPROMPTED` (2) unprompted turns in a row re-arm follow-up listening. Barge-in and the hotkey never
  drop what waits in the arbiter.
- `configure` sends the enabled agents' names as `vocabulary`; the helper adds them and "ask X"/"and X"
  phrases to the recognizer's `contextualStrings`.
- Talking: `inputMode` (default `review`) is what a click and the main hotkey do; the second hotkey
  (`reviewHotkey`) does the other mode. `liveTalk` in index.ts is true only for live conversations:
  follow-up listening and listening while Watson speaks (barge-in) happen only then. Requests sent from the
  typing box (typed, or dictated and sent there: `submitDraft` → mode 'text') get a written answer, never spoken (owner's
  ask); only live talk talks back. A typed music-only answer that worked folds back into the notch after 2.6 s
  (`foldMusicAnswer`, `brain.lastTurn`), so the song's own note is the answer. `ui:talkLive` sends the draft (if any) and goes live.
- "Hey Watson" (`wakeWord`, off by default): helper `wake.start`/`wake.stop` run an on-device-only
  recognition session that emits `{ev:"wake"}` and nothing else (no partials, no levels), restarted
  every 50 s, ignored while Watson speaks. `syncWake()` starts it whenever Watson is idle; any real
  listen replaces it. If on-device recognition is missing, the setting turns itself off with a notice.
- Right-click on the pill: native menu (`pill:menu`). Dashboard tabs: Conversation, AI agents, Widgets
  (`recentWidgets` in Home.tsx: newest block per place/symbol/type from history turns).
- Questions from an AI: `brain.summarize` has an extra `offer_choices` tool → `choices` block
  (`ChoicesCard`); `runOne` stamps it with the agent, and `agent:reply` sends the pick with
  `newChat: false`. Every finished hand-off calls `deps.answered`: `brain.noteHandoff` (clipped answer in
  the short conversation memory, so "2" makes sense) and a history turn with `you: ''`.
- `tucked`: true while the dashboard window has focus (and on `openWindow`); the overlay stays a pill when
  idle. Opening the dashboard ends live talk. The hotkey clears `tucked`.
- `ax.send` gives an app that wasn't running more time to launch (30 s to come forward, 15 s for its box).
- Voice: `voiceGender` (male/female/any) is sent to the helper; `selectedVoice()` ranks by `naturalness`
  (Siri natural voices > Premium > Enhanced > compact; novelty/eloquence voices last) and always respects a
  chosen gender (its most natural voice, any accent if the region has none). Settings plays a sample on change.
- `muted` (setting, `ui:setMuted`): `say()` sends nothing and expands the panel; `speakText` then calls
  `afterSpeech` itself. Muting mid-speech stops it.
- Dictation UI (`mode: 'dictate'` in Overlay.tsx): while listening only the words (`.dictation`, plus
  `LiveSwitch`); a click calls `takeOver` (mic off, words kept in the draft). After: `.composer` = textarea +
  bar: `.dest-opt.current` (opens the destination row in place, so nothing shows twice), `.round-btn`s (keep
  talking, `.live`, Discard) and `.send-round`. Typing uses the same draft.
- Live vs dictation look: `.island[data-capture]` (`live` = rainbow edge + `live-aura`, `review` = quiet
  white edge). `LiveSwitch` flips capture while listening (`ui:setCapture`). Pill hover (`quick`, after
  220 ms) shows `.pill-quick` dashboard (left) and live (right); the orb stays centred so clicks still talk.
- Automations: `src/main/automations.ts` (automations.json; `nextRun`/`describeSchedule` in
  `src/shared/schedule.ts`), brain tool `automation`, `runAutomation` in index.ts (shut down/restart/sleep
  = confirmed when created (`host.confirm`), then a one-minute `confirm` that auto-proceeds, skipped if
  another confirmation is showing). Missed runs (Watson closed, Mac asleep: `powerMonitor` resume, >2 min
  late) never run late; one-offs store their date. Delete needs an id or 3+ letters; several or "all" ask
  first. Dashboard: Automations.
- Unsent words: the open draft (`draft`, synced as you type via `ui:draftText`, flushed on Esc/close) and
  put-away words (`parked`, its own slot). Esc, clicking away (overlay blur) or going live moves the draft into
  `parked` (joined to what's there); the pill shows it (tone `unsent`) and a click reopens it (`openDraft`).
  New dictation always starts fresh. Both are saved to `draft.json` (`src/main/savedDraft.ts`); under 20
  words expires after 12 h, 20+ never. A `final` from a cancelled listen is ignored (`!listening`). Settings has "Get more voices" (Spoken Content pane).
- Mic watchdog: while listening, no audio buffers for 1.2 s rebuilds the engine (`restartMic`, max 3 per
  10 s). Config-change notifications within 1.5 s of our own start are ignored (echo cancellation causes
  one). After a change, the engine is rebuilt, not reused (reuse once left recognition deaf for a minute).
- Routines (`src/main/routines.ts`, routines.json; Daily brief by default): `matchRoutine` in
  `src/shared/routines.ts` runs a phrase said on its own before any model call (`runRoutineNow` in index.ts);
  `brief.ts` gathers steps (news: `news.ts`, RSS parsed by `src/shared/rss.ts`, BBC/NPR/NYT/Guardian/ESPN;
  AP and Reuters have no public feed) and speaks a local template; only headlines get one Haiku call
  (`brain.summarizeHeadlines`). Editor: `Routines.tsx` in Automations.
- Chores (`src/main/chores.ts`, tools listed in brain via `CHORE_TOOLS`, run through `host.chore`):
  `mac_tuneup` (`tuneup.ts`, parsers in `src/shared/tuneupParse.ts`; caches = ~/Library/Caches folders of
  non-running, non-Apple apps; force quit needs a second confirm), `tidy_desktop` (`desktopTidy.ts`, moves
  only, undo log desktop-undo.json), `plan_week` (`weekPlanner.ts` + `validatePlan`; one Sonnet call; blocks
  go to a "Watson" calendar via helper `calendar.add {calendar}`, removed by `calendar.remove`). Cards never
  pre-select. Tests: `homeDir()` is `<profile>/fake-home` under WATSON_FAKE_OS (or WATSON_HOME_DIR /
  WATSON_DESKTOP_DIR), so e2e never touches the real Desktop, Trash or caches.
- Confirmations queue (`confirmQueue`); Esc declines all. Queued announcements carry their panel and show
  it when read. `ui:cancel`, helper exit, and voice-output failure all end in idle (never stuck thinking).
  `syncWake` also runs after dismiss, stopped speech, confirm answers and agent drafts.
- Island motion (`islandTransition` in Overlay.tsx): growing = lively spring, wide first then tall; shrinking =
  soft no-bounce spring, folds up first then narrows. Each view is its own layer (`layer()`), pinned at its final
  width, centred and anchored to the edge the island grows from, so resizing only reveals or clips it (no reflow);
  layers cross-fade via `contentMotion` (exiting layers ignore clicks) and the newest layer is the one measured.
  The pill layer instead stretches with the island (`pillLayer`): orb/text stay centred, the hover shortcuts are
  absolutely placed at the ends, so they fade out without moving anything. e2e waits for the
  circle to settle before aiming at it. The fake helper moves any fixture event happening now/soon an hour out,
  so pill tests don't depend on the time of day.
- Contacts, Mail, Shortcuts: `src/main/tools/contacts.ts`/`mail.ts` (read-only AppleScript via `appScript` in os.ts:
  Notes-style timeout/-1743 errors) and `shortcuts.ts` (`/usr/bin/shortcuts`, execFile). Pure parsing in
  `tools/appleParse.ts` (unit-tested). Mail reads dates of at most 60 messages and text of only the 8 shown.
  Brain tool `shortcuts` run: exact name via `matchShortcut` (ambiguous = ask), then `host.confirm`, never
  without a yes. Widget clicks open only `isAppLink` URLs (bare mailto, tel, message:). `mail` is pinnable.
- Screen (`look` tool, read only): `lookAt` in index.ts → helper `screen.read` (AX text of the user's app, i.e.
  `insertTarget`, or a named app; a website name matches the browser window's title) and, when allowed,
  `screen.capture` (ScreenCaptureKit `SCScreenshotManager`, macOS 14+, Screen Recording; a missing
  permission returns a plain error pointing to Screen & System Audio Recording). Never acts in the app.
- Screenshot hand-offs: `delegate` `attach_screenshot` is honoured only if `asksForScreenshot(user text)`;
  `captureUserWindow` runs before anything comes forward; the JPEG lives in `Delegations.images` (never in
  the store/history) and `ax.send` `image` pastes it before the text (clipboard saved once, restored after).
  `imageAttached: false` (no new picture/attachment near the box) → text only, and Watson says so.
- Which chat: `delegate` `chat` = new | current | ask (old `new_chat` still parsed); the dictation box uses
  `auto` (`decideAuto`). Pure rules in `src/main/chats.ts` (`sameChatTitle`, `chatOptions`, `pickFromAnswer`).
  Helper `ax.chats` (read-only) = sidebar AXLinks inside a sidebar/navigation landmark, the open one by
  `AXARIACurrent`, the Claude app's "Mode" radio (Code view sessions are not offered). `ax.send` `openChat`
  = `ensureChat`: switch to the chat view via `chatMenu` if needed, press the sidebar entry, check the
  title, re-check right before typing; on failure nothing is pasted. `Delegations.lastChat` (memory only)
  is read after each answer. The card is a `choices` block with `pickChat` (`agent:pickChat`); a spoken
  number picks; Esc/dismiss/"Don't send" sends nothing and parks the request (`keepUnsent`). The model
  sees recent hand-offs on the user message (`recentContext`). Fixture: `tests/fixtures/claude-sidebar-code-view.json`
  (real app, Code view; the chat view's sidebar wasn't probed).
- Desktop widgets: helper `widgets.list` (Notification Center windows at layer -2147483601, named by widget
  kind, e.g. "To-do"; AX can't read them) and `widgets.capture` (one numbered grid JPEG via ScreenCaptureKit,
  `screencapture -l` fallback). Brain tool `desktop_widgets`; `look` falls back to it (`widgetsInstead`) when
  the named app isn't open. Image for that turn only, like `look`. Names: `src/main/desktopWidgets.ts`.
- Desktop widget mirrors: helper `widgets.images` (each widget's own picture; `format` png for the dashboard,
  jpeg for the model; `allowed:false` + list without pictures when Screen Recording is off, and it never
  prompts). Windows have a clear 7.5 pt margin (`INSET` in `widgets/MacMirror.tsx`). Dashboard section:
  `MacWidgets.tsx` (refresh 90 s + on focus while visible, memory only). A tile click → `macWidgets:ask` sets
  `widgetFocus`; that turn's `desktop_widgets` reads only that id (`readOneWidget`). Pinned mirrors are
  `WidgetKind` `macWidget` (params id/name/w/h; a missing id is re-found by name + size). `pin_widget`
  `desktop_widget` → `pinMacWidget` (`findMacWidget`; screen `dashboard` adds Today's Desktop widgets card and shows it via `homeFocus`).
  No public way to open the widget gallery, so the + tile shows the three steps.
- First-run setup: `src/main/onboarding.ts` (`Setup`), scripted cards (`setup` block, `widgets/Setup.tsx`),
  `onboarded` flag; closing the panel (dismiss) ends it, another turn only pauses it. Asks only what can't be a
  default (address/name, API key if missing, mic+speech (Allow only), talk mode, wake word, AI apps, then
  Accessibility if apps were chosen, calendar); voice (male), personality (butler) and widgets are defaults.
  Owner rule: nothing pre-selected, no Skip, a step moves on only with a real answer (checked in `answer`). Permissions one at a
  time via helper `permissions.ask`. e2e runs it first on the fresh profile (or sets the flag under ONLY).
- Personality: `personalityLine` in `src/main/personality.ts` (built only from settings, so the prompt cache
  holds) in the system prompt and hand-off summaries; tool `set_personality`. Never applies to delegate text.
- Global Esc (`syncEscape` in index.ts) is registered only while phase ≠ idle and sends `ui:escape` to the
  overlay (same path as its Esc), except while a card waits (`cardsWaiting`: confirm, `confirmQueue`, chat pick):
  then it only stops voice and mic, so an Esc meant for another app never declines a send. e2e calls `globalThis.__watsonEscape` (set when `WATSON_INVISIBLE`).
  Esc during a listen: mic off, island back to its resting size. Dictated (review) words so far become
  `parked` with `quiet: true` (a small dot on the circle, no wide unsent pill); live words are dropped.
- Menu bar icon: template PNGs in `resources/tray` (drawn by `scripts/make-tray-icons.mjs`, `npm run tray-icons`;
  packaged via `extraResources` → `Resources/tray`). `syncTrayIcon` picks idle/listening/muted/hidden
  (`trayIconState` in `src/shared/tray.ts`). Left click → `TrayPopover` (`src/main/trayPopover.ts`): a
  non-activating `panel` window with `vibrancy: 'popover'` loading `#tray` (`Tray.tsx` + `tray.css`), sized by the
  page (`tray:size`), closed on blur/Esc. Buttons go through `tray:action` → `trayAction` (same functions as
  the menu); the box sends `tray:ask` → `askTyped` (same path as `ui:ask`). Right/Control-click pops the
  native `watsonMenu('tray')`. Tests (`WATSON_INVISIBLE`) have no icon: `window.watson.openTray()` opens the
  popover with a drawn background (`#tray=solid`). e2e ports can be moved with `E2E_API_PORT`/`E2E_HELPER_PORT`.
- Menus: `watsonMenu('tray' | 'pill')` is the one short menu. Settings: a few plain groups; everything
  technical in the collapsed Advanced `<details>`. Row hints are tooltips, not text.
- Hide Watson: setting `hidden`; `syncVeil` (index.ts, run after each store change via setImmediate so a
  stale state can't win) sets `UIState.veiled` when hidden and `atRest` (src/main/veil.ts), and glides the
  overlay window (`glideOverlay`, 16 ms steps, instant with Reduce Motion) to `veilBounds` (island top
  centre at the display's top edge; the overlay has `enableLargerThanScreen` so it can go over the menu
  bar). The renderer shrinks the island to a faded sliver with pointer-events off. Menu item in `watsonMenu`.
- Natural voice (Kokoro-82M q8 ONNX, `src/main/tts/`): `onnxruntime-node` + `phonemizer` in a utility
  process (`out/main/ttsWorker.js`, entry `src/main/tts/worker.ts`); text rules in `kokoroText.ts` (ported
  from kokoro-js, which isn't used: it pulls transformers.js + sharp). Model downloaded once at first launch
  from a pinned Hugging Face revision into `userData/models/kokoro` (size + SHA-256 checked; voices fetched
  when chosen); never bundled or committed. `NeuralSpeech` sends `speak.audio` (holds the sentence's place)
  then `speak.audio.data` (16-bit PCM base64, or `fallback`) to the helper, which plays it on `outEngine`
  with the same events as `speak`. Every stop goes through `stopSpeech()` (drops sentences still being
  made). Apple voice until ready, for non-English, and after 3 failures in a row. `ensureNeuralVoice()`
  starts/retries the download; `UIState.naturalVoice` has its state. Male by default (`am_puck`, the owner's pick; "any" =
  male too). `WATSON_TTS=apple|fake|kokoro` (e2e uses `fake`; `WATSON_FAKE_OS` alone means off). Check a
  build with `scripts/tts-smoke.mjs`. electron-builder unpacks `onnxruntime-node/bin` and drops its
  Windows/Linux binaries.
- First-run setup: `planSetup` (`src/main/setupPlan.ts`, pure, unit-tested) decides the steps, re-planned
  after every answer: intro (four `features` tiles) → address → name → voice → look → purpose → key → talk → wake → apps →
  `music` (only with a choice: Spotify installed + Apple Music; Spotify then offers `SpotifyConnect` on the same card when
  `spotifyReady`) → `permissions`: one screen, a row per `wantedRows` permission still off when it opened (`rowsToAsk`:
  voice always, Accessibility for AIs/apps, calendar, location, screen by purpose; granted ones are never asked). A row:
  Allow (macOS prompts) → ✓, or if macOS didn't keep it (seen: location Allow stayed undetermined) Open Settings (exact pane
  via `openPrivacy`) and for Screen Restart (`relaunchWatson`). Checks every 1.5 s for 2 min only while a row waits and
  Watson is in front (`setFocused`: did-resign-active stops, focus re-checks at once). Continue is off until every row is
  on; no Not now/Skip. `setupAt` (with `onboarded: false`) is saved per step so a restart resumes there.
  The last card (`id: 'done'`, `SetupDone`) shows the natural voice download / Try again. On helper ready,
  mic/speech are asked only once onboarded (setup asks otherwise).
- Installer: `npm run dist` = helper + build + `--dir` + `sign-adhoc.sh` + `scripts/make-dmg.sh` →
  `release/Watson-<version>-arm64.dmg` (electron-builder `--prepackaged`, so the DMG holds the signed app;
  the script mounts it and checks signature, helper, no Kokoro model). `npm run dmg` repacks only. Not
  notarized (free cert): README says right-click → Open.
- e2e isolation: `reset()` calls the main-process seam `globalThis.__watsonTestReset(keep)` (WATSON_FAKE_OS
  only): `delegations.cancelAll` (bumps a generation: queued hand-offs are never typed, waiting ones stop,
  nothing late is announced or noted), clears the arbiter queue (shorter quiet spells in tests)/draft/parked, capture = setting, and unless
  `keep` forgets remembered chats + brain conversation. Chained scenarios pass `{ keep: true }`. Fake
  helper: `privacy.open` and `fake.relaunch` are recorded (tests never open System Settings or relaunch).
- Esc/dismiss sets `liveTalk = false`: a speech end (`speak.idle`, not stopped) arriving just after Esc used
  to start a follow-up listen; in e2e that listen opened under the next scenario's pill click, which hit the
  "click your words to type" area (`takeOver('')` → empty draft, ui `dictate/idle`) and the hand-off never went.
- Free answers: `src/main/freeAnswers.ts` (rotation, cooldowns in `free-cooldowns.json`, Copy-button read
  via helper `ax.copyLast` with `dryRun` for read-only checks, clipboard restored), pure rules in
  `src/shared/freeAnswer.ts` (`freeRoute` = no-model pre-routing in `handleUtterance`, `sheetRoute`,
  `parseChartBlock`, `spokenLead`, `privateScreen`) and `src/main/freeLimits.ts` (`detectLimit`,
  `copiedMatches`). Providers = enabled agents among `FREE_PROVIDERS`, ordered by `freeProviders`.
  Brain tool `ask_free`; a fallback turn passes `noFree`. Never send a private screen or a screenshot.
- Side sheet: `src/main/sheet.ts` (window `#sheet`, `Sheet.tsx`; `showInactive`, click-through outside the
  card), placement in `src/shared/sheetPlace.ts`, saved in `sheet.json`. Header drag = `sheet:drag`
  start/end (main follows the cursor, 30 s cap); drop within 40 px of the right edge or double-click
  docks. The edge peek polls the cursor only while a docked sheet is closed; e2e stubs
  `screen.getCursorScreenPoint` via `app.evaluate`. Math: KaTeX in `Markdown.tsx` (`splitMath` in
  `src/shared/mathText.ts`).
- Today (first dashboard tab, `src/renderer/src/Today.tsx`): greeting by time of day and address, live hand-offs / open asks /
  timers as `.now-card`s, today's events on `TimeStrip` (lanes so titles fit; `dash:preview` calendar range today), "Done for
  you" (today's turns + finished hand-offs from history), the first 4 dashboard tiles (`TileBody`), one Brain suggestion
  (a click asks it). Empty parts don't render; no hint text. e2e "Today: …" (93-today.png).
  Insights band (`Insights` in Today.tsx): requests (7 day bars), hand-offs by AI, days in a row, API spend or plan runs this
  week (`usageDays` in usage.ts: usage.json keeps today plus `past`, 90 days; `recordPlanRun` counts Claude-plan runs).
- Look: Settings is always the dark material (`--s-*` in styles.css), section icons are quiet glass; the dashboard sidebar
  icons are glass with a tinted glyph until hovered or open. The pill's AI logos stack as round discs ringed in the pill's
  black (`.pill-agents`, "+N" past 3). The notch's shoulders grow from 7 to 13 px as it opens (`--notch-sh`).
- Dashboard Watson widgets: a user layout in settings `dashboardWidgets` ({id, kind, params, size}); pure
  reducers, `seedLayout` (first read: old auto tiles minus `hiddenTiles`, minus the time-zone-guess city when a
  "here" weather exists; else `defaultLayout`) and `DASH_KINDS` in `src/shared/tiles.ts`. Main: `Dashboard`
  (`src/main/dashboard.ts`, live data cached per kind at `REFRESH`). Now only the store behind web clips (a Today web
  card's `params.clip` = its id) and the Widget grid card; the old Widgets page (`WatsonTiles.tsx`) is gone. Size variants
  in `widgets/DashTile.tsx`. Brain: `pin_widget` with screen "dashboard" adds/removes on Today (no extra tool); unpin
  with nothing floating falls back to Today.
- Today is where widgets live (the Widgets page became Automations): any `DASH_KINDS` widget is a `widget` card with a
  look (`WIDGET_LOOKS` in shared/today.ts: Small = quarter width + small tile, Medium = half + medium, Large = half +
  large (2 rows), Wide = full + medium; `looksFor(kind)` = the sizes that kind draws, `fitTile`) on a 4-column grid
  (2 under 760 px; `shownSizes` packs rows of 4 units, a lone half fills its row). `section` cards are your own titles:
  the cards after one belong to it (`groupsOf`/`unfolded`/`sectionEnd`, `addSection`/`renameSection`/`toggleSection`
  (fold, count shown)/`moveSection` (with its cards)/`moveToSection`/`removeSection` (title only, or with cards));
  `SectionRow` in Today.tsx (+ adds into that section, double-click renames). One gallery for everything
  (`WidgetGallery` with `looks`, `extras` = Today's addable cards (`CardPane`) and Section (`SectionPane`) in
  TodaySheets.tsx; previews drag onto the page or a section title; a pick goes after the last one). Widget cards
  (`WidgetCard` in TodayCards.tsx: a div with role=button, since a note's tile holds its own box) open their app; menu =
  Refresh, looks, Edit widget…, Change area… (web). Watson's adds (`src/main/todayWidgets.ts`: `addTodayWidget`,
  `removeTodayWidgets`, `addTodayClip` (voice web clips via `onClip`), `ensureMacCard`) go to the active view and bump
  `settings.todayRev`, which makes an open Today reload. The `widgets` tab key still works: Today + the gallery.
- Widget icons: presets draw real logos (`BRAND` in `widgets/DashTile.tsx`, simple-icons CC0, only the imported
  ones are bundled); other sites show their own icon (`siteIcon` in `src/main/siteIcon.ts`: apple-touch-icon / largest
  `<link rel=icon>` / favicon.ico via `iconCandidates`, cached in userData/site-icons; off under WATSON_FAKE_OS).
  Don't name a page container after a section (`.modes` once restyled `.nav-icon.modes`). A click on a Watson tile
  opens its app (`dash:openKind`, recorded in `__watsonOpened` in tests). Gallery previews: a drag that ends where it
  began counts as a click (Chromium eats wobbly clicks on draggable buttons).
- Spotify without a connection needs no keys and never comes forward: helper `spotify.searchPlay {query}` opens `spotify:search:` with
  `open -g`, re-activates the app you were in if Spotify took the front, and presses the first "Play …" button that
  wasn't there before the search (never the sidebar's/old page's); Watson says "Playing" only once now-playing
  changed, else "couldn't start". "Play music" with nothing named = resume (no query).
- Website widgets (`kind: 'web'`, params url/preset/name/rect): `src/main/webclips.ts`. Partition
  `persist:webclips` (no downloads, permissions or popups). Sign-in window = `#webclip` bar (`WebClipBar.tsx`)
  + a `WebContentsView`, fixed 1100×700 viewport (areas are page pixels; `rect` "x,y,w,h" or "page"; unset =
  not set up). Pictures: hidden offscreen window per capture, only when the dashboard asks (10 min cache).
  Text of the area (`textInRect`, presets, `pageState` in `src/shared/webclips.ts`) is what `desktop_widgets`
  returns for a matching name; never an image. Never fill or submit forms there; Google's "browser may not be
  secure" page shows as `blocked` (no UA tricks).
- Conversation tab: one long chat (owner's choice, like Grok Bot): every turn, grouped by day, newest at the
  bottom; no "new conversation" and no list of past ones. Search narrows it; Clear history is the only reset.
  One `--col` for every dashboard tab (no per-tab widths).
- Watson's Brain: `src/shared/profile.ts` (pure: caps, `keepable` credential/health filter, `applyPatch`,
  `promptLines`, `contextFor`/`matchArea`) and `src/main/profile.ts` (brain.json, `startBrain` IPC + the
  digest timer, `handoffContext`). memory.json is folded in once (renamed memory.migrated.json); the
  `brain` tool replaced `memory`. The digest is one `brain.oneShot` Haiku call, at most once a day after
  `DIGEST_MIN_TURNS`; `promptLines` must stay byte-stable (no times/counters) for the prompt cache. Context
  is added in index.ts host.delegate/askSeveral only (never free sites, never `chat: 'current'`).
  `profile.nextSuggestion()` gives a daily brief one suggestion, once. e2e seams (fake OS only):
  `globalThis.__watsonBrain.tick/clock/addTurns`.
- Website widgets by voice: `pin_widget` widget `website` → `src/main/webWidgetVoice.ts` (`resolveSite` in
  shared/webclips.ts) → `webclips.open(id, false, { auto: true })`: waits for a signed-in page
  (`pageState`, `looksSignedOut` for presets with `signin`), picks the area (`areaScript`: preset
  `selectors`, then a heading named like `area`), shows Added, closes; `onAutoAdded` announces it.
- Orb: `components/Orb.tsx` is a canvas particle cloud (props phase, size, area, hold); shapes from
  `src/shared/orbShapes.ts` (pure, tested). `UIState.turnArea` = the matched Brain area for the turn
  (cleared in goIdle). It draws only while visible (`window:visible` from makeWindow, document.hidden,
  IntersectionObserver), 30 fps at rest; `window.__watsonOrbFrames` counts frames for the e2e.
- Approvals: `confirm()`/`approve()` in index.ts bind each card to `payloadHash` (src/main/approval.ts);
  `ui:confirm` carries the hash on screen (and the edited text); a stale hash is refused (`changed`).
  Run the frozen payload `approve()` returns. Delegations use `deps.approve` (editable hand-off text).
- Outcomes (shared/outcomes.ts): acting tools in brain.ts push done/unverified/failed (`outcome()`),
  read back where cheap (`eventSaved` by id via `calendar.get`, reminders list, notes search); after a
  non-done outcome the rest of the reply is held and `gateReply`'d. Spoken replies pass `QuestionLimiter`.
  Tools run under `abortable(signal)`; a stopped turn calls `delegations.cancelJob` on jobs not yet typed.
- Modes: shared/modes.ts (starters, `modePromptLine` last in the system prompt, `matchModeCommand`,
  import/export), main/modes.ts (modes.json). `UIState.mode`; live modes treat follow-up speech as prompted.
- No text box: helper `ax.edit` checks `focusTakesText` (from Coucou; browsers' page accessibility woken by `ax.wake`
  at dictation start) and returns `field: false` without typing; `typeIntoApp` then parks the words. ⌃⌘V
  (`pasteLastDictation`, registered only after a first dictation, never under WATSON_INVISIBLE: `__watsonRepaste`)
  pastes `lastDictation` (memory only) into the front app. Fake helper POST `/noField`.
- Quiet Mac while dictating (`muteWhileDictating`, on): `syncMacMute` (index.ts) sends helper `audio.mute` (after
  0.15 s) / `audio.unmute` (after 0.25 s) while phase is listening for a dictation (app dictation, or a fresh review
  listen), never live talk or a call recording. Helper `SystemMute` (from Coucou) now dips each output in use to 35 % with a 0.35 s eased fade (never a mute:
  owner, Dec 12) and fades back over 0.6 s (instant on quit), puts back only what it changed, saves the change so a crash is undone at the next start, and
  restores before exiting.
- Helper rest (`Rest` in the helper): screen locked/asleep or Low Power Mode → `PointerWatch` stops and the wake word lets go
  of the mic; both come back after. Timer tolerance 30 %.
- "Hey Watson" runs behind a voice gate (`Gate`, `gateInput`/`openFromGate`): the mic stays on, recognition opens only when
  a voice rises ~5× above the room's floor (after ~0.5 s of calibration), with ~0.6 s of pre-roll fed in; 2 s quiet without
  the phrase ends it. A partial with the phrase carries on as the request in the same session (`{ev:"wake", continued,
  session}`, `wakePrefix`/`afterWake` strip it; the app adopts it: `startListening(..., { adopt })`, no `listen.start`).
  Fake helper POST `/wake {continued, text}`. Not yet tried on a real mic.
- Live talk turns music down (`syncMusicDuck` → `duckMusic`/`unduckMusic` in tools/music.ts: a quarter, restored 1.5 s after
  unless changed; never launches an app). Same setting as `muteWhileDictating`.
- Log (`src/main/log.ts`): a background write stream, folder 0700 / file 0600, rotated at 1 MB while running, control
  characters escaped, `withoutSecrets` on every line.
- `pillPlace.label` (the display's name) finds a monitor again after macOS gives it a new id; a missing one falls back to the
  built-in screen (`savedDisplay`).
- Mail triage: `triageLocally` (shared/connect.ts: bulk senders/unsubscribe → newsletter, no-reply/receipts/codes → FYI) and
  `sorted` (by message id, memory only) skip the model; only the rest is sent, and nothing at all when all are known.
- Repeated requests (`src/shared/repeats.ts`: same words 5+ times on 3+ days in 30 days) give the daily brief a local
  suggestion when the digest has none (`profile.nextSuggestion(turns)`, `offeredRepeats`, each once).
- Call recordings drop the mic's echo of the other side (`withoutEcho` in shared/recording.ts, from Coucou's
  removingEchoWords, per sentence) before the transcript is written.
- Hold to talk: helper `keys.watch {key}` (listen-only CGEventTap, Input Monitoring) → `{ev:"ptt"}`;
  `pttStep` (shared/holdToTalk.ts) decides start/send/cancel/handsFree. `holdTarget: 'app'` types via
  helper `ax.edit {deleteCount,text}` from `applyDictation` (shared/dictation.ts); listen with
  `punctuation:false`.
- Durable hand-offs: durableHandoffs.ts (`handoffs.json`, `AwakeClock`); powerMonitor suspend/resume;
  `Delegations.resume` only reads (requireFound). Test seams: `__watsonPower`, `__watsonRestartHandoffs`.
- Connections (`src/main/connect.ts`, pure parts in `src/shared/connect.ts`): MCP server = `mcp.ts`
  (stdio entry, plain Node, no Electron imports) → owner-only socket + per-launch token
  (`mcpBridge.ts`, `mcpSocket.ts`) → `mcpCall`; off by default (`connect.json`); writes use
  `confirmWithin` (auto-declines after 55 s). "Add to Claude" merges `claude_desktop_config.json`
  (`mergeClaudeConfig`, confirm + timestamped backup). MCP client = `toolServers.ts` (SDK stdio, env from
  Keychain via `connectStore`, in memory under `WATSON_FAKE_OS`), one brain tool `use_tool_server`;
  `needsConfirm` decides the confirm card. `mail_triage` (one Haiku call) and `mail_draft` (`draftScript`:
  visible draft, never `send`). Updates: `updates.ts`, daily, quiet `update` block; seams
  `WATSON_UPDATES_URL`, `WATSON_CLAUDE_CONFIG`, `globalThis.__watsonConnect`. Release: `npm run release`.
- Motion: `glideOverlay` moves the window on a 4 ms tick from `performance.now()` and only when its point
  position changes (a 16 ms interval stuttered). The orb keeps its dots across a size change (`carry`),
  draws at 60 fps while anything travels, follows devicePixelRatio; test seam `__watsonOrbTrace`. View
  layers' enter animation restores `pointerEvents` at once (an exit's `none` once stuck on a returning
  pill). Reduce Motion: a global CSS rule at the end of styles.css plus `<MotionConfig reducedMotion="user">`.
  e2e "Motion: …" samples island close, Hide glide, sheet slide and orb morph per frame.
- Spoken OK for a card is a whole plain yes (`isYes`), and No is checked first. `abortTurn()` clears
  `responding` at once; a cancelled listen ends typing into an app (`endAppDictation`).
- Widget dates (src/shared/widgetDates.ts): every widget read (desktop_widgets, a website widget, look) carries
  `nowLine` + `DATE_RULES`; widget window names are kinds ("To-do"), never app names. After a widget read the
  reply is held and `holdWidgetDates` replaces "tonight/tomorrow" when the panel's dates aren't today or
  tomorrow. `withWebOffer` (index.ts) adds a choices card (options with `say`, rendered by `OfferCard`)
  offering an app's live website widget when there is none (once a day per app).
- Ask cards (`ask` block, widgets/Ask.tsx; `openAsk`/`answerAsk` in index.ts, IPC `ask:answer`): one labelled box
  for a value a setup needs (Enter sends, Esc cancels only the box, addresses checked, secrets masked → setSecret).
  Canvas without a school shows one (`canvasAsk`, continues to the sign-in window with no model call); a missing or
  rejected API key shows `keyAsk`; the model's `ask_input` tool shows one whose answer runs `then` as the next request.
- Files to AIs: `attach_files` on `delegate`/`ask_several` → `resolveAttachments` (`src/main/attachFiles.ts`:
  Files library, then Spotlight; `resolveFile` in `src/shared/files.ts`; ambiguous/none = `pickFiles`, never a
  guess) → always a confirm with file chips (paths in the approved payload) → helper `ax.send` `files`
  (file URLs pasted first; chips not seen = nothing sent). Library: `src/main/library.ts` (files.json,
  references only, missing → Spotlight `movedTo`). Picker/notification/open seams: `__watsonPickQueue`,
  `__watsonPicks`, `__watsonNotes`, `__watsonFileActions` (WATSON_FAKE_OS).
- What an AI waits on: `classifyAsk` (`src/shared/agentAsk.ts`, local) → `AgentAsks` (`src/main/agentAsks.ts`,
  `UIState.asks`, `agentAsk` block). `observe` runs on every window read (approvals/file dialogs while it
  works; `hasOpen` holds `waitForReply`); `watch()` in delegate.ts keeps reading a chat 2 h after its answer.
  Answers are hash-bound; `ax.press` presses only a label from the card; voice via `parseAskAnswer` in
  `handleUtterance` (on-screen or <15 min old). Alerts: notification unless Watson is focused, one spoken
  line unless busy/Focus, one notification-only reminder after 10 min.
- Ending a listen: `listen.stop` = `stopGracefully` (mic runs `stopTail` 0.35 s, then `endAudio` and the recognizer's
  final result, capped by `finalWait` 1.2 s; nothing heard = ends quietly). `checkEndpoint` also waits while the mic
  still hears sound above the room's `noiseFloor` (`voicedAt`, ≤2 s extra). After a reply ending in "?", the
  follow-up listen uses `ANSWER_SILENCE` (2.5 s; `listen.silence` changes a running listen). Both ideas from Coucou.
- Listening sessions: `listen.start` answers with the helper's `session`, and a `listening` event carries it too;
  `partial`/`final`/`nospeech` from any other session are dropped (`fromThisListen` in index.ts).
- Hand-offs: a turn that's stopped while its Send card or chat picker is up withdraws that card (an
  `AbortSignal` from `Delegations.cards` into `approve`/`chooseChat`). Pending hand-offs resume on the
  helper's first `ready`, however late. `ax.send` carries `deadlineMs`: past it the helper types nothing,
  and Watson waits 25 s longer than that. The `delegate`/`ask_several` outcome is `pending` while a card
  waits (a "Sent"/"handed" in the reply is replaced by `PENDING`).
- Approval buttons: right before `ax.press`, a fresh `ax.snapshot` must still show the same question and
  buttons (`approvalStillShown`); renderer answers go through `cleanAnswer`.
- Short conversation memory (`Brain.history`, last 12 messages, via `remember`) is forgotten after 10 quiet
  minutes (`freshHistory` in src/shared/conversation.ts): stale turns aren't resent once the cache has expired.
- API cost: rarely used tools carry `defer_loading` and load through the tool search tool
  (`DEFERRED_TOOLS`, `TOOL_SEARCH` in brain.ts; refused by the API → everything loaded, as before). e2e
  prints the in-context tokens per conversation call, startup time and idle CPU / pill fps.
- Idle work: the pill orb draws ~8 fps at rest (60 while it changes), `useLive` ticks only when something
  counts down, each window loads only its own page's code, and the MCP client library loads on first use.
- Watson controls itself through brain tool `watson` (`host.self` in index.ts): dashboard on a tab, widget_gallery
  (`HomeFocus.gallery`), settings, hide, mute/unmute; windows open 600 ms after the answer. The
  `capabilities` card is only for "what can you do"/missing permissions, never for "can you <do X>".
- Reminders: `add_reminder` takes `titles` (a whole shopping list in one call → one widget) and `list`;
  helper `reminderList` picks the named list (exact, then contains), else makes it, and with no default
  list set falls back to the first writable list or makes "Reminders" (macOS once refused every save with
  "No calendar has been set"). Later items of one request go by the first one's `listId` (two accounts can
  both have "Reminders"); one failing item doesn't stop the rest (`added`/`failed`, outcome `unverified`,
  never re-add). A view-only list with the asked name is an error, not a second list. `calendar.add` falls back the same way. Notes reads guard `name of
  container` (some notes' container has no name: -1700); errors are cleaned by `notesError`; a one-word
  search retries its stem (`noteStem`, "grocery" → "grocer"). A failed Notes *read* is not a failed action
  (no "That didn't go through").
- Light (`src/renderer/src/light/`): `<Light mode level levelSource dir capture radius intensity>` inside
  the island (the island is `overflow: visible`; `.island-content` clips). Mode from `lightMode`
  (`src/shared/light.ts`, pure): error > approve (with `hearing` = the bleed too while the mic is on) >
  listening > done (an AI answered, 2 s) > thinking/speaking > notice > working > idle; the island carries `data-light`. Tokens (colours, durations, easings)
  only in `light/tokens.ts` → CSS variables (`lightVars`). CSS/SVG only: at rest nothing animates (e2e
  checks `document.getAnimations()`); Reduce Motion = steady light. Mic level goes straight into `--lvl`
  (no re-render). `#lights` / `#lights=<mode>` shows sample islands (`LightPreview`, also for Settings);
  `node scripts/record-lights.mjs` films each mode to screenshots/lights/ (hidden windows, nothing shown).
- Motion: new words fade in from a blur (`components/Words.tsx`, keyed by absolute position); titles use
  `.blur-in`; the island's grow bounce fades out for big shapes (`growFor`); `useApproach` (pointer within
  120 px and closing in) cuts the hover delay to 60 ms; dashboard tabs slide by direction (`data-dir`)
  (no sweep of light: mid-motion it read as a flicker); the music widget's prev/next unfold on hover and a skip slides the new track in.
- Idle cost on the real Mac (M1, measured with `top`): an endless CSS animation anywhere on the visible
  overlay keeps the GPU process drawing 60 fps (`pill-breathe` cost ~16%); the orb's rest frames wait on a
  `setTimeout`, not a skipping 60 Hz requestAnimationFrame. e2e can't see this (invisible test windows don't
  paint), so the light scenario asserts no running animation on the resting island. "Hey Watson" (on-device
  recognition) is the helper's main idle cost. To inspect the installed app: `open -a /Applications/Watson.app
  --args --remote-debugging-port=9334` and connect Playwright over CDP.
- Recording (`src/main/recorder.ts`, pure rules in `src/shared/recording.ts`): helper `record.start {mic, system}` /
  `record.stop`; mic via AVCaptureSession forced to mono float (the M1 mic's 3-channel buffers crashed
  `AVAudioPCMBuffer`), call sound via SCStream audio (`excludesCurrentProcessAudio`), each through its own
  SpeechTranscriber (macOS 26+, on device) → `{ev:"record.text", src, text, at}`. No audio kept; segments go to
  userData/recordings/<id>.jsonl as they come, the transcript .txt at stop. Start/stop by voice is local
  (`matchRecordCommand`, no API call, nothing spoken); tray Record picks call vs lecture by running call apps
  (`callOrLecture`). `recording` block → `summarizeRecording` runs in the background (`src/main/backgroundAi.ts`
  `answerInBackground`: the picked AI's own CLI when installed, `claude -p` / `codex exec` / `gemini -p` in an empty temp
  folder with no tools, else Watson's `brain.oneShot`); nothing opens, no app or browser is typed into (a GUI hand-off
  once failed on a signed-out Gemini page and took over the user's browser). `saveRecordingNotes` → `notesHtml` →
  `createNoteHtml` (or a .md in Documents/Watson Notes). A failure sets the card's Try again and `lastFailed`; a plain
  "try again" (`isRetry` in shared/quick.ts) re-runs exactly that with no model call. Fake helper: record.*,
  `notesMade`, `notesShown`, `recordings`.
- Notch style (`pillShape: 'notch'`): `overlayPlacement` puts the window's top on the display's top edge
  (top centre, never dragged); `layout.notch`/`cap` (cap = the real camera housing from helper
  `screen.notch` = NSScreen.safeAreaInsets.top, read on ready; a tall macOS 26+ menu bar alone is not a
  notch). Island: flat top, rounded bottom (`corners`), concave shoulders (`.island.notch::before/after`),
  content below `cap`. Picker: right-click → Move or reshape.
- AI logos: `components/AgentMark.tsx` (simple-icons for Claude, Gemini, Perplexity, DeepSeek, Meta,
  Mistral; ChatGPT, Grok, Copilot use their site's icon via `siteIcon`), used everywhere `AgentMark` is.
- Recording questions are one at a time (`widgets/Recording.tsx`): `recordAsk` block (meeting on this Mac or
  the room; `openCallApp` marks a running call app), then style → place → AI; the last answer submits.
- Headphones moment: helper `AccessoryWatch` (CoreAudio device list listener; a new Bluetooth output or any "AirPods"
  device → `{ev:"accessory", name, kind}`, names only) → `UIState.accessory` for 4.2 s, only when idle. Quiet on purpose
  (macOS shows its own): a pill note (`flash` tone, `icon: 'headphones'`, "Connected · 74%") and in a notch a `quiet` peek
  (icon + battery) at the notch's resting size; nothing grows. Battery: `system_profiler SPBluetoothDataType -json` →
  `batteryOf` (src/shared/accessory.ts: the lower bud, else the device's level). Fake helper POST `/accessory {battery}`.
- Recording safety: `<id>.jsonl` starts with a `{meta}` line and gets each sentence as it comes; `close()`
  writes the .txt and `<id>.json` (the Library's record) and removes the .jsonl. `recover()` on start (a
  crash, a quit, a power cut) rebuilds any .jsonl left. `before-quit` → `saveNow()`; `powerMonitor`
  suspend → `pause()` (helper record.stop; the pill shows Paused with resume ▶ and stop ■), `resume()` starts
  a new part (`<id>-2.m4a`, times offset). Sound: helper `AudioOut` writes AAC .m4a (one source as is; a
  call's two sides mixed) and emits `record.level` (dB-scaled) → `record:level` → `RecWaves` (the orb
  becomes five bars while recording).
- Dashboard joined to the pill: transparent home window with a 30 px band (`HOME_TOP`). Pill/circle: the
  window's top = the pill's top and the page draws the pill as `.home-tab` (`pillWidth`, same text via
  `useLive`, colour `--tab-bg` = the main area's); `UIState.homeAttached` makes the overlay island step aside
  (`handedOver`). Notch: the window's top is the screen's top (`enableLargerThanScreen`) and the page draws the notch as its black tab with `.home-notch-flare` shoulders and a dark glow (`data-attached='notch'`). Opening: the page is drawn as the pill first (`homeEmerging` ack, then `emergeHome` shows the
  window; the overlay pill hands over on that same frame via `homeEmergingUntil`, its opacity change is instant); the tab
  (sibling of `.home` in `.home-frame`) morphs pill → tab (`--tr`, `--sh`, `--tab-bg`) while `.home` grows wide then tall
  (registered `--hw`/`--hh` in its clip-path, rounded corners throughout). Closing (`home:fold`) runs it backwards; at
  420 ms `homeFolded` hands back to the overlay pill, then the window is destroyed. `reshadow` calls `invalidateShadow`
  every 16 ms meanwhile. e2e "Motion: the dashboard grows…" steps the animations 20 ms at a time (92-home-emerge-*.png).  `sendAttached` on load,
  move, resize, show/hide.
- Pill width is measured (`pillWidth` uses canvas text metrics of the label font), contents centred.
- Library tab (`Library.tsx`): recordings (`recordings.list()`), `creations.json` (`src/main/creations.ts`:
  notes/files Watson wrote from recordings, links kept with brain tool `save_link` = `host.saveLink`, the
  browser page via `screen.read` when no url). IPC `library:get`, `library:open`, `library:changed`.
- Recording look: the orb's dots form a sound wave (`recording` prop → local 'wave' points; `onRecordLevel`
  drives the amplitude; warm red, grey when paused). The tab pill only takes over while the dashboard is
  focused (`homeAttached` needs `win.isFocused()`; never under WATSON_INVISIBLE).
- Notch polish: never lifts or scales (hold opens the shape picker only; `useHoldToMove(..., movable)`),
  hover grows it a little from the edge (`notchHover`), light clipped at the top, quick buttons 24 px
  centred. Shape changes glide the window (`pill:shape` → `glideOverlay`). Full-screen menu bar: helper
  `MenuBarWatch` (global mouseMoved, only while notch; pointer at the top edge 0.28 s + the front window
  AXFullScreen) → `{ev:"menubar", shown, height}` → `menubarDown` offsets the notch, glided 250/220 ms.
- Monday's first hello also announces "Your week" (`weeklyRecap` in src/shared/recap.ts → a `stats` panel, priority `background`).
- Hello after a while away: powerMonitor lock/unlock → `maybeGreet` (first unlock of the day or after 8 h;
  presence.json) → `UIState.greeting` 3.8 s → pill note tone `greet` (blur-in), nothing spoken.
- Hidden peek: helper `MenuBarWatch.peek` (on while `hidden`; checked by `PointerWatch`, a light timer: the helper
  has no NSApplication event loop, so global NSEvent monitors never fire there) emits `{ev:"topedge"}` when the pointer rests at
  the top edge → `startPeek` (pointer within 170 px of the sleeping island) sets `peekUntil`; `syncVeil` stays
  down until it passes; a 250 ms poll keeps extending it while the pointer is near, the island hovered or
  the menu bar down, then hides 4 s after. A full-screen menu bar offsets pill and notch (`menubarDown`).
  Fake helper POST `/topedge`, `/menubar`.
- Drop files on the pill: the overlay window ignores the mouse, so drags pass through it. Helper `DragWatch`
  (`PointerWatch` timer: button down + a new drag pasteboard changeCount with file URLs) → `{ev:"drag"}` → main polls
  the pointer every 60 ms and, near the pill, stops ignoring the mouse and sets `dropTarget` (island mode
  `drop`). The page's drop gives paths (`files.pathFor`) → `dropFiles` → `draft.files` (chips in the
  composer). Send to an AI: `delegations.start(..., { files })`; to Watson: `droppedNote()` on that turn's
  context with the exact paths for attach_files. Fake helper POST `/drag`.
- Quick messages: brain tool `message_person {to, text, via}` → `host.sendMessage` (index.ts): a number as given,
  else `findContacts` (an exact name wins; several = ask which, nothing sent), `pickPhone` (mobile first),
  `contactPhoto` (Contacts image → sips → small JPEG data URL; off under WATSON_FAKE_OS) → `approve` with
  `contact` (the card shows photo, number, app, the words as a bubble; editable) → `sendIMessage`
  (Messages scripting, iMessage else SMS) or `sendWhatsApp` (whatsapp://send link, then Return in
  WhatsApp). Never sent without the card's Send. `src/main/tools/messaging.ts`.
- Free sites never get screen questions: `ON_SCREEN` (index.ts) keeps `tryFreeAnswer` off them and `askFree`
  refuses with "use look"; the system prompt says the same. A free provider whose Mac app is gone is
  retried as its website. `extract.ts` drops Gemini's account/apps panel lines.
- Settings → Look: shape (pill/circle/notch, glides there) and light strength (`lightIntensity` subtle/normal/vivid
  → `Light intensity`), with `LightPreview` on a dark stage. light.css is scoped to `.light[data-light]` (the
  Settings page's `.segmented.light` controls share the class name).
- AI hand-offs in the pill: `LiveItem` carries `agents` (logos via `AgentMark`, stacked), `sub` (the AI's latest
  line from `job.reply`, `latestLine`) and `ask` (one open approval with a clear allow/deny among its own buttons:
  ✓/✕ in the pill → `answerAgentAsk` button, same checks as the card). Several separate jobs merge into one
  "N AIs working" note. Notch: hides by sliding up into the edge in one piece (`y`, `veiledBounds` = its own spot), closes in one
  smooth spring, rounder (bottom radius half its depth, 14 px shoulders). Full-screen menu bar: the notch goes
  up only after the pointer has been out of the bar 0.3 s with no menu open (`menuOpen`: a window at the
  pop-up menu level whose top is right under the bar) and no button held; never held more than 6 s, and main's
  `watchMenubarStuck` brings it up when the pointer is 120 px+ below the top for 3 s.
- Spaces: `src/main/stationary.ts` sets the overlay NSWindow's collectionBehavior (canJoinAllSpaces + stationary +
  ignoresCycle + fullScreenAuxiliary) through koffi/objc_msgSend, and (`ownSpace`, like NotchDrop's CGSSpace) puts it
  in a Space of its own at a fixed top level (CoreGraphics' private CGSSpaceCreate/SetAbsoluteLevel/AddWindowsToSpaces/
  ShowSpaces; the last two return void), so a desktop swipe never draws the island out and back in. Off under WATSON_FAKE_OS; any failure leaves Electron's defaults. electron-builder unpacks koffi's
  darwin_arm64 binary and drops the other platforms.
- Notch + full-screen menu bar: the notch never moves; `menubarDown` adds to `layout.cap`, so it grows taller from
  the top edge while the bar is down and shrinks after (its views slide via a CSS `top` transition). A late
  shrink still looks joined to the edge. A pill (hidden peek) still glides. The peek is held by the pointer's
  real position only (`pointerNearPill`), never the hover flag.
- Little moments (`UIState.flash`, 2.4 s, only when nothing else shows; toggles `feedbackCopy/Screenshots/Charging`
  in Settings → Look): helper `ClipboardWatch` (on the `PointerWatch` timer; kind + size only, never content;
  ignores 20 s after a clipboard-writing command (`ax.send`/`insert`/`edit`/`copyLast`/`fileDialog`, `form.fill`) and any change
  carrying Watson's own Transient+AutoGenerated markers; a restored clipboard isn't a copy; private copies send no size and
  flash only "Copied") → "Copied · N characters";
  `watchScreenshots` (fs.watch on the screencapture folder) → "Screenshot saved"; `powerMonitor` on-ac →
  "Charging · N%". Fake helper POST `/clipboard`.
- Quick things with no model call (`src/shared/quick.ts`, `quickAction` in index.ts, before routines):
  `calculate` (spoken arithmetic, a small recursive-descent parser, never eval) → a stats card; `matchFocus` →
  a "Focus" timer (a "Break" of 5 min starts when it ends); `matchAwake` → `/usr/bin/caffeinate -di -t` (12 h
  cap, `UIState.awake`, stopped on quit); `matchTimer` (start, or cancel when exactly one runs), `matchMusic`
  (pause/resume/next/previous via `musicNow`, short spoken words), `matchOpen` + `findAppName` (exact name in the app
  folders, `appFolderNames`; recorded in `__watsonOpened` under WATSON_FAKE_OS); slow ones go through `later()`. Any countdown draws `.island-progress` along the pill's lower edge.
  Dashboard Conversation shows `TodayLine` (date, today's next event).
- Look: `appearance` dark | glass (glass = translucent island and panels with a lit top edge; a notch stays black)
  and `accent` (blue/purple/pink/orange/green/graphite → `html[data-accent]` sets `--accent-rgb`; every former
  hard-coded blue in styles.css reads it, `--blue` too). main.tsx applies both on every window from UIState.
- Notch light: the overlay window is as wide as the screen in notch style (clicks still pass through); the rim
  is clipped at the top, and `.light-shoulder` (rings on the shoulder curves) and `.light-edgeline` (1.5 px line +
  soft glow along the whole top edge, fading at the ends) follow every rim mode (approve/working/done/error/notice).
  `#lights=<mode>:notch` films it (record-lights).
- Speaking pulse: helper taps Watson's `player` node (output only) → `{ev:"speak.level"}` (dB-scaled, ~16/s) →
  `speak:level` → `Light speakSource` (the speaking bleed's opacity follows `--lvl`, no fixed beat) and the Orb
  (speaking scale follows it; a steady beat only when no level came for 400 ms).
- Caret glow: app dictation (`startAppDictation`/`endAppDictation`) runs `CaretGlow` (src/main/caretGlow.ts): helper
  `ax.caret` (read only: the focused element's selection bounds via AXBoundsForRange, else the field's lower left)
  every 160 ms → a 84 px see-through, click-through, unfocusable window centred on the cursor (a data: URL page),
  swelling with the mic level. Test seam `__watsonCaret`; fake helper `ax.caret`.
- File shelf (`src/main/shelf.ts`, shelf.json, references only, max 12, thumbnails via `createThumbnailFromPath`/
  `getFileIcon`, off under WATSON_FAKE_OS): the drop zone has two halves (left = `dropFiles`, right = `shelfAdd`);
  `UIState.shelf`/`shelfOpen` → pill note tone `shelf` (not dismissable; hover shows `.pill-shelf`) and island mode
  `shelf` (tiles; a tile's dragstart → `shelf:drag` → `webContents.startDrag`). Ask = shelf → draft files; a
  discarded draft (`ui:cancelDraft`) puts its files back. Esc and click-away close it.
- Word book (`src/shared/wordbook.ts`, ported from Coucou's FlowText, MIT: THIRD_PARTY_NOTICES.md, shipped in the app):
  setting `wordbook` {words, replacements, snippets} (`cleanWordbook` on load/save), edited in Settings → Your words
  (`WordbookEditor`). On each final: spellings + replacements always; snippets only for dictation (review drafts and
  typing into an app, where `prepareText` marks ⟦n⟧ survive `applyDictation` and are filled per phrase). Its words go
  to the recognizer `vocabulary`. Coucou: code only, never its name, Mochi, icons, sounds or media (LICENSE-ASSETS).
- Helper paste (from Coucou's FlowPaste, MIT): ⌘V uses `vKeyCode()` (the key that types "v" in the current layout,
  needs `import Carbon`); Watson's clipboard writes carry the `org.nspasteboard.TransientType`/`AutoGeneratedType`
  markers; `restorePasteboard` puts the user's clipboard back only if nothing was copied since.
- Panel while a card waits: the header says "Needs your OK" (a message card: "Send to <name>?"), steps waiting on it
  show a still amber `.wait-dot` (Delegation `confirming`/`choosing` too), never a spinner. `ConfirmCard` renders in
  `.confirm-dock` below the scroll area (content first, buttons never scroll away; `.panel-scroll.with-confirm`
  is shorter), a hand-off's own `confirming` card is hidden meanwhile, and editable cards show an Edit button.
  Finished steps read in the past tense (`pastTense` in shared/activityText.ts, applied in `store.finishActivity`).
  Hand-off status words: one `STATUS` map in widgets/Delegation.tsx, also used by Agents.tsx.
- Web agents' "same chat" (`sameWebChat` in delegate.ts): typed into the front tab only when `readChats` sees the agent's
  own site there; else the remembered conversation address (`RememberedChat.url`, noted after each answer) is opened;
  else a new chat. Never into whatever tab is in front. Send card: `handoffLooksRisky` (src/shared/handoffRisk.ts) looks
  for an action asked for, not the word (questions/explanations go without a card unless they add "and send it").
- Routing: Apple Calendar/Reminders/Notes/Mail/Messages/Contacts/music always use Watson's own tools; `delegate` is for
  coding, documents and online-only accounts (system prompt + delegate tool description).
- Calendar ranges: `calendarRange` (src/shared/calendarRange.ts, pure, tested): today/tomorrow/week/next week/weekend/a
  weekday/YYYY-MM-DD/YYYY-MM-DD..YYYY-MM-DD (≤92 days); anything else throws (never a silent "today"). `get_calendar`
  `query` = events whose title/place has those words (60 days ahead by default). `add_calendar_event` dedupes
  (`dedupeEvents`), an all-day end date is inclusive, and a failure part-way returns a `failed` outcome naming what was
  already added ("never add these again"). Picking a calendar by name still needs a helper command that lists them.
- Batches of reminders: `add_reminder` `items` (each its own `due`/`notes`; `titles` share one `due`) → `addReminders`
  (`planReminders` in shared/reminderList.ts drops repeats and skips titles already open in that list; one activity
  for the whole batch; `batchLabel` names ≤5, else counts and the date range). Reminder lists read back soonest first.
- Reminders: a list name finds the existing list (`existingList` in shared/reminderList.ts: "grocery" → "Groceries",
  among lists with open reminders) before the helper may make one; a date-only due is 9:00 (`dueTime`), not midnight.
- Notes: `append` action (`appendToNote`: exact title or the only match, `pickNote` in shared/notePick.ts; several or
  none = an error the model asks about, never a new note); read = exact title, else newest match (`readById`);
  create returns its id and is read back with `noteExists`; a timeout after Notes made it counts as made. AppleScript
  bodies are tagged (`-- watson:candidates|readid|append|exists`) for the fake helper.
- Mail drafts: `resolveRecipient` (connect.ts) = an address; else a Contacts card with exactly that name; else senders
  and contacts whose name has those whole words (`nameMatches` in shared/connect.ts: "Sam" is never "Samsung");
  several different people = an error that asks which. It answers their latest mail ("Re:") only with `reply: true`.
- Music: an unnamed app for pause/next/resume/now playing = the one playing, else one with a paused track, else the
  default (`activeMusicApp`, never launches an app); a song to play goes to the default app.
- Panel: a new `.card.choices` / open `.card.agent-ask` is scrolled fully into view in `.panel-scroll` (scrollRef effect
  in Overlay.tsx), so options and Send never sit under the fade. Clear history lives in Settings → Advanced → History
  (`ClearHistoryButton`: a second click within 4 s deletes), not in the dashboard sidebar.
- iPhone app (`ios/`, README there): XcodeGen `ios/project.yml` (generated .xcodeproj and Info.plists are gitignored),
  targets `Watson` (Phone/ + Shared/) and `WatsonWidgets` (Widgets/ + Shared/), iOS 17, Swift 5 mode, free Apple ID
  signing (no App Groups, no push: the Live Activity is started/updated/ended by the app). Brain = raw HTTPS Messages API
  (`Phone/Brain.swift`: `claude-haiku-5-5`, `anthropic-version: 2026-10-21`, effort low, top-level cache_control, fixed
  system prompt, the time on the user message, last 12 text turns; tool-use turns sent back verbatim). Tools in
  `Phone/DeviceTools.swift` mirror the Mac rules (DayRange = calendarRange, ListKey = existingList, 9:00 date-only due,
  read-back by id). Key in Keychain; chat in Documents/chat.json. Live Activity layout adapted from Coucou (MIT), with
  Watson's own `WatsonOrb` (never Mochi). No Swift compiler on Linux: the iOS code is first compiled on the Mac.
- iPhone widgets show only what Watson knows (never a copy of Apple's widgets): `WatsonStatus` (last thing done),
  `DoneForYou` (today's acting tools via `Brain.ToolDone` → `ActionItem`), `QuickAsks` (2×2 Links `watson://ask?q=`:
  asked 2+ times, then `defaultAsks` by time of day), `Remembered` (+ Lock Screen) from the `remember`/`forget` tools
  (memories.json, listed on the user message). App → widgets: `WidgetSnapshot` JSON in App Group
  `group.app.watsonvoice.phone` (`SharedStore`; without it the widgets show defaults), then `reloadAllTimelines`.
  Coucou-style motion: `PoppingOrb` (`.id` + `.orbSwap`), `.contentTransition`, `Tile`/`WidgetOrb` respect tinted rendering.
- Shared look: `design/watson-design.json` (accent, surfaces, light colours + per-state modes + durations, orb, radii,
  motion) → `npm run design` (`scripts/make-design.mjs`) → `src/shared/design.ts` (Mac: light/tokens.ts, orbShapes
  ORB_COLORS/dotCount, Orb.tsx timings/spin) and `ios/Shared/WatsonDesign.swift` (iPhone). Never edit the generated files;
  tests/design.test.ts fails when they're stale. iPhone matches the Mac: `WatsonOrb` = the Mac's particle orb in a
  SwiftUI Canvas (`OrbDrawing`, `LiveOrb` for motion), `Island` (black capsule + `IslandLight`: bleed/halo/rim/edge from
  `WatsonDesign.LightModes`), `TalkCircle`, `PanelShape` bubbles. The accent (and its Look choices) and the plain surfaces (`--island`, `--label`, `--card`, `--card-strong`, `--hairline`) are generated too: `src/renderer/src/design.css`, imported before styles.css.
- Skills library: pure rules in `src/shared/skills.ts` (`parseSkillMd`, `mergeSkills` by lower-case name,
  `matchSkills`, `promptTier` plain/haiku/sonnet, `skillHint`, `inlineSkill`, `skillMd`; tests/skills.test.ts).
  `src/main/skills.ts` (`Skills`) scans SKILL.md under `homeDir()`: ~/.claude/skills, ~/.claude/plugins (built-in),
  Claude desktop's local-agent-mode-sessions/skills-plugin (built-in), ~/.codex/skills (`.system` = built-in), and
  Watson's own userData/skills; references only, bodies read when used, cached 1 min. `share` copies a folder into
  ~/.claude/skills or ~/.codex/skills (never over an existing one) only after `confirm`; `remove` deletes only a
  folder directly in userData/skills. Brain tools `skills` and `build_prompt` (both deferred). `build_prompt` =
  one `brain.oneShot` (Sonnet only for `promptTier` 'sonnet': a whole app/site/landing page), skill bodies inlined
  for agents that can't read skills (`READS_SKILLS`), then `delegations.start(..., sensitive: true)` = always the
  editable Send card. Plain `delegate` adds `skillHint` for the user's own matching skills (no model call). The
  digest may suggest saving repeated instructions as a skill. Library → Skills (`SkillList`, IPC `skills:share|
  remove|open`. e2e "Skills library" uses fake-home skill folders.
- Design pass 2: listening `Bars` (components/Orb.tsx) follow seven FFT bands from the helper (`VoiceBands`, sent as
  `bands` on `{ev:"level"}` → IPC `bands`, shape only; height from the level; fast attack, slow release; a sine wobble
  without bands). Hovering the resting circle shows `.hover-line` (`hoverLine` in pill.tsx: next event today, else the
  date). A notch with a `LiveItem.peek` (hand-offs, timers) widens sideways at its resting depth (`peek` in Overlay.tsx,
  `.notch-peek`); hovering opens the full note. The panel body arrives 60 ms after its header (CSS). Radii and type are
  tokens on `:root` (`--r-xs/sm/md/lg/xl/pill`, `--t-title/card/body/caps`); use them, except `.home-tab` (the pill's
  19 px). AI agents tab = a timeline (`.job-card.tl`: rule, logo on it, status dot, chevron `.job-toggle`). Brain orbit
  nodes: size = items, halo = activity, sweep in once; "Forget everything" in the footer's "…" menu (`FootMenu`).
- Today workspace (`Today.tsx`, pure rules in `src/shared/today.ts`, settings `today`): views Everything/School/Work/Personal
  or Auto (= the Mac's Focus via `viewForFocus`: the user's `focusViews` mapping, else the Focus's name). Each view has its
  own cards (`TodayCard` kind/size/list: now, events, reminders (pin a list; tick off = `today:complete`, add =
  `today:addReminder`), done, widgets, agents, insights, suggestion); Customize = drag or ↑↓, ½/full, remove, Add a
  card, Reset. Modes are not a card: Watson's face menu lists them, its "All modes" opens the Modes page (`OPENED_FROM` in
  Home.tsx, "← Today"). Saved layouts drop cards that moved out (`modes`, `alerts`) because `CARD_KINDS` no longer has them.
- Focus (`src/main/focus.ts` `FocusWatch`, parser `src/shared/focus.ts`): ~/Library/DoNotDisturb/DB Assertions.json +
  ModeConfigurations.json every 30 s (needs Full Disk Access; EPERM = `access: 'denied'`, never prompts), or a Shortcuts
  automation opening `watson://focus?name=Work` / `?off` (`open-url`, `protocols` in electron-builder.yml); the later
  change wins → `UIState.focus`. Names only, logged as on/off. e2e: `globalThis.__watsonOpenUrl`.
- Dashboard places: five in the sidebar (`NAV` in Home.tsx: Today, Conversation, AI agents, Automations, Library). AI
  agents and Library have sections (`SECTIONS`, picked in the header's `.sub-tabs`); desktop widget mirrors are Today's
  "Desktop widgets" card (`mac`).
  Tab keys are unchanged (`homeFocus`, the `watson` tool and Today's links still name a section; `placeOf` finds its
  place). A sidebar click opens the place's first section. e2e: `goTab(win, name)`.
- Now playing: helper `NowPlayingWatch` (DistributedNotificationCenter `com.spotify.client.PlaybackStateChanged` and
  `com.apple.Music.playerInfo`, app quit = stopped; no polling) → `{ev:"nowPlaying"}` → `UIState.nowPlaying`
  (`seedNowPlaying` reads once at ready, never under WATSON_FAKE_OS). `liveItems` adds a `music` item only when
  nothing else shows (paused: 2 min). Pill: `MusicMark` + title + artist, hover `.pill-music` play/pause and next
  (`widget:music`; the song shifts left, `.music-quick`); notch: `EqBars` dance while playing (a ~12 steps/s
  `setTimeout` sets each bar's scaleY: a beat pattern, not the real sound; no CSS animation, still when paused or
  Reduce Motion). A new song shows its title in the notch's centre for 2.6 s (`.peek-title`, orb hidden by
  `.pill.song-title`). Only a paused song is dismissable with × (its key ends in `:paused`, so playing again brings it back). With a song the orb steps aside (`.music-on`: max-width 0, blur, fade; the width
  drops its 31 px) and, hovered, the label fades out before the controls (mask). Fake helper POST `/nowPlaying`.
- AI agents room (top of the AI agents tab, `AgentRoom.tsx`): a desk per AI in `UIState.handTo` (= `withModes`, so
  Claude Duet has its own) plus any AI that worked today. Pure rules in `src/shared/agentRoom.ts` (`desks`, `poseOf`,
  `caption`, `lookOf`, `estimateTokens` ≈ chars/4: the AI apps show no counts, so the UI says "≈" and "estimated").
  Workers are our own pixel characters (`components/Worker.tsx`, SVG rects). Idle desks get an `Activity` from
  `idleActivity` (situations: turned off = away, 23:00–6:00 or a long quiet spell = asleep, your music playing = vibing,
  finished < 20 min ago = coffee, never asked = hello, else pong/a book, changing every 15 min per desk) and `deskCaption`
  fits the moment ("Racing Grok!", "Deep in thought…", "Done! #5 today"). Working poses always animate; idle activities
  only under `.room-awake` (`useAwake`: dashboard focused + touched in the last 90 s; blur = still at once; e2e checks).
  A desk click opens its computer (`.ag-computer`): chats on the left (+ New chat, All requests, "Chats Watson used" =
  `chatGroups` of `job.chat`, which `noteChat` now fills after every answer, and the app's own sidebar via
  `agent:chats` → `Delegations.chatsOf`, read-only `ax.chats`), each request as a conversation (`Exchange`: your words,
  the answer, Watson's take, tokens), "Open <AI>" (`agent:open`: `open -b` / its site), and one box whose destination
  follows the picked chat: `replyToAgent(id, text, newChat, chatTitle)` → `agent:reply` → `StartOptions.chatTitle`
  (Mac apps: opened by name and checked before typing, like `openChat`). `#workers` shows every pose and activity.
- Reporting back from AIs (`src/shared/handoffReport.ts`): spoken summaries are clipped by `clipSpoken` (≤45 words,
  keeps a closing question); `isFiller` drops progress chatter in watched chats ("Searching the web…"), and short
  new messages are said with `gist` (no model call). The full answer stays in the panel and the agent's computer.
- e2e `E2E_SHOTS=off` skips screenshots (checks only): Xvfb here sometimes times out taking pictures of the overlay.
- Only the final answer: `looksInterim` (shared/handoffReport.ts) = a reply that is only a plan or progress note ("Okay, I'll
  search for the deals…"). `waitForReply` keeps waiting while it sits still: up to `INTERIM_MS` (15 min,
  `WATSON_INTERIM_MS`) for agent modes (Claude Duet browses with no Stop button), 10 s for a plain chat (its finished
  message is its turn). Approvals/questions still surface at once (AgentAsks). An answer that mentions a chart/image/
  screenshot (`mentionsVisual`) adds a picture of the AI's window (`windowPicture`: helper `screen.capture`, Screen
  Recording) as an `image` block: shown only, never sent to a model, dropped from history (`keepable`).
- Say it or show it: `replyRepeatsPanel` (shared/sayOrShow.ts) hides Watson's printed reply when ≥75% of its words are on
  the panel's cards (still spoken); while a reply streams beside a card its first 7 words wait. Same rule in the
  Conversation tab.
- Notch light: the rim is clipped 7 px at the top (the shoulder rings carry the line down to there) and `.light-edgeline`
  is two halves (`.l`/`.r`) running out from the shoulders along the screen edge; nothing draws across the notch's top.
- Sheets inside the dashboard (routine editor, new automation, an agent's computer) render through `createPortal` into
  document.body: inside `.home-scroll` the title and ask box (z-index 3, with fades) covered them.
- Automations: action `ask` (value = a request run then via `askTyped`, after `whenQuiet`); the Scheduled section has a
  New form (`NewAutomation` in Home.tsx → IPC `automation:add`, validated in main). Tool `scripture` (deferred):
  a Book of Mormon verse word for word from churchofjesuschrist.org (`src/main/tools/scripture.ts`: chapter page, else
  the site's content API; pure picks/parsing in shared/scripture.ts: `dailyChapter` walks all 239 chapters, `parseVerses`,
  `parseReference`); never from memory. Card = quote + "Open in Gospel Library" link. e2e seam `__watsonRunAutomation`;
  mock data `/scriptures/bofm/:slug/:ch`.
- Widgets: helper `widgets.capture` returns each widget's words (`TextReader`, Apple Vision OCR on the Mac); a question
  about one app whose widget is found by its words (`widgetFromWords`) is answered from text, no picture sent. Website
  widgets: `keepSignedIn` (webclips.ts) keeps the private partition's session cookies 30 days (`keepCookie`) after
  sign-in, after each good capture and on quit; tiles show `areaFigures` (main figure, label, change) unless the tile's
  `look` param is 'picture' (right-click Show Numbers / Show Picture). macOS has no public API to host another app's
  WidgetKit widget, so Apple widgets are read from the desktop (they may sit behind windows).
- Today reminders card keeps what you just added at the top (`added`), so a long dated list never hides it.
- e2e `E2E_SHOTS=off` also stubs every window's `screenshot()`.
- Send later (`send_later` brain tool → `host.sendLater` in index.ts; pure parts in `src/shared/scheduledSend.ts`): a message
  for an AI (`kind: 'agent'`, a chat by name via `chatTitle`), a person (Messages/WhatsApp, Contacts lookup like
  message_person) or an email (`resolveRecipient`), at `in_minutes` or `at` (`sendTime`: 1 min to 30 days). One `approve()`
  card now (words, who, when; editable; button Schedule), then a once-only automation `action: 'send'` whose value is
  the frozen `ScheduledSend`. At that time `runScheduledSend` sends it with no second card (agent: `delegations.start`
  with `reviewed: true`; email: `sendMailScript`, only ever for an approved scheduled email: the draft tool still never
  sends). Listed and cancellable in Automations (`sendLine`). e2e "Send later: …".
- The dashboard and the pill are one: dragging the dashboard carries the overlay pill along (`followHome`: live on
  `move`, saved as `pillPlace` on `moved`); in notch style the dashboard isn't movable (`setMovable`).
- Dashboard fades: `.home-head::after` shows only once the page has scrolled (`data-scrolled` on `.home-main`), the ask
  box's only while more lies below (`data-more`).
- Ask automations wait for a quiet moment (`whenQuiet`: never while listening, responding, a card or a draft) and are
  skipped after 2 h rather than cutting in. Reminders tick off by id (helper `reminders.complete {id}`).
  `wantsWholePage` needs a list noun plus where it goes (reminders, calendar, add…), and never overrides "look/see".

- Acting on the Mac: `type_text` (helper `ax.insert` into `insertTarget`, never Return; else the clipboard) and `fill_form`
  (`host.form`: helper `form.read`/`form.fill`/`form.submit`, Swift `enum Forms`; rules in src/shared/forms.ts: `isPrivateField`
  = passwords, card/bank numbers, IDs, one-time codes are never filled; `planFill`, `submitButton`). One `form` block per form
  (`formState.id`, replaced in place or re-added when a new turn cleared the panel); submit = `confirm()` bound to the exact
  values (short body: the form card above shows the fields), then `form.submit`. Fake helper: a job application form.
- Spreadsheets (`spreadsheet` tool, deferred): `src/main/spreadsheet.ts` + `src/main/zip.ts` (minimal zip, no zip64) + pure
  `src/shared/xlsx.ts`. The .xlsx is edited in place: only the sheet's XML changes (cell styles kept, inline strings, formulas
  as `<f>` with `fullCalcOnLoad`, calcChain dropped); CSV round-trips. Every write = an OK card listing `changeLines`, a copy in
  userData/backups first, read back after. An Excel lock file (`~$Name.xlsx`) = not written (offer type_text instead).
  .xls/.numbers = say how to export. Main files tested by node import relative `.ts` paths (no `@shared` alias there).
- Group chats: `message_person` `to` = a Messages group chat by name (`groupChats()`/`sendToChat` in tools/messaging.ts,
  AppleScript tagged `-- watson:chats|sendchat`; `matchChats` in src/shared/groupChats.ts). None found = the named groups listed
  plus other ways (clipboard + open the app, an AI connected to it); WhatsApp groups can't be reached by link.
- Online accounts through an AI's connector (`via_connected_ai`, deferred; src/shared/connectors.ts): Google Calendar, Gmail,
  Drive, Notion, Slack, Asana, Linear. The model asks what it needs first; Watson reads the account on screen
  (`accountOnScreen`: Google's "Google Account: Name (email)") when the front page is that service, `connectorPrompt` asks the
  AI to check its connector uses that account and to answer "NOT CONNECTED" otherwise; `takeConnectorAnswer` (takeAnswer hook)
  turns that into a `connect` block (`ConnectCard`: steps + button → IPC `connect:open`, only `CONNECT_PAGES` URLs). Always a
  Send card. Fallback for Google Calendar: add the account to the Mac (Internet Accounts) and Watson's own calendar tools work.
  Fake helper POST `/front {browser}` puts Safari on a Google Calendar page in front.
- Island height (`useMeasuredHeight` in Overlay.tsx): a removed layer reads 0 px; measuring falls back to the newest layer still
  on the page (a brief layer that came and went once folded the panel to its header while an OK card waited).
- Minimize (`ui:minimize` → `UIState.minimized`): the panel's – folds it into the pill (`modeOf`: pill unless a confirm,
  error, ringing timer or drop) and nothing stops; the pill note (`min` in pill.tsx: talking/working/listening/ready)
  has hover ■ (`ui:stopTalking`) and × (= dismiss); a tap restores (`ui:toggleListen`). Cleared by the hotkey, the
  composer, dismiss and the 90 s collapse. Stop talking (`ui:stopTalking`, also the panel's ■ while speaking) sets
  `hushed` (voiceOn false for the rest of the turn; reset in goIdle/startListening): the voice stops, the answer stays.
- Put away, not lost: the panel's × (`window.watson.close()` → `ui:close`) on a panel that waits for the user (`waitsForUser`:
  an OK, a pick, an ask box, an AI's question, a form not yet submitted) calls `holdPanel()` → `UIState.held` (voice/mic stop,
  nothing declined); the island is a pill with an attention note "Needs your OK · tap to open"; a tap (`ui:toggleListen`) or the
  hotkey brings the same panel back; `held` clears itself once nothing waits. Esc and `ui:dismiss` still decline everything.
- Live talk is a call: follow-up speech still carries the unprompted note (the model may answer `<silent>` to side talk), but in
  live talk a `<silent>` answer or `MAX_UNPROMPTED` never ends it (the SILENT branch calls `afterSpeech()`), and it stays open until `liveIdleSeconds` (default 45, Settings → "Live talk waits for you") of quiet. `followUpSeconds` is only for
  modes without live talk. Headphones (helper `{ev:"output", headphones}`: default output Bluetooth/USB or the jack's 'hdpn'
  data source, `AccessoryWatch.reportOutput`) make talking over Watson work without echo cancellation (`talkOverOK()`).
- Spotify Web API (optional, `src/main/spotifyApi.ts`, pure parts `src/shared/spotify.ts`): Watson's own public client ID
  `SPOTIFY_CLIENT_ID` (empty = Connect is hidden everywhere: `spotifyReady`), or the user's own (settings `spotifyClientId`,
  Settings → Advanced → Spotify, `spotify:override`); `clientIdNow()` (tests: `WATSON_SPOTIFY_CLIENT_ID`). One Connect button
  (Settings → Music, the `spotifyConnect` card offered once on the first Spotify play: `spotifyOffered`), no box, no steps;
  sign-in = PKCE in the browser with a one-off callback server on 127.0.0.1:43821 (`SPOTIFY_REDIRECT`), refresh token via setSecret('spotify') (memory under WATSON_FAKE_OS without encryption), access
  token in memory. `host.spotifyPlay`: search (`pickResult`, episodes for clips) → device (`pickDevice`, opens Spotify with
  `open -g`) → play → read back; 'premium'/'not allowed' (a development-mode app, 403)/'no device'/'signed out' fall back to
  `spotify.searchPlay`, each reason said once (`spotifyNoted`). The app path presses only a Play button whose label covers
  ≥3/4 of the asked words (`pickPlay`/`playMatch`, mirrored in the helper's `AX.pickPlay`), else nothing ("couldn't start");
  fake helper POST `/spotifyResults {labels}`. e2e: mock Spotify at
  `WATSON_SPOTIFY_ACCOUNTS`/`WATSON_SPOTIFY_API` (mock-api `/spotify…`, state at `/__spotify`).
- Waiting cards (`blockWaits` in src/shared/waiting.ts) = an open ask, an AI's open question, a chat pick, a form at `review`.
  Submit re-reads the form right before pressing and refuses if it changed. Live talk: an AI's answer is said in the first quiet
  moment (`quietLiveListen`: live, watch listen, nothing heard, 3 s since speech); three `<silent>` answers in a row end it.
- Notch width (`notchWidths` in src/shared/notchSize.ts): helper `screen.notch` also returns the camera housing's width
  (frame width − auxiliaryTopLeftArea − auxiliaryTopRightArea) → `layout.housing`; on such a Mac the resting island is the
  notch grown sideways: housing + 2 × `NOTCH_WING` (44) wide, exactly `cap` deep (+4 on hover; `wings` in Overlay.tsx, class
  `.notch-wings`, the pill layer starts at 0), marks in the wings, nothing under the camera; a peek is housing + 2 × 76 and
  never shows a song title in the centre. Never narrower in pill mode. No housing = 124/136/252.
- Watson's face (setting `mascot`, default on, Settings → Look; `UIState.face`, `faceStill` = WATSON_INVISIBLE): `components/Mascot.tsx`
  + `mascot.css`, moods from `moodOf` in src/shared/mascot.ts (needs-you > listening > thinking/mode > speaking > hello/done >
  waiting on an AI > music > mode > rest; hidden = sleep). Mood changes settle 180 ms (no animation, head back to round) before
  the next motion; eye sets cross-fade. Only listen/think/speak animate endlessly (`MOVING`); rest blinks by a JS timer, wait
  glances by a timer, hello/done hop once, error shakes twice, a tap squashes. Eyes follow a pointer within ~3× its size
  (`gaze`). Placement: plain circle = the face instead of the orb; a pill with words = orb · words · face (+32 px); a resting
  notch = `.pill-core.pair` (orb left, face right); the compact bar ends with it; Today's hero shows it (hello for 2.2 s).
- Face while dragging files: the drop zone puts the face between Ask Watson and Shelf (`.drop-face`, mood `eager`: wide eyes,
  leaning in, looking up); over a half it smiles and looks toward it (`lookAt` prop). Views on their way out (exit sets
  `pointer-events: none`) keep a still face (mascot.css), so a fading listening bar never animates on a resting island.
  The `watson` tool's tabs include `today` (and an unnamed tab opens Today).
- Bug scan fixes: the face never stays frozen (A→B→A within the settle clears `settling`), a mood change mid-blink opens
  the eyes, one shared pointer listener for all faces (rAF-batched, reset when the pointer leaves the window), the face
  steps aside while a song's hover controls show (`faceAside`) and during a notch peek. Spotify: one sign-in at a time
  (`connecting`), stray callbacks ignored, token exchange/refresh time out after 8 s and refresh is single-flight
  (`refreshing`; a 400 signs out only if no newer token was saved). Hold-to-talk double-tap goes live (capture + liveTalk).
  e2e: reset cancels timers and keep-awake (a Focus session leaked into every later pill), the spreadsheet scenario clears
  the picker record, the light check waits up to 3 s for short moves to finish.
- Retro face (the owner's pick from the retro study): warm built shell (seam, two rivets), lamp, a glass screen with phosphor
  eyes and eyelids (an SVG `mask` of four lid rects per face; `EXPRESSIONS` in Mascot.tsx sets each mood's eye scale/lift/dx
  and lid slide/tilt, eased by CSS transitions), scanlines only at 40 px+ (`fine`), a one-shot flicker while a mood settles.
  Finish = setting `faceFinish` phosphor (default) | amber | classic (Settings → Look → Face screen; `UIState.faceFinish`, CSS
  `data-finish` vars `--m-eye/--m-glass*/--m-shell*`). Moods map: wait = curious, ok = asking (one brow), error = sorry
  (inner lids raised), music = content, eager = wide. Sounds and voice characters from the study aren't built yet.
- Voice characters (`src/shared/voiceCharacters.ts`, setting `voiceCharacter`, Settings → Voice → Character, or by voice via
  `set_personality` `character`): watson (the butler, the user's own voice pick), sparky (am_puck/af_bella, pace 1.08), terminal
  (am_fenrir/af_kore, 0.93), whisper (am_michael/af_nicole, 0.88). `characterVoice` replaces `pickNeuralVoice` at every call
  site, `characterPace` multiplies the natural voice's speed and the Apple voice's rate, and the character's one-line manner joins
  `personalityLine` (settings-only, so the prompt cache holds). Test plays the character's own sample; reset → watson.
- Sounds: `soundStyle` chirps (default) | chimes (Settings → Voice → Sound style, under Sounds). `play(sound, style)` in
  renderer/sounds.ts: chirps are Web Audio slides/warbles (listen, done-listening, sent, arrived, error, ask, hello, sleep); a
  timer still rings the bell. New moments in `useSounds`: a card appears (ask), a greeting (hello), hiding (sleep).
- Setup opens with Watson's hello (`intro` step, `SetupIntro` in widgets/Setup.tsx: the face boots sleep → rest → wait → hello
  with the hello chirp, then the words and Let's go fade in; Reduce Motion = the end state at once; not counted in the dots).
  Then address/name, `voice` (the four characters, ▶ = `setup:preview` speaks that character's sample, picking saves
  `voiceCharacter`) and `look` (notch/pill/circle with little pictures; `setShape` = the same `changeShape` as `pill:shape`).
  Options with a `sub` render as a one-column list (`.setup-choices.list`). e2e picks Watson and A circle.
- Connections (dashboard → AI agents → Connections; `Connections.tsx`, main `src/main/connections.ts`, pure rules
  `src/shared/connections.ts`): built-in Mac apps (`BUILT_IN`, status from permissions), Watson's own MCP servers
  (`CATALOG` presets, any https address or command, or copied from Claude / Claude Code / Cursor / Windsurf / Codex
  configs: `parseMcpConfig`/`parseCodexToml`, every env value and bearer header → Keychain), and what each AI reaches
  through its own connectors (`agentLinks` in connect.json: learned in `takeConnectorAnswer` via `learnAgentLink`, added by
  the user, plus Claude desktop's own mcpServers read live; `AgentLinksBadge` on desks, hover a row for the account).
  `toolServers.ts`: stdio or Streamable HTTP (SSE fallback), key = `__token`, OAuth = `mcpAuth.ts` (`WatsonOAuth`, DCR,
  loopback callback 127.0.0.1:43822 / `WATSON_MCP_AUTH_PORT`, tokens in the Keychain; a normal start never opens a
  browser: `NeedsSignIn`), account read once from a whoami-style tool (`isWhoAmI`). Cost: `use_tool_server` (deferred)
  lists tools as one line each (`toolDigest`, `describe` for one schema); a request that names a connection gets its
  cached digest on the turn's note (`connectionsNote`), so no list round trip. Risky calls = `confirm` with a `tool` view
  (`toolCallView`: app logo, action, every argument) bound to {server, tool, args}. A server's questions mid-call (MCP
  elicitation, form or url) become `elicit` blocks (`widgets/Elicit.tsx`, `elicit:answer`; private fields are declined;
  url pages open only on the user's click). e2e "Connections: …" runs `tests/e2e/fake-mcp-http.mjs` (OAuth + elicitation),
  port `E2E_TRACKER_PORT`; opened pages in `__watsonConnections.opened`.
- Muted (`muted`): `voiceOn()` = !muted || liveTalk. Outside Live talk, answers are written for reading (`spoken: false`)
  and anything Watson would say on its own also posts a notification (`mutedNotice`, skipped while a Watson window has
  focus). Live talk always speaks.
- Coding agents (`src/main/codingAgents.ts`, pure `src/shared/codingAgents.ts`): reads Claude Code (~/.claude/projects),
  Codex (~/.codex/sessions), Cursor (agent-transcripts) and Copilot (session-state) logs incrementally (recursive fs.watch
  + `WATSON_CODING_POLL_MS`), first scan at launch is history. `UIState.coding`; pill `codingItems`; AI agents page
  `CodingAgents.tsx`; a long turn's end (`finishedLine`, ≥60 s) is announced ('answer'). Limits: Codex `token_count`
  rate_limits, Claude app's plan-usage-history.json, Claude Code `get_usage` control request (≤ every 5 min, never under
  WATSON_FAKE_OS). `limitsNote` goes on the turn's note only at ≥85%. Tool `coding_agents` (deferred).
- Menu commands: helper `ax.menuPaths` (read only, full paths, enabled, shortcut) / `ax.menuRun` (activate + press);
  `src/shared/menus.ts` (`matchMenu`, `menuNeedsOk` → confirm, `menuDigest`). Tool `menu_command`; the composer's "/"
  lists the user's app's matching commands (`useSlashCommands`, IPC `menu:search`/`menu:run`, no model call). `appFor()`
  = a named running app, else `insertTarget`, else the front app (not Watson).
- Windows: helper `windows.list` (windows + displays' visible frames, top-left coords) / `windows.set` (last one raised);
  `src/shared/windowLayout.ts`; tool `arrange_windows` (arrange, save, restore, list; layouts.json). Hand-offs already
  return focus (`returnFocusAfterHandoff`).
- Clipboard history (`clipboardHistory`, on): helper `{ev:"clipboard"}` carries `private` (nspasteboard concealed /
  transient / auto-generated, 1Password) and the source `app`; text copies go to clipboard.json (0600) via `addClip`
  (secrets hidden, a bare key dropped, 24 h, 40). Tool `clipboard_history`; Settings → Look has the switch and Clear.
- Notifications (`watchNotifications`, on): helper `NotificationWatch` (AXObserver on com.apple.notificationcenterui,
  banners by subrole, texts by AXIdentifier; banners are never moved or hidden) → `{ev:"notification"}` → `parseBanner`,
  memory only (2 h, secrets hidden) → pill flash kind `note` (4.2 s) and tool `notifications` (list/open). Fake helper POST
  `/notification`.
- Pill priority (`src/shared/livePriority.ts`): one table; the heaviest note stays, only equals take turns (5 s); a timer's
  last minute outranks AI work. Gestures (`src/shared/gestures.ts`, island `onWheel`): pull down = dashboard, push up =
  dismiss an idle answer (after the panel's own scrolling), sideways over a song = next/previous. `hoverDelay` setting.
- Setup asks `purpose` (multi, nothing pre-selected) after look: calendar / apps / screen / local; only those permission
  rows are planned (Accessibility also when AIs are picked); each row's tooltip says what it's used for (`USED_FOR`).
  `setupPurposes` is saved.
- Notch marks: without a camera housing (`realNotch` false: `notchWidths(housing).min === 0`) Watson's face is the only mark
  (`faceOnly`: centred at rest, leading any words, no orb); a real notch keeps orb + face (`.pill-core.pair`) at rest and
  shows nothing in the centre while a peek (song, timer, hand-off) is up. Without a housing, hover adds `QUICK_ROOM` (76)
  for 28 px shortcuts 9 px in (larger hit area), the face stays centred; with words, `NOTE_ROOM` (92, +52 with the ×). A
  real notch hovered has no extra buttons (`pairQuick`): the orb's 28 px slot becomes the dashboard button (`.pair-dash`)
  and the face the live talk button (`.pair-live`), each concentric with the lower corner (padding = radius − 14: 4 at
  rest, 6 hovered).
  With words, the orb/face (`to-dash`) opens the dashboard. No date line under a notch (circle only).
  Hover hello (face `hello` once per 20 s) and an occasional look-around at rest (Mascot `wander`, timer only). e2e seam
  `__watsonHousing(top, width)` fakes a camera housing (98h/98i/98j screenshots).
- e2e safety (two full runs froze the owner's 8 GB MacBook Air: the test app's GPU process grew to 100 GB in six minutes
  while every see-through window drew nonstop with throttling off): test windows are opacity 0 with Chromium's own
  throttling; `WATSON_TEST_MOTION` (from `E2E_MOTION=1`) alone turns on 1% opacity + the no-throttling switches, and
  `Motion:` scenarios run only then. run.mjs refuses to start while another run is going and has a memory watchdog
  (`E2E_MEMORY_LIMIT_MB`, default 2500 per process / 2× in all) that kills the run. Tests use `use-mock-keychain` and keep
  secrets in memory (`getSecret`/`setSecret` under WATSON_FAKE_OS), so macOS never asks about "Electron Safe Storage".
  On the owner's Mac: run scenarios in slices with `ONLY=`, `nice`, never with `caffeinate`, never two at once.
- Quiet AI news (`quietNews` in index.ts → `UIState.news`, pill tone `news`, priority 40): things the user didn't ask
  Watson for (their own coding agents finishing, more posted later in a chat Watson used (`Delegations.deps.quiet`, a
  local `gist`, no Haiku call), an AI app's notification banner unless Watson's own hand-off to it is live or ended
  < 1 min ago) show only the AI's logo for 15 s (`NEWS_MS`; the notch peeks "New"); a click (`ui:toggleListen` →
  `sayNews`) says it with its panel. Hand-offs the user asked for still report as before.
- Voice samples: `voiceSampleSeq` (index.ts): each sample stops the one playing, waits 300 ms and plays only if it's
  still the newest (a quick run of changes plays once). Picking a voice by name in Settings sets the Watson character
  (the others bring their own voice, so the pick wasn't what you heard).
- Website widgets: `withoutSessionKey` (shared/webclips.ts) retries an address whose first folder is a session code
  (BYU Learning Suite `/.IqAf/…`) without it when the page asks to sign in; a failed capture keeps the last good reading
  for up to a day (`triedAt` keeps it from retrying on every request).
- Polish rules: one count badge everywhere (sidebar `.home-side .count`, Today `.card-head .today-count`, desks
  `.desk-count`: 20 px pill, 11 px semibold, number only, words in the tooltip). Today draws a half card with no partner
  on its row full width (`shownSizes` in shared/today.ts; Customize shows saved sizes). A pill note whose AI logos lead
  (`logos-on`) hides the orb like a song does (the face stays at the end).
- Helper hardening (audit): `form.fill` saves the clipboard once and restores it once, and before each paste checks the
  app is still in front and the field took focus (else it stops / skips: nothing lands in another app). NotificationWatch
  coalesces scans (`scanQueued`), sets a 0.5 s AX timeout on Notification Center, keeps an observer only if a
  registration succeeded and re-attaches every 16th tick. `windows.list` 0.5 s / `windows.set` 2 s AX timeouts per app.
  Menus (`ax.menuPaths`/`ax.menuRun`) use `AX.menuApp` (no AXManualAccessibility/EnhancedUserInterface switched on in the
  user's app; 1 s timeout; the walk stops at 6 s). `ax.caret` asks the front app with a 0.25 s timeout (never set a
  timeout on the system-wide element: it becomes the global one).
- Audit fixes (main): `automation` accepts `do: 'ask'` by voice; a held card counts for the arbiter (`Now.held`: only
  `urgent` goes ahead) and `armCollapse` never clears it; when it's dealt with, `syncAttention()` runs; missed
  `send`/`ask` automations emit `missed` (startup ones via `takeMissed`) → notification + background line; form submit
  re-check ignores private fields' values; the "/" menu run catches errors; `silentRun` resets in `goIdle`; quit waits
  ≤1.5 s for `keepSignedIn` (`quitSaved`); an MCP sign-in's cancel cancels only itself; coding agents publish only on a
  new minute / 1k tokens and drop sessions idle past `RECENT_MS`.
- Audit fixes (renderer): `toDash` props spread before `className` (else the classes were wiped); the orb isn't rendered
  while stepped aside; notch × positions with music/resume; `.pill-core.pair` max-width none; a real notch with the face
  off still gets the corner buttons (`.pair-live-wave`); no peek while veiled/handed over; the agents room is still while a
  computer is open; coding notes tick; Settings number boxes commit on blur (`SecondsInput`); "/" results are tagged with
  their query; the dashboard tab draws the face and the real notch's width like the overlay.
- Pill motion: without a camera housing the face (`faceOnly`) is a `motion.span` with `layout="position"` (`layoutDependency={circle}`,
  the island's 0.46 s no-bounce spring), so it glides between the centre and its place before the words; skipped next to a
  song (`glideFace`: CSS moves it then). The words leave through `AnimatePresence` (popLayout) instead of vanishing. Hovered
  words fade into the island's dark under the right-hand buttons (`.pill-fade`, `--solid` = the buttons' room).
- Agents room, retro pass (components/Worker.tsx): a little office per desk: striped wallpaper over panelling, plank floor,
  a window whose sky follows the hour (`sky`), a brass clock with the real time (`clock`, `now` prop), a plant, a beige CRT
  with scanlines and a status lamp (`lamp`: green working, amber needs you, red stuck), an in-tray with one sheet per
  request today (`done`), a mug that steams while working. Eyes blink (live, or idle under `.room-awake`), confetti once
  on a cheer, pixel speech bubbles (text in an inner span). Review with `scripts/shot-workers.mjs`. The room header is a
  summary strip (`.room-chip`: "X needs you" opens that computer, "working" points at the desk); desks keep their seats.
  The computer folds away (`closing`, 180 ms); job answers and the Connections link form open with `Collapse`.
- Your own coding sessions in the room: `RoomContext.coding` (UIState.coding.sessions) sits at `CODING_DESK` (Claude Code →
  Claude, Codex → ChatGPT, Copilot, Cursor gets its own desk); a working session poses the desk (`fromCoding`) unless a
  Watson hand-off is live; the plate shows its newest step. Its computer opens on a coding tab (`CodingTab`: request, step
  feed, last words; no message box). Steps come from the logs (`describeTool`, last `STEPS`), `said` = its last text,
  both through `withoutSecrets` in main. `systemNote` turns `<task-notification>` (a background task ended) into words and
  keeps the request; `requestText` drops `<system-reminder>`s. The pill's coding note shows the newest step.
- Pill hover: the words/face/logos keep `QUICK_CLEAR` (44) from each end (`.pill-core` max-width) so a long note never runs
  under the dashboard button.
- Today, iOS pass (Today.tsx page, TodayCards.tsx cards, TodaySheets.tsx sheets; rules in src/shared/today.ts): views are a
  list (`views: ViewDef[]`, Everything always first, built-ins school/work/personal, your own `v-…`, max 8); a new profile
  gets School/Work only when `viewHints` sees school/work names in calendars, Reminders lists or Focuses (`today:hints`).
  `followFocus` + `view` replace the old `view: 'auto'` (migrated in `cleanToday`); a hand pick while a Focus holds a view
  turns following off; the Focus sheet turns it back on and has one button to Full Disk Access (`today:open fullDisk`,
  then polls `refreshFocus`); `FocusState.modes` lists the Mac's Focuses for "which Focus opens this view". Clicking the
  active view chip opens its sheet (name, icon, Focus, calendars, remove). Per-view calendars: `calendars[view]` keys
  `apple:<name>` / `feed:<id>` (empty = all; `toggleCalendar`). Linked calendars (Google/Outlook/iCloud/any iCal):
  `src/main/calendarFeeds.ts` (address encrypted with safeStorage in calendar-feeds.json, memory under WATSON_FAKE_OS,
  10 min cache, a day of stale copy), parsed by `src/shared/ics.ts` (RRULE/EXDATE/RECURRENCE-ID/TZID); they join every
  calendar read via `setLinkedCalendars` in tools/calendar.ts, so Watson's own calendar answers see them. Cards add
  `inbox` (Mail via dashPreview 'mail') and `people` (`today.people` names; `today:people` photos, `today:findPeople`;
  a message goes through `ask("Text X: …")` so the usual Send card shows). `momentNow`: a class/meeting on now (or
  within 10 min) → MomentCard "Record class/meeting" (`startRecording(kind, title)`; RecordKind `meeting` = the room,
  summarized by topic, no speaker attribution; a meeting while a call app runs records the call); just ended (45 min) →
  a box adding homework/follow-ups to School/Work. Edit = a one-second wiggle, − badge, size switch, ↑↓, drag, gallery
  sheet. e2e "Today: …" links a mock Google feed (`/calendar/ical/private-abc/basic.ics` in mock-api).
- Recordings tool (`recordings`: list / read a transcript / notes in the background; `findRecording` by id, "today",
  "latest" or title words). Library rows: a click picks one (`LibraryPick`, the ask box shows "About: …" and sends it as
  `ask(text, about)` → `aboutNote()` on that turn's note); double-click opens; "Make notes" opens the recording card.
- Background hand-offs (`backgroundHandoffs`, default on; Settings → AI apps): in `Delegations.runOne`, a plain request
  (new/auto chat, no screenshot, no files, no chat by name, not an agent mode) goes to the AI's own CLI first
  (`askAgentCli` in backgroundAi.ts: `claude -p`, `codex exec`, `gemini -p`, found by `findBin`); the job's `chat` says
  "Claude Code (in the background)". No CLI, or it fails: the usual app/web hand-off. Under WATSON_FAKE_OS there are no
  CLIs unless WATSON_BG_CLI is set, so e2e hand-offs still drive the fake helper.
- Drops that aren't files yet (a screenshot dragged from its floating thumbnail = a file promise, an image out of an
  app): helper `DragWatch` also wakes on promise/image pasteboards; the page saves the bytes via `dropData` (userData/
  drops); an empty drop falls back to the screenshot saved in the last 3 min (`lastScreenshot`, from watchScreenshots)
  or says what happened. Parked drafts keep their files (`parked.files`; a blur used to drop them). Shelved files also
  go to Library → Files ('Shelf'). `image_text` tool: helper `ocr.file` (Vision, accurate) on the dropped image or the
  latest screenshot; `copy` puts it on the clipboard. Settings text (steps, hints) is selectable; `CopyButton`.
- Shape changes (Settings or the picker) all go through `changeShape` (`shapeNow`): it re-places the dashboard that
  hung from the pill (`attachHome` after the glide), sets its movability, `placeOverlay` once the glide ends, and
  re-applies `keepStillAcrossSpaces`.
- Talking over the open dashboard: `modeOf` lives in `src/renderer/src/islandMode.ts` (shared by Overlay and Home). While
  `homeAttached` and the island isn't a pill, the dashboard frame gets `.talking` (the tab keeps its shape, its contents fade)
  and the island `.over-home` (solid, so nothing shows through). `dismiss()` sets `tucked` back when the dashboard has focus,
  so the tab takes over again. A real notch's tab shows orb + face in its wings (`.home-tab-pair`) and is never narrower than
  `notchWidths(housing).rest`. Right-click on the tab = the pill's menu (`pill:menu` pops up on the sender's window).
- Shape changes: `setSettings` measures whether the dashboard hung from the pill before saving (`homeAttachedNow`);
  `changeShape` sets the new x/width at once and glides only y/height. Spaces: `watchSpaces` (NSWorkspace
  ActiveSpaceDidChange → `onActiveSpace` in stationary.ts) keeps the pill when the dashboard is on another Space
  (`homeOffSpace`) and re-applies `keepStillAcrossSpaces`; the overlay re-applies it 200 ms after it first shows.
- Background hand-offs: a failed CLI answer never falls back to typing into an app (it says so; "try again" re-runs it via
  `deps.failed` → `lastFailed`); a follow-up within 30 min (`chat` current/auto) carries the earlier exchange. Recording notes
  run once per recording (`notesRunning`).
- Settings: groups fold from their title (`Group` in Settings.tsx: the h2 is the button, `Collapse` animates, folded titles
  kept in localStorage `watson.settings.folded`); Advanced is a `<details open>` whose summary toggles a `Collapse`.
  `useSlidingThumbs` slides every `.segmented.light` selection (`--seg-x/--seg-w`, MutationObserver on classes).
  Look starts with `LookPreview` (src/renderer/src/LookPreview.tsx): a little desktop with the shape, face, light (cycling
  listening/thinking/done), and an answer panel in the chosen style and accent; a change rings its part and the caption says
  what it changed (`WHAT`). The pill's behaviour switches are their own group, "On the pill". Sliders save on release
  (`RangeSetting`); number boxes save on blur (`SecondsInput`, also the budget: an emptied box keeps the old value).
  Spotify: a full-width `row.stacked`, the redirect address in `CopyField` (click selects and copies). Harness:
  `scripts/look-settings.mjs <out>` (LOOK_STEPS = JSON [[name, selector]…] clicked and photographed).
- The overlay is guarded every 4 s on macOS (`guardOverlay`): always on top, its Spaces behaviour (`stillAcrossSpaces`), and a
  notch put back on the top edge when nothing is moving it; also run after a Space change and 0.9 s after a reshape, which
  re-asks the level and all-Spaces in full.
- Long spoken requests: macOS's recognizer (on device) starts its text over after a pause without marking the earlier
  part final, so only the last sentence used to reach Watson. `mergeHeard`/`startedOver` (src/shared/heardText.ts, tested)
  keep each dropped segment; main merges every partial and the final (`heardSoFar`, reset in `startListening`), and the
  helper does the same (`heardKept`/`heardSegment`, `Voice.startedOver`/`joinHeard`), so either side alone is enough. A
  revision (same first word, a short guess growing) is never a new start. Fake helper `/say {segments}` replays it.
- Other apps' sound: while voice processing (echo cancellation) runs, macOS ducks every other app's audio, even at
  `duckingLevel: .min`. So the mic uses it only for a real listen: "Hey Watson" (gate and wake sessions) always runs the
  plain mic (`ensureEngine(idle: true)`), a real listen rebuilds to voice processing when the running mic is plain, and
  when a listen ends `releaseEngine` turns voice processing off and drops the engine (a stopped engine with it still on
  can keep the ducking); with "Hey Watson" on, the mic carries on plain. (YouTube was quieter until Watson quit.)
- Links: anything shown without Markdown (speaking caption, pill notes, notifications) goes through `readable`
  (src/shared/linkText.ts): [title](url) → title, a bare address → the site's name. The system prompt says links are always
  `[short title](url)` in a panel and never spoken.
- YouTube (brain tool `youtube`, src/main/tools/youtube.ts, pure `src/shared/youtube.ts`): search reads the results page's
  `ytInitialData` (no API key; live streams/ads/channels left out); `suggest` adds a `videos` block (widgets/Videos.tsx: one
  row of covers with snap scrolling, drag, arrows; a click → IPC `video:open`, which opens the watch page and marks it
  playing); `play` opens the best match (or `which` from the shown ones: `pickVideo`) straight away via `openVideo`
  (`__watsonOpened` `youtube:<id>` in tests). Mock: `/youtube/results` (tests/fixtures/youtube-results.html), covers `/youtube/thumb/<id>`.
- Grok in the background: with the xAI key (Settings → AI apps → "Grok in the background"), `apiFor('grok')`
  (backgroundAi.ts) answers plain hand-offs and recording notes through xAI's API (`pickGrokModel` in
  src/shared/agentApi.ts picks the newest full Grok chat model from /v1/models, cached a day). Tests: `WATSON_XAI_URL` → mock `/xai`.
- Answering an AI by voice (`parseAskAnswer`): only a whole answer counts. Yes/no = `YES_ONLY`/`NO_ONLY` (the whole
  sentence), option picks only when every word is a pick word (`PICK_WORDS`) or a number, "tell/ask X …" only for a pronoun or
  that AI's own name; anything else ("cancel my timer", "tell me a joke", "set a timer for 2 minutes") goes to Watson.
  `COURTESY` closing offers ("Would you like me to expand…?", "Anything else?") never raise an ask.
- Background hand-offs already asked (`Delegations.asking`) aren't called off when Watson's turn is stopped; the pill says
  "Asking X · time" (`via` set while asking). A watched chat's new message says nothing when that AI's app is in front (you're
  there) and quiet news posts no notification; `mutedNotice` skips words just notified (`notedLately`).
- Spoken summaries split sentences only at a stop followed by a space (`sentences` in handoffReport.ts: prices, versions,
  e.g., Dr. stay whole).
- Saving what you say (brain tool `save_to`; pure rules `src/shared/places.ts`, store `src/main/places.ts` = places.json):
  `placeKey` ("my quote notes" → "quote"); a remembered place is used at once (a deleted note is forgotten and asked
  again); else `placeOptions` over notes titled with the key (`notesTitled`) and Reminders lists: one clear fit is used
  and remembered, otherwise a `choices` card with `pickPlace` + `preview` (`PlacePickCard`: app logos, "New note: Quotes" /
  "New list: …", "Another note…" lists recent notes on the same card, "Don't save"); IPC `place:pick`, or by voice in
  handleUtterance (numbers, titles, "a new list", "don't save it"). Nothing is written before a pick. The model writes the
  text: loyal and cleaned by default, verbatim on "word for word", polished or with additions only when asked.
- App logos (`components/AppMark.tsx`): the real icon read from the Mac (`appIcon` in index.ts: app.getFileIcon of
  /System/Applications/Notes.app etc., cached; none under WATSON_FAKE_OS) or our own drawing; on place options and the
  message card's app tag.
- Messages with files: `message_person` `files` (paths from `droppedNote`) → `sendIMessageFiles` (copies into
  ~/Pictures/Watson first; AppleScript tagged `-- watson:sendfiles`); WhatsApp can't take files. Pictures show on the Send
  card (`contact.images`, small copies). "my wife / my mom": `relationOf`/`relatedFor` (src/shared/relations.ts) over
  `myRelatedNames()` (the user's own Contacts card, `-- watson:related`); unknown = ask their name and remember it.
- Quick paths (shared/quick.ts): a timer's purpose after its length is its label ("…for 25 minutes for deep work"),
  "a 50 minute focus session" is local, keep-awake ignores a trailing reason ("while I download this"), and `siteFor`
  opens well-known websites ("open YouTube", "open Gmail") when no app has that name. "Record this meeting" = kind
  `meeting`: the call when a call app is open, else the room. Audit script idea: run phrases through every local matcher.
- "Copy it" (`matchCopy`, `copyableText` in shared/quick.ts; quickAction): the panel's text blocks, else the reply, else the
  last history answer, cleaned of Markdown, on the clipboard (`ownClip`), no model call; the reply mentions Handoff
  (Universal Clipboard pastes it on the iPhone). "Write … and copy it" = the model writes, shows, then `type_text` clipboard.
- Watson's face, made yours: settings `faceShell` (cream/white/graphite/sky/mint/rose/gold), `faceHat` (none/beanie/cap/top/
  santa/crown/headphones), `faceExtras` (mustache/lashes/cheeks/bow) → UIState → main.tsx sets html `data-face-shell/-hat/
  -extras` on every window; mascot.css shows the matching parts. All parts are drawn in Mascot.tsx inside `.m-head` (they
  hop/squash with it; the svg may overflow for tall hats); lashes sit on each eye's `m-eyepos` outside the glow but under the
  lid mask (they blink); cheeks on the screen layer; the bow sits on a hat's band when one is on. Today: the face is a
  button (`today-face-tap`: hop / wink / wow / spin, one-shot CSS), the pen (`today-face-pen`, on hover or after a tap) opens
  `FaceEditor` (FaceEditor.tsx: live face, head swatches, hats, extras, eyes, voice characters with ▶, face on/off).
  Review harness: `scripts/look-face.mjs <out>` (every combo at 2×).
- Agents room at twice the detail (Worker.tsx): people and the plant go through `pixelsHD` (each pixel → four half-pixels:
  a darker outline on the far edges, a rim of the screen's colour on the side facing the monitor, a soft top highlight),
  arms get a half-pixel shadow/highlight, and the room has half-pixel details (wallpaper diamonds, wood grain in the
  panelling/desk/floor, two rows of keys, a catchlight in the eye, hair shine, mug sheen, CRT bezel shadow). Shapes and
  animations are unchanged. Zoomed review: scripts/shot-workers.mjs (pages) or a 4× device scale factor.
- Face parts v2 (components/faceParts.tsx): `faceLook.ts` holds the window's chosen head/hat/extras (set from UIState in
  main.tsx); Mascot draws only those (props `shell`/`hat`/`extras` override, for the editor's tiles). Heads: colours plus
  textured `fluffy` (fuzzy rim via feDisplacementMap + fur noise), `rust` (noise blotches, pits, worn steel), `armor`
  (steel sheen, scratches, seam, rivets), `gold` (polished: metal sheen + highlight); textures only when size ≥ 30
  (`rich`). Every hat/extra is `Lit` (shape + gloss gradient; `metal` sheen for gold) with a soft drop shadow, inside the
  head group. Editor options are tiles of Watson wearing each choice (`Tile`; names are tooltips/aria-labels).
- One premium button style (end of styles.css): `--lit-glass`/`--lit-glow` (the live switch's lit glass, accent-tinted) on
  `.btn.primary`, `.send-round.ready`, chosen chips/tiles, copy buttons. The Today pen is small frosted glass.
- Today quality pass: dark glass is the one button look (`--glass-dark`/`--glass-rim`, class `.glass-btn` (+ `.round`, `.on`,
  `.quiet`); `--lit-glass`/`--lit-glow` now point at it with only a faint accent glow). A tap on Watson's face opens `FaceMenu`
  (FaceMenu.tsx: the modes, Edit Watson, All modes; `.today-face-mode` ring = the mode he's in); hover shows the 28 px pen. Voice:
  `matchModeCommand` also takes "<name> mode", "put me in …", "go into …". The Mac's Focuses become views by themselves
  (`syncFocusViews` in shared/today.ts: once per Focus via `syncedFocuses`, never DND/Sleep/Driving…; turns following on); the
  chip says "Sync Focus" only while Watson can't read Focus (Full Disk Access) and the "Make a Focus" link shows only when none
  is known. "Right now" hides itself when nothing runs (Edit still shows it). Card edit bar: − in the corner, name (a reminders
  list picker instead), `.card-actions` = one size toggle (labelled with the size it makes) + up/down. "Add a calendar" goes back
  to where it was opened (`calBack`); the setup's "Your people" scrolls to People with its search open (`find`). Review harness:
  `scripts/look-today.mjs <out>`. The face menu also creates a mode ("Create your own mode": name + what Watson does →
  `saveMode`, then it starts). Calendar sources show real logos (`components/CalLogo.tsx`: Apple Calendar/Outlook = the Mac's
  app icons via IPC `app:icon` → `appIcon`, Google Calendar/iCloud = simple-icons; our own drawing otherwise). The dashboard
  shortcut (`.pill-quick:not(.live)`, `.pair-dash`) has the live talk button's hover glow.
- Notifications on the pill (simple on purpose: one switch + a mute per app; rules in `src/shared/notifyPolicy.ts`, pure,
  tested): `takeNotification` → AI apps go to quiet news, everything else to `showAlert` → `sourceOf` (an app, or a website
  through a browser by the domain in the banner: `SITES` = chat.google.com, Slack, Teams, Gmail, Outlook web, WhatsApp web…)
  → `decide` (settings `alertMode` on/off, `alertMuted` ids `app:<name>`/`site:<domain>`): pops up only people writing
  (chat apps/sites), mail from a person, calendar/reminders; held = system banners, promos, newsletters, unknown websites,
  DND/Sleep/Driving, work chats during another Focus, and while Watson is busy. Held ones still go to "what did I miss" and
  Today. A second note from the same place within 90 s updates the first (`burstLine`: "2 new · Ravi"). `UIState.alert`
  (replaced `chat`) → pill tone `chat` with the source's logo (`AgentMark` `src:<id>|<label>` → `SourceMark`: `alerts:icon` =
  siteIcon / the Mac app's icon, else a letter); a click opens the banner (`notifications.open`), else the site or app.
  Work chats (Google Chat: `workChatOf`/`atWork` in src/shared/workChat.ts) stay 9 s at work (work Focus or the Work view).
  Today: the bell beside the Focus chip opens `NotifyMenu` (one switch = `alertMode`, then a switch per app; off dims the
  list). Apps = those that have sent something (names remembered in `alertLabels`, never words) + Messages/Mail/Calendar;
  IPC `alerts:get|open|mute`, the banners themselves in memory only, 2 h. No Today card.
  Needs "Watch my notifications"; Chrome's own notifications must be on for a site.- People card fills itself (`src/main/topPeople.ts`, pure `src/shared/topPeople.ts`): `/usr/bin/sqlite3 -readonly` on
  ~/Library/Messages/chat.db (Full Disk Access; counts, last time and how many were yours per 1:1 handle, 60 days, never a
  message's words) + one Contacts dump (`-- watson:handles`) → `topPeople` (a person's numbers/addresses add up, two-way
  only, not in Contacts or short codes = left out), sorted Most/Recent (`today.peopleSort`). Pinned people come first, then
  these, 8 in all. A tap → `today:openPerson` → `imessage:<handle>` (handles stay in main; `openableHandle`). No access =
  `.people-allow` (Full Disk Access button). Fake helper: sqlite3 rows, POST `/messagesAccess {readable}`; `__watsonOpened`
  `messages:<id>`.
- Spotify sign-in: while its page is open in the browser, `stepAside()` hides the dashboard and Settings; `comeBack()` shows
  them again (inactive) when the sign-in ends either way. Test seam `__watsonAside` (windows put away).
- Notch + full-screen menu bar: when the bar goes up with the pointer on the notch (`pointerOnNotch`: its resting shape +40 px,
  or anywhere over an open panel), `holdMenubar` keeps `menubarDown` until the pointer has been off it 0.3 s.
- Today header: Focus, notifications and Edit are icon-only circles in `.today-tools` (`.tool-dot`; words in tooltips; the
  Focus name in `data-focus`). For you has no row on the page: `TodayPage` hands its asks to Home (`onSuggestions`), shown as
  `.ask-ideas` above the Ask box only while it's focused and empty (the Brain's daily idea joins them; never a card). The hero is a window-drag area: anything clickable in it
  needs `-webkit-app-region: no-drag` (tests can't feel drag areas).
- Calendar editing: helper `calendar.update {eventId, occ, title?, start?, end?, allDay?, location?, calendar?, span}` /
  `calendar.delete` / `calendar.list` (EventKit; `occ` finds one day of a repeating event; a read-only calendar is an
  error), events carry `id`/`occ`/`editable`/`recurring`, and `EKEventStoreChanged` → `{ev:"calendarChanged"}` →
  `dashboardChanged()`. Linked feeds are read-only. Brain tool `change_calendar_event` (find words + `on`; several matches
  = asks; delete = `host.confirm`; changes read back). Today's Schedule (`Schedule.tsx`, pure parts `shared/eventEdit.ts`:
  `draftOf`/`changeOf` send only what changed, `dayColumns`, `snapMinutes`) is laid out like Calendar's large widget:
  today (red weekday, big date, from just before now, red now line) + the next three days on one hour range (both sides
  the same number of hours, 6–10, 36 px an hour), all-day pills under each day name; a half-width card shows today only
  (container query). `today:events` takes a day count (4 here); Today's other parts use today's events only.
  Click = editor under it, drag = move (15 min steps), lower edge = length, double-click = "New Event" (`addEventAt`).
  IPC `today:updateEvent|deleteEvent|addEvent|calendarList`. Today reloads events via `useReload`. e2e "Calendar on Today".
- Notch motion: a resting notch without a camera has its pill layer pinned to the island's bottom at a fixed depth
  (`.rest-layer` eases top/height; a note's layer never eases height: its measured height drives the island). Hover lets
  go 220 ms after the pointer leaves (`leaveTimer`). Face and words glide (`glideKey`) whenever the words change.
- How you use each AI (`src/shared/agentRole.ts`, pure: `THEMES` = words → theme → role + icon + colour, `roleOf` (3+
  requests, lead ≥34% else "All-rounder"), `pieSlices`, `rolesLine`): `src/main/agentRoles.ts` reads Watson's hand-offs,
  the chat titles last read from the AI's sidebar (agent-chats.json, titles only, 0600, noted in `agent:chats`) and your
  coding sessions at its desk (`CODING_DESK`); IPC `agents:roles`. No model call. Desks show a `.desk-role` tag and the
  computer's title bar a `RoleBadge` (hover = pie, `components/RolePie.tsx`). Watson's turn note gets `rolesNote` (only
  when the words name none of your AIs and 2+ have a role). The computer opens on an Overview (today / this week / coding
  sessions / ≈tokens, the pie, recent chats; every row opens that chat), has one `.ag-close` × on the right and starts
  64 px down (the window's own traffic lights). Don't reuse generic class names (`.compact`, `.ag-x` were taken).
- Dashboard sheets (`.ag-computer`, `.wg-back`, `.r-scrim`, `.brain-backdrop`, `.mw-sheet-back`, menus) are
  `-webkit-app-region: no-drag` with everything inside: the window's drag strips under a sheet otherwise eat clicks on
  a real Mac (tests can't feel it; e2e checks the computed value).
- Voice characters always sound different: `characterVoice` gives Watson the user's own pick and each other character the
  first voice from its list (`voices.male/female`) not already Watson's or an earlier character's (unit test checks
  every voice × gender). Default male voice: `am_puck`.
- Notes widget (iOS-style): params `note` (+ `title`) = one chosen note (`noteForWidget`: full text, `editable` =
  `plainNote` in shared/noteEdit.ts); the gallery's `NotePicker` lists your latest notes. On the dashboard (`TileActions`
  context = live tile) `NoteTile` adds a line (`notes:append` → appendById) or, for a plain note only, edits the whole
  text (`notes:save` → `setNoteText`: refuses non-plain notes, keeps a copy in userData/backups/notes first, last 30).
  Checklists/pictures/links/styles = add-only + Open. Fake helper: n2 plain, n1 has a checklist.
- Close buttons (`.icon-btn`, `.moment-x`, `.sheet-icon.close`, `.wg-close`, `.file-send-close`, `.brain-sheet-close`)
  take clicks 6 px around them (`::after`).
- Mic deadlock (seen live → hotkey): `AVAudioEngineConfigurationChange` observers use `queue: nil` and hop to main with
  `async` (the engine posts synchronously from its own queue while main tears that engine down = both wait forever);
  `rebuildEngine` drops the old engine's observer first. Safety net: a helper request that times out sends `ping`; no
  answer in 4 s = the helper is restarted (`Helper.checkAlive`).
- Reminders tick off with a small celebration (check draws, sparks `.rem-burst`, row glow, strike-through), rows fold away
  via AnimatePresence. Today's event editor is iPhone-style (Cancel / Done, grouped rows, a switch, Delete Event) and
  opens/closes with a height spring (`.ev-wrap`). The widgets card skips widgets that have a card of their own (`ownCards`).
- Today cards: press and hold (480 ms, never on a button/box/event) or right-click = `CardMenu` (Change… = the gallery in
  replace mode via `replaceCard`/`replaceWithWidget`, wide/half, move, Fit to my day, Edit Today, Remove). The corner
  `.card-grip` drags: past ~72% of the row = wide, under ~56% = half; the Schedule's height in hours (`TodayCard.hours`,
  4–12, `setCardHours`; EventsCard `hours`). Drags call the newest handlers (`latest` ref). `setCardList` only touches its
  own card (it used to strip other cards' widget settings).
- Hovered pill/notch words: `.pill-core` is only limited when the note is too long for the widest pill (`noteCapped`);
  limiting every note by `calc(100% − …)` cut the words the instant the pointer arrived (the island hadn't grown) = jump.
- Voice speed (plan mode measured on the owner's M1: Claude Code ready 0.3–0.9 s, first words ~1.5 s on a tiny prompt):
  `prewarmPlan` (claudePlan.ts) keeps ONE Claude Code process started with the next turn's settings (`keyOf`: model,
  system, web search, max turns, tools), waiting on stdin; `Brain.prewarm(spoken)` runs at every `startListening`; a
  turn takes it if the key matches (log "(warm)", plus "first words at"), else starts its own; idle 5 min = stopped,
  `stopPlanWarm` on quit. Claude Code starts MCP servers only after the prompt, so they aren't warmed. Plan mode sends
  only the tools a request may use (`pickPlanTools`, shared/planToolPick.ts: rare = DEFERRED_TOOLS, each with hint words
  over the last 3 messages). Speaker: the first piece may end at a comma once ≥28 chars. A spoken turn whose first
  tool starts says "Let me check." / "On it." if nothing was said 0.7 s in (`fillerSaid`). Live talk ends a turn after
  1.2 s of quiet (dictation 1.8 s; 0.9 s cut people off mid-sentence). A recognizer's "?" never shortens the wait, and
  words that need more (`unfinished`: "without", "closing", "keep"…) wait 2.6 s.
- e2e: "Follow-up: a real question…" and "A follow-up goes into the same Claude chat" fail when run after the voice
  group (Mute/Switch/Hover/Live voice/barge-in/echo/Timer/plan) at HEAD too: order-dependent, not a regression.
- Review fixes (voice): words left empty after echo-stripping ("yeah", "um") re-arm the live idle timer and clear the
  transcript; while a turn is still working between sentences only "stop/wait/cancel/never mind/hold on/no" counts;
  `nospeech` in live talk keeps the call (the idle timer ends it); a late `speak.idle{stopped}` only cancels queued speech
  if Watson didn't stop it itself in the last 1.5 s; live-talk follow-ups use the local quick paths (`local`); muted
  deliveries `touch()` the arbiter; helper `stopGracefully` with nothing heard emits `nospeech`; natural-voice wait 5 s.
- Review fixes (actions): `reminders.list {limit: 0}` = all (addReminders), a list name that matches nothing gives
  nothing (`listKey` loose match); pause/next with no music app open = "Nothing is playing"; "cancel the timer" counts
  timers only; music "I couldn't…" is a failed outcome; "next friday" on a Friday = a week out; complete_reminder `list`
  (ids picked by list; duplicate titles show [list]); add_calendar_event `calendar` (`namedCalendar`, never created) and
  an identical event (title, start ±1 min) is "already on", not added again.
- Review fixes (hand-offs): once the request was seen, a read without it is ignored (another tab); website AIs in a
  group run one after another; the prompt's end is searched to the bottom and prompt lines are dropped if it's folded;
  only finished jobs are trimmed; `handoffLooksRisky` catches "email X …", share/archive/sell/approve/sign, and
  when/do/did only count as a question with "?". Today: corner drag saves size + height together (`onResized`),
  captures the pointer, Schedule hours start from what's shown; Cancel/Esc on a double-click event deletes it.
- Claude Code quits after 3 s with nothing on stdin ("no stdin data received in 3s"): `launch` writes a blank line at
  once, so a pre-warmed run is still there when the request comes (measured: first words 1.0 s after the request,
  10 s after the start). e2e checks it through fake-claude's `waitedMs`.
- A notch's note layer is pinned to the island's bottom (`top: auto; bottom: 0`), so a menu bar deepening the notch
  never slides the words out of it; a long (capped) note's hovered limit is in points from the target width.
- Only list cards have the corner handle (`RESIZABLE` in Today.tsx: events, reminders, inbox, people, done, agents).
- Weather: Open-Meteo gets one quick try (4 s); unreachable (a network that blocks it, seen on the owner's Mac) = wttr.in
  (`fromWttr` in shared/wttr.ts maps its j1 JSON and WWO codes → WeatherData; fixture tests/fixtures/wttr-provo.json; off
  under WATSON_MOCK_DATA). Worst case ~5 s instead of 18 s of retries then "can't reach the internet".
- Notch/pill words: every note's `.pill-core` max-width is in points from the resting width (`restWidth − 28`, music
  excepted: its CSS moves the song for the controls), so hovering or letting go never re-measures or re-centres them;
  `.pill-fade` fades in and out (AnimatePresence). A notch's `y` always springs without bounce (the grow spring overshot
  the screen's edge when the hotkey brought a hidden notch down).
- e2e order: "Notch style" / "Now playing in the notch" fail after the Hide scenarios, and "Particle orb" needs the Brain
  scenarios first; each passes in its own slice.
- Math: show_panel `graph` block (functions in x, `x` range, marked `points`) drawn by `components/Graph.tsx` from
  `shared/graph.ts` (`compile`: a recursive-descent reader, never eval — + − × ÷ ^, implicit ×, sin…ln/log/exp/sqrt/abs,
  pi/e, "y =", a little LaTeX; `sample` breaks at asymptotes, y range = middle 96%; `ticks`). Labels avoid each other
  (`placeLabels`). zod refuses an unreadable formula so the model hears why. System prompt: formulas in LaTeX in text
  blocks, numbered steps, a graph when it helps, plain words aloud. On the Claude plan homework/math/general questions
  are answered by Watson itself (no `ask_free` tool, no `tryFreeAnswer`): faster and typeset. e2e "Math: …".
- Watson on the side (`src/main/companion.ts`, `Companion.tsx`, window `#companion`): the panel's pop-out button
  (`.pop-out`) → `companion:open`: a real frameless window (rounded, shadow, resizable from any edge, header =
  `-webkit-app-region: drag`, floating, all Spaces) that grows out of the notch rect (`pillAnchorOnScreen`) to its last
  spot on that display (companion.json) or a tall panel on the right; "Back to the notch" / Esc → `companion:back`
  (flies into the notch rect, hides, `expanded` again). `UIState.companion` keeps the island a pill (compact while
  listening; an OK card still opens in the notch). It shows the last 8 history turns (with their blocks) and the live
  turn (transcript, reply, panel), plus an ask box and the mic; history is sent to it too. e2e in "Math: …".
- AI roles count every coding session of the last 30 days (`codingHistory` in codingAgents.ts: log file dates only,
  cached 10 min; Claude Code → Claude, Codex → ChatGPT…) as one weighted `code` sample; `AgentRole.sources` {coding,
  chats, watson} drives "Last 30 days: …" in the pie pop-up and the computer's `SourcesBar`.
- Status touches (borrowed effects, our own look): the face carries a corner `StatusBadge` (`badge` prop on the pill's
  Mascots; `BADGE` in shared/mascot.ts: wait = working dots, ok = "!", done = check, error = x; one-shot pop, still after).
  `.light-spill` (Light.tsx) = a dotted frosted glow spilling out under the island: a mint flash on done, red on error,
  blue on notice, steady amber while a card waits. AirPods peeks show `BatteryBars` (components/Readouts.tsx); a timer
  peek in the notch shows its time as LED dots (`DotClock`, 5×7 font in src/shared/dotMatrix.ts, `clockIn`).
- Final audit: Today's Delete Event goes through `confirm()` (the card shows at the top of the dashboard, `.needs-you`);
  only an event made there by a double-click and not yet kept (`madeOnToday`) is taken out without one. Schedule's day
  wrapper is `.sched-day` (`.cal-day` is the calendar widget's big date). A Notes widget edits only notes that fit
  (`NOTE_MAX`); note backups prune oldest by time. `codingHistory` counts in the background (last value at once).
  Watson on the side still opens the notch's panel for errors, notices and cards left waiting after a turn.
- Toolbox (setting `toolboxHotkey`, default ⌥T = `Alt+T` (two keys; a saved `Control+Alt+T` migrates): free in macOS, clear of the talk
  keys and ⌃⌘V; Settings → Advanced → Shortcuts; menu item "Toolbox" in `watsonMenu`): `toggleToolbox` (index.ts) sets
  `UIState.toolbox` → island mode `toolbox` (`modeOf`, before tucked/held; a card, a ringing timer or a non-idle phase wins),
  a `layer()` in Overlay.tsx with `Toolbox.tsx` (640 wide, fixed 184 px body so tabs never resize the island). Tabs: Home
  (now playing + controls, first AI at work, weather via `dashPreview('weather')`, clock + next event), AI work (`aiItems`:
  live hand-offs, Stop = `toolbox:stopJob` → `Delegations.stopJob` (cancelJob, else stops waiting; never the user's coding
  agents), then working coding sessions, last 3 steps), Alerts (`alerts:get`, chips per place, 12 h dot timeline, a row →
  `openAlert`), Clipboard (`toolbox:clips`, chips All/Text/Links, copy back = `toolbox:copyClip` with `ownClip`), Shelf
  (`s.shelf`, images/documents, drag out = `shelf:drag`), Reminders (`todayReminders`/`completeReminder`), Notes
  (`notesRecent` → `noteShow`), Timer (`toolbox:timer` 5/10/25, cancel). Pure rules `src/shared/toolbox.ts` (tests/toolbox.test.ts).
  ←/→ and 1–8 switch (focus follows), Esc closes only the toolbox (global Esc held while open), the shortcut again, the
  talk hotkey, a dismiss or clicking away close it; last tab in memory. No model call. e2e "Toolbox: …" (`__watsonToolbox`,
  140–148-toolbox-*.png).
- Album art (`src/main/albumArt.ts`): on each new song (`noteSong`, 600 ms debounce) `refreshCover` keeps one 300 px JPEG
  (userData/album-art.jpg: Spotify's `artwork url` fetched only from scdn/spotifycdn over https; Music's artwork bytes via
  AppleScript `-- watson:albumart`) plus last-song.json → `UIState.lastSong` ({app,title,artist,art}); the picture itself only
  through IPC `music:art` (a data URL), never in the state. The toolbox's music card shows now playing, else the last song,
  always with its cover (`useCover(art)`). Fake OS: a drawn gradient.
- Toolbox look: quiet on purpose. Tabs have no track; hover = the pill's quick-button glow; the open tab is a faint
  rgba(.1) fill with its label; counts are plain numbers. Buttons are `.tb-btn` (28 px round, same glow on hover; `.main`,
  `.wide`, `.small`); cards one rgba(.045) surface. Nothing inside may overflow sideways (e2e lists offenders).
- Toolbox Calendar (tab 7, replaced Notes): month grid (`monthCells`/`busyDays` in shared/toolbox.ts, ‹ › and Today) and
  the picked day's events (IPC `toolbox:month` = `getCalendar` for that month, deduped), opened on what's on now/next.
  Video calls: `meetingLink` (src/shared/meeting.ts: https Zoom/Meet/Teams/Webex/Whereby/FaceTime/Around/Slack huddle/
  Discord rooms only, never an agenda doc) from the event's URL, place or notes (helper `eventDict` adds `url` and up to 6
  `links` found in notes; ics.ts reads URL/DESCRIPTION) → `CalEvent.join`; `joinWindow` = live / within 15 min → Join
  (`ui:openExternal`, recorded as `url:` in `__watsonOpened` under WATSON_FAKE_OS). Fake helper POST `/event` (seconds;
  `{remove: id}`).
- AI approvals read like a permission sheet (`ApprovalCard` in widgets/AgentAsk.tsx): logo, AI, its task (`AgentAsk.task` =
  the chat's title, else the request's first line), a "Needs you" badge, the command it wants to run (`askCommand`:
  `code`, a "$ …" line or a shell-command line → `AgentAsk.command`), "Open in <AI>" (`openAgent`), and the AI's own
  buttons (`buttonTone`: deny quiet first, the narrowest allow filled). One click presses that exact label (hash-bound,
  `approvalStillShown` re-checked first); "Or say “OK” or “deny”" starts a listen (`parseAskAnswer`).

- Teleprompter (`UIState.prompter` {v, title}; island mode `prompter`, 680 wide, after the toolbox in `modeOf`; `Prompter.tsx`,
  pure rules `src/shared/prompter.ts`: `parseScript` = Markdown headings → sections (else blank-line paragraphs "Part n"),
  lines wrapped by measured width never inside a word, `timeline`/`timeAt`/`posAt` at `BASE_WPM` 140 × speed, `restPos` = a
  line centred on the reading line, `jumpSection`, `stepSpeed` 0.5–3 in tenths; tests/prompter.test.ts). A rAF loop only
  while playing sets one transform + `--pos` (the lines' fades are CSS calc), Reduce Motion steps by line. Space, ↑/↓,
  ←/→, R; the wheel scrolls by hand and pauses; never starts by itself; Esc (overlay) closes only it, no global Esc (a call
  app keeps its Esc) and clicking away doesn't close it. Speed = setting `prompterSpeed` (`prompter:speed`, updateSettings).
  Sources, no model call: brain tool `teleprompter {text?, note?}` (deferred; plan hint words), quick path `matchPrompter`
  (open / "…with my X note" / close; nothing spoken), `watsonMenu` item. Note = `readNoteText` (exact title, else newest
  match, whole plaintext). Last script in userData/prompter.json (0600, `src/main/prompter.ts`); logs never the words.
  While open: `attentionNow` treats it like a held card (only `urgent` goes ahead, `syncAttention` on close), no pill
  hover buttons, Hide closes it. e2e "Teleprompter: …" (`__watsonPrompter(text | false)`, 150–152-prompter*.png).
- Spoken temperatures: `spokenUnits` (src/shared/spokenUnits.ts) in `speakSentence` turns "45°F", "45 °F", "45 degrees F",
  "-3°C" into "45 degrees" / "minus 3 degrees" before any voice; the unit letter is never read out.
- Toolbox weather card: like the Mac's widget (sky gradient from `skyOf` + day/night as `data-sky`/`data-day`, place, a
  big light temperature, icon, `skyLabel`, "H:73° L:59°").
- Toolbox Home cards move: press and hold one (380 ms, never on a button) then drag sideways (`useCardDrag` in
  Toolbox.tsx: DOM transforms only while dragging, the others slide to make room, kept inside the row; release settles
  it, Esc puts it back and never closes the toolbox (Overlay's Esc skips while `.tb-home.arranging`)). Order = setting
  `toolboxCards` (`cardOrder`/`moveCard`/`nearestSlot` in shared/toolbox.ts). Under a camera notch the tabs start below
  `cap` (e2e checks with `__watsonHousing`).
- "Hey Watson" carried into a request: the recognizer often rewrites the wake words in a later guess ("He wasn't …"),
  which no longer matches the phrase. Helper `afterWake` then drops as many words as the phrase had (never returns the
  whole text), and main runs `withoutWake` (shared/heardText.ts, tested) on every partial and the final of an adopted
  wake listen (`adoptedWake`); nothing left = nothing heard.
- Spotify Web API play: waits up to 15 s for a device after `open -g`, transfers playback to an inactive device first,
  then reads back; loaded but paused = presses play (AppleScript on the Mac app, then the API). `pickResult` skips
  trailers/teasers unless asked. "Playing" from the apps' broadcast is checked (`verifyNowPlaying`: player state and a
  moving position, 2.5 s after, then every 30 s while playing), so the notch's bars never dance over silence. Now playing
  reads with no duration (podcasts loading) are 0, and the card hides its times (no NaN).
- Conversation → side: the header's `.chat-pop` sends `companionOpen(rect of .home-main on screen)`; the side window
  starts over the chat (motion `lift`, lit edge), the dashboard folds into the notch, and the window glides to its spot
  (`Companion.glide`: our own eased frame steps, 8 ms; `easeLift`/`easeGrow`/`easeBack`, no bounce; Reduce Motion =
  instant). Back: `leave` blurs the words into black, then it shrinks into the notch. The page's parts are in
  `.cp[data-motion]` CSS (one-shot only). Today's "Added" badge is its own `.rem-fresh` (the title's ::after is the
  strike-through line).
- Reminder dates (`src/shared/reminderDue.ts`, pure, tested): `parseDueText` reads a time from typed words ("call the bank
  tomorrow at 5pm" → title + due; a passed time with no date = tomorrow), `quickDues` (Later today / Tonight / Tomorrow / This
  weekend / Next week), `dueLabel`, `matchRemind` (voice fast path in `quickAction`: "remind me to X at 6" → `addReminders`,
  no model call, said "Okay, I'll remind you …" via `spokenWhen`; lists, places and repeats go to the model). Today's
  reminders card: the add box shows the read date as a chip, a calendar button opens `DuePicker` (DuePicker.tsx: quick
  picks, date + time with an "At a time" switch, No date, Cancel; it scrolls the page clear of the Ask box once opened);
  a row's date is a button (`.rem-when`, "Add date" on hover takes no room otherwise) → IPC `today:setReminderDue` →
  helper `reminders.setDue {reminderId, due}`.
- Helper requests: never pass a record's id as `id`: `Helper.request` writes the request id over it. Reminders use
  `reminderId` (`reminders.setDue`, `reminders.complete`, which until then had silently fallen back to the title), events
  `eventId`.
- Speech is never clipped: the helper's player callbacks use `.dataPlayedBack` (the old consumed-callback ended a sentence
  before its last syllable played) and a cold output engine gets 120 ms of silence first. Live caption: `speak.start {id}`
  sets `UIState.saying {text, at, ms}` (the sentence being said; `sayMs` ≈ 3.1 words/s, a touch ahead of the voice), the
  overlay shows it with `SpokenLine` (components/Words.tsx: words revealed over `ms`) in a bottom-pinned `.caption.live`
  (newest line always visible, older lines fade at the top); cleared on idle/stop. After an answer in live talk the
  listening placeholder says "Your turn…".
- Hearing: spoken turns carry a note that the words came through speech recognition (read misheard words by sound; on
  the message, not the cached prompt). Recognizer: `contextualStrings` (names first, up to 100) include Today's people;
  `taskHint = .dictation` for real listens.
- Island size and motion (Atoll study: ideas and numbers only, GPL code never copied): a notch without a camera housing rests
  `NOTCH_REST` 150 wide (hover 162, peek 260) and as deep as the menu bar (`notchDepth(layout.bar)`: 18–44, else 32; hover +4;
  face `notchFace`). Corners `NOTCH_RADIUS` in Overlay.tsx (rest 14, hover 15, compact 22, open 24; shoulders `--notch-sh`
  6 → 16 px, which the light's shoulder rings follow). Open/close = `OPEN` spring 0.42 s no bounce, pill→pill hover changes
  = `HOVER` (small bounce), Reduce Motion = `QUIET` 0.15 s ease.
- Music note: `SongCover` (components/Cover.tsx; `useCover` shared with the toolbox) shows the album art when `lastSong` is the
  song playing, else the app mark; bigger on hover. Controls read back the real state (`music.onControl` → `readBackMusic`,
  350/1100 ms; skipped under WATSON_FAKE_OS); pause/next never launch an app (`if application … is running`); the Today
  now-playing card reloads on the same state.
- OK cards (`ConfirmCard`): one answer per card (`answered`; reset when a new hash arrives), Cancel and the action are equal
  34 px buttons on the right, Edit on the left. The side window (`Companion`) grows from and folds into the resting notch's
  real size (`notchWidths(housing).rest` × `notchDepth(bar).rest`, via `pillAnchorOnScreen`).
- Bug audit (Dec): past turns drop cards that only made sense live (`pastBlocks` in shared/waiting.ts: open asks, choices,
  setup; kept while still the live panel) in Home and the side window. A quick path or a `later()` result supersedes a turn
  still answering (`supersedeTurn`; `quickSeq` stops a stale `later()` from landing over a newer turn); quick paths are
  skipped while a mode is on (the mode decides). Outcomes: `ACTING` covers message/send_later/save_to/music/type_text/
  fill_form/spreadsheet/menu_command, minus reads (`onlyReads`); tool errors are masked with `withoutSecrets`. Notes appends
  (`appendLines`) re-read the note after a timeout and never add twice. `UIState.onPlan` hides the API cost on the plan.
  Hand-offs: a stopped job never finishes or gets watched (`called`); `carriesResult` keeps "Looking at it, you're free
  Tuesday" from counting as progress; `AND_IF_ACT` ("…and if it passes, merge it") and a later imperative sentence after a
  question need the Send card; `findReply` also finds the prompt by its first line (`shortFirst`). Reminder words: "tonight
  at 7" / "this evening at 8" = PM, "tomorrow morning at 9" = AM; short weekdays only after on/by/this/next ("sat" in "SAT
  prep" is no date). `calculate` leaves "3/4", "2024-25" and 1-800 numbers alone. Today/Toolbox boxes keep the words until
  the add succeeds, ignore a double Enter and IME Enter.
- Notch in proportion to the Mac (`src/shared/notchSize.ts`): `notchBase(layout)` = the camera housing's own depth
  (`layout.housingDepth`, the safe-area top, never grown by a lowered full-screen menu bar), else the menu bar's.
  `notchWidths(housing, depth)`: wings `NOTCH_WING × depth/32` (44 at 32 pt), peek wings likewise; without a housing
  rest = depth × 6.25 (150 for a 24 pt bar, 140–210; unknown depth = 150). `notchCorners(depth)`: lower corners 0.44 ×
  depth (14 at 32), hover +1, compact 0.69, open 0.75, shoulders 0.19 (6) / 0.5 open, passed to CSS as `--sh-rest`/
  `--sh-open` (→ `--notch-sh`) and the real notch's slot inset `--pair-pad` (radius − 14). Overlay, the dashboard tab
  (Home.tsx) and the side window's anchor all use these.
- e2e `scenario(name, fn, { limit })`: 75 s by default; the long "Today: a workspace of cards" walk-through gets 180 s (it
  passed with more time; it was never stuck). Brain scenarios set up their own facts (`brainFacts`), so `ONLY=brain` works.
- Never style `::-webkit-scrollbar` globally: on macOS it turns the thin overlay scrollbars into permanent ones that take
  room in every scroll area (the bright default track only shows on Linux). Editing Today hides the Schedule's calendar
  dots (the card's edit bar sits there).
- Pill size on big displays (`pillScale` in src/shared/pillScale.ts: 1 up to 1600 pt wide, 1.15 at 2560+): the overlay's
  page is zoomed (`setZoomFactor`) and its window grows by the same factor (`layout.scale`; the renderer divides
  `centerX` by it); EDGE/PILL_H math in main multiplies by `scaleNow()`. A notch stays 1 (it follows the Mac's own).
  Size changes go through `setOverlayBounds` (a fixed-size window ignores a new size on Linux otherwise). Tests stay at
  1 unless `__watsonPillScale(k)` says.
- Little surprises (setting `delight`, on; Settings → On the pill; rules in src/shared/delight.ts, tested): `delight(trick,
  line?)` in index.ts sets `UIState.trick {kind, at}` (cheer/blush/yawn, cleared after `TRICK_MS`) and maybe a pill note
  (`flashPill('delight')`, Sparkle icon). Triggers: a Focus timer ends (cheer; notification `focusLine`), Today's last
  reminder due today ticked off (`window.watson.allDone()` → `delight:allDone`, "All done for today ✨"), a thank-you on
  its own (`isThanks` in handleUtterance → blush), the day's first hello on a holiday (`holidayLine`) or a streak milestone
  (`streakDays`/`streakCheer`, once a day via presence.json `streakCheeredOn`). The page alone: `holidayHat` (Christmas
  week / New Year, only with no hat chosen, in main.tsx `applyLook`) and a late-night yawn when the pointer comes by
  (`lateNight`, once an hour, Overlay). Mascot `trick` prop: one-shot CSS (`data-trick`, `.m-sparkles`, `.m-blush`,
  `.m-zz`); Reduce Motion drops the movement. No model call; nothing moves after it plays. e2e "Little surprises: …".
- Scripture covers every standard work: `OTHER_BOOKS` (ot/nt/dc-testament/pgp slugs) next to `BOOK_OF_MORMON` in
  src/shared/scripture.ts; `chapterPath(book, ch)` builds the site path ("dc-testament/dc/5"); "D&C", "First Corinthians",
  "Psalm" and a trailing "Bible" are read. Today's pick stays in the Book of Mormon. Tool `scripture` → `scriptureVerse`.
- AIs whose Mac app is missing (`reconcileInstalled` in shared/aiApps.ts, run on helper ready) go to their other installed
  app or their website; a website the user chose stays.
- A failure shown to the user uses only the first sentence of its reason (`userWhy` in shared/outcomes.ts): tool results
  carry notes for the model ("Tell the user…", "never add these again"). "playing"/"started" count as success claims.
- Linked calendar failures log `HTTP <status>` or `network`, never the address (it holds the private key).
- Spotify with the connection: Web API search, then the Mac app plays the URI itself (`playOnMac` in spotifyApi.ts:
  `open -j -g -b com.spotify.client` when it isn't running, `play track`, read back by URI). No window, no Premium. The
  Web API play command is used only when another device is the active one. The no-connection path (`spotify.searchPlay`)
  hides Spotify again after pressing Play if it was hidden or not open.
- Live talk flow: `mic.hold {on}` (sent by `syncMicHold` whenever `liveTalk` changes) keeps the helper's mic with echo
  cancellation up between turns, so a reply right after Watson finishes isn't cut by a ~1 s engine rebuild. A follow-up
  that's clearly addressed (`ADDRESSED`) gets "One sec." after `LIVE_FILLER_MS` (1.8 s) with no words yet, and the tool
  filler too. "Thanks"/"bye" end a call with "Anytime."/"Bye for now." (`BYE_WARM`); "no"/"nothing"/"thanks" after a
  real question go to the model. `goIdle` logs "live talk ended (<caller>)".
- "Play X" said on its own (`matchPlay` in shared/quick.ts: songs, "the album …", "my … playlist", "songs by …"; not
  videos, games or "on YouTube") goes straight to `playSpotifyNow` (index.ts) with no model call when the music app is
  Spotify. `playSpotifyNow` first sends helper `front.guard {bundleId, seconds}`: for those seconds, if Spotify comes to the
  front, the app you were in is activated again and Spotify hidden if it was out of sight.
- Music dips to 60% (`duckMusic`), never silenced, only while the mic listens, Watson speaks or live talk is on
  (`syncMusicDuck`; the typing box and a typed request leave it alone: a third sounded muted to the owner); `syncMacMute` mutes the Mac for dictation only when no song is playing.
- "Hey Watson" over music: `syncWakeMusic` sends helper `wake.music {on}` while a song plays; the gate then opens wake
  recognition straight away and keeps it open (`gateBypass`), since a voice is never 5× louder than a song.
- Second language (`speechLocale2`, Settings → Voice → Also understand): helper runs a second recognizer (`startAlt`) on the
  same audio; at the end both finals are awaited ≤0.8 s (`settling`) and the one with the higher average segment confidence
  wins (+0.08 margin); the final carries `lang`. Spoken sentences in another language (`looksForeign` in shared/language.ts)
  skip the English-only natural voice; the helper's `voiceFor` picks that language's most natural Mac voice
  (NLLanguageRecognizer). The system prompt says to answer in the user's language.
- Island closing uses `CLOSE` (spring 0.5 s, bounce 0.14); leaving views shrink to 0.94 and blur over 0.24 s; a notch
  hiding into the edge has bounce 0.08.
- Closing into a note never bounces: a notch's close, and any close into a pill with words, use `NOTCH_CLOSE` (0.48 s,
  bounce 0; the settle past the note's size read as a jump). The pointer still where the panel was doesn't count as a
  hover (`hoverArmed`, re-armed by a mouse move over the island): it used to land on the wider hovered note, then narrow
  again when the pointer left. `useMeasuredHeight` reads a new layer's `offsetHeight` at once (the observer was a frame
  late, so the close had two targets). e2e "Motion: a notch closing into a note…".
- Watson's face stays alive (Mascot.tsx): in every quiet mood (not listen/think/speak/sleep/error) a timer picks, every
  ~2–6 s, a blink, a double blink, a slow breath (`data-life='breath'` on the outer `.m-life` group), a glance (`peek`) or
  a small tilt; with music a four-beat side-to-side bob. Short CSS transitions only, nothing endless. Taps escalate within
  1.6 s: squash (`data-poke='1'`), boing with wide eyes (2), dizzy spin with swirling eyes (3). Off when `still`.
- Pill notes dismissed with × are dropped before the music check (`liveItems(s, now, hidden)`), so putting away
  "Claude working" brings the song and its controls back.
- YouTube by voice (`matchVideo` in shared/video.ts, no model call; tool `youtube` action `control` for other wordings):
  "skip 20 seconds", "go back 10", "pause the video", "next video", "1.5 speed", "restart the video". `controlVideo`
  (src/main/tools/video.ts) finds a YouTube tab in Chrome then Safari (front tab first) and runs `videoScript` on its
  <video> via AppleScript (`execute javascript` / `do JavaScript`); if the browser refuses JavaScript from Apple Events,
  YouTube's keys go to that browser's process only (helper `keys.send`, a fixed list of key codes, `postToPid`). A bare
  "pause"/"resume" with no song goes to the video. `matchPlay` leaves "the TED one"/"the second one" to the model.
  e2e records commands in `__watsonVideo`.
- Listening wave (`Bars` in components/Orb.tsx, class `.bars`): a 60×22 canvas of three dotted sine waves (accent, violet,
  white), tapered at the ends, nearly flat in silence; each x takes its height from the helper's seven bands (low → high
  across the width) times the level, fast attack, slow release. Drawn by requestAnimationFrame only while mounted.
- Files without aiming: the drop watch (`startDropWatch`) opens the zone within 260 px of the top (±260 px around the
  island; 330/340 once open), well before the screen edge where macOS slides menu bars and tabs down; the zone is 112 px
  tall, and while it's open the whole overlay window catches the drop (`dropIn`, side = which half of the island).
- Files and pictures in the Conversation box and Watson on the side (`useAttach`/`AttachChips` in renderer/Attach.tsx):
  drop anywhere on the page or paste (⌘V) a picture; chips with ×; sent with `askFiles(text, paths)` → `droppedForTurn`
  like a drop on the notch. A thumbnail drag with no file uses `lastScreenshot()` (saved in the last 3 min).
- Clicks: every Watson window has `acceptFirstMouse` (the first click on a window that isn't in front does what it was
  aimed at), and anything clickable inside `.home-frame/.home/.cp/.settings` is `-webkit-app-region: no-drag`.
- Toolbox: tabs home/ai/alerts/clipboard/shelf/reminders/calendar/timer/prompter (1–9). AI work shows `recentAi` (finished
  hand-offs and coding sessions) when nothing runs, and the last two under live work. Shelf: empty = a drop target, Add
  files… (`shelf:pick`, the Mac's Open panel) and `KEEP_HANDY` chips (Resume, Passport…); files have × and the card a
  Clear. Timer: a dial (soonest timer, or the length to start with − / +), `TIMER_PRESETS`, Focus/Break. Prompter: edit
  the last script (`prompter:last`) and Start (`prompter:start`). A notch never draws the pill's top highlight (no line).
  Option + Command tapped alone opens it (helper `ComboKey`, `combo.watch`, Input Monitoring; setting `toolboxOptCmd`).
- Surprises: every 10 min, when idle with nothing on screen (not hidden, no Focus, not recording), at most one per 75 min
  and by an 18 % chance (`surpriseOk`), the face plays `pickSurprise`: wink, peekaboo, spin or (with a soft chirp) a dance.
- Audit fixes (Dec 4): video keys only when the YouTube tab is the front window's tab (`nojs|front`), never a guessed
  pause/play toggle, and the reply says the seconds really moved; a bare "rewind 30" with no YouTube goes to the model
  (`skipVideoFor`); `matchPlay` ignores "listen to me", "play along", "put on my jacket"; a final heard in the second
  language (`e.lang`) isn't merged with the main recognizer's partials; quick paths clear `droppedForTurn`;
  `playOnMac` returns at once when Spotify isn't installed; `front.guard` bounces back once and leaves a visible Spotify
  window alone; Attach ignores drops another target handled (`defaultPrevented`); the overlay's window drop side uses
  page pixels (`/ layout.scale`); the Prompter tab keeps its draft (`prompterDraft`) and Esc in it doesn't close the
  toolbox; the shelf's Clear asks first; the big notch shadow is only for panel/toolbox/prompter; a second language equal
  to the new main one is cleared; Spotify status refreshes after a Client ID change (`SPOTIFY_CHANGED`).
- Second AI accounts (`ai_account` tool → `accountAgent` in shared/aiApps.ts): "ChatGPT (work)" = AgentTarget with
  `account` (email or domain), id `chatgpt-work`, aliases "my work ChatGPT"…; never folded or reconciled into the main
  agent. Hand-offs to it run in Chrome in the background (`chromeAsk` in src/main/chromeChat.ts): the chatgpt.com tab whose
  session (`/api/auth/session`) is that account, a sidebar chat by title (`chat_title` on `delegate`) or a new chat, text
  set and Send clicked by page script, the answer read when the Stop button is gone; a window comes forward only to sign
  in. Needs Chrome's View → Developer → Allow JavaScript from Apple Events (said when off). `via_connected_ai` picks the
  agent whose account the request names (`agentForAccount`). e2e: `__watsonChrome`.
- `cancel_pending` tool (host.cancelPending): calls off Send cards, chat picks and untyped hand-offs at once ("wrong
  ChatGPT"). The system prompt: never stop at "I can't" (offer the closest thing or the step that makes it possible), and
  ask which account when an AI has several and it's unclear or a named chat isn't found.
- Spotify device: `music` action `device` → `spotifyTransfer(name)` (Web API transfer; Premium; lists the speakers it sees).
- Capture routines (shared/capture.ts, index.ts "Capture routines"): automation action `capture` (value = CaptureSpec:
  title, question, agent, chat?, instruction). At its time, in a quiet moment, the question with a `captureOffer` block
  (Yes / Not today; IPC `capture:answer`); Yes → a 12 s-silence review listen whose final goes to `processCapture` (not the
  draft): the agent (Chrome account, CLI/API, else `brain.oneShot`) writes it up from `capturePrompt`, `approve()` shows
  the text (editable, button Copy), Copy → clipboard. `maybeOfferRoutine` after a model turn: a write-up request (`REPORT`)
  on 2+ days in 3 weeks → offer once (`captureOffered`) at the median time, weekdays when all were. The automation tool
  creates one by voice (`do: 'capture'`, ai, chat, instruction). e2e seam `__watsonCapture(spec)`.
- A click on the resting notch/pill opens the typing box ("Ask me anything…", `openComposer`; setting `clickOpens`
  'type' default | 'talk'); the hotkeys still talk at once. The box's mic (`ui:dictate`) listens with `hold` (30 s
  silence) and Enter while it's on (`ui:dictateSend`) stops it and sends typed + heard words together
  (`sendAfterFinal`). e2e scenarios talk by clicking the pill, so `reset()` sets clickOpens 'talk' once.
- Instant listening: `listen.start` carries `echo` (live talk, Watson speaking, or a watch listen); a plain request
  starts on the already-running plain mic (`ensureEngine(idle: true)`) instead of a ~1.5 s rebuild with echo
  cancellation that lost the first words.
- `ask_choices` tool: one short question said aloud, 2–4 answers on a `choices` card (each `say` = its title, sent back
  as the user's next words; in live talk they can just say it). `read_selection` (deferred): helper `ax.selection`
  (read-only AXSelectedText of the app the user was in) → reword/fix/translate → `type_text` replaces it.
- Whole documents: helper `doc.text {bundleId, limit}` (read-only) reads the file behind the front window's AXDocument
  (PDF via PDFKit, every page tagged [Page n]; txt/md/html; rtf/docx via NSAttributedString), ≤120k chars; `lookAt`
  tries it first (no screenshot asked, not a named web page) and asks for a presentable summary with what to watch for.
- Copy: `CardCopy` (widgets/Blocks.tsx) in the corner of text cards (≥60 chars) and on hover of long Conversation
  replies (≥140), copying `copyableText` (no Markdown marks).
- Vault (shared/vault.ts rules, src/main/vault.ts storage): ID numbers (SSN, passport number/expiry, driver's license
  number/expiry, date of birth, EIN, ITIN). An ID document added to the shelf (`ID_DOC` by name, or a Keep handy chip)
  gets an offer (`offerVault`, a `captureOffer` block id `vault-…`); Yes → helper `pdf.text` (PDFKit text, Vision for
  scanned pages, ≤12 pages) or `ocr.file` → `findIds` (MRZ, labelled SSN/DL/DOB/EIN/ITIN; masked numbers skipped) →
  `approve()` card with every value in full ("Label: value" lines, editable) → `fromLines` → `vaultSet` (safeStorage,
  vault.json 0600; memory under WATSON_FAKE_OS). Forms: `vaultFields` = empty non-secure fields whose label maps
  (`vaultKeyFor`) to a kept value; on `fill_form` fill, a confirm card shows "Label → •••• 1234" (`masked`) and Watson
  types them itself; the model only ever gets labels ("Filled from the user's vault"). Tool `vault` (deferred): list
  (masked) / remove / read_shelf. Settings → Your vault: masked rows, Show (6 s, the user's own screen), Remove (asks).
  Passwords and card numbers stay the user's. e2e: `__watsonVault(paths)`, fake `pdf.text`, POST `/formField`.
- The toolbox stays open when the overlay loses focus (only Esc, its ×, the shortcut again, the talk shortcut or a dismiss
  close it), and `atRest` (veil.ts) counts the toolbox and the teleprompter, so a hidden Watson comes down for them and
  hides again when they close. e2e "Toolbox when hidden…".
- ID documents read fast: helper `pdf.text {codes}` draws scanned pages with Core Graphics (`drawPDFPage`, ≤2,200 px,
  ≤4 pages; PDFKit's `thumbnail` took ~30 s a page) and `ocr.file {codes}` reads a photo at ≤2,600 px; `codes` = Vision
  accurate without language correction (it "corrected" codes into words). Vault keys include green cards (`a_number`
  "USCIS number (A-number)", `green_card_number`, `green_card_expiry`). Errors are said in plain words (`docName` drops
  the extension) and `spokenUnits` never says a file extension, a path ("that file") or a command name before
  "timed out/failed".
- The pill's "N on the shelf" shows for 5 s after something is added (`shelfAt`, counted apart since the shelf changes
  its list in place), then goes; the shelf lives in the toolbox.
- Personal agent (setting `partnerAgent`: none/duet/dots/grok/muse; `src/shared/partner.ts` pure + tests/partner.test.ts):
  two doors in the notch. Watson's face (`faceDoor` in Overlay.tsx, notch or a pill with words; the plain resting circle
  still talks) → `watson:panel` → `toggleWatsonPanel` = the companion window hung under the notch (`Companion.open(_,
  hang)`, `isHung`, `rehang`; moving it by hand makes it a normal side window). The agent's logo (`PartnerDoor`) →
  `partner:toggle` → `PartnerPanel` (src/main/partnerPanel.ts): a frameless window with `#partner` (`PartnerBar.tsx`, 46 px)
  over a `WebContentsView` of the agent's site in `persist:partner-<id>` (no permissions/downloads; links outside
  `staysInPanel` open in the browser; no UA tricks; dropped after 10 min hidden). `hangRects` places one centred or both
  side by side (`placeDoors`). Text crosses only on a button: `handToPartner` (typed words, else the last answer,
  `withoutSecrets`) → `fill` focuses the page's message box and `insertText`s, never Enter; `askWatsonAboutSelection`
  reads only `getSelection()` → `companion:draft`. `partnerLine` (settings-only) in the system prompt: the agent for
  email/research/bookings/its accounts, Watson for the Mac. `UIState.partner`. e2e "Personal agent: …" (mock `/partner`,
  `WATSON_PARTNER_URL`, seam `__watsonPartner`). Dots lives in ChatGPT (chatgpt.com), Muse at muse.ai: check the exact
  pages on the real Mac.
- Personal agent, round 2: real logos in `AgentMark` (OpenAI's mark drawn from its outline for ChatGPT/Dots; Meta AI =
  `siMetaai`; Claude Duet and Grok Bot = their app icons drawn in `DUET_DRAW`/`GROKBOT_DRAW`; Grok = grok.com's icon, drawn
  `GROK` fallback offline). `Partner.tint`/`pitch`; grok is named "Grok Bot". No double work: with a partner,
  `PARTNER_DOES_TOOLS` (mail_triage, mail_draft, via_connected_ai) leave the tools and `hand_to_agent` (→ `host.handToAgent`
  → `handToPartner`: fill, never Send; no box = clipboard) takes over; the prompt routes email/research/bookings/online
  accounts there. Setup step `agent` (only when `notch`, after `apps`; options carry `mark`). Door/bar motion: `door-wake`
  on open, `door-hop` on `partner.handedAt`, bar "Typed in · press Send" on `partner:motion` 'typed', a loading sweep only
  while loading. Buddy (`src/shared/buddy.ts`, `components/Buddy.tsx`, setting `partnerLooks` by agent, `cleanLook` on
  read, `UIState.partner.look`): plush shapes, fuzzy edge only ≥28 px, a logo badge; `BuddyEditor.tsx` in Settings;
  review page `#buddies`. Deliberately unlike Watson's retro face.
- Up to three agents (`MAX_PARTNERS`; setting `partnerAgents` in pick order, `chosenPartners` also reads the old
  `partnerAgent`; `togglePartner` refuses a fourth). `UIState.partners` (`PartnerDoorState`: id/name/mark/open/look/handedAt)
  replaced `partner`; `activePartner` in index.ts = whose page the one PartnerPanel shows (a second door switches it).
  Default = Watson alone. The + (`AddDoor`) shows only on hover with fewer than three → `agents:picker` → island mode
  `agents` (`AgentPicker.tsx`, 420 wide, Esc/Done close; global Esc held while open). Placement: notch without a camera =
  `.door-row` after the face (`.solo` with no agent: zero width, the face stays exactly centred); camera notch =
  `.door-row.wing` in the right wing (both wings grow by `doorExtra`; with no agent the + goes on the inner side so the
  face keeps its corner); pill/circle = `.satellites` (38 px black islands beside the island, any time it's a pill, + on
  hover). `hand_to_agent` takes `agent` when several. Settings: `.pp-order` numbers, `.agents-look-tabs`. e2e "Personal
  agents: …" (163–167 shots).
- Personal agents, round 4: their news. `PartnerPanel` keeps one `WebContentsView` per agent (`pages`, `shownId`; switching
  hides the others, never reloads). A page you're not looking at (`looking` = panel open on it) is watched every 2 s for a
  Stop button (`BUSY`): busy → idle = note `answered`; a rising "(N)" in its title = `unread`; the page's own web
  notifications come from preload `src/preload/partner.ts` (a `Notification`/`showNotification` shim in the page's world →
  `postMessage` → `partner:note`, title/body only, clipped). `onNote` → `agentNoted` (index.ts): `UIState.agentNote`
  (`AGENT_NOTE_MS` 9 s, pill item tone `chat` with the agent's logo; a tap opens that agent via `ui:toggleListen`), the door's
  `.door-dot` (`PartnerDoorState.unread`, cleared by `seen` on open), `last` (the card's line), and a silent Mac notification
  when no Watson window is focused. Doors step aside while a note shows. Pages are still dropped after `IDLE_MS` (no news
  then). Settings changes call `keepOnly`. Test seams: `__watsonPartner.run(id, js)` / `.alive()` (Playwright's
  `app.evaluate` passes the electron module first: `(_e, arg) => …`).
- Dashboard → AI agents → Personal (`Partners.tsx`, tab key `partners`, also `personal`/`personal_agents` for the `watson`
  tool): a card per agent (unread badge, last line, a box that types into its chat via `handToPartner(text, id)`, Open/Close
  chat, move closer/further = `partnerAgents` order, look editor in place (`.pa-card.editing` spans the row), Remove) and add
  tiles. Entry points: right-click → Personal agents → Open in Dashboard…, the picker's footer link.
- Setup's `agent` step is planned in every shape (multi, `max: 3`, "Just you, Watson" = `none` clears the rest; chips show
  logos). Buddies: `BUDDY_TEXTURES` plain/plush/metal/glossy (`Paint` in Buddy.tsx; old saved buddies = plush),
  `BUDDY_EYE_COLORS` ('auto' = `eyeInk`), shapes from the owner's examples (ball, triangle, capsule, pebble, blob) plus the
  old ones; review page `#buddies`. Muse's mark is its own blue "M" (`MUSE_DRAW`), not Meta's.
- e2e: the "another run" guard ignores the run's own parent processes (xvfb-run, wrappers).
- Personal agents follow the notification rules (`agentNoteWhere` in shared/partner.ts): notifications off or a quiet
  Focus (`quietFocus` in notifyPolicy) = only the door's dot and the card's line; Watson hidden = one Mac notification;
  busy (talking, listening, a card) = the newest note is held and shown from `goIdle` (`flushAgentNote`, ≤2 min old);
  else the island. A page whose agent is still working is never dropped for being idle (`dropLater`). `partnerLine`
  says a named personal agent goes through hand_to_agent, never delegate. The AI agents sub-tabs read Hand-offs /
  Personal / Connections.
- Talking to a personal agent by voice ("Hey Claude", "Hey Duet"; needs `wakeWord`): `wake.start {names}` (`wakeNamesFor`,
  `WAKE_NAMES` in shared/partner.ts) adds each chosen agent's names to the helper's wake phrase (`Voice.setAgentNames`,
  `buildWake`); `{ev:"wake", name}` → `partnerForWake` → `startAgentListen` (index.ts: capture live, never live talk,
  `agentListen`). Its final (wake words dropped by `withoutAgentWake`) → `askPartner`: `handoffLooksRisky` = `confirm()`
  first, then `PartnerPanel.ask` types it into the agent's own page in the background (`ensureView(p, false)`, a hidden
  window; `SUBMIT` presses the page's Send, else Enter) and reads the answer when no Stop button shows and the text holds
  still (`replyAfterPrompt`: text after your words, page buttons dropped, ≤15 min). `UIState.agentTalk` {step listening/
  sending/working/answered/failed, open}: island mode `agentTalk` (`AgentTalk.tsx`, 440 wide) while listening/sending or
  opened; otherwise pill notes in pill.tsx ("Claude · working", "Claude answered" + `replyGist`, peek "Answered"). A tap
  (`ui:toggleListen`) opens it; reply typed = `send` (stays open), mic = `reply`, ↗/logo = `full` (`togglePartner`).
  Answers clear after 30 min. e2e "Hey Claude" (fake helper `/wake {name}`, mock `/partner` page answers after Send;
  171–175 shots).
- Agent keys and one hand-off flow: ⌥1/⌥2/⌥3 (`agentKey(i)` in shared/partner.ts, setting `agentKeys`, default on; Settings →
  Advanced → Shortcuts) talk to the chosen agents in order: `onAgentKey` (index.ts) starts `startAgentListen`, the same key
  again sends; re-registered when the agents or the switch change; `PartnerDoorState.key` labels doors/cards. `hand_to_agent`
  = `approve()` (Send card, editable) → `askPartner(id, text, false, reviewed)`: the same background ask as "Hey Claude", the
  answer in the notch. Newest wins on the island: `foldAgentTalk()` folds an open agent answer when the user starts anything
  else (listen, composer, toolbox, picker, a turn), and `agentTalkAction('open')` clears Watson's idle panel; `modeOf` shows an
  open answer only when Watson has no panel/error/notice/reply up. `PartnerPanel.ask` sizes a hidden window to 400×720 before
  reading (a notch-sized hidden view found no message box = 'signin'). Connections opens with "Your team" (`WatsonCard`: Mac
  apps from `BUILT_IN` with green dots, `WATSON_BEST`; `PartnerCard` per agent: `PARTNER_BEST`, key, links of its home AI app
  via `PARTNER_HOME`); `partnerLinksLine` tells the model which agent reaches which accounts (hand_to_agent description).
- Your AI team: `src/shared/team.ts` (pure, tests/team.test.ts: `teamRows`, `setUsed` = chooseAssistant + default moves,
  `setShown`, `visibleDesks`: hidden desks still show while busy or asking). Setting `hiddenDesks` (→ UIState). IPC
  `team:get|use|show`; `TeamSheet.tsx` from the room's "Choose AIs" button (`.team-btn`). Modes follow their app.
- A Mac-app AI on its computer (`kind: 'app'`, e.g. Grok Bot = com.anysphere.sand, which has no website of its own):
  `desk:site` says `kind: 'app'` and `AppScreen` (AgentRoom.tsx) polls `desk:frame` (helper `screen.capture {ask: false}`:
  never prompts while polling; one at a time) every 0.9 s focused / 2.5 s not / 4 s hidden; picture shown only, never
  kept or logged. Errors `closed` (button → `desk:launch` = `open -g -b`), `hidden`, `permission` (→ Screen Recording pane).
  A click = `openAgent`. Web agents keep the website below.
- The AI's real website on its computer (AI agents → Hand-offs, a desk click): `src/main/deskSites.ts` lays a
  `WebContentsView` over `.ag-site` (the page reports the rect: `desk:show/place/hide`, shown 380 ms after the computer
  rises, hidden on close/fold and when the Activity tab is picked). Pure rules `src/shared/deskSite.ts`: `deskSite` (a
  personal agent's page at its desk, else the AI's url; partition = the personal agent's own when the site matches, so one
  sign-in serves the notch and the desk, else `persist:desk-<site>`), `staysOnDesk` (site + `AUTH_HOSTS`, https),
  `partnerDesk`/`partnerAtDesk`, `zoomFor` (sites draw at their desktop width, ≥0.78). Desk pages have no preload and
  their notifications are denied (`deskContents` in `sitePartition`); Esc inside closes the computer (`desk:escape`); pages
  kept 5 min. Personal agents' buddies sit at their desk (`.desk-buddy`) with the key on the plate and in the title bar.
  Screenshots can't see native views: e2e `withDeskSite` draws `__watsonDesk.picture()` into the page first. The e2e
  runner (`$S/e2e.sh`) does not build: always `npm run build` in the test copy first.
- Muted Mac: helper `{ev:"output", headphones, silent}` (`AccessoryWatch.outputSilent`: default output muted or every
  volume ≤0.001; property listeners on mute/volume; while `SystemMute` itself has muted the Mac the last value is kept) →
  `macSilent`; `soundOff()` = silent and no headphones, and `voiceOn()` is false then (headphones = speak as usual).
  `deliverWaiting` then delivers quietly: `minimized` (a "tap to read" pill note with the first sentence) and, when Today's
  notifications switch (`alertMode`) is off, `minimizedSilent` (no note at all; `mutedNotice` skips too). A tap on the
  note opens the panel. Seams: `__watsonAnnounce(spoken)`, fake helper POST `/output {silent, headphones}`.
- Skills page (AI agents → Skills, tab `skills`, `Skills.tsx`; Library's Skills filter now jumps there via the
  `watson:open-tab` window event): rules in src/shared/skills.ts (tests/skillsOrganize.test.ts): `skillTopic` (words →
  code/writing/design/documents/research/marketing/data/work/other), `filterSkills` (query words, owner mine/built,
  source, topic, agent via links), setting `skillLinks` (skill id → agent ids, '*' = every AI; `toggleLink`, `tidyLinks`
  on rename/remove), `planSkills` (named + linked go to any AI: by name where `READS_SKILLS` has it, else inlined ≤2;
  merely fitting ones only by name to an AI that has them), `skillsNote` (the turn's note lists the user's own fitting
  skills; nothing for short requests). index.ts `withSkills` applies a plan to `delegate` (new `skills` param) and
  `ask_several` (named only, inlined). IPC `skills:list|body|save|link|use|draft` (+ `skills:changed`): `use` =
  `delegations.start(..., sensitive: true)` (Send card), `draft` = one Haiku `oneShot` (name --- when --- body),
  `save` creates or `Skills.update`s Watson's own (folder renamed with the name). Tool `skills` adds link/unlink.
  "Make it a skill" on an AI computer's finished exchange dispatches `watson:skill-from` → Home opens Skills with
  the editor seeded. e2e "Skills library" (86-skills-page.png).
- Review pass (Dec 5): setup's multi-pick rows show a chosen row as a quiet accent tint + ring (not solid blue); a pill
  note's `sub` ("tap to read") is measured with +10 and never shortens (`flex: none`; a song's artist still may); toolbox
  lists fade at their lower edge (`.tb-scroll` mask); explanations under Connections headings and the AI computer's
  "Goes to … · Enter to send" line became tooltips/the box's placeholder; a text card that opens with code puts its Copy
  in the code box's corner. The Settings e2e sets its own name (Dan) so it runs alone.
- Class names shared by accident: Today's Schedule blocks are styled only as `.strip-event` (they also carry
  `cal-event`), and the calendar sources' heading as `h4.cal-group`: the plain `.cal-event`/`.cal-group` rules once made
  every event in the panel's calendar card `position: absolute`, stacked on its big date. The Schedule's now line is
  `.sched-now` (`.cal-now` is the panel card's "Now" badge).
- Dashboard speed: closing folds the dashboard into the pill and then only hides it (`keepHomeWarm`: destroyed after
  `HOME_WARM_MS` 10 min unused); the pointer resting on the pill/notch (`hoverLong`) sends `home:prewarm` → `prewarmHome`
  builds it hidden (drawn folded via `home:fold`), so a click only shows it. `homeAttachedNow` ignores a hidden one. Tests
  (WATSON_INVISIBLE) still destroy on close and never prewarm. A hook in `Overlay` must sit above `if (!s) return null`
  (one placed below it kept the overlay from ever drawing).
- Library rows (`HoldRow` in Library.tsx): click = pick one, ⌘/⇧-click or the menu's Select = pick several (`.lib.selecting`,
  `.lib-check`, sticky `.lib-selbar`: Ask Watson = `focusAsk` → `watson:focus-ask`, Delete, Done; Esc clears, ⌘⌫ deletes),
  hold 480 ms or right-click = `RowMenu` (portal, `.lib-menu`). `LibraryPick[]` goes to `ask(text, about[])` →
  `aboutForTurn` (an array) → `aboutNote`. IPC `library:delete` = `confirm()` then recordings' files (`Recordings.filesOf`:
  record, transcript, sound) to the Trash (rm under WATSON_FAKE_OS), `Creations.remove` (notes/links only leave the list;
  a deleted recording's notes are unlinked). Never the recording in progress. e2e "Library: hold a recording…".
- Recording: online or in person. `askRecordKind({title, room})` → `recordAsk` card ("Is it online or in person?" with the
  event's title; `online` tag = a call app open or the event has a video link; never pre-picked); Today's Record calls
  `askRecording` (IPC `recording:ask`). Online = `call` (mic + the Mac's sound); in person = the room (`lecture`/`meeting`).
  Names: helper `eventDict` adds `people` (invitees' names, not the user, no addresses) → `CalEvent.people`;
  `startRecording` reads the event on now (`eventNow`) → `recordPeople` {me: userName, others} kept on the recording.
  `sideLabels`: you = "Dan (me)", the other side = the one invitee's name, else "Others" (the call's sound is one
  stream; voices in it can't be told apart on the Mac). `summaryPrompt` lists the invitees and lets the AI name someone
  only when the transcript makes it clear.
- Today suggestions (replaced the moment banner; the live recording card with Pause/Stop stays): pure `suggestionsNow`
  (src/shared/suggestions.ts, tests/suggestions.test.ts; built on `momentNow`, no model call, ≤4, keys dismissed into
  `today.dismissed`): class/meeting on now or within 10 min → Join (video link), Record (`askRecording`: online or in
  person first), Running late (meetings, ≤10 min in: `ask` → the usual Send card); just ended (45 min) → Make notes (its
  recording, if no notes yet), Any homework?/follow-ups? (an `AddBox` into School/Work), Draft a follow-up email (a draft,
  never sent); nothing on → Get ready for the next one within the hour; reminders due today → Show. `area` school/work/other
  tints the pill (`.sg[data-area]`). UI `SuggestPill` (Suggestions.tsx): `.sg-pill` with overlapping `.sg-disc`s and
  `suggestLine`, opens (`Collapse`) to `.sg-row`s with `.sg-go` and `.sg-x`. Nothing fits = no pill.
- Agents in the notch, round 5 (owner's ask): no + on the island anywhere (AddDoor/.add-door removed; the picker opens from
  the dashboard). Doors are Watson's head size (`doorSize` = 0.9 × the face's box) with one even 6 px gap (`.door-row`
  margin −4 cancels the pill's 9 px gap); the row and each agent fade in/out (`AnimatePresence`, `.door-slot`) and stay
  while a hidden notch slides (`doors` no longer needs `!veiled`). `doorRoom` (shared/notchSize.ts, tested) is the one
  width rule: the overlay and the dashboard's notch tab (`TabDoors.tsx`, `.tab-doors`) both use it, so the hand-over never
  changes the width. Today's header: `TeamStack.tsx` (`.tstack*`, never `.team-*`: Connections owns those) opposite
  Watson: agents overlap, spread on hover, a click opens the chat; its + opens AI agents → Personal. Opening or switching an
  agent's chat folds a visible dashboard first, then opens (`togglePartner(id, afterFold, keepHome)`; `handToPartner`
  keeps the dashboard). The dashboard follows the current Space (`followActiveSpace` in stationary.ts: MoveToActiveSpace),
  since the warm hidden window otherwise pulled you back to its old desktop. "N reminders due today" = `dueTodayCount`
  (shared/suggestions.ts): due today only, only in the lists this view's reminders cards show. App icons come from helper
  `app.icon {path,size}` (NSWorkspace; Electron's getFileIcon gives a blank icon for system apps on macOS 26+), via
  `iconOfApp` in index.ts (Connections, calendar logos, alert sources).
- Today's team, round 2: `.tstack-slot`s overlap by 8 px and never move from under the pointer: the hovered one comes to the
  front (z-index) and lifts; e2e checks each slot's visible middle hits its own button. Logos get a thin page-coloured ring,
  buddies none (drop-shadow only); an open chat = a small tinted dot under it. The hover pencil (`.tstack-pen`) opens
  `AgentEditor.tsx` (Sheet like FaceEditor: stage, Look = Logo/Buddy, then Shape/Colour/Texture/Eyes/Eye colour/Extra as
  `fe-tile`s or `ae-swatch`es; saves `partnerLooks` at once). Agent sign-in on Connections: `agentSignedIn` (partnerPanel.ts)
  looks for the site's session cookie by name in `persist:partner-<id>` (claude.ai `sessionKey`, chatgpt.com next-auth
  session token, grok.com `sso`; values never read) → `ConnectionsView.partners[].signedIn` → "Signed in · in Claude" or
  "Not signed in · Sign in" (opens the agent). The chips row is the agent's connected apps ("No connected apps yet").
- Notch style dashboard = part of the notch (`.home-frame[data-attached='notch']`): one black body flush with the screen's
  top (margin 14 px each side for `.home-notch-flare` shoulders at its top corners), 38 px band holding the tab (face +
  `TabDoors`) and `.home-notch-bar` (`ViewToggle` + fold-away ˄), round lower corners (28), no traffic lights
  (`setWindowButtonVisibility(!notch)` in `attachHome`), Esc folds it (unless a sheet/menu/dialog or a box with words used it).
  `ViewToggle.tsx` (Dashboard | Toolbox) is also in the toolbox header: switching folds the open one first (`toggleToolbox
  (open, afterFold)` closes a visible dashboard, `openWindow` closes the toolbox, then opens after the fold). Buddies:
  box = size / 0.7 (the body is ~70% of the drawing), lifted 13% (6% with an extra) via `.buddy[data-extra]`. Today's +
  (`.tstack-add`) is a bare plus. e2e "Dashboard in the notch: …" (178/179 shots).
- One panel (owner's pick, Dec 5): the toolbox and the dashboard are one window. No sidebar: `.home-top` (title = the
  place, search on chat/library/files/AI agents, fold ˄ when part of the notch; a drag area) + the page + the Ask box +
  `.home-dock` (`NAV` in Home.tsx: today, chat, handoffs | calendar, reminders, alerts, clipboard, shelf, timer, prompter
  | automations, library | Settings; `DOCK_BREAK` dividers, `.dock-dot` counts). The tools are pages drawn by
  `ToolPage` (Toolbox.tsx, `.tool-page`, its scroll is `.home-scroll.tool-scroll`: `.tool` was already a button class);
  the toolbox's Home cards are `HomeCards` at the top of Today (`.toolbox.home-cards`). The island has no toolbox mode
  any more: `toggleToolbox` (⌥T, ⌥⌘, menu) opens the dashboard, or puts it away when it's in front. Page headers show
  only sections/back links (`.home-head` hides when empty). e2e: `goTab` clicks `.home-dock button[aria-label=…]`;
  `openHome` waits for `.home:not(.emerge)` (until then the lower edge, where the dock is, is clipped).
- Panel, framed (owner, Dec 5): one fixed size for every page (`PANEL_W`×`PANEL_H` 820×520 in main; a notch's window +28
  for shoulders, a pill's +HOME_TOP; not resizable; `attachHome` sets it). Margins are `--gutter: 22px`. Pages fit with
  no scroll (`.home-scroll.fit` Today, `.tool-scroll` tools); Conversation, Library, Widgets and long lists still scroll.
  Bottom row `.home-bottom` = dock + Ask pill (Watson's face at its start). Today (`TodayPage part="home"`) = hero
  (face, greeting, `TeamStack`) + `HomeCards` filling the rest; the AI work card shows `recentAi` (last 3 finished) and the
  one suggestion that fits now (`HomeIdea` from `suggestionsNow`, `startSuggestion` in Suggestions.tsx; "Any homework?"
  opens Reminders) instead of the old pill. The board of cards (views, Focus, People, widgets, sections) is
  `TodayPage part="widgets"` on the dock's Widgets page (homeFocus 'widgets' opens it). Tool pages are cards: Calendar a
  big month + the day, Reminders a summary + two columns. A tap on a pill/notch note opens its page (`pageFor` in pill.tsx:
  timer, event → calendar, shelf, AI work → handoffs, a Reminders/Calendar notification). Empty states are one quiet line.
- Today's widget grid (`HomeTab` in Toolbox.tsx, pure rules `src/shared/homeGrid.ts` + tests/homeGrid.test.ts, setting
  `homeGrid` {id, span}[]; an old `toolboxCards` order seeds it): 4 columns × 2 equal rows, ≤8 squares, a widget is a square
  or wide (`HOME_WIDGETS[id].spans`). Default `DEFAULT_GRID`: music, ai, weather, clock / agenda (wide), reminders, focus.
  Catalog adds shelf, clipboard, alerts. Edit = the corner "Edit" (on hover) or hold a card 480 ms: − removes, Square/Wide,
  drag (pointer capture, `nearestCard`, motion `layout` reflow), "Add widget" opens `.hg-picker`; Esc leaves. A card click
  opens its page (`watson:open-tab`). The Ask box has a quiet mic (`.ask-mic` → `dictate(text)`: words join in the notch box).
- AI agents room: `.room-floor` is one sideways row (two-finger scroll, `scroll-snap-type: x proximity`, faded edges), desks
  `clamp(250px, 34%, 320px)`. A desk's click opens its computer in a window of its own (`openComputer` in index.ts,
  `#computer=<desk>` → `ComputerWindow` in AgentRoom.tsx, `Computer windowed`): normal, movable, resizable, ~1240×820, one at
  a time (another desk replaces it); state/history are sent to it too; `isDeskHost` lets its site views (deskSites, events
  to `hostWindow`) and app pictures run there; closing the dashboard only hides views it hosts. e2e `openComputerWindow`.
- Today's header holds Focus, the notifications bell and the grid's Edit (`today:grid-edit` / `today:grid-editing`
  events between Today.tsx and HomeTab). The Widgets page (the old card board, `TodayPage part="widgets"`) left the dock;
  "widgets" links open Today with the grid in edit. Its e2e scenarios are `skip`ped (scenario option `skip`) until the
  board code is removed or its widgets join the grid. Notifications page = "Done for you" (Watson's answers + `recentAi`)
  beside the notifications. Timer page: 280 px dial card, presets 4×2 filling, Focus/Break 38%. Teleprompter page: editor
  card + a 4-step guide. Notch style: no shoulders on the panel, its clip keeps a square top and grows from the notch.
- Today's grid, round 2: panel `PANEL_H` 580 so the cards come out square; the grid fills the page. Default ends with
  `news` (Apple-News-like red card: top headlines from `headlines()` (BBC/NPR/Guardian, news.ts) via IPC `home:news`, 15 min
  refresh, a click opens the story; Apple News has no API). The clock is a day card (red weekday, big date, time, next
  event); Focus is indigo with a ring. "All widgets…" in Add opens the old `WidgetGallery`: any `DASH_KINDS` widget joins
  as a gallery item `{id: 'w:…', span, widget: {kind, params}}` (`addGalleryWidget`, `isGallery`), drawn by `WidgetCard`.
  No glow at the panel's top (`.toolbox::before` off in pages; no ring in the notch tab's grow keyframe).
- Polish (Dec 5): Today's hero is the greeting and date only (no glance line). Desks in the AI team row are a fixed 250 px
  (min-width 0, ellipsis: a long coding step once widened one desk), not stretched. Personal agents: two columns (cards |
  a compact "Add another" list). Closing in notch style: an even ease-in-out fold (~0.54 s); main hands back to the resting
  notch at 560 ms and hides at 620 ms (an agent's chat waits 580 ms for the fold).
- Panel height per page (`src/shared/panelSize.ts` `pageHeight`, tests/panelSize.test.ts; PANEL_W/PANEL_H live there): Home
  sets `--ph`; growing = IPC `home:height` first (main `homePageH`, `attachHome`, `reshadow`) then the CSS height glide
  (0.46 s); shrinking = the glide first, the window after 470 ms. A new dashboard starts at PANEL_H. The notch's tab is
  exactly the notch's depth (`--tab-h` = `notchDepth(bar).rest`) and its grow keyframe starts at the hovered notch's size.
  `sendAttached` lays the page out by position even while hidden (a prewarmed panel was laid out as a pill and switched
  mid-open = the jump); `on` for the overlay still needs it visible. ⌥T/openWindow on a visible but unfocused panel only
  brings it forward (replaying the grow was a blink). Inside the panel opening/closing/page switches only fade (no slide,
  blur or scale: the grid's `layout` motion read the in-between boxes and hopped; `layoutDependency` = the grid's ids/spans).
  Today's grid: press and hold (420 ms, anywhere, even a button card) = `.hg-menu` (Change… for gallery widgets, Wide/
  Square, Move and edit, Add, Remove), the pointer is captured at the hold so moving on drags; right-click = the menu; a hold
  swallows only its own click. Soft light: plain cards get a top radial light, the lit dock item a glow, the notch panel a
  hairline on its lower rim (never the top).
- Smooth page switches: fit and tool pages are laid out at their final height at once (`--page-h` = the target, minus
  `--chrome` 92/94) while only the panel's edge and bottom row glide (`--ph`): nothing stretches mid-resize. Today's grid
  rows are `calc((100cqw - 30px) / 4)` (container query on `.hg`): exact squares (e2e checks w = h and nothing cut off).
  A computer window whose AI left the team closes itself.
- Add widget (the grid's + tile, a card's menu) opens the full `WidgetGallery` straight away; Watson's own widgets are its
  first group ("Watson", extras `hw:<id>` with a coloured `.hw-icon`, a pane with Add / Add wide, "Already on Today", "Today is
  full"), then every `DASH_KINDS` widget and the websites. A place's sections (`.sub-tabs`) sit at the page's top left.
- Calendar, Reminders, Notifications and Clipboard share one panel height (`LIST_H` 470 in panelSize.ts), so moving between
  them the panel stays put.
- AI agents: Choose AIs is a small round sliders icon (`.head-icon.team-btn`) at the end of the section row in Home's
  header (only on Hand-offs); it fires `agents:choose`, which AgentRoom listens for to open TeamSheet. No "Your AI team" title.
- Close (notch): page fades (0.24 s), the panel folds over ~0.7 s (`home-h` 0.62 s +0.06, `home-w` 0.52 s +0.18, ease
  `cubic-bezier(0.6, 0, 0.3, 1)`), and the tab ends at the resting notch's corners (`home-tab-fold-notch`, `--tab-r`): it
  never grows back to the hovered size (that was the jump). Main hands back at 720 ms, hides at 780 ms (an agent chat waits
  740 ms). Open: 0.56/0.64 s on `cubic-bezier(0.25, 0.8, 0.25, 1)`, page fades in after 0.22 s; the emerge class stays 820 ms.
  Shelf page height 400 (two rows of files).
- Panel window is frameless (`frame: false`): macOS pushes a framed window below the menu bar when it's shown, which left
  the notch's panel hanging loose. Its put-away ˄ and Esc work in every shape. While it grows or folds its macOS shadow is
  off (`reshadow`: one redraw after it settles; redrawing it every 16 ms made the motion stutter), and `homeFoldingUntil`
  keeps it the notch through the fold even if it loses focus. No blink after opening: the page-switch fade keeps its name
  with 0 s length while `.emerge`/`.fold` are on (setting `animation: none` restarted it when the class came off).
- macOS played its own window "pop" (grow from ~98 %, a few points of movement, ~60 ms) whenever the panel showed or hid,
  on top of the CSS grow/fold: that was the abrupt, jumpy look. `noWindowAnimation` (stationary.ts:
  setAnimationBehavior: None) turns it off. `keepOnNotch` puts a notch's panel back whenever anything moves it (logged
  "moved off the notch"). `watson://dashboard` opens the panel, `?close` puts it away (Shortcuts; also how to test motion
  on the real Mac: sample the window with CGWindowListCopyWindowInfo while opening/closing).
- Notch grow/fold = one WAAPI clip animation from Home.tsx (`notch-shape`: literal px `inset()` keyframes; open 560 ms
  `cubic-bezier(0.32, 0.72, 0, 1)`, fold 560 ms +80 `cubic-bezier(0.55, 0, 0.25, 1)`, fill forwards). Traced on the M1:
  clip-path keyframes with literal values run on the compositor; anything with `var()`/`calc(%)` (and the old registered
  `--hw/--hh` way) runs on the main thread, and ~1 frame in 5 reached the screen without its update (choppy). The CSS
  turns the old notch animations off; the tab keeps the resting corners during both. How to check: launch with
  `--remote-debugging-port=9334`, `watson://dashboard` / `?close`, trace `benchmark,cc` and count PipelineReporter states.
- The panel's Esc and ˄ go through IPC `home:close` → `win.close()` (the 'close' handler folds it). The page's own
  `window.close()` skipped that handler on the frameless window: it vanished in ~40 ms. While it's the window in front a
  notch's panel sits above the menu bar (`aboveMenuBar`: level `status` = 25, back to normal on blur): at a normal level
  the desktop's menu bar was drawn over its top band and it looked like a loose window under a gap.
- Notes on the notch and the panel: main measures the overlay island's real width (`notchWidthNow`, executeJavaScript,
  40 ms cap) and sends it with `home:fold` (the fold lands on it) and as `home:tabWidth` when opening (the tab takes it
  while the note's words are unchanged). The tab shows the note's flash icon too and has the notch's tighter padding, so
  the hand-over never shifts or cuts the words. The tab's outward shoulders (`--sh`) are off while growing/folding.
- Talking to a personal agent from the typing box: `.to-switch` (top right of `.composer`: Watson's face + `s.partners`,
  localStorage `watson.recipient`). With an agent picked, send = IPC `draft:toAgent` → `askPartner`, the mic =
  `agent:listen` → `startAgentListen`, the live button = a call. Calls (`UIState.agentCall`, island mode `agentCall`,
  `AgentCall.tsx`; shortcuts ⌥⇧1–3 = `agentCallKey`, again = hang up): `PartnerPanel.startCall` runs the agent's own site
  voice mode in its hidden page (`VOICE_PREP` in the page's world: visible/focused, taps getUserMedia + RTCPeerConnection +
  media elements for two levels → `partner:level` → overlay `agentCall:level`; `VOICE_START` presses the site's voice
  button, e.g. claude.ai "Talk with Claude", never "Microphone"/dictation; live = an end control or the call's mic open;
  `VOICE_END` presses it, stops the tracks, mutes the page 3 s). Only a page in a call gets the mic (`micPages`, audio
  only). "Hey Watson" lets go of the mic during a call (`syncWake`). Esc is held while the typing box is open
  (`syncEscape`), so Esc closes it even when another app has the keys. Mac-app voice (Grok Bot) is still to do.
- Notch light corners: the shoulder ring uses its own variable `--lsh` (`--sh` is a registered <number> for the dashboard
  tab's shoulders, which made the ring 0 px wide, so the edge line and the side line never met). The ring sits 1.5 px in
  and the edge lines reach 2 px further, and the rim is clipped at `--notch-sh` (where the shoulder meets the side): one
  continuous stroke. Check with `#lights=approve:notch` (scripts/lights-main.cjs).
- The notch never opens over its dashboard: the overlay reports its mode (`ui:islandMode`) and any non-pill mode while a
  notch's dashboard hangs from it (`homeAttachedNow`) folds the dashboard away first.
- The hub (owner's vision, Dec 5): Watson operates the Mac and connects the user to agents that do their own thinking.
  `HUB`/`HUB_AGENTS`/`HUB_ROLES` in shared/partner.ts: agents chatgpt (chatgpt.com), duet, claude (claude.ai/new), gemini,
  grok, perplexity, each its own hidden page + partition (`persist:partner-<id>`, sign in once via ↗ / the call's "Sign in";
  `togglePartner`/`activeNow` accept any hub agent). Keys ⌥1 Watson live talk, ⌥2 ChatGPT, ⌥3 Claude Duet, ⌥4 Gemini,
  ⌥5 Grok, ⌥6 Perplexity (`onHubKey`: a call; again = hang up; owner chose Option over Command, which breaks tab
  switching). A site with no voice mode = `agentVoiceLoop`: Watson's mic → the agent's chat (`askPartner`) → its answer
  read aloud (`clipSpoken`) → listens again (`relistenFor` in `afterSpeech`). Brain tool `connect_agent {agent, mode}`: the
  host sends the turn's own words (never a rewrite) or starts a call after Watson's one line; the system prompt now says
  Watson is the Mac operator and hands everything else over. The typing box switch lists Watson + every hub agent.
  Next stages: screenshots dragged to the notch → the agent gets the image; rich answers read from the agent's page.
- Your agents = ONE ordered list (setting `partnerAgents`, up to `MAX_PARTNERS` 8; made once from the old two lists by
  `seedAgents`, flag `agentsListed`; tests start empty). It feeds Today's row (`TeamStack`: hold 260 ms + drag to reorder
  via motion `Reorder`, wiggle while lifted, keys shown while arranging, squish on drop; no hover ring), the typing box
  switch, the notch doors (first `MAX_DOORS` 3), Settings → Your agents and AI agents → Choose AIs (both `AgentsList.tsx`;
  Other AI apps = team rows not in `DESK_OF`), and the keys: ⌥1 Watson, ⌥2… in list order (`agentKey(i)` = Alt+(i+2)).
  One save path: IPC `agents:set` (adds show the agent's desk and turn its AI on; removals hide the desk). Same-site agents
  share a sign-in (`partitionOf`: claude → duet, dots → chatgpt). Dots has its own mark (`DOTS_DRAW`, three glowing dots);
  `PARTNER_KIND` says what each is ("OpenAI · ChatGPT's agent"). Sign-in: `agentSignedIn` knows every agent's cookie
  (Gemini's lives on google.com) and is checked before each ask/call (a `signin` agentTalk / call shows a Sign in button).
  Calls only where the site has a voice mode: `probeVoice` (picking an agent in the typing box loads its page hidden and
  looks for the button without pressing it) → `UIState.agentVoice`; no live button otherwise, and the agent's key then
  opens the notch's ear for it. Answers drop "Gemini said" / sign-in prompts (`CHROME`, `BOX`). The window title follows
  `UIState.partnerShown`. Google passkeys don't work inside Electron: use "Try another way" (password + code).
- Dots is folded into ChatGPT (the same chatgpt.com): `chosenPartners` reads an old 'dots' as 'chatgpt', `PARTNER_IDS`/
  `HUB_AGENTS` leave it out, its look carries over once at startup. Agents in the notch (overlay `.door-row`) and the
  dashboard tab (`TabDoors`) reorder by hold (280 ms) + slide (`useArrange.ts`: slots by offsetLeft, not the drawn mid-slide
  box; key numbers while arranging; wiggle/bob CSS; a drag swallows its click), saving through `setAgents` (doors first,
  the rest after); no hover ring on doors. AI agents → Personal (`Partners.tsx`): even cards (face = open/close chat, name on
  one line + `PARTNER_KIND`, look and remove; message box; key + ‹ › in the footer), no Open chat button.
- Screenshots to agents: the drop zone's left half is "Ask about it"; the box then sends to the picked agent with its files
  (IPC `draft:toAgent` takes `draft.files`, ≤4; a picture alone is allowed for an agent). `askPartner(..., files)` →
  `PartnerPanel.ask` `opts.files`: `ATTACH` puts each file (png/jpg/gif/webp/heic/pdf/txt/csv, ≤20 MB, `readAttachment`)
  into the page's own file input (else a paste), waits for a new blob preview (`PREVIEWS`), then SUBMIT (retried while the
  Send button waits for the upload). Chat choice: `newChat` = files, or the last ask to that agent > 20 min ago
  (`lastAskAt`, `SAME_CHAT_MS`); a reply in the open answer stays. Answers are read as Markdown (`PAGE_TEXT`: headings,
  lists, bold, code with indent, tables, https images, KaTeX TeX from its annotation) and `replyAfterPrompt` checks
  labels on the bare line; `Markdown` shows `![](https://…)` lines as pictures. Helper `DragWatch` takes the drag
  pasteboard's count only while the button is up and keeps looking while it's held (a screenshot thumbnail's contents
  arrive late, which once meant the drop zone never opened); it logs "A drag started (…)".
- Drops that reach the browser instead (Dec 6): the drop zone opens early and wide (`startDropWatch`: ±420 px around the
  island, down to 40% of the screen, wider once open) so nobody has to push to the top edge (Mission Control); the overlay
  takes any drag while it's open (screenshot thumbnails are file promises, not "Files"), and an empty drop asks helper
  `drag.save {dir}` (drag pasteboard: file URL, promised file, else png/tiff bytes → a PNG) once before giving up.
- The notch's live button (`ui:liveButton` → `liveButton()`) calls setting `liveAgent` (Settings → Your agents → "Live button
  calls"; 'watson' default; an agent with no voice mode gets the notch's ear). `goLive` is Watson's live talk. Mid-call
  `CallSwitch` (AgentCall.tsx; in the agent call bar and in Watson's live compact bar instead of its face) lists Watson + your
  agents whose `agentVoice` isn't false; a tap = `agentCall('switch', id)` → `switchCall`: the new bar is set before the old
  one goes (startAgentCall sets `agentCall` first; to Watson, `goLive` before `endAgentCall`), so the island only cross-fades.
  Both bars are 500 wide.
- Your agents asking you (Dec 6): every 2 s while its page is hidden, `ASK_SCAN` (partnerPanel.ts) reads the agent's own allow/deny
  buttons (dialog first; `WEB_ALLOW`/`WEB_DENY`) and the question near them, or the last lines of its newest message; pure
  `classifyPageAsk` (shared/agentAsk.ts, tests/pageAsk.test.ts) → `onAsk` → `agentAsked` (index.ts): `agentTalk` step `asking`
  with `ask {kind, question, buttons|options, command, hash}` (`payloadHash`), pill note "X needs you" (tone attention), a Mac
  notification only when Watson is hidden. The open card (`.at-ask`, AgentTalk.tsx) shows the question and the agent's own
  buttons (no-ish first, quiet; the go-ahead filled white); a click = `agentTalk('press', label, hash)` → `pressAsk` presses
  exactly that label only while the same question still shows (`askPress`), else says nothing was pressed. Word questions
  and options are answered by sending the pick to its chat. A finished ask of ours never counts again as "answered" news
  (`askEnded`, 6 s); a press doesn't mark the page busy (the watcher sees it work).
- Agents' answers keep links (`[text](https://…)` from `<a>`) and charts: `CHART_LIST` (SVG ≥200×120 with ≥6 shapes, or a
  canvas) → a `[[chart N]]` line in the text; `CHARTS(nums)` draws each (canvas, or the SVG with its computed styles) to a PNG
  ≤900 KB → `AgentTalk.charts` (≤3, shown only, never kept); `replyParts` places them; `withoutCharts` keeps them out of gists.
- The Today grid frames its widgets: 4 squares or fewer = one row (`gridRows`, panel `PANEL_H − GRID_ROW`, `today:rows`
  event). Music widget: full-bleed album cover with a shade (square) or cover beside the words (wide). While a song plays in
  a notch without a camera, your agents sit at the song peek's right end and the bars move beside the cover (`barsLeft`), one mark each side (`musicDoors`). The song's title in the notch
  is in the row's flex flow (a transform-centred title was moved by its fade-in). Hotkey: a second press within a second of
  a listen starting, with nothing heard, is ignored; a fresh listen starts on the running mic (echo cancellation only while
  Watson speaks or for a watch listen).
- Drops need drawn pixels: macOS hands a drag to a window only where it has drawn something, so while `dropTarget` is on the
  overlay draws `.drop-catch` (a fixed, full-window rgba(0,0,0,0.01) layer). Without it, letting go just below the notch gave
  the file to the browser's address bar under it. e2e "Files without aiming" checks the layer covers the window.
- Drop catcher (`showDropCatcher` in index.ts, page `#dropcatch` = `DropCatch.tsx`): macOS's drag and drop never offers a drop
  to a window in the island's own CGS Space, so files fell through the notch to the app under it. While `dropTarget` is on, a
  normal-desktop window (transparent, 1% drawn, `screen-saver` level, all Spaces, unfocusable) lies over the overlay's bounds;
  `dropCatch:over` (screenX → `dropSideAt`) sets `UIState.dropHover` so the island lights that half, `dropCatch:drop` ends the
  drop watch and sends the paths to `dropFiles` or `shelfAddPaths`. e2e "Files without aiming" drops on it.
- Drop rescue: macOS may hand a drag to no Watson window at all. When the helper says the button came up (`drag` end) with the
  pointer over the drawn drop zone (`overDropZone`: ±250 around the island's centre, top 150 pt; never the wider area that
  only opens it) and no page took a drop in the last 1.5 s (`lastDropAt`, set at once by `drop:started` from a page's drop),
  `rescueDrop` reads the drag itself: helper `drag.save` (all file paths, else the picture saved, else the last screenshot)
  → `dropFiles` or the shelf by the half. Fake helper: POST `/drag {files}`.
- Agents' questions carry their context: `ASK_SCAN` also reads the agent's newest message (`lines`) and the words by its buttons
  (`near`); `classifyPageAsk` looks for the question in the message first (hints under buttons like "Sends it as your reply"
  are skipped) and adds up to three lines before it as `context` (`.at-context`).
- The live button opens a picker first (`callPick` {sel, at}, island mode `callPick`, `CallPicker` in AgentCall.tsx, width
  `callPickWidth`): Watson + your agents, `liveAgent` (the last one called) picked with a ring that fills; it calls by itself
  after `CALL_PICK_MS` 1.6 s; a tap on a face calls it now; ←/→ move, Enter calls, Esc closes (`callPickAction`). Only Watson =
  straight to live talk. Mid-call switching stays `CallSwitch`.
- A hidden Watson stays down while an agent's answer/question is open, during a call, the call or agent picker, or a drop
  (`agentOnScreen` in veil.ts).
- Drops while hidden: the drop watch runs whether or not Watson is hidden (an open drop zone isn't `atRest`, so a hidden
  Watson comes down); its pointer maths use `dropBounds()` (`overlayPlacement().bounds` while veiled, since the hidden
  window sits up in the edge). The poll also sets `UIState.dropNear` (0–1, 320 px falloff from the zone) and `dropHover`
  (the half under the pointer): the zone's `.drop-glow` brightens as a file comes closer (`data-near`), and the half
  under it lights with a lifted icon, a soft pulse ring and "Let go to ask" / "Let go to keep".
- Audit (Dec 6): island — `arranging` only hides an idle island and clears on blur/hotkey; Esc/dismiss/holdPanel reset
  `agentListen`/`captureNow` (a cancelled "Hey Claude" no longer swallowed the next request); the drop watch caps at 2 min
  and stops on helper exit and on any landed drop (`dropFiles`/`shelfAddPaths`), a drop opens the box `expanded`; drops win
  over tucked/held/agentCall in `modeOf`; the call picker yields to listening/typing/cards and its timer never calls under
  them. Agents — `startAgentCall` re-checks `at` after each await and hangs up a call that came up after you hung up;
  `endAgentCall` always calls `partnerPanel.endCall`; `Page.asking` is a count, pages with an ask/call are never dropped,
  `drop()` ends its call (`onStep('ended')`), a call stuck on "Calling…" ends after 25 s; `pressAsk` keeps `askKey`; agents'
  questions wait in `pendingAsk` while another agent's work/answer/question shows, and an answer never replaces another
  agent's question (it goes to the door); a new chat never reloads the page you're looking at; SUBMIT never presses Stop;
  held agent notes retry every 3 s. Dashboard — a second close while folding is ignored, opening mid-fold calls the fold
  off (`homeFoldingNow`/`homeFoldTimers`), a quiet open of a warm hidden panel emerges it, a low pill's panel rides up to
  stay on screen (not in notch style), `today:grid-edit` detail 'on'|'gallery' (none = toggle), `home:folded` resets the
  grid (edit, menu, gallery, drag), pointer cancel never moves a card, Today's cards/Calendar/Reminders reload on
  `dash:changed`, the Ask box mic keeps typed words. Brain digest failures wait 6 h (`DIGEST_RETRY_MS`; a plan at its limit
  was retried every 30 min); `openApp` falls back to `siteFor`'s website.
- Agents' how-to-answer lines ("Answer with one tap: Yes, No, Not now", "Tap one below", or any sentence naming 2+ of the
  buttons) are dropped from every line `classifyPageAsk` reads (`howTo`/`withoutHowTo`, also when trailing the question on
  the same line), so the card shows the agent's real question.
- Quitting mid-answer: `before-quit` saves a question still being answered (phase thinking/speaking, `transcript` not the
  last turn) as a turn "⚠︎ Watson closed before it could answer. Ask again." and calls `history.flush()` (the 500 ms save
  wait could lose the last turn). `askTyped` logs "typed request (N characters)" (never the words).
- Agent downloads: `sitePartition` (partnerPanel.ts; the agent panel and the desks' computers) saves a download to
  `homeDir()`/Downloads (`freePath`: a free name, "Resume (2).pdf") only when the page is in a visible window (`onScreen`)
  and the file isn't a program/script/installer (`RISKY_DOWNLOAD`); `downloads.done` → pill note "Downloaded · name" and a
  Mac notification whose click shows it in Finder. Hidden pages (background asks) never download.
- Agent question cards: "Sends it as your reply"-style hints are how-to lines too (`howTo`); the question is the agent's
  own last line before any words by the buttons. `AskRead.message` (everything readable: its message + words by the buttons,
  no buttons/hints, ≤2400 chars) → `agentTalk.ask.message` → the card's "Full message" toggle (`.at-more`, `.at-message`).
- Polish (Dec 7): `connect_agent` ask sends this turn's dropped files and, when the words ask to show/send the screen
  (`asksForScreenshot` or "show/send … my screen/window/page"), a picture of the user's window (`captureUserWindow` →
  userData/drops/screen-*.jpg) into the agent's chat; `partnerLine` says connect_agent for the user's own words,
  hand_to_agent for Watson's text. One save path for your agents: `setAgentList` (index.ts) behind `agents:set`, the
  right-click Personal agents menu (`PARTNER_IDS`, `MAX_PARTNERS`) and `agents:pick`. "Hey ChatGPT/Gemini/Perplexity" are
  stripped by `withoutAgentWake`; `WAKE_NAMES.claude` = claude / claude ai (list order decides against Duet). Notch song
  peek's doors fade in/out (AnimatePresence); leaving doors ease in; the call picker uses the pill's 31 px corners.
- Stale desktop widgets (seen: the Canvas widget still showing November on Dec 7 while Canvas had HW due today): a
  `desktop_widgets` read's own text joins `panelText`, and `holdWidgetDates(reply, dates, now, warnStale)` opens with
  "Heads up: this widget hasn't refreshed since about <date>…" when every dated item is ≥14 days old; `fixWeekdays` turns
  "this Monday, the 9th" into "Monday, Nov 9, already past" when that weekday+day is behind us. `look` reads never warn.
- Showing an agent your screen without Watson's model: `wantsScreen` (shared/partner.ts: screenshot / show|send|share …
  my screen|window|page|tab / look at|see my screen / what's on my screen) in `askPartner` adds `screenPicture()` (index.ts:
  the window you're in via `captureUserWindow`, refused for `privateScreen` apps, userData/drops/screen-*.jpg) to the files,
  so typing in the box, ⌥-key listens, "Hey ChatGPT" and connect_agent all carry it. In a live call the bar's screen button
  (`agentCall('screen')` → `showScreenInCall` → `PartnerPanel.showInCall`: ATTACH + SUBMIT "Here's my screen (App).")
  puts it into the agent's chat while the voice goes on; `AgentCall.showing` sending/sent/failed (+ `showWhy`) is the bar's
  status for 3.2 s. Whether a site's voice mode reads a picture sent mid-call is the site's: check on the real Mac.
- Songs described, not named: `matchPlay` returns null for theme/soundtrack/score/intro/credits/cartoon/Disney/Pixar/
  anime/musical/"from the"/"song from"/"that goes"/"the one" and a trailing "next", so the model answers; the `music` tool
  tells it to name the real track + artist/composer ("Married Life Michael Giacchino" for the Up theme) and keep short
  title words. (The quick path searched "up theme song" and played "Up Next Intro".)
- Quitting puts dipped music back first (`before-quit`: `unduckMusic` on `musicDucked`, inside the 1.5 s keepSignedIn wait):
  reinstalls mid-dip had left Spotify at 26/100 for good.
- Notch balance (e2e "Notch gallery": rest, hover, song, song hovered, AirPods, listening on a Mac without a camera and two
  camera sizes; shots g-*.png + notch-gallery.json, fails if a mark leaves the island): a song with agents puts cover + bars
  on the left and the agents on the right, on every Mac (`musicDoors`, `barsLeft`); a hovered song moves Watson's face into
  the agents' row (`faceInRow`, `.row-face`) instead of hiding it; a camera notch with agents, hovered (`.wing-quick`),
  pads the face and agents inward so the dashboard and live buttons at the ends never cover them; the face's status badge
  sits low in a notch (its top is the screen's edge). Call switch agents are round.
- AirPods as the default mic: opening a Bluetooth mic puts them in call mode (music at call quality, a stem press mutes
  instead of pause/next). The helper's plain mic uses the built-in mic then (`AccessoryWatch.builtInMicInstead`, set on the
  input unit's CurrentDevice) and voice processing is skipped (Watson's voice is in your ears). Chromium's
  `HardwareMediaKeyHandling` is off, so Watson's pages never take the media keys or AirPods presses.
- Live talk has no off switch in its listening bar (Esc ends it); the dictation view keeps the switch that turns live
  talk on (`LiveSwitch` only when `capture !== 'live'`).
- Reminder heads-ups (`src/shared/reminderAlerts.ts` pure + tests/reminderAlerts.test.ts; `src/main/reminderAlerts.ts`
  = reminder-alerts.json, 0600, fired keys + notes): 6 h and 1 h before a reminder is due, while it's open (`dueNow`: the
  closest lead whose time has come, once per reminder + lead + due time; none once due). Checked every 5 min, on helper
  ready, on `calendarChanged` (EventKit's change covers Reminders) and after a tick-off (`recheckReminders`). Shown through
  `showAlert` (app "Reminders", body = `shortLine` "in 3 hours"), so the notification rules apply. The Notifications page
  (`alerts:get`) lists banners (2 h) plus reminder notes (`KEEP_MS` 12 h, one per reminder, `noteLine` "Due in 3 hours ·
  8:17 PM"); a row's ✓ (`alerts:done`) ticks the reminder off, × (`alerts:dismiss`) puts it away for good (banners:
  `dismissedAlerts`). A reminder done anywhere drops its notes on the next check. e2e "Reminder heads-ups" (seam
  `__watsonReminderCheck`).
- e2e "Now playing in the notch" is timing-flaky on the owner's busy Mac at HEAD too (title/× stability); it passes on a
  quiet run.
- Watson's own job vs agents (system prompt opening in brain.ts): Watson does the Mac work itself (apps, music, automations,
  tune-ups, files, reminders/calendar/notes, notifications, reading out agents' answers) and hands anything needing more
  thinking, research or planning to the user's agents (`connect_agent`); an "Accuracy comes first" line forbids inventing
  or adding to what was asked. "Plan my week" (`PLAN_WEEK` in shared/partner.ts) goes to `plannerAgent` (the agent whose
  app reaches a calendar, else Duet → Claude → ChatGPT) with `planRequest` (ask before adding anything); `plan_week` only
  when the user has no agent.
- Notch light: `.light-shoulder`/`.light-edgeline` have z-index 1, above the island's own black shoulders (the right one,
  `::after`, painted over the right curve and the edge line's start: that corner looked broken).
- Agent hangs up: the call watch (`VOICE_STATE`) also ends on the call's own RTCPeerConnection closing (`W.pcs`, `pcSeen`)
  or the site's start-voice button coming back after its end control went (`endSeen`), 1.5 s after; `agentCall.step`
  'ended' shows "Call ended · m:ss" (`ac-ended`) for `CALL_ENDED_MS` (1.8 s), then the notch rests.
- Notch-style dashboard folds away when another app takes focus (`foldOnClickAway`: not while a Watson window is focused,
  a Mac dialog is up (`dialogsOpen`, counted by wrapping `dialog.show*`) or files are dragged); while another Watson window
  is in front it keeps the notch handed over (`watsonFront` in `sendAttached`, re-sent on `browser-window-focus`). The
  floating notch drawn over an unfocused panel covered its content. A hidden Watson stays down while the dashboard hangs
  from it (`atRest` counts `homeAttached`), so a close folds into a real notch that rests ~0.3 s, then glides up.
- Coding agents' reports: `finishedLine` is only who/where/how long (the request is the user's own words and was read back);
  the session keeps its last message in full (`final`, ≤6000, never published) and a tap on the news (`sayNews`) speaks the
  line plus `summarizeReport` (one Haiku `oneShot`, `REPORT_SYSTEM`, 9 s cap; else `clipSpoken` of the message).
- "Hey Watson, …" carried into a request: `wakePrefix` holds everything heard up to the wake words (music or talk before them
  included). When a later guess no longer starts with it, helper `afterWake` cuts after a wake-like pair (`wakeLike`: "he
  wasn't", "a watson"…) found no further in than the prefix reached, else drops only the opening words that equal the
  prefix's; a guess sharing none is all request. (It used to drop as many words as the whole prefix had: "Play … on
  Spotify please" became "Spotify please".) `plain()` in shared/quick.ts also takes "Hey/OK/so, can you…", so polite plays
  go straight to Spotify with no model call.
- Drop zone opens only close to the notch (`DROP_OPEN_X` 200 either side of its centre, `DROP_OPEN_Y` 56 below its lower
  edge, scaled); once open it holds over the zone plus a margin (330 wide, 90 below). It used to open anywhere in the upper
  40% of the screen, over windows the user meant to drop on. e2e: "Drop a screenshot with no file…" and "File shelf" time
  out when run right after "Files without aiming" (at the previous commit too); each passes alone.
- Website pictures: `python3 scripts/website/desktop.py screenshots/website/desktop.png` (a desktop + menu bar with the Mac's
  time), then `ONLY='website pictures' node tests/e2e/run.mjs` (stages each moment with the test seam `__watsonShow(patch)`
  on a fake camera notch, photographs the overlay/dashboard with that desktop behind them → screenshots/website/raw), then
  `python3 scripts/website/compose.py` → screen/ (2880×1800), macbook/ (framed, transparent) and closeup/. Skipped in normal runs.
- Song + agents in the notch, hovered (e2e "Song in the notch, hovered…", samples every ~9 ms): the peek ends with `hoverLong`
  (one change, not two) and holds while hiding (`veiled`; its bars stop). Watson's face and each agent are one element across
  both places (`layoutId` `watson-face` / `door-<id>` while `doorTravel`, `layoutCrossfade={false}`), so they glide; the row
  face sits outside the fading door-row, the door-row AnimatePresence is `popLayout` (a leaving row held its room a frame and
  pushed the face 26 px), the song row's max-width is from the final width and `.pill.travel` drops the 0.3 s margin slide,
  and the song view is pinned to its final width (stretching with the island moved their targets mid-glide). Sounds:
  `warmAudio()` makes the AudioContext while idle and suspends it between sounds (`new AudioContext()` blocked the page
  0.7 s: the sleep chirp froze the notch as it hid).
- Agent pages and the mic: `sitePartition` allows `media` (audio only) to a page in a voice call (`micPages`, even hidden)
  or to a page on screen (`onScreen`: its window visible AND its own view visible; other agents' pages wait hidden in the
  same panel window), so a site's own dictation button works in the open panel or a desk's computer. Hidden background
  pages never get it; no page gets the camera. e2e "Personal agent: two doors…" checks `navigator.permissions` both ways
  (its later buddy step already failed at f43bf1b).
- Hidden Watson and the dashboard: `UIState.homeUp` (sendAttached: the panel visible, not minimized, not folded; cleared at
  the fold's hand-back and on close) keeps `atRest` false, so a hidden notch stays down while the dashboard is open even
  when it isn't the window in front (`homeAttached` needs focus and is never true in tests). e2e "Hidden Watson: the notch
  comes down for the dashboard…"; the test reset closes a dashboard left open. Measured on the M1 (CDP, rAF gaps): open and
  fold at 60 fps, ≤2 late frames, no long tasks. The fold's page fade is 0.16 s (ease-out) so the shape folds as one black
  piece. The News headline dims on hover (no underline). e2e "Live voice: weather" and "Dashboard in the notch" fail when
  run after "Click opens dictation"/hand-offs at HEAD~ too; each passes alone.
- Notch panel page fade = WAAPI on `.home-main` (id `notch-page`, literal opacity keyframes) started with the clip in
  Home.tsx: open 340 ms after 220 ms, fold 160 ms ease-out; CSS fades on `.home-main > *` are off there. Checked on the M1
  with `screencapture -R` bursts: the CSS fade ran in the page (computed opacity fell) but never reached the screen while
  the clip moved (cut-off words mid-fold). Every opening cancels a held `notch-page` fade first (any shape).
- Website (`website/`: index.html, styles.css, app.js, img/): static, no build. The MacBook is drawn in CSS; its screen
  stacks the 2880×1800 JPEGs in img/ (from screenshots/website/screen) and zooms per moment (`SCENES` in app.js: `zoom`,
  origin top centre; ×1.3 under 700 px). Feature crops `img/f-*.jpg` are cut from the same screens. To refresh: run the
  "website pictures" scene (now also 11-tuneup, 12-dashboard-automations, 13-dashboard-agents; `alertMode: 'off'` so a
  sample reminder's heads-up never takes the notch), `compose.py`, then re-export the JPEGs. Preview: .claude/launch.json
  "website" (python http.server 4173). Automation icons use `act-<action>` classes (a bare `ask` picked up `.ask`).
- Recording by voice: `matchRecordCommand` takes "record" anywhere a request starts (after "can you", a comma, "and"), "…, record
  it", and kinds course/seminar/presentation/webinar/video/podcast; asking about recordings ("my last recording", "what did I
  record") and "record a reminder/player/label" are not starts. Something watched on the Mac ("I'm watching", video, YouTube,
  webinar, podcast, "on my Mac") = `source: 'mac'` → helper `record.start {mic: false, system: true}` (`inputs` in recorder.ts;
  headphones left the mic hearing nothing), kept in the meta for resume. The `recordings` tool also has `start` (kind, source
  mac|room) and `stop`, so any other wording still works. Finished or failed notes add a Conversation turn ("Key points from
  “X”", `notesAsk`) with the notes: the panel alone was missed with the sound off or nothing saved.
- A notch's dashboard keeps the floating notch handed over whenever it is open (not only while focused) and stays at the
  menu bar's level on blur, so two notches never draw over each other; clicking into another app folds it away.
- Notch peek and the dashboard: the overlay keeps its peek while the dashboard hangs from it, and the tab draws the same
  peek (`TabPeek.tsx`: dot/logos/cover left, face centred without a camera, DotClock/peek/bars/agents right; width
  `notchWidths().peek`). The peek used to switch off at the hand-over while the tab drew the wide "Timer · 7:49" note: a
  jump on every open and fold. `EqBars`/`BudsGlyph` live in components/Readouts.tsx (shared by both). Checked on the M1 by
  filming (`screencapture -v`, frames pulled with AVAssetImageGenerator).
- A personal agent's unread message (`PartnerDoorState.unread`) stays on the notch as a `chat` note (`unread-<id>-<n>`)
  once its own 9 s note has gone, only while nothing else (song included) is there; a tap opens that agent
  (`partnerToggle`), × puts it away until another message comes. It reads name · its own first words (a leading repeat of
  the name dropped: "Claude Duet answered" → "Answered"); `LiveItem.unread` draws `UnreadMark` (components/AgentMark.tsx:
  the logo with a blue dot, or the count past one, z-index above the stacked logo's own; one pop + one ripple, then still),
  and a resting notch's peek says "● New" / "● 2 new" (`.peek-new`), in the overlay and the dashboard's tab (TabPeek).
- Helper mic tap: built from the hardware's rate (`inputFormat(forBus: 0)`): after switching from AirPods to the built-in
  mic the node's output format still said 24 kHz and `installTap` threw "format mismatch" (an uncaught crash loop).
- Website (`website/`): a 3D MacBook (`.rig` with lid/deck in CSS 3D; scroll leans it, the pointer turns it, both
  smoothed in app.js) with real panels cut out of the screen pictures floating at depth (`website/img/cut/*.webp`, made by
  `python3 scripts/website-cuts.py`), a drifting sky (blobs, grid floor, grain), a bento of tilting picture tiles (no
  feature lists: a 2–4 word title each), ribbons of drawn notch notes, AI logos orbiting Watson. Logos in
  `website/img/logos` (simple-icons CC0, OpenAI/Grok from AgentMark). Don't reuse a class name across sections (`.ring`
  was both the timer ring and the orbit's rings).
- Agents' asks, made clear and pressable (Dec 9; a Duet ask showed only "It is asking for your OK." and Approve said "isn't
  showing any more"): `ASK_SCAN` climbs from a bare button row to the card holding words (≥60 chars, ≤4000), reads the
  nearest earlier block above it (never at body level, never for a dialog) and a dialog's aria-labelledby/-describedby.
  `classifyPageAsk` prefers the asking words by the buttons, then the agent's own message; hints are only short (<40)
  non-asking lines. `okLine` = the header's plain line (`summary`, amber `.at-summary`): "Wants to upload resume.pdf…"
  (trailing "before I…" dropped) or from the go-ahead ("Yes, tailor it" → "Needs your OK to tailor it"); with no words
  at all the question is that line and `guessed: true`. `askPress(label, buttons, question)` presses when the label sits in
  one row with all the ask's buttons and the question (unless guessed) is anywhere on the page, with pointer events + click.
- Website, round 3 (Dec 9): the screens are WebP on a real photo wallpaper (`scripts/website/wallpapers/night-peaks.jpg`,
  Unsplash). Pipeline after compose.py: `python3 scripts/website-cuts.py` (cuts from screenshots/website/screen, the plain
  gradient desktop), `python3 scripts/website/islands.py` (cut/island-*.webp: the same notch panels as Watson's pill style
  draws them, rounded all round, no shoulders or camera band; used wherever a panel floats free), then
  `python3 scripts/website/rewallpaper.py scripts/website/wallpapers/night-peaks.jpg screenshots/website/screen website/img`
  (rebuilds desktop.py's gradient and mattes Watson's pixels onto the photo). Floating notes in the hero are pills
  (`.notch.isl`: what it's about · words · Watson's face, like pill.tsx), never notch shapes. The MacBook is seen from
  above (`perspective-origin: 50% -60%`, lid open at 12°): aluminium lid edge, hinge, real key rows built in app.js
  (`KEY_ROWS`), speaker grilles, trackpad, front scoop.
- Info cards (`cards` block, `InfoCards` in widgets/Blocks.tsx): icon (one emoji, or the title's leading emoji) + title,
  subtitle, then `points` (≤5 short phrases) or one sentence; a long run-on body (semicolons, middle dots, long comma
  lists) is split into points by `cardPoints` (src/shared/cardPoints.ts, tested). Columns by count (`data-cols`: 1, pairs
  for 2/4, threes otherwise; fewer on a narrow window). The system prompt and show_panel description ask for calm cards.
- Dashboard never see-through: `.home-main` is opaque; a fold message is sent only while the panel is still folding
  (`homeFoldSeq`: closed and reopened within the width read once left it folded on screen); a panel that is focused and
  still folded 1.4 s after a fold is restored (useHomeShape); `show` calls `webContents.invalidate()`.
- The panel's speaker shows on while Watson speaks (live talk speaks even when muted).
- Fillers (`pickFiller` in src/shared/fillers.ts, tested): by what's happening (thinking about a question, "why/how" gets a
  thoughtful opener, a step's own words: "Checking your calendar.", acting: "On it."/"Sure."), never one of the last four
  (`fillersSaid` in index.ts). No more "One sec." loop.
- e2e "Dashboard in the notch" fails its "shrink to one row" check at HEAD too on Linux (flaky).
- Dragging a file over the open typing box (`DraftEditor` `dropping` = `litDrop`; the composer wins over the drop zone
  in `modeOf`): `.composer.attaching` dims the words and bar, `.attach-cue` draws a lit dashed frame inside the island
  with a "Let go to attach" badge (eager face + `Paperclip`), and `.attach-ghost` is a dashed slot after the chips. A drop
  always attaches (`dropIn` forces 'ask' while `isReviewing`); new chips pop in (motion spring). The island's
  `onDragLeave` ignores moves between its own parts. Nothing loops.
- Website MacBook in WebGL (`website/mac3d.js`, three.js r170 vendored in website/vendor/three, loaded via an importmap
  and `import()` in app.js; no WebGL or an error = the CSS laptop stays): millimetres of a 14" MacBook Pro, bead-blasted
  aluminium (noise roughness + normal maps), RoomEnvironment reflections, ACES, a soft key shadow, rounded keycaps whose
  legends come from one canvas atlas (`legendAtlas`, KEYS in website/keys.js shared with the drawn keyboard), grilles,
  trackpad, hinge. The live screen (`#screen`, 1470×956 CSS px, so mac.js's --s is 1) is a CSS3DObject on the lid,
  rendered by CSS3DRenderer with the same camera. The camera distance and aim are solved (`fits`) so every pose
  (lean −3…13°, yaw ±13°) fits the stage. Never give `.scene3d` (an ancestor of the CSS3D layer) a CSS `perspective`:
  Chromium then misses the screen when hit-testing (clicks fell through); only `.rig` (the floating notes) has one.
  Check with a Playwright Chromium using `--use-angle=swiftshader`.
  Space gray (Dec 11): aluminium 0x86888d (roughness 0.46), lit by `studio()` (a dark gradient sphere with soft
  emissive panels at the angles the deck and lid reflect, through PMREM; no RoomEnvironment: it made the metal look white),
  exposure 1. The trackpad never receives shadows (it sits a hair above the deck: stair-step acne). The no-WebGL CSS laptop
  uses the same darker greys. Floating `.sat` cards around the WebGL laptop take `--w: min(980px, 84vw)` (they inherited
  `--w: auto` and grew wide enough to cover the screen).
- Recording starts show in the Conversation (and Watson on the side): `startRecording(..., said)` adds a turn with the words
  heard and a `recordLive` block (`RecordLiveCard` in widgets/Recording.tsx: live clock, Pause/Resume, Stop while it runs; a
  quiet "recorded" line after); a failed start adds a ⚠︎ turn (`userWhy`). The notch's recording peek shows the time as LED
  dots (red `.pill-timer-dot.rec`). Website screen: no zoom (`zoomFor` = 1), so wallpaper, menu bar and icons keep a real
  MacBook's proportions.
- Agents' questions in the notch: opening one gives the overlay the keys (`window.watson.focus()`); a question in words puts
  the cursor in the reply box ("Answer Claude…"), an approval focuses the go-ahead; 1–9 press the agent's answers in the
  order shown (`.at-key` badges; not while typing). The "needs you" note's second line is the plain `summary` when there is
  one. `replyAfterPrompt` also drops search notes ("Searched 12 sites", "8 sources"), thinking toggles, feedback prompts,
  and stops at Perplexity's "Related" / "Ask a follow-up".
- Website faces: `website/face.js` (`faceSVG`, the same geometry as Mascot.tsx) is the only face drawing; mac.js uses it on
  the screen and `wakeFaces` turns every `<span class="face">` on the page (sizes: `huge` 64, `giant` 116, else
  `data-size`) into it, with its own random blink; big faces watch the pointer and hop on hover. Palette = Watson's mint +
  sky + lavender (`.grad` settles from lavender→mint once, `.rv` headings rise out of a blur as they scroll in).
- Website moments cards play little demos (`website/demos.js` + `demos.css`): each `[data-demo]` tile gets a small Mac
  (wallpaper, menu bar, notch with views pinned at their final size in `.mclip`, an SVG pointer) and an async script
  (`run`) that loops only while the card is on screen (`d.wait` pauses off screen, `Stop` ends a run); Reduce Motion shows
  `final`. Demos: ask (agents in the notch → Claude answers), asks, call, talk (live talk moves a meeting and texts Sam),
  drop, today, glance (timer → song → AirPods with the app's `BUDS` glyph, also used by the ribbon). Class names start
  with `m` (a bare `.pad` on the page once gave the rows a grey box). The call and drop demos copy the app's real views
  (AgentCall.tsx picker + call bar; Overlay's drop zone "Ask about it · face · Shelf", then the composer with a file chip).
  Around the 3D MacBook: two columns of `.sat` cards/pills (`.hc` cards: Claude asks + Allow, Reminders, ChatGPT in the
  notch, Mac health gauge; plus the song and Grok pills), looped by `startHero` while the laptop is on screen; under
  1240 px wide only the two pills stay.
- Website on phones (≤700 px, last block of styles.css): the laptop is 94vw with no floating notes (`.sat` hidden), the
  moments row scrolls with faded edges, tiles take `aspect-ratio` (demos 1/0.92, pictures 1/1.04, the wide picture 1/0.8)
  instead of fixed rows, demo text is `min(3.4cqw, 6cqh)`, the agents' words come before the orbit, the privacy points are a
  2×2 grid. Checked at 375/390/430 (scratchpad seq/demoshot scripts: no overflow, every demo view inside its tile).
- Website demo screens are one 44em-wide Mac (`--screen: max(44em, 100%)` in demos.css `.mini-in`): the wallpaper is drawn at
  that width, so a narrow card is a close-up with mountains at the notch's scale (a 100%-cover wallpaper made the notch look
  huge). The menu bar stays complete: Apple, Finder, File/Edit/View, then Go/Window/Help (`.mwide`, container ≥520 px),
  battery + Wi-Fi + Control Center (`.mcc`, ≥400 px) and the clock (`STATUS` in demos.js).
- Website MacBook close-up: `mac3d.js` `focus(fz, w, h)` glides the camera from the whole MacBook to the top of its screen
  (`placeCamera`: frame = 60% of the screen's width on desktop, 44% on phones (`narrow`), wider while a panel needs it:
  `onIsland` from mac.js → app.js `span`); app.js `focusFor` ties it to scroll (close once the laptop reaches the window's
  middle), `.scene3d.close` hides the floating cards and fades the stage's lower edge. mac.js plays each moment with a
  visible pointer (`.ghost`, `point`/`tap`; hidden by `user()`), shows "Click the notch" (`.isl-cue`) at rest once the
  visitor has taken over and hasn't clicked it; SCENES carry `chip` + `icon` for the moment buttons (a 9-column grid, 3×3
  on phones) and `#playAll` resumes. Up close section (`.closeup`, between the moments and the ribbons): a CSS 3D lid
  turning slowly (app.js sets `--rx/--ry`) holding the demos.js `closeup` story; `d.step(i)` fires `demo-step` so
  `#cuSteps` follows. Don't name a mac3d variable `span` (the camera fit already has one).
- Website demo is pinned (`.demo-pin`, sticky under the 61 px menu; `.demo` is one screen + 90vh tall): the MacBook holds
  still while the camera glides in over the first `ZOOM_SCROLL` (0.45) screen of scrolling (app.js `focusFor`), and the
  caption + moment buttons (`.demo-bar`: caption | 9 buttons | round play) stay under it, so a click and the notch are on
  one screen. A button picked while zoomed out scrolls on to the close-up (`zoomIn`). The body is `overflow-x: clip`,
  never hidden (hidden made it a scroller and turned off every sticky part). mac.js views are sized from the app's own
  CSS and screenshots: agent panels 520 wide (13.5/11 px header, 14 px answer, 34 px buttons), Watson's panel 680 (12
  hours, 5 days of weather), drop zone 460 × 128 halves with icon tiles ("Ask about it" · face · "Shelf"), music notch
  housing + 2 × 121, the dashboard at the app's type sizes. Compare by rendering mac.js alone at 1470 × 956 (2×) next to
  the same crop of website/img/*.webp.
- Files to your agents are checked, never assumed (seen live: a screenshot to Claude Duet didn't arrive and the words went
  alone): `attachFile` (partnerPanel.ts) tries the page's file input, then a paste into the box, then a drop on it, and
  counts as attached only when `ATTACH_SEEN` grows (picture previews, the file's name on the page, "remove" buttons). Not
  seen = nothing is sent (`why: 'noattach'`, "didn't take the picture, so nothing was sent"). Reading the answer
  (`PAGE_TEXT`) skips what isn't drawn (display/visibility, 1–2 px screen-reader hints), nav/aside and page furniture roles
  (navigation, status, tablist, toolbar…); `replyAfterPrompt` takes the newest copy of your words that has an answer after
  it (a side list repeats them with "Claude is typing" under it), and CHROME drops "X is typing", "N need input", "Press
  Space…". A visible "… is typing/thinking" line (`TYPING`) counts as working for the first 3 min. The mock agent page has
  that side list, and a file named "ignored…" is dropped (e2e checks nothing is sent).
- Bug sweep (Dec 11): "stop"/"bye" said while a turn still works aborts it (BYE branch); Esc in another app with a card
  waiting leaves "speaking" (hushed, goIdle when the turn is done), so Esc isn't kept from other apps; `later()` and
  `runRoutineNow` bump `quickSeq` (a slow quick answer never lands on a newer one); `holdPanel` hushes the turn and
  `afterSpeech` never listens for a held card. Agents: a page stays `KEEP_CHAT_MS` (31 min) after an ask, and while a
  question waits (`askKey`) or you're looking at it, so a follow-up stays in the same chat; another agent's listen/send is
  never replaced by an answer; a question over another's finished answer marks that answer unread on its door. Quick
  paths: months are whole words, impossible dates are none, "tonight at 12" = 23:59; `matchPlay` leaves recordings,
  voicemail, messages, audiobooks to the model and "put on some X" needs a music word; video full screen / normal speed
  only as commands. `parseLocal` takes ISO only. Send presses repeated within 1.5 s are ignored (`repeatSend`).
- e2e: "Personal agents: the typing box…" times out in its last `setSettings` when run right after "Personal agents: no +…"
  passes (at 5cce90f too); each passes alone. "no +" itself is flaky in the group.
- Asked in the open dashboard (`ui:ask`/`ui:askFiles` from the visible home window, `homeAsking`): `UIState.homeTurn` keeps the
  island a pill (`modeOf`; only an error or a ringing timer opens it) and the Conversation page shows the live turn with its
  cards; cleared by a fresh listen or the panel going. Before, the notch opened over the dashboard, folded it away and opened
  again (the "blinking"). The live turn hides once its saved copy is there (`landed`: same words, saved after `turnFrom`).
  Part of the notch, the top bar's title and search keep clear of the tab (`--tab`). One bad saved turn is skipped (`Safe`
  error boundary in components/Safe.tsx), never a blank dashboard.
- Website download (`#get` in website/index.html): "Download for Mac" is the one `a[data-download]`; its href
  (`downloads/Watson-arm64.dmg`, next to the page) is the only place to change when the DMG lives elsewhere (a public
  release page or a store). The hero's main button says "Try it free" and goes to `#get`; three steps under it (drag to
  Applications, right-click → Open the first time since it isn't notarized, click the notch).
- Conversation blink (Dec 11): a turn asked while the dashboard is open is drawn live, then its saved copy takes over. The
  saved copy used to get `.turn.fresh` (the rise-in starts from transparent), so the words vanished and rose in again.
  Home.tsx `isFresh`: a turn whose words were drawn live (`seenLive`) or that was saved within 3 s of a live turn
  (`liveSeenAt`) is never fresh; the live turn draws its cards even when not `homeTurn`, and `.bubble.pending` is full
  opacity, so the hand-over changes nothing on screen. The chat also stays pinned while cards finish loading
  (ResizeObserver on `.home-scroll`'s children). Watson on the side (`Companion.tsx`) swaps by `landed` too, with an
  instant exit (it used to show the turn twice while the live copy faded). e2e "Conversation: a question asked there
  never blinks…" records every page change (MutationObserver: timers are throttled in test windows).
- Widget dates: `widgetDates` ignores Watson's own `nowLine` and `DATE_RULES` (both go with every widget read and are
  in `panelText`): today's date from them had switched the out-of-date warning off and let "tonight" through.
- AI desks: the same-size rule clips only `.desk-text` spans and leaves `.agent-links` alone (`overflow: hidden` there
  cut off its accounts pop-up and `min-width: 0` squeezed it).
- e2e and throttled test windows: springs, glides and rest-time timers run far slower in the invisible windows, so checks
  of sizes wait (`until`) for the settled value rather than sleeping a fixed time. Frame-sampling scenarios that only make
  sense with windows drawing nonstop take `{ motion: true }` (run with E2E_MOTION=1, like "Motion:"). `E2E_KEEP_PROFILE=1`
  keeps the test profile; the app's console is in screenshots/e2e/app.log. Scenarios of the card board that left the
  dashboard (People, the Widgets page) are skipped.
- Agent pages' new tabs (`src/main/popups.ts` `handlePopups`, used by partnerPanel and deskSites): the agent's own site and
  sign-in pages open in a small Watson window; other sites go to the user's browser; a blank tab (connectors open
  `window.open('')`, then set its address: it was denied = "Your browser blocked the sign-in tab") gets a hidden window
  whose first trip off the agent's sites is opened in the browser (kept hidden 10 min so the page doesn't see it closed).
  The pill says "Opened in your browser · host". Tests record `browser:<url>` in `__watsonOpened`.
- Dashboard "emerging" listener: `go()` always removes it, and `ready` lets go of a destroyed window's: a dashboard
  closed before it showed left it behind and every later open threw "Object has been destroyed" (23 in one e2e run).
  Full e2e on Linux (Dec 11): 164/175; the rest are order-only (each passes alone) or the known flaky ones above.
- The voice in light (`components/VoiceField.tsx`, owner's pick: libraries.dev/voice = npm `voice-glow` 0.5.0, MIT, pinned;
  checked: no network/storage calls, 2D canvas only): `VoiceBeam type="pill"` over an empty host span, absolutely over the
  whole layer (z 2, pointer-events none) of the compact bar, the panel, the agent call bar and an agent answer card, so
  the glow sits on the island's lower edge; `IslandRadius` (context from Overlay = the island's `radius`) gives its corners.
  `level` is a per-frame getter over IPC levels (`you` mic, `watson` speak:level, `call` the louder of agentCall:level);
  `thinking` = no level, `colorVariant="ocean"` and our own sweep through `motion` (gather → a beam travelling ±0.75 and
  back; the library's `processing`/`useVoiceProcessing` is Libraries Pro, not in the package). `paused` under Reduce
  Motion. The dictation box keeps `Bars`. Review: vite-build a scratch page with VoiceBeam + Playwright, or e2e shot
  01g-live-glow. www.inspora.design is behind a Vercel bot check (no fetch, no headless browser).
- Brand beam (`components/Beam.tsx`, npm `border-beam` 1.4.1, MIT, pinned; pure CSS, no network): one meaning per colour —
  colourful travelling beam = an AI working for you, blue (`ocean`) = Watson thinking, gold `pulse-inner` = needs your OK
  (`staticColors`, or gold drifts green). Only on dark grey cards: Today's AI work card while an AI works, the dashboard's
  needs-you card (warm amber tint + hairline to match), the Ask box while a dashboard question thinks. Never on the island:
  on its pure black (pill, panel, notch) the beam turned murky, so the island keeps its own Light. The beam's radius must
  equal the card's (`--r-md` 14 for all three), or its corners show crooked. Mounted only while it means something.
  `.beam-layer` lies over its parent (needs `position: relative`). Website: `node scripts/website/beams.mjs` writes
  `website/beams.css` (stable ids `wb-work`/`wb-needs`/`wb-cta`); an element takes `data-beam="wb-…" data-active` plus a
  `<div data-beam-bloom>` child (the Download button is wrapped in `.cta-beam`: `.btn::after` is taken).
- Buddies are bots (owner's pick: libraries.dev/bots = npm `bot-avatars` 0.2.2, MIT, pinned; 2D canvas, no network):
  `BuddyLook` (shared/buddy.ts) = type (18), color, finish fabric/plastic/smooth/flat ("Fuzzy/Glossy/Soft/Flat"), face
  eyes|mouth, hat, glasses, headphones, bowTie, accessoryColor; `cleanLook` carries old hand-drawn looks over (shape →
  type, texture → finish, specs/shades → glasses, helmet → headphones, bow → bow tie); `withType` swaps to the new
  type's own colour unless one was picked. `Buddy` keeps the old box (the bot is 0.76 × size; the library's own negative
  margins let its 1.5× overscan canvas spill, so never position the canvas yourself; pointer-events off). Still unless `live` (the editor's stage, interactive) or its
  `agent` is busy (`setBusyAgents` from main.tsx: agentTalk sending/working, agentCall connecting/live → state working);
  never in test windows (`setBuddyStill(faceStill)`). With ~50+ canvases at once fabric bakes its fur on idle time, so it
  looks darker for a few seconds (only the editor/#buddies). Review: #buddies or a vite scratch page.
- Hidden Watson and notifications: `atRest` counts `s.alert`, so a hidden notch glides down for a notification the
  notification rules let through (`easeSoft`, 620 ms, no settle) and back up when it's gone; `syncVeil` keeps anything
  from sliding up while the pointer is on it (`startPeek` instead). e2e: "Hide Watson" (35b-hidden-notification).
- Linked calendars (`calendarFeeds.ts` `text`/`fetchFeed`): big private Google feeds can take 10–30 s, and the old 10 s × 2
  limit failed every time. Now one fetch per feed at a time (`loading`), 45 s, the last good copy answers at once while a
  new one loads, and with no copy a read waits ≤12 s. Logs say why (`HTTP n`, `timed out`, `offline`) and how long.
- Reopening a warm (hidden) dashboard: macOS shows a hidden window's last picture until the page draws again, which
  flashed a half-faded frame from the last fold before the grow (the Conversation "blink", filmed on the M1).
  `emergeHome` sets opacity 0 before `show()` and back to 1 on IPC `home:painted` (Home sends it two animation frames
  after an `emerge`; a hidden window draws none), or after 140 ms. Not under WATSON_INVISIBLE.
- Coding agents waiting on you: `askOf` (shared/codingAgents.ts) turns Claude Code's AskUserQuestion (first question +
  option labels) and ExitPlanMode into `CodingSession.waiting`, cleared by the next main-thread line or an interrupt;
  `app` = the log's `entrypoint` (claude-desktop, cli, vscode…). Published while < 2 h old (`waitingNow`). Pill note
  `codingask-<id>-<since>` (tone attention, "Claude Code needs you" + the question) comes before the working note; a tap
  on either (`coding:open` → `openCodingApp`) brings forward where it runs: the Claude app, Cursor/VS Code, the Codex app,
  else the running terminal (iTerm/Warp/Ghostty…/Terminal). Never the dashboard (`pageFor` skips `coding-` keys).
- AI desks open the real tool (`desk:open` → `openDesk`): your coding session there → its app; a personal agent there → its
  page under the notch; else the AI's Mac app or website. Watson's own view of the desk (the computer window) is the
  desk's corner `.desk-more` button; `openComputer` folds a visible dashboard first (it sits at the menu bar's level, so
  the window opened behind it). e2e `openComputerWindow` clicks `.desk-more`; `__watsonOpened` records `app:<bundle>`.
- Conversation page never fades saved lines in: `Blocks appear={false}` for history (Home, Watson on the side; the live turn's
  cards still rise in), and `openedAt` resets whenever the Conversation is shown anew (tab picked or the warm panel
  emerging), so a turn saved while the panel waited hidden doesn't rise in on each visit. e2e "Conversation: a question…"
  also checks nothing fades after Today → Conversation.
- Speaking glow (`VoiceField`): voices use attack 0.07 s / release 0.24 s / flow 90 / reach 1.6 and a 0.8 power curve on
  `speak:level`, so it moves word by word (the library's defaults only swelled once per sentence); thinking keeps the defaults.
  The panel's shadow is `0 18px 40px -6px` so it stays inside the overlay window (≈80 pt below a full panel); 30/80 was cut.
- A notification note's × (`hideAlert` → `alert:hide`) clears `alert` and `alertShown` in main: it used to hide only in the
  renderer, and the next note from that app joined the hidden one ("2 new") and never showed.
- Tests: reminder heads-ups run only through `__watsonReminderCheck` under WATSON_FAKE_OS (a timed one landed under the next
  scenario's pill click). The fake helper returns reminder due dates as seconds like the real one (`dueSecs`). `E2E_TRACE=1`
  prints the failing run.mjs lines. "Watson window: chat history" needs earlier scenarios' history (not alone).
- Agents' live button is always there (composer `.tool.live`, call picker, `CallSwitch`): `startAgentCall` decides. Signed out
  (cookie check, or the page's `signedOut()` in VOICE_LABEL: a visible "Log in"/"Sign in"/"Sign up" control, which ChatGPT's
  signed-out chat shows with no voice button) = the call bar's Sign in (opens the agent's page); a site with no voice mode =
  `startAgentListen` (Watson's ear: words into its chat, answers read). `probeVoice` returns 'signin' then and records nothing
  (a "novoice" taken while signed out used to hide the button for good). e2e "Personal agents: the typing box…" ends with both.
- Spotify stays out of sight: `front.guard` (helper) now runs 22 s and keeps acting (up to 6 bounces): Spotify coming to the
  front sends you back to your app, and a Spotify that was hidden or closed is hidden again whenever it shows a window
  (cold starts unhide themselves). A real click on Spotify (mouse held) ends it.
- Queue: `music` action `queue` → `host.musicQueue` → `queueMusic` (index.ts): a song goes into Spotify's own queue
  (`spotifyFind` + `spotifyQueueUri`, Premium); otherwise (playlist/genre, no Premium, Apple Music) Watson's own `upNext`
  waits for the current song to end or be skipped (`watchUpNext`, reads position, ≤45 min) and plays it; nothing playing =
  plays now. A new play clears it (`playSpotifyNow(…, fromQueue)`). `matchPlay` leaves "after this song"/"when this ends"
  to the model. Never "queue" by starting it now.
- Robotic voice: the helper waits 8 s (was 5) for a natural-voice sentence before using the Apple voice (busy Mac, e.g.
  Spotify starting), and `looksForeign` needs 2+ other-language words outweighing twice the English ones, so song titles
  ("La La Land") never switch to a Spanish Mac voice.
- The voice glow (`.voice-field`) fades out toward its top with a mask (solid in the lower 38 %, gone at the top), so in a
  notch's call bar its bloom never ends at a hard line under the camera band.
- "Hey Claude" / "Hey Duet" (an agent's wake name) starts a live call with that agent (`startAgentCall`, the same as the
  live button: signed out = Sign in, no voice mode = Watson's ear); a continued helper listen is cancelled first.
- Music dips (`duckMusic`/`unduckMusic`) fade in AppleScript steps (≈0.3 s down, ≈0.6 s up), never jump.
- Conversation = a feed (owner, Dec 12): personal agents post there beside Watson's answers. `postFromAgent(id, text,
  asked)` (index.ts) adds a history turn with `agent` (HistoryTurn.agent = the agent's id; `you` = what it was asked):
  every `askPartner` answer, and an agent's own news (`agentNoted`: a page that finishes on its own now sends its newest
  message whole, `NEWEST_TEXT` in partnerPanel.ts ≤6000 chars; web notifications send their body). Same text twice = once.
  Coding tools (Claude Code, Codex) never post. `AgentPost.tsx` draws a post (logo + name → its chat, what you asked,
  the answer folded past 900 chars, Copy, "Reply in the notch", "Open X"); `.feed-from` chips filter All / Watson / each
  agent that has posted. A tap on an agent's note or its unread note (`agent:post` → `showAgentPost`, `postOf` in memory)
  opens its newest post whole in the notch (the agentTalk card, `open`, step answered: its box answers the agent, its
  logo opens the chat); with no post known it opens the chat as before.
- Watson changes his own settings when asked: `watson` tool action `set` {setting, value} → `host.setSelf` →
  `planSelfSetting` (src/shared/selfSettings.ts, pure, tests/selfSettings.test.ts) → `setSettings` (the Settings window's
  path, so shape/wake word/face/light side effects all run; muted via `setMuted`). Only `SELF_SETTINGS` (look, voice,
  behaviour, timings, home city): never keys, sign-ins, permissions or anything that sends. Unknown = an error listing
  the choices. Automations already go through the `automation` tool.
- Search everything (idea from OpenUltron/OpenJarvis's hybrid search, our own code): pure rules `src/shared/search.ts`
  (`parseSearch`: words, a person "from Sam"/"did Sam say", places "in my notes", times "last week"; `appTerms` = the
  longest words, one per Mac-app "contains" search; `scoreHit`/`rankHits` one ranking for all sources; tests/search.test.ts).
  `src/main/search.ts` `searchEverything` asks Notes, Mail, Calendar (−60…+31 days), Reminders and Spotlight at once (9 s
  each; late or refused = `missed`) and reads Watson's own stores (history turns + hand-off answers, recordings'
  transcripts, creations, Files library, shelf, clipboard when on); secrets hidden; nothing kept but `targets` (ref →
  what to open, memory only). Brain tool `search_everything` (not deferred) → `search` block (`widgets/Search.tsx`:
  chips, lit words, click = `search:open` with the ref only). Today's top-bar box ("Search everything", 550 ms after
  typing; Esc clears only the box) = IPC `search:run`, no model call. e2e "Search everything".

- Call bar's screen button (`showScreenInCall`): `frontPicture` asks helper `screen.capture {front: true}` (`Capture.front`: the
  front-most layer-0 window that isn't Watson's/the helper's, returns its `bundleId`; the remembered `insertTarget` could be
  minutes old, or none when the call started from the notch); private apps refused; no Screen Recording = the pane opens.
  Voice screens tuck the chat box away, so `showInCall` attaches and sends with `hidden` (ATTACH/SUBMIT may use the form's
  hidden box: textarea value, or a paste event on a contenteditable) and returns why it failed (logged); a page that still
  won't take it puts the picture on the clipboard ("Copied · paste it in X's chat"). Mock agent page hides its form in a call.
- Speeding up the Mac is `mac_tuneup` (never the `mac` tool, whose `volume` now needs a level: a call without one set the
  Mac to 50%). `keep` = apps the user said not to close (`isKept`: "Chrome tabs" → Google Chrome), never offered. New
  fixes that close nothing you're looking at: `quit_idle` (apps with no windows open, `idleApps` from System Events
  `-- watson:appwindows`, ≥100 MB, never music/call apps) and `memory_saver` (Chrome ≥1.5 GB: a new tab on
  chrome://settings/performance, where Memory Saver sleeps unused tabs without closing them). Plan mode's hint words for
  it include optimize/performance/faster/lag/free up.
- Mac health, round 2 (seen live: the check-up blamed Watson's own talking, offered to quit Chrome as "no windows" while
  its four windows sat on other desktops, and "yes, do it" never ran): Watson/Electron are left out of busiest/most;
  `quit_idle` needs System Events' 0 windows AND no window in CoreGraphics' list of every Space (`CG_WINDOWS`, JXA
  `CGWindowListCopyWindowInfo`, layer 0, ≥80 pt; no list = nothing offered) and never offers browsers or AI apps;
  low disk adds `open_storage` (the Mac's Storage page, nothing deleted). Answering the card in words is local
  (`applyFixWords` in shared/tuneupParse.ts, in `handleUtterance` while the card is up or the last turn was the check-up,
  ≤15 min): a plain yes = the recommended fixes, "all of them", or a fix by its words; a yes with anything else goes to
  the model. Fix ids from the model are matched loosely (`pickFixes`: ids, kinds, all/both, title words). Still one OK
  card before anything runs. e2e "Mac health by voice".
- Claude Duet's app: `findDuetApp` (shared/aiApps.ts) looks for a Mac app named "… Duet" from Anthropic at start and every
  30 min (`setDuetApp`); when there is one, `withModes` points the `claude-duet` agent at it (its own window, no place to
  open), else at the Claude app's Duet place as before. `connect_agent` duet with a job on the Mac or in Chrome
  (`macControlAsk` in shared/partner.ts) is handed to that app (`delegations.start('claude-duet', …)`), not the claude.ai
  page in the notch.
- Lighter at rest (Dec 16): `trimCaches.ts` empties a web partition's HTTP + code cache once it passes 60 MB (90 s after
  start, then every 12 h; cookies, sign-ins and site data stay): the Claude Duet page alone had 600 MB. A hidden agent
  page goes after 5 min (`IDLE_MS`), a warm hidden dashboard after 5 min (`HOME_WARM_MS`). Measured settled: ~0% CPU.
- The dock holds Today, Conversation, AI agents | Calendar, Reminders, Clipboard (asked back Dec 22), Timer, Shelf, Teleprompter | Library (sections
  Library, Files; recordings live there), Automations (owner: "you shouldn't have removed those"). Library rows have
  Show in Finder (`openLibrary(..., 'reveal')`) and Summarize; the recording card opens with one tap "Summary in Apple
  Notes" (`.rec-quick`: key points → Notes by the first AI) above the full choice.
- Notch fold: one 500 ms clip with no delay, ease `cubic-bezier(0.4, 0, 0.2, 1)`, page fade 130 ms; main hands back at
  580 ms and hides at 640 ms in notch style (pill style keeps 720/780). Filmed on the M1 (screencapture -v + frames via
  AVAssetImageGenerator): the old 80 ms delay + ease-in held a big black slab on screen after the page faded.
- Skill tips (setting `skillTips`, on; Settings → On the pill): a new Claude Code/Codex turn whose request fits one of
  your skills (`suggestSkill` in shared/skills.ts: not when a skill is named or the request starts with / or $; a name
  word + a description word, or three description words) → `UIState.skillTip` for 14 s (pill tone news, "Try bug-audit ·
  tap to copy /bug-audit"); a tap copies `skillCall` (Claude Code /name or /plugin:name, Codex $name). One per session
  per skill, one every 5 min, local only. The `skills` tool answers "which skill should I use for…".
- Other apps' notifications never pop up on the notch (owner, Dec 16: macOS already shows them, the notch only repeated
  them): `showAlert(n, key, own)` pops only `own` notes (reminder heads-ups); everything else is logged with `shown: false`
  (Notifications page, "what did I miss"). The bell (`NotifyMenu.tsx`) is one switch (`alertMode`, which still gates
  agents' notes and heads-ups), no per-app list. AI apps' banners still go to quiet news.
- Clear agent notes (owner, Dec 16): coding sessions carry the chat's title (`CodingSession.title`: Claude Code's
  `custom-title` wins over `ai-title`). The pill says "Claude ••• <title>" (owner: the moving dots sit right after the name, where a cut-off "…" was; else
  the request's first sentence), "Claude ••• 3 chats", "2 agents ••• Claude · Codex"; `LiveItem.busy` draws `WorkDots`
  (Readouts.tsx: a 340 ms timer steps one lit dot, never an endless CSS animation). A personal agent at work: "<name> •••
  <what you asked>". A long coding turn ending: "Claude finished · <title>" (`news.coding`/`title`); a tap opens where it ran
  (`openCodingApp`), no spoken summary. Personal agents' answers/asks still open in the notch to read, reply or approve.
- Watch light = real control only (owner, Dec 16: it lit for Claude's built-in browser pane): `usesMac(tool, input)` counts
  computer-use steps that act (clicks, typing, keys, opening apps; a batch with any such step; the plain `computer` tool
  unless its action only looks) and never `mcp__Claude_Browser__*`, Claude in Chrome, screenshots, zoom, listing or access
  requests. Words: "Claude is controlling your Mac", peek "In control"; a tap on a coding watcher opens its chat.
- The Brain, out in the open (owner, Dec 16: "one brain for every AI"): `src/shared/brainFiles.ts` (pure, tests/brainFiles.test.ts)
  + `src/main/brainShare.ts` (`BrainShare`, made in `startBrain`). Notes: ~/Watson Brain = one Markdown note per area,
  Preferences.md and "About me.md" (Obsidian-friendly: `[[links]]`, each line ends with its item id as a block id `^f…`).
  Written a few seconds after any change (only notes whose text changed); your edits are read back (fs.watch, and before each
  write): a changed line = update, a new line = add (source 'you'), a missing id = forget; a note that lost every line of an
  area with 3+ items is not applied. `.watson.json` keeps the hash Watson last wrote per note (notes of gone areas are removed
  only if untouched). AI tools: `agentBlock` (promptLines between `<!-- watson-brain:start/end -->`) goes into
  ~/.claude/CLAUDE.md (Claude Code + the Claude app's Code tab), ~/.codex/AGENTS.md, ~/.gemini/GEMINI.md when that tool's
  folder exists, with `shareContext` && `brainToAgents`; `withBlock` never touches the rest; the file is copied to
  userData/backups once before Watson first changes it; switching sharing off takes the block out. First sync 20 s after
  start. The digest also learns from what you asked Claude Code / Codex (`CodingAgents.learnable()`, merged into
  `startBrain`'s turns). Brain page: plain header (Open notes, Update now), "Your AIs know this too" row (one chip per
  installed tool + "New chats from Watson", the share switch), tiles; the old orbit drawing is gone. Seam:
  `__watsonBrain.share()`.
- Brain on the web (owner, Dec 16): `src/main/brainWeb.ts` `shareOnSite` keeps Watson's part (`webBlock`: plain text between
  `WEB_START`/`WEB_END`, fits the box) in Claude's "personal preferences" (GET/PUT `/api/account_profile`
  {conversation_preferences}, found in claude.ai's own code) and ChatGPT's custom instructions (`/backend-api/user_system_messages`
  {about_user_message}, ≤1500, token from the page's own session, unverified on the real site: ChatGPT wasn't signed in
  in Watson). Only when signed in inside Watson (`agentSignedIn` on the personal agent's partition); a hidden sandboxed window
  on that partition loads the site, the page merges (your text outside the markers kept), saves, reads back. Unknown shape =
  nothing written. `BrainShare.shareOnWeb` after each sync: only when the block changed; signed out retried after 30 min,
  refused after 6 h; state in .watson.json `web`. Brain page chips "Claude"/"ChatGPT" (signed out = dim, a click opens that
  agent to sign in). e2e: mock sites at `WATSON_BRAIN_WEB` (mock-api `/brainweb/*`, `/__brainweb`).
- School and work sign-ins stay inside Watson (owner, Dec 16: ChatGPT Edu with BYU showed "403 Access Forbidden" because
  "Use BYU" jumped to the user's browser, which lacked the half-done sign-in): `signInStep(chatUrl, from, to)` in
  shared/partner.ts lets every https step stay in the agent panel / desk view (and its popups) while the page you're on is
  off the chat's own site or is its login page. From a chat page nothing changes (connector sign-in tabs and answer links
  still go to the browser; e2e "Personal agent: two doors…" checks).
- The countdown line (`.island-progress`, timers/focus): sized by `width` (not scaleX, which squashed its round ends), two
  layers masked to feathered ends: `::before` a blurred warm glow, `::after` the 2 px line with a bright head. e2e shot
  42z-progress-line.png (forced to 60%).
- Downloads in agent windows (Claude Duet's "download for Mac" did nothing: logged "refused (not on screen)"): `onScreen`
  also counts a visible small window the page opened itself (its own download/sign-in page), and an app or installer
  (`RISKY_DOWNLOAD`) you click goes to your own browser (`toBrowser` in popups.ts, the URL read before `preventDefault`;
  reading it after crashed the test app), never saved or opened by Watson. Other files still save to Downloads.
- One OK card at a time: the dashboard's `.needs-you` shows only while the notch stays a pill (`modeOf(s) === 'pill'`);
  when the island opens with the card (Watson still talking), the dashboard leaves it out (two cards overlapped).
- Built prompts go where you mean (owner, Dec 17: an improved prompt for the Hills app went to a new Claude chat, in the
  background): `build_prompt` `chat` = ask (default: the chat picker) | new | current | none (shown as a text card, copied,
  nothing sent) and `chat_title` (`bestChat` in shared/chatMatch.ts over `Delegations.chatsOf`: one clear fit, else ask).
  The writer gets the Brain's context for the request and a named project's own notes (`projectNotes`: Claude Code's
  project folders → `projectFolder`, CLAUDE.md or README + PROGRESS.md, clipped, secrets hidden).
- Claude Duet's Mac app from the notch (Dec 23; bundle `com.anthropic.aibo.macOS`, setting `duetApp`, default on when
  installed; Settings → Your agents). The app stays in the background and does the work, so it can use the Mac (its web page
  can't). Pure rules `src/shared/duetApp.ts` (tests/duetApp2.test.ts), `src/main/duetApp.ts` (`DuetApp`: ask, startCall,
  mute, press, a look every 1.1 s in a call or ask, else 10 s), helper `duet.read|open|send|call|mute|press` (`enum Duet`). The app
  names its parts: `chat-input`, `aibo-user-bubble`, `aibo-typing-bubble`, `aibo-approval-card*` / `-headline` / `-outcome`, buttons
  "Talk with Claude", "End conversation", "Mute microphone". Messages come in any order: sort by "N of M" in their label.
  `duet.send` fills only an empty box and presses only Send; `why: 'notsent'` = nothing was typed, the web chat takes it. Files
  still go through the web chat. `askPartner` / `startAgentCall` pick the app via `duetHere`; `AgentCall.app` + `said`/`links`/`ask`
  = the row under the call bar (`CallBelow`). Its logo hangs the app's own window under the notch (`hangApp` 640 wide, the app's
  minimum; helper `app.hang|place|tuck`, the old frame is given back unless you moved it); `partnerToggle(id, web)` forces the
  web chat (sign-ins, a web call). Watch light: its menu command "Stop Computer Use" is enabled only while it controls the
  Mac (`AgentWindow.control`), and Stop presses it. NOT tried on the real app: sending a message, a real call. Fake helper
  POST `/duet`; seam `__watsonDuetApp`; e2e "Claude Duet's Mac app from the notch".
- Skydive (OpenAI, in the ChatGPT Mac app; not installed here, so untried): its panel stays open between tasks, so it counts as
  in control only while it offers Stop (helper `skydiveStop`); Stop presses that, else Esc twice; Watson never holds the global Esc
  while it works; "open Skydive" = `openSkydive`.
- Notes settle (`src/shared/settle.ts`, `UIState.settled`): working 6 s, an unopened answer 60 s (then the agent's dot), unread
  30 s; never while the pointer is on the notch; × = `noteSeen`. One coding chat is news once. Whoever is at work keeps a green
  `.door-dot.busy`; hovering any note shows your agents (`.note-doors`). During a call the agent's face opens its chat below the bar.
- Calls sound: `calling` (every 2.6 s while connecting), `connected`, `hangup` in sounds.ts. A hidden Watson on a camera Mac draws
  its wings back into the camera (`data-camera`), never slides up.
- A background agent page is added under the shown one, visible to itself (`behindPages`): a view that starts hidden has no size,
  so a signed-in agent answered "sign in" once another chat had been opened.
- Duet's approval cards in the notch (Dec 23): `duetDetails` (shared/duetApp.ts) splits a card into the request, app rows (what it
  may do + the app's own warning), how long, and `rest` (lines not understood, still shown); `ApprovalDetails.tsx` draws all of
  it, never folded. The card opens by itself (`shows` in `agentAsked`; not in a quiet Focus, a call, an open dashboard or while
  Watson is busy: then a "needs you" note). It never takes the keyboard or focuses Allow, and ignores clicks in its first 0.7 s.
  `proof` = the card's exact words: the helper presses only while they still match. Nothing is ever approved automatically.
- Test-app crashes (Dec 23-24): on a busy or napping Mac the test app's page or main process sometimes dies, at older commits too.
  One traced main crash (SIGSEGV, null + 0x38; same stack as Dec 17) was inside `webContents.executeJavaScript` on an agent's page
  8 ms after a blank tab's window was hidden (popups.ts). Not reproduced in a tiny app (1,250 tries). Deferring that hide with
  setImmediate didn't help (2 crashes in ~14 runs; 0 in 10 without it). Cause not known. The overlay's page redraws itself after
  a crash (`render-process-gone`, reason logged, ≤3 a minute); e2e "Notch recovery" (E2E_CRASH=1, on its own). Before trusting
  e2e results check the lid is open and `uptime` is calm.
