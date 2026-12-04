# Watson: polish from the Atoll study (prompt for the next agent)

You're working on Watson, the owner's macOS voice assistant: Electron/React/TypeScript in `src/`, a Swift helper in
`helper/WatsonHelper.swift`, repo `~/Developer/Watson`, branch `main`. Read `CLAUDE.md` first. It's long, but it's the map
of the whole app, and every rule in it applies.

We studied Atoll (github.com/Ebullioscopic/Atoll), an open-source "dynamic island" for the Mac notch. The owner liked how
easy its setup is, its sizes and proportions, and its motion. **Atoll is GPL-3.0: borrow ideas and numbers only. Never copy
its code, text, icons or assets.**

## The owner's rules (non-negotiable)

- The owner doesn't use the terminal. Run every command yourself and explain in plain words. When macOS shows a permission
  prompt, tell them exactly what to click.
- Tight budget: no paid services, keep model use lean (Haiku by default), and don't use GitHub Actions.
- Ask before anything that sends, deletes, buys or can't be undone, including messages Watson sends while you test.
- **Their Mac is an 8 GB M1 MacBook Air (no camera notch). Two full e2e runs froze it.** Never run the full e2e suite. Run
  only `npm run typecheck`, `npm test`, `npm run build`, and single e2e scenarios with `ONLY="<name>"` under `nice`, one at
  a time. Never use `caffeinate` or `E2E_MOTION`. Some scenarios fail only after earlier ones (see the end of CLAUDE.md).
  Check those in their own slice before you call something a regression.
- Commit in small steps with clear messages, push to `main`, and keep `README.md` and `CLAUDE.md` current. End commit
  messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Before reinstalling the app, check `~/Library/Application Support/Watson/recordings/*.jsonl` (an unfinished recording).
- UI: no explanatory hint text (use tooltips). In setup: nothing pre-selected, no Skip, and a step moves on only with a
  real answer.
- Never let Watson capture or store session cookies, passwords or other private login data.
- When something is ready, tell the owner exactly what to say or click and what they should see.

## 1. Island size, corners and motion

Today, a Mac without a notch shows a 124 pt resting circle or notch (136 on hover, 252 for a peek; `src/shared/notchSize.ts`).
The panel opens tall (the overlay is up to 760×720) even for a one-line answer. Atoll feels built into the Mac because:

- **Its height matches the menu bar.** On a Mac without a notch, the resting island is exactly as tall as the menu bar
  (`screen.frame.maxY − visibleFrame.maxY`) and 150 pt wide. On a notched Mac, its width is the camera housing + 4 and its
  height is the real notch (`safeAreaInsets.top`).
  → Make Watson's resting notch/pill height match the menu bar on that display (read it in main, including the taller
  macOS 26+ bar), and try a resting width near 150. Re-check that orb, face and note words still fit; the pill's word rules
  live in `Overlay.tsx` (`restWidth`, `.pill-core`). Keep the camera-housing path unchanged on notched Macs.
- **Its corners are rounder.** Closed: top 6, bottom 14. Open: top 19, bottom 24. The open panel is wide and short
  (640×200 by default) and grows only for content.
  → Make short answers open wide and low, and grow taller only when there's more (cards, lists, graphs). Use the existing
  radius tokens (`--r-*`) and the notch's shoulder rules; don't add new magic numbers in many places.
- **Calm opening, playful hover.** Opening and closing use a spring that never overshoots (about 0.42 s, critically
  damped). Only hover uses a small bounce. Reduce Motion means a 0.15 s ease.
  → Apply this to `islandTransition`/`growFor` in `Overlay.tsx`: no overshoot on open/close, and a small lively bounce on
  hover grow/shrink. Keep the "no jump" rules in CLAUDE.md: words never re-measure or re-centre on hover or release, and a
  notch's `y` never bounces past the screen edge.

Done when: at rest the island looks like part of the menu bar; hover feels lively; opening and closing never overshoot; a
short answer opens wide and low. Take before/after screenshots with the existing look scripts or e2e screenshots, one
slice at a time, and show them to the owner.

## 2. Spotify: easy, accurate, from anywhere

