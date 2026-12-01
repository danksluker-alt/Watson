# Making Watson look better: design ideas

**Status:**
- **Done:** the Today tab (E17), the insights band (E18), the weekly recap (E19), one dark material and calmer icons
  (C9, C10), logo stacking (A2), notch shoulders that grow (B6), no hint text (D16), and the dashboard's open/close
  motion. Second pass: voice bands (A1: the helper's FFT drives seven listening bars), the hover line (A5), content in
  sequence (B7, opening only: the close is 140 ms, too short to stage), the sideways notch peek (B8, hand-offs and
  timers; music has no live state without extra polling, so it isn't included), radius and type tokens (C11: `--r-*`
  and `--t-*` on `:root`, 232 radii swept; the dashboard tab keeps the pill's own 19 px), the agents timeline (D15)
  and the Brain page (E21: nodes sized by how much is known, haloed by how often they come up, sweeping into orbit
  once; "Forget everything" behind "…").
- **Not real bugs:** the widget-grid "holes" (E20) and the off-centre progress line (A3). Both were screenshots taken
  mid-animation or a light rim, not a layout problem; the screenshots now wait for pages to settle.
- **Also done:** 8 → 5 tabs (the owner said yes): Widgets holds Automations and Modes, Library holds Files and Brain.
- **Asked for since:** now playing in the pill and the notch (logo, song, artist; play/pause and next on hover), and a
  flat, smaller AirPods moment with no spin.
- **Not done:** one breath on a state
  change (A4), coloured depth (C12), light following the voice bands (C13), scroll fade (D14), the morning bloom (F22),
  the album-art moment (F23; now playing covers most of it) and the focus ring (F24).
- **Not tried on a real mic:** the voice bands' scaling (the shape is relative, the height comes from the calibrated
  level, so it should hold).

These ideas come from reviewing today's e2e screenshots (`screenshots/e2e/`), the renderer code, and Coucou's island and
hub (Coucou's code is MIT; its Mochi character, icons, sounds and media are not used or copied). The list below is the
original proposal; the status above says what is built.

Effort: **S** = under half a day, **M** = a day or two, **L** = more.

## What looks off today

These were seen in the screenshots:

| Where | What's wrong | Screenshot |
|---|---|---|
| **Widgets tab** | The grid has holes: tiles sit far apart, a dashed placeholder is left in the middle, and the Mac widget mirrors are cut off under the Ask bar. The grid has no dense packing (`WatsonTiles.tsx:145`). | `91-dash-widgets-1440` |
| **Live pill** | The AI logos overlap (the "G" sits on the Claude mark). The progress line under the pill starts mid-pill and stops before the end. | `29-pill-live` |
| **Settings** | A light grey iOS-style page, while the pill, panel and dashboard are dark. Seven rainbow section icons. | `20-settings` |
| **Dashboard sidebar** | 8 tabs, each with its own gradient icon. Two tabs can look selected at once (a hover state is left behind). | |
| **Empty states** | "Try: …" hint text (`Home.tsx:51, 85`), which goes against the no-hint-text rule. | |
| **AI agents tab** | Every card repeats a blue "Show the full answer" link and a status badge. The list is dense and has no hierarchy, and the right side is wasted. | |
| **Corner radii** | About 25 different radii in `styles.css` (2 → 31 px). Panels use 26/28/30/31. | |
| **Spend history** | `usage.json` keeps only today, so no history or insights view can be drawn. | |

## A. Pill and circle

1. **Voice bands while listening.** Show 7–9 dots driven by frequency bands, with a fast attack and a slow release, instead of one level. It feels like a voice, not a meter. Where: `Orb.tsx`, with the helper sending bands next to `level`. **M**. Comparable in Coucou: `FlowAudioBands.swift`.
2. **Agent logos that stack cleanly.** Each logo gets a 1.5 px ring in the pill's colour and a 10 px offset, at most 3, then "+2". Where: `pill.tsx` (`jobItems`). **S**.
3. **Progress line fixed.** Inset it by the corner radius, centre it, and fill it across the whole inner width. Better still, a thin ring that drains around the circle for Focus and timers. Where: `.island-progress`, `Overlay.tsx`. **S**.
4. **One breath on a state change.** When something finishes, a single spring of 1.0 → 1.04 → 1.0, then stillness. This keeps the rule that nothing animates at rest. Where: `islandTransition`. **S**.
5. **Hover line.** Hovering the circle shows one quiet capsule under it with the next event, a running timer, or "2 AIs working". It's information, not hint text. Where: the pill hover in `Overlay.tsx`. **S**. Comparable in Coucou: `VitalsHoverLine.swift`.

## B. Notch

6. **Shoulders that grow as it opens.** Morph the concave shoulder radius with the width (14 px at rest → 20 px open) so the shape reads as liquid, not a box. Where: `.island.notch::before/after`, `Overlay.tsx:~601`. **M**. Comparable in Coucou: `IslandRootView.swift:82-133`.
7. **Content in sequence.** On open, the header comes in first, then the body 60 ms later; on close, the body leaves first. Today the layers only cross-fade. Where: `contentMotion`. **S**.
8. **Sideways "peek".** While a hand-off or music runs, the notch grows sideways only: a logo or album art left of the camera, a timer or three bars on the right. It never drops down. This is the most "native-looking" thing Watson could do. Where: `Overlay.tsx` (the notch layout), `widgets/NowPlaying.tsx`. **M**.

## C. Light, colour, materials

9. **One dark material everywhere.** Settings moves onto the dashboard's dark surfaces, keeping the accent colour. **M**.
10. **Calmer icons.** Monochrome glyphs in the sidebar and Settings; only the active tab gets the accent fill. **S**.
11. **Radius and type tokens.** Radii: 6 / 10 / 14 / 20 / 28 / pill. Type: 28/600 titles, 15/500 card titles, 13 body, 11/600 caps labels. Tabular numbers for every figure and time. Put the tokens in `design/watson-design.json` → CSS variables, then sweep `styles.css`. **M**.
12. **Coloured depth.** Weather and stock tiles cast a faint shadow in their own colour (blue or green at about 12 %) instead of flat black. **S**.
13. **Light follows the voice more.** The speaking bleed already follows Watson's level. Let the listening rim follow the user's voice bands (A1), so both voices are "seen". **S** once A1 exists.

## D. Panel and cards

14. **Scroll fade only when there's more.** A 36 px fade appears only when more content is below, plus a small chevron. Cards stop looking cropped (as in `98b-notch-panel`). **S**.
15. **Agent answers as a timeline.** A thin left rule with the AI's logo dot, status as a coloured dot (not a badge), and a chevron that expands the full answer in place. Where: `Agents.tsx`, `widgets/Delegation.tsx`. **M**.
16. **No visible hint text.** Empty states show an icon and one word, or a ghost "+" card. **S**.

## E. The dashboard: what it should be

Today there are 8 thin tabs. The proposal is **5 tabs, with a real home**:

**Today · Conversation · AI agents · Widgets · Library**

Files, Brain, Modes and Automations move under Library and Widgets as sections.

17. **Today (new first tab)** answers "what's going on and what did Watson do for me" at a glance. **L**. Comparable in Coucou: `FlowHubHome.swift`. From top to bottom:
    - A greeting with the date, and the Watson orb in the Brain area's colour.
    - A **time strip** of the next 3 events.
    - **Now**: live hand-offs, anything waiting for your OK, timers and focus.
    - **Done for you today**: actions with their outcomes (done / unverified), from `outcomes`.
    - **3–4 pinned widgets** in a dense row.
    - **One suggestion** from the Brain (or a repeated request, as idea 14 of the Coucou study now does locally).
18. **Insights band** (on Today, or as its own section). **M–L**. Comparable in Coucou: `FlowHubInsights.swift`, `WorkStreak.swift`, `ClaudePlanGauge.swift`. It shows:
    - Time saved: dictated words ÷ typing speed, plus hand-offs × about 2 minutes.
    - Hand-offs per AI, as bars.
    - Days in a row.
    - On the API key: spend against the daily cap as a gauge. On the Claude plan: runs today.

    It has a week / month toggle and a small daily bar chart. Numbers count up once when shown (instant with Reduce Motion). This needs `usage.ts` to keep a rolling 90-day log.
19. **Weekly recap.** On Monday the pill offers "Your week": hand-offs, time saved, top AI, routines run. It opens a clean card with nothing personal on it. **M**. Comparable in Coucou: `WeeklyRecapView.swift`.
20. **Widget grid fixed.** Dense packing, no stray placeholder, and the Mac mirrors in their own row that never sits under the Ask bar. **S**.
21. **Brain page.** Areas orbit, sized by how much Watson knows, and "Forget everything" moves into a menu. **M**.

## F. Small delights

22. **Morning hello.** On the first unlock of the day, the orb blooms, the time-of-day word blurs in, and it folds back within 2.5 s. **M**. Comparable in Coucou: `GreetingCanvasView.swift` (timing only).
23. **Headphones moment for music.** When a song changes while idle, the notch peek (B8) shows the album art for 3 s. **S** once B8 exists.
24. **Focus ring.** A thin ring drains around the circle during Focus (see A3). **S**.

## Top 10, in order

1. The Today tab (E17)
2. Fix the widget grid holes and clipped mirrors (E20)
3. The insights band, with a rolling usage log (E18)
4. One dark material, Settings included, and calmer icons (C9, C10)
5. Clean logo stacking and a centred progress line on the pill (A2, A3)
6. The radius and type-scale tokens sweep (C11)
7. 8 → 5 tabs (section E)
8. Voice bands in the pill (A1)
9. Notch shoulders that morph, and content in sequence (B6, B7)
10. The sideways notch peek for hand-offs and music (B8)
