# What Watson could borrow from Coucou

Study of [louis-cfm/coucou](https://github.com/louis-cfm/coucou) at commit
[`dc02bea`](https://github.com/louis-cfm/coucou/tree/dc02beae0883e212031dbfea29ad6cc21364d5f5) (30 Nov 2026),
compared with Watson `main` at `5bef367`. Coucou paths are relative to that commit
(`C/` = `NotchBuddy/Sources/App/`). Watson lines are as of `5bef367` and will drift.

**Licence.** Coucou's code is MIT: porting is fine with a credit in `THIRD_PARTY_NOTICES.md`.
Its names (Coucou, Mochi), the Mochi character, icons, sounds, `docs/media/` and `design/` are
not licensed (`LICENSE-ASSETS.md`), and none of the ideas below need them. "Idea only" means
nothing is copied, so no credit is needed.

**Already ported, nothing newer.** `src/shared/wordbook.ts` still matches `C/FlowText.swift:31-107`,
and Watson goes further (`cleanWordbook`, recognizer vocabulary). The helper paste still matches
`C/FlowDictation.swift:549-711`, apart from `focusTakesText` (idea 6).
Hold-to-talk matches `C/FlowKeyLogic.swift`.

**Already as good or better in Watson.** These were checked and are not proposed:
- Barge-in and echo (`echo.ts`). Coucou just ignores the mic while it speaks.
- Prompt caching. Coucou sends no `cache_control`.
- Deferred tools.
- The memory digest's patch format.
- Hashed approvals.
- Island springs and Reduce Motion.
- Stale-listen guards (`session` ids).

**Status (1 Dec 2026):**
- **Done:** ideas 1–20 (Tier 1 and Tier 2, and idea 20 widened: every model call can run on the Claude plan).
- **Not done:**
  - 21, SpeechAnalyzer. Its vocabulary hints are unverified and its punctuation can't be turned off.
  - 22, on-device clean-up. It needs Apple Intelligence.
  - 23, self-update. Replacing a signed app is risky with a free certificate.
  - 24, what's new.
  - 25, Parakeet. It's a 650 MB download and would change the helper's build.
- **Not tried yet on a real microphone:** the wake-word changes (11, 12).
- Design ideas are in `docs/design-ideas.md`.

Effort: **S** = under half a day, **M** = a day or two, **L** = more.

## Tier 1: small, clear wins

| # | Idea | Coucou | Watson today | Gain | Effort | Licence |
|---|------|--------|--------------|------|--------|---------|
| 1 | **Esc pressed in another app never declines cards.** Coucou watches Esc globally but never takes it, and only Esc inside the island folds an approval away. | `C/IslandWindowController.swift:918-933` | `syncEscape` holds a global Esc whenever phase ≠ idle. That Esc goes to `ui:escape` → `dismiss()`, which declines the whole `confirmQueue` (`src/main/index.ts:988-1003`, `Overlay.tsx:519-527`). Esc typed in Terminal or an editor can silently decline a send. | Reliability: no lost approvals, and other apps keep their Esc | S | Idea only |
| 2 | **Dictation stop keeps the last word.** After key-up the mic stays on 600 ms, then `endAudio` waits for the true final result (3 s cap). | `C/FlowDictation.swift:77,431-435`, `C/MacDictation.swift:~90-110`, `C/AnalyzerDictation.swift:71-82` | `finish()` sends the last *partial* and cancels the task (`helper/WatsonHelper.swift:606-610`). PTT send stops at once (`index.ts:~4097`). | Quality: last words no longer lost, better final text. API cost $0 | S | MIT |
| 3 | **Common commands with no model call**: pause/next/volume, timers, "open Safari", including "pause and open X" when every part parses. Polite openers are stripped first. | `C/Voice/IntentParser.swift:13-120,307-345,636-727`, `C/Voice/VoiceQuery.swift:542-553` | `quickAction` only does arithmetic, focus and keep-awake (`index.ts:336-375`). "Next song" or "10-minute timer" is a full Haiku turn. | Cost: one Haiku call fewer for the most frequent commands, about 1–2 s faster | S–M | Idea only (new TS in `src/shared/quick.ts`) |
| 4 | **Forget the conversation after a quiet spell.** History is cut only at tool-call boundaries. | `docs/VOICE.md:78`, `C/Voice/ClaudeVoiceBrain.swift:99-108` | The last 12 messages are kept with no time limit (`src/main/brain.ts:982`). After the prompt cache expires, unrelated later requests resend stale history. | Cost: fewer input tokens, less stale context | S | Idea only |
| 5 | **Hide secrets before they leave the Mac**: about 20 patterns (API keys, PEM, JWT, cards, `.env` lines) replaced by a typed label. | `brain/src/mask.ts:30-198`, `brain/tests/mask.test.ts` | `keepable` only refuses Brain items (`src/shared/profile.ts:158-185`). Clipboard (6k chars, `brain.ts:~1361`), `look` text, mail snippets and history go out or to disk raw. | Privacy at no cost. Only per-turn content changes, so the cache is safe | S | MIT, credit |
| 6 | **No text box = words kept, and re-paste the last dictation.** `focusTakesText` checks the focus before pasting. If nothing can take text, the words stay with a Copy button. ⌃⌘V pastes the last one again. | `C/FlowDictation.swift:276-289,519-527,606-666` | `ax.edit` pastes blind and the clipboard is restored 0.8 s later (`helper:~2015`). If nothing took the text, it's gone. | Reliability: no lost dictations | S | MIT, credit |
| 7 | **Mute the Mac while dictating.** All output devices; ones already muted are left alone; undone at the next launch after a crash. | `C/SystemMute.swift:1-244`, `C/FlowDictation.swift:72-78,402,437,536` | Nothing. Video or music audio leaks into recognition. | Quality. Never while a call is being recorded | S–M | MIT, credit |
| 8 | **Don't cut people off mid-"ummm", and wait longer after a question.** Coucou adds 0.5 s while there was voice energy in the last 0.5 s, and allows 3.2 s of silence after it asks for free text. | `C/Voice/VoiceEngine.swift:655-670`, `C/Voice/TurnEndPolicy.swift:13-19` | `checkEndpoint` only watches text changes (`helper:~581`). Live talk uses 1.1 s even right after Watson asked "what should it say?" (`index.ts:~1313`). | Reliability of turn-taking | S | Idea only |
| 9 | **Resting notch as wide as the real camera housing**: screen width minus the two auxiliary top areas. | `NotchBuddy/Sources/CoucouKit/IslandScreenGeometry.swift:13-30` | `screen.notch` returns height only (`helper:~3722`). The resting width is hard-coded at 124/136 px (`Overlay.tsx:~563`), narrower than the ~185 pt hardware notch. | Polish: reads as one piece with the hardware | S | MIT, credit |
| 10 | **Quiet "1/3" on a card when more wait**; the queue is capped. | `C/IslandViewContent.swift:427-443`, `C/ApprovalQueue.swift:37,64` | `confirmQueue` is invisible and unbounded (`index.ts:~2804`). | Polish: a number, not hint text | S | Idea only |

## Tier 2: worth it, a bit more work

| # | Idea | Coucou | Watson today | Gain | Effort | Licence |
|---|------|--------|--------------|------|--------|---------|
| 11 | **"Hey Watson, what's the weather" in one breath.** The same recognition task switches to command mode, the words after the wake phrase are kept, and 0.5 s of pre-roll audio is fed in. | `C/Voice/WakeSpotter.swift:185-200`, `C/Voice/WakePhrase.swift:29-74`, `C/Voice/VoiceAudio.swift:142` | The wake session ends and emits a bare `{ev:"wake"}`, then a fresh `listen.start` follows (`helper:528-536`, `index.ts:~1571`). Words said during the restart are lost. | Speed (0.3–0.8 s) and reliability | M | MIT, credit (not the "OK Coucou" phrases) |
| 12 | **Wake word only runs recognition when someone speaks.** An energy VAD (calibrate, 8× noise floor, 0.8 s tail) opens recognition with pre-roll. "No speech" errors are normal ends. | `C/Voice/EnergyVAD.swift:15-127`, `C/Voice/WakeWindowBackoff.swift`, `C/Voice/SpotterGeneration.swift:36-42` | SFSpeech runs non-stop, restarted every 50 s (`helper:~501`). CLAUDE.md names it the helper's main idle cost. | Idle CPU and battery | M | MIT, credit |
| 13 | **Mail triage: local rules first; only unclear mail goes to Haiku.** VIPs, banned words and sender/domain rules, each with a reason. | `C/MailTriage.swift:84-163` | All 15 messages go to Haiku on every triage (`src/main/connect.ts:111-127`). | Cost: about 40–80% fewer tokens; a repeat triage sends only new mail | S–M | Idea only |
| 14 | **Spot repeated requests locally → suggest a routine.** Normalise, group 5+ repeats, average gap, no model. | `brain/src/recurrences.ts:45-115` | Suggestions come only from the daily Haiku digest (`src/shared/profile.ts:~373`). | Better suggestions at $0. The digest can drop its suggestion section | S | MIT, credit |
| 15 | **Remove call echo from recordings.** Without headphones the mic hears the other side, and those words are dropped when the call audio explains them: by text (runs of 3+ matching words within 1.2 s) and, optionally, by level. | `C/NoteModels.swift:155-195`, `C/NoteEcho.swift:55-126`, `C/NoteTaker.swift:255-263` | Mic and call segments are stored side by side, so the others' words appear twice (`src/shared/recording.ts`, `src/main/recorder.ts`). | Cleaner transcripts and smaller summary prompts | M | MIT, credit |
| 16 | **Rest when nobody's there.** Pause the wake word and pointer polling on lock, display sleep and Low Power Mode. Timer tolerance lets macOS batch wake-ups. Wake misses are logged as counts only. | `C/Voice/VoiceEngine.swift:40-45,725-760`, `C/IslandWindowController.swift:432-453,568-596` | `syncWake` ignores lock (`index.ts:~1432`). `PointerWatch` runs at 8 Hz forever (`helper:~3940`). | Battery, privacy | S | Idea only |
| 17 | **Turn the music down while listening**: Spotify or Music to 25%, restored after unless the command changed the volume. | `C/Voice/VoiceEngine.swift:520-570` | Only Watson's own voice ducks. | Recognition quality | S | Idea only |
| 18 | **Safer, lighter log.** Background writes, folder 0700 and file 0600, rotate at 1 MB while running, control characters escaped. | `C/AppLog.swift:6-77` | `appendFileSync` on the main process; rotates only at start-up (`src/main/log.ts:21-27`). | Main-thread smoothness, privacy (pairs with #5) | S | Idea only |
| 19 | **Remember the display by UUID**, falling back to the built-in screen. | `C/IslandDisplayChoice.swift:47-64` | Electron `display.id` can change on reconnect, and the pill then jumps to the cursor's screen (`index.ts:~259-270`). | Reliability with external monitors | S–M | MIT, credit |

## Tier 3: bigger, or with trade-offs

| # | Idea | Coucou | Gain / catch | Effort | Licence |
|---|------|--------|--------------|--------|---------|
| 20 | **Background one-shot calls on the owner's Claude plan through Claude Code** (`claude -p --output-format json --tools "" --setting-sources ""` from an empty temp folder), falling back to the API key. | `brain/src/digest.ts:87-156`, `C/CLIRelay.swift:130-182,300-303`, `C/FlowCleanup.swift:65-96` | The digest, mail triage, `build_prompt`, compare and week planning would cost $0 of API, and Sonnet would become affordable for them. Catches: needs Claude Code installed and signed in once (a Terminal step the owner avoids); several seconds of start-up, so never for live voice; opt-in only. | M | MIT, credit |
| 21 | **Apple's SpeechAnalyzer/SpeechTranscriber for dictation** (macOS 26), with the old recognizer as fallback. | `C/AnalyzerDictation.swift`, `C/FlowDictation.swift:359-369` | More accurate. Catches: Watson's vocabulary relies on `contextualStrings` (would need `AnalysisContext`, unverified); punctuation can't be turned off. | M | MIT, credit |
| 22 | **Optional clean-up of dictated drafts** (tidy wording, keep snippet marks ⟦n⟧, fall back on refusals or length changes) on Apple's free on-device model, with Haiku off by default. | `C/FlowCleanup.swift:12-216`, `C/NoteTaker.swift:492-515` | Nicer drafts at $0 on-device. Haiku would be a paid call per dictation (prompt too short to cache). | M | MIT, credit |
| 23 | **One-click self-update.** Download only from GitHub, `ditto` into a staging folder, check bundle id, version and team signature, swap atomically, relaunch. | `C/MacUpdater.swift:246-392`, `C/MacUpdate.swift` | Polish. Today `updates.ts` only opens the DMG in the browser. Needs care with the free-cert signature. | M | MIT, credit |
| 24 | **"What's new" card** on the first launch after an update, never on a fresh install, waiting for `attention.free('background')`. | `C/WhatsNew.swift:37-116` | Polish. Watson's own copy and icons only. | M | Logic MIT; never Coucou's copy or symbols |
| 25 | **Parakeet offline recognition + speaker labels in notes** (FluidAudio, Apache-2.0, about 650 MB downloaded on demand). | `C/ParakeetEngine.swift`, `C/NoteTaker.swift:266-340` | Speaker names in recordings, $0 API. Catches: the helper is built with plain `swiftc`, so a Swift package means changing the build; model weights are CC-BY (attribution). | L | FluidAudio NOTICE + model attribution |

## Suggested order

1. **Reliability and cost first**, all small and independent: #1, #2, #3, #4, #5.
2. **Then** #6, #8, #9, #10, #16.
3. Pick from the rest as wanted.

Each idea would land as its own commit with typecheck, unit tests, build and e2e.