What Atoll does (and why we won't copy it): its "just log in" opens Spotify's login page inside the app, grabs Spotify's
private `sp_dc` session cookie and calls an internal web-player token address. That breaks Spotify's terms, breaks often,
and is exactly the "Watson seeing confidential information" the owner forbids. Its play/pause/next don't need a login at
all; they talk to the Spotify app directly.

Watson's design, in layers:

1. **No login needed (always on).** Play/pause/next/previous, what's playing, position, and **album art** come from the
   Spotify and Music apps' own scripting. `src/main/tools/music.ts` already reads `artworkUrl`, and the helper's
   `NowPlayingWatch` reacts to track changes. Make this rock-solid from anywhere on the Mac:
   - Show the **album art** in the pill/notch music note: a small rounded cover instead of the plain `MusicMark`, and a
     bigger one when hovered or peeked.
   - The play/pause and next buttons must reflect the real state right after a press: read it back, no guessing.
   - Make sure the dashboard tile and the pill always agree.
   - Never launch a music app for "pause".
2. **One-button connection for "play <song/album/playlist>", liked songs and devices.** This uses the Spotify Web API with
   **PKCE and a Client ID built into Watson.** The Client ID is public, there's no secret, and it can't be misused. The
   owner then sees only one button, "Connect Spotify", which opens Spotify's own login page in their normal browser (never
   an in-app web view). The callback stays on the existing `127.0.0.1:43821` (`SPOTIFY_REDIRECT`). Spotify requires a
   loopback IP, not `localhost`.
   - The owner must create **one** Spotify developer app (free, needs only their Spotify account). Creating an account or
     app is the owner's action: give click-by-click steps, then put the Client ID in a single constant (e.g.
     `SPOTIFY_CLIENT_ID` in `src/shared/spotify.ts`). It's not a secret and not in settings.json.
   - Keep the user's own Client ID as an override under Settings → Advanced only. Remove the Client ID box and redirect
     instructions from the normal Settings → Music and from the `spotifyConnect` card.
   - Spotify limits apps in development mode to a short allowlist of accounts, and Web API playback needs Premium. Handle
     both plainly: if the API says not allowed or not Premium, fall back to layer 1 / `spotify.searchPlay` without a scary
     error, and say so once.
3. **Fallback without a connection:** `spotify.searchPlay`. Today it presses "the first Play button that wasn't there
   before", which is fragile. Make it pick the result whose title matches what was asked, and say "couldn't start" rather
   than playing the wrong thing.

Tokens stay where they are now (refresh token via `setSecret('spotify')`, access token in memory). Never log song
searches with personal data, tokens or cookies.

Done when: with nothing connected, music controls and covers work from the pill, notch, dashboard and voice. With one
click on "Connect Spotify" and a login on Spotify's page, "play Bohemian Rhapsody" plays that song. Unit tests cover the
pure parts. The fake Spotify (`WATSON_SPOTIFY_*`, mock-api `/spotify…`) covers the connected path in one e2e slice.

## 3. First-run setup: fewer, bigger choices

Today: `ORDER` in `src/main/setupPlan.ts` has up to 15 steps, and permissions are asked one per card. Atoll's setup is six
screens: welcome, permissions, music app, profile, layout, done.

- **Welcome card with four big feature tiles** (in `intro`, after Watson's face says hello): what Watson does, shown before
  any question. Something like *Talk or type*, *Hands work to your AIs*, *Your day at a glance*, *Music, notes, reminders*,
  each with an icon or a tiny live picture. Keep the existing hello animation and Reduce Motion behaviour.
- **All permissions on one screen** (`perm-*` steps → one `permissions` step). One row per needed permission (only those
  `purpose`/assistant choices require; granted ones show a check). Each row gets an icon, a name, what it's for
  (`USED_FOR`), an **Allow** button, and a live check mark when macOS reports it on. Keep the current "Open Settings" +
  poll fallback per row (exact pane via `openPrivacy`) and Screen Recording's Restart Watson. Continue enables only when
  every row is on, per the owner's no-Skip rule. If a row can't be granted, tell the owner rather than adding a Skip.
  Permissions are still asked one at a time through `permissions.ask` (macOS shows one prompt at a time).
- **"Which music app?" step:** Spotify / Apple Music (installed ones only; nothing pre-selected). Save it as the default
  music app. If Spotify is picked, offer the one-button Connect Spotify from part 2 right there.
- Re-plan with `planSetup` and keep its unit tests (`tests/setupPlan*.test.ts`) green. Update the e2e setup run (it runs
  first on a fresh profile).

Done when: a fresh setup is visibly shorter, every screen is one clear choice, and nothing is pre-selected.

## 4. Weak spots to polish while you're there

- **Hover/peek jumps:** words in the pill/notch have jumped on hover before (see "Notch/pill words" in CLAUDE.md). After the
  size change, check hover, letting go, a song title peek and a long note, at rest and in notch style.
- **Short answers in a tall panel:** part 1 fixes it. Also check the "Needs your OK" card still never hides its buttons.
- **Music note in the pill:** today it shows a generic mark, controls appear only on hover, and the title can be cut. Use
  the cover (part 2) and make sure a paused song can still be dismissed (×) as now.
- **Setup speed:** fewer re-plans and no 1.5 s polling while nothing is pending. Stop polling when the window loses focus,
  restart on focus.
- **Watson on the side (companion window, `src/main/companion.ts`):** new and not tried on a real Mac yet. Check it opens
  from and returns to the new resting size and position.

## Order of work

1 (sizes/motion) → 2 (Spotify, layer 1 first, then the one-button connection) → 3 (setup) → 4. Commit after each piece
with its own checks. Finish with a short plain-words note for the owner: what to try, what to say or click, and what they
should see.
