# Watson

A voice assistant for your Mac that lives in a small black circle at the top of the screen.
Press **⌥ Space** (or click the circle) from any app and talk. Watson answers out loud. When
an answer is better seen, the pill opens into a panel with live widgets: weather, stocks,
your calendar, reminders, notes, contacts, unread mail, shortcuts, world clocks, battery and
what's playing. You can pin any
of those widgets to any screen.

Watson is also an orchestrator. When a request needs one of your other AIs, it types the
request in for you: Claude or ChatGPT on your Mac, or Grok, Gemini, Perplexity or any chat
website in your browser. That covers coding, changing your website, or anything that uses
their Gmail, Calendar or Drive connectors. Watson watches for the answer and reads you a short
summary. The work runs on that service's own plan, not on Watson's API key.

## What Watson is

**Watson is the notch for your AI agents.** Skydive, Claude Duet, Grok Bot, ChatGPT and Codex do the
thinking and can even drive your Mac. Watson doesn't compete with them. It sits in the notch and does
four simple things:

1. **See your agents.** Who's working, who needs you, and what they answered, in the notch and in one feed.
2. **Reach them from anywhere.** Tap an agent in the notch, press ⌥2–⌥6, start a voice call, or drop a
   screenshot on the notch to send it.
3. **Stay in control.** When an agent is using your Mac, the notch glows violet like a camera light, with
   one Stop button. Open your bank or password app meanwhile and it turns amber to warn you.
4. **Your day at a glance, and your brain.** Song, weather, calendar and reminders in the dashboard. Watson
   learns from your chats with every agent and hands your context and skills to whichever one you use next.
   (The Brain page has a switch for each part: "Learning" and "Share context with your AI apps".)

## Why Watson, and not just Siri or the AI apps themselves

If you use more than one AI, you know the routine: copy the question into Claude, then into
Grok, sit and watch each one type, flip between windows to compare, copy the better answer into a
third app to turn it into an email, and a week later you can't remember which app said what.
Siri can't help with any of that; it doesn't talk to your AIs.

Watson does the running around for you:

- **One question, several AIs.** "Ask Claude and Grok which laptop to buy." Watson types it into
  each app, waits for all of them in the background while you keep working, and shows the answers
  side by side with a short verdict: where they agree, what differs, which is more complete.
- **No babysitting.** The circle turns into a live status pill ("Claude + Grok · 1 of 2 in · 0:42",
  "Grok is writing · 0:18") and Watson tells you when the answers are in.
- **No copy-paste between AIs.** "Send that to Claude and turn it into an email" passes the last
  answer (or every answer from a comparison) along with your request.
- **One place for everything.** The Watson window keeps every question, hand-off and full answer,
  searchable, on this Mac.
- **Cheap.** The AIs do the heavy work on your own subscriptions; Watson only spends a small Haiku
  call to summarize or compare.

## Website

`website/` is a one-page site for Watson: a real 3D MacBook drawn with WebGL (three.js, kept in `website/vendor/three`;
aluminium, glass and keycaps lit like a product photo; it turns with the pointer and straightens as you scroll) whose
screen is a live, clickable Mac playing Watson's real moments on a real photo wallpaper (browsers without WebGL get the
drawn version), with real panels floating around it as pill-style islands
over a moving glow; then picture tiles that tilt
under the pointer, the notch's little notes drifting by, and your AIs orbiting Watson. Open it with any static server, for example
`python3 -m http.server 4173 --directory website`, then http://localhost:4173. Its pictures come from the "Website
pictures" test scene (see CLAUDE.md).

## Install

You need a Mac with Apple Silicon (M1 or newer) and an Anthropic API key
([console.anthropic.com](https://console.anthropic.com/settings/keys) → API keys).

1. **Download** `Watson-0.2.0-arm64.dmg` and double-click it. A window opens with Watson and an
   Applications folder.
2. **Drag Watson onto Applications.** Then eject the disk image (the ⏏ button next to "Watson" in
   Finder's sidebar).
3. **Open Watson** from Applications (or Spotlight: ⌘ Space, type "Watson").

   The first time, macOS may say *"Watson" can't be opened because Apple cannot check it for
   malicious software*. That's because Watson isn't notarized by Apple (that needs a paid developer
   account), not because anything is wrong. To open it anyway:
   - **Right-click** (or Control-click) Watson in Applications and choose **Open**, then click
     **Open** in the message that appears. You only do this once.
   - If there's no **Open** button: open **System Settings → Privacy & Security**, scroll down to the
     message about Watson, click **Open Anyway**, enter your Mac password, and click **Open**.
4. **Answer a few questions.** Watson appears as a small circle at the top of your screen and asks,
   one tap at a time, what it needs: how to address you, your API key, and the permissions below. It
   checks each permission after you allow it; if macOS didn't turn it on, **Open Settings** takes you
   straight to the right switch, and Watson carries on by itself as soon as it's on.

That's it. Press **⌥ Space** or click the circle and talk. Watson's icon is also in the menu bar.

While you answer, Watson downloads its natural voice in the background (about 90 MB, once); the last
setup card shows how far along it is, and offers **Try again** if the download failed. Until it's done
Watson speaks with the Mac's own voice.

Your desktop widgets show up in Watson's dashboard by themselves once Screen Recording is on; there's
nothing to add.

Watson writes a log to `~/Library/Logs/Watson/watson.log` (no keys or conversation text).

## First run

Setup is a short chat in Watson's panel, one tap per question, asking only what can't be a sensible
default, in this order: how to address you (sir, ma'am, your name or neither), your API key if none
is saved, the **microphone and speech recognition** (needed, so Allow is the only way on), how a click
talks, "Hey Watson", which AI assistants you use, then **Accessibility** (only if you picked an
assistant: it's always a switch in System Settings), **Calendars and Reminders** (one question),
**Location** ("for weather and local answers") and **Screen Recording** ("so I can read your widgets
and look at your screen when you ask"). Permissions already on are never asked; the optional ones have
**Not now**.

macOS doesn't always keep an answer: a location "Allow" can stay undecided, Screen Recording often
applies only after the app reopens, and Accessibility is never a prompt. So after each permission
Watson checks. If it isn't on, the card shows **Open Settings** (the exact Privacy & Security pane) and
checks again every couple of seconds, and whenever Watson comes back to the front, moving on by itself
once it's on. For Screen Recording it also offers **Restart Watson**; after a restart (or macOS's own
"Quit & Reopen"), setup picks up at the same step. Mail, Notes and Contacts are asked by macOS the
first time you use them.

Nothing is chosen for you and each question needs an answer to move on; closing the panel ends setup.
The male natural voice, the butler manner and widgets are defaults you can change in Settings. No API
calls. **Settings → Set up again** runs it again.

## Personality

Watson is a refined English butler by default: polite, warm, dryly witty and brief, and it calls you
"sir". Settings → **Personality** switches it to Friendly, Direct or your own words, and sets how it
addresses you. You can also just say it: "be more casual", "stop calling me sir, call me Dan", "talk like
a pirate", "reset your personality". The manner applies to what Watson says and shows, never to what it
types into your other AIs (that stays in your own words).

## The pill and the Watson window

- At rest Watson is a small circle. It grows into a pill only to tell you something: an AI working
  on your request and for how long ("Grok is writing · 0:18"), a comparison in progress, a running
  timer ("Tea · 3:12"), an event about to start ("MATH 112 · in 8m"), or an answer that just came in.
  Several things take turns; anything that needs your OK stays put.
- **Its light tells you what's going on** without reading anything: soft colour spilling out from under
  it while it listens (it swells with your voice; pale when you're dictating), a dimmer glow with a line of
  light running along its edge while it thinks, a gentle pulse while it speaks, a fine white line circling
  it while an AI works, a slowly breathing amber edge when something needs your OK, a mint flash with a
  sheen of light when an AI answers, a short red edge for an error, and a soft glow when an answer is
  waiting ("Claude answered · tap to hear"). Hover the pill and a small × hides a note you don't want there. **Drag files onto the pill** (images, PDFs, anything): bring the file right up to it and it opens to catch them (lower down, your other windows still take the drop; even when Watson is hidden: he comes down for the file), glows brighter as the file comes closer, and the half under your pointer lights up and says "Let go to ask" or "Let go to keep"; then the text box holds them while you say what to do ("Send these to Claude and ask…"). Drop on the right half (**Shelf**) instead and they wait on the pill ("2 on the shelf"): hover it and press the grid button to see them as tiles, drag any tile straight into Mail, a chat or a folder, or press **Ask Watson** to move them into the text box. The shelf keeps only references, survives a restart, and words you discard leave their files there. Right-click → Move or reshape picks its look: a pill, a circle, or a **notch** that hangs from the top edge of the screen and grows down from it. On a Mac without a camera notch it shows only Watson's face, centred; on a MacBook with one, the orb and the face sit below the camera (and step aside for a song or a timer). Hover it for the dashboard and live talk buttons; when it's showing a note, click Watson's face or orb to open the dashboard. At rest it's dark and costs nothing. With Reduce Motion on,
  the light holds still.
- **Click** it to talk. **Hold** it for half a second to lift it and drag it anywhere, on any screen;
  when you let go, choose **Circle** or **Pill** (a pill that says "Watson" at rest), or **Reset** it
  to the top centre. Near an edge or
  the bottom of the screen the panel shifts or opens upward so it's never cut off.
- **The dashboard** (⌥T, right-click the circle → Dashboard, the ⤢ button in the panel, or the menu-bar icon) is
  one panel for everything; the old toolbox is part of it. In notch style it is part of the notch: black, flush with
  the top of the screen, Watson and your agents in its top band; Esc or ˄ puts it away. A dock at the bottom has every
  place: **Today** (your agents, the now playing / AI work / weather / clock cards, your views and cards),
  **Conversation** (with **Library** and **Files** beside it), **AI agents** (the room, your personal agents, Skills,
  Brain, Connections), then **Calendar**, **Reminders**, **Clipboard** (what you copied in the last day), **Timer**, **Shelf**, **Teleprompter**, **Library**, **Automations** and Settings. Anything waiting for your OK
  shows at the top. An agent using your Mac (Skydive, Claude) works at its own desk in the AI agents room; type or say
  "stop Skydive" (or press ■ on the notch) to stop it. History stays on this Mac (`history.json`); Settings → Advanced → History clears it.
- **Hide Watson** (right-click the pill or the menu-bar icon): the pill glides up into the top centre of
  its screen, toward the camera, and disappears. The hotkey, "Hey Watson", a timer, a confirmation or an
  answer bring it down; when that's done it goes back up. **Show Watson** brings the pill back.
- **The menu-bar icon** (a small orb in an orbit ring with a spark; voice bars while listening, a slash
  when muted, dimmed when hidden). Click it for a small panel: what Watson is doing or what's coming up,
  round buttons for **Dictate**, **Talk live**, **Dashboard**, **Mute** and **Hide**, an **Ask Watson…**
  box (Return sends; the answer opens in the pill) with a mic, a couple of suggestions, and Settings / Quit.
  Arrow keys move between buttons, Esc closes it. Right-click (or Control-click) gives the plain menu.
- **Esc** stops a listen right away, even when another app is in front: Watson holds Esc only while it's
  listening, thinking or speaking, so Esc in other apps is untouched when it's idle. The island goes
  straight back to its resting size; dictated words so far are kept (a small dot on the circle, a click
  brings them back), and an empty listen leaves nothing. While a card waits for your OK, Esc typed in another
  app only stops Watson talking or listening: the card stays until you answer it on screen.

- **Minimize, keep listening.** A big answer (an AI's report, a routine) in the way? Press **–** in the panel's
  corner: it folds into the pill ("Watson is talking · tap to show") and Watson keeps talking. Tap the pill to bring
  the same panel back. **■** (beside – while Watson speaks, or on the pill when you hover it) stops the voice but
  keeps the answer on screen; **×** closes it all.

After it answers, Watson listens for a few seconds so you can just keep talking ("and tomorrow?"). When it has
just asked you something ("Who is it for?"), it gives you a longer pause to think.
If what it hears isn't meant for it, like you talking to someone else or thinking aloud, it stays quiet
and stops listening. Talking over Watson stops it, but answers from your AIs that are still waiting to be
read aren't lost.

## Two ways to talk

| | How | What happens |
|---|---|---|
| **Dictate, then send** (default) | Click the circle, or ⌥ Space | While you talk, only your words show. Click them to finish by typing (the microphone stops). When you stop, the text sits on the island with a small bar: **Auto ⌄** (where it goes: tap it to pick Auto, an AI or the app you were in), then icons for keep talking 🎙, talk live (waveform), discard 🗑 and send ↑ (or Return). Nothing is sent before that. The waveform button on the listening bar switches to live talk mid-sentence. Watson speaks the answer, then the microphone goes off. |
| **Talk live** | the waveform button (beside the pill on hover, on the listening bar, or in the dictation bar), ⌥⇧ Space, the right-click menu, or say **"Hey Watson"** | A spoken conversation, like a call: Watson answers as soon as you stop and keeps listening until you've been quiet a while (45 s, Settings → Live talk waits for you). Talk over it to interrupt (with headphones always; on speakers when echo cancellation works). Side talk gets no answer, and an AI's answer is read in the first pause. |

Settings → Voice swaps which one the click and ⌥ Space use. **Listen for "Hey Watson"** is off unless
you turn it on: it listens on this Mac only (on-device speech recognition, nothing is sent anywhere),
and macOS shows the orange microphone dot while Watson is idle.

Right-click the circle for: dictate, talk live, **Mute Watson**, **Open dashboard**, move or change
shape, "Hey Watson", and Settings.

**Hover the pill** to get two small buttons beside it: the dashboard (left) and live talk (right). Live talk
glows with a moving rainbow edge; dictation has a quiet white one, so you can tell them apart.

**Dashboard** (Conversation, AI agents, Widgets, **Automations**). Automations lists what Watson does on
its own at set times ("turn off my Mac at 11 every night", "open Slack at 9 on weekdays", "dark mode at
7 pm"), plus running timers and alarms; each can be turned off or deleted there. Shut down, restart and
sleep ask for your OK when you set them up, then give a one-minute warning you can cancel. If the Mac was
asleep at that time, they're skipped rather than done late. Watson must be running for them to happen; ones missed
while it was closed don't run late.

**Unsent words are never lost.** Clicking away from the box or pressing Esc puts the message in the pill
(it shows its first words); click the pill to get it back. A new dictation starts fresh and doesn't mix
with it. Only **Discard** deletes it. It's saved on
disk, so it survives a restart. Messages of 20 words or more are kept until you send or discard them;
shorter ones are let go after 12 hours. Only one unsent message is kept, so nothing piles up.

**Mute Watson** (the speaker button on the panel, while it talks, in the right-click menu or in
Settings): answers are shown instead of spoken. Your Mac's sound isn't touched.

**Voice:** Settings → Voice → **Male / Female**. Watson always uses that kind of voice, the most natural
one on your Mac: Siri's voices first, then Premium and Enhanced ones; a change plays a sample right away. **Get more voices** opens System Settings →
Accessibility → Spoken Content, where they're a free download.

**Natural voice:** Watson speaks with a human-sounding voice (Kokoro, a small free voice model) that
runs on your Mac, offline. It downloads once on first launch (about 90 MB, into
`~/Library/Application Support/Watson/models/kokoro`); until then, and if anything goes wrong, Watson
uses a Mac voice. It's male by default (Michael); Settings → Voice picks another one (natural voices
first, then Mac voices) and shows the download progress, with **Try again** if it failed. English only.

**Hold to talk** (Settings → Talking, off until you pick a key: **Fn**, **Right ⌥** or **Right ⌘**). Hold
the key and talk; let go and it's sent, the way your click does it (dictate or live). A quick double tap
listens hands-free until the next tap. A single tap, or the key used in a shortcut (⌥E), does nothing. Fn
needs **Input Monitoring** (Settings shows the switch); set Keyboard → "Press 🌐 key to" **Do Nothing** so
macOS doesn't open its own picker.

**Type into the app I'm in.** Set the held key to **Types into my app** (or right-click the pill → *Type
into the app I'm in*, hands-free): your words are typed at the cursor of the app you're in, nothing goes
to Watson's model. Say "comma", "period", "question mark", "colon", "new line", "new paragraph";
**"scratch that"** removes the last thing you dictated, **"capitalize that"** and **"all caps that"** change
it. Handled on this Mac, free. If there's no text box in front (a web page, a list, the desktop), nothing is
typed: the words wait on the pill instead. **⌃⌘V** pastes your last dictation again wherever you click.

While you dictate, the Mac's own sound (music, a video) is muted so the mic hears only you, and comes back as it
was when you stop; talking live turns your music down instead (Settings → Talking → *Quiet music while I talk*). Letting go of the key no longer cuts
off your last word: Watson listens a moment longer and waits for the final words.

## Doing things for you in other apps

- **Watson does the Mac, your agents do the thinking.** Watson opens apps, plays music, runs automations, tunes up and tidies the Mac, handles reminders, calendar, notes and notifications, and reads you what your agents answered. Anything that needs real thinking, research or planning goes to your agents. **"Plan my week"** goes to the agent that can see your calendar (Claude Duet first), which asks before adding anything.
- **Calls with your agents end cleanly.** If the agent hangs up on its side, the notch says "Call ended" for a moment and goes back to rest.
- **The notch dashboard behaves like a notch.** Click into another app and it folds back into the notch (it stays while you're in Settings or another Watson window). With Watson hidden, closing it folds into the notch, which then slides up out of sight.
- **One brain for all your AIs.** Watson learns about you from your chats with Watson, your agents, and what you ask Claude Code and Codex. It keeps it as plain notes in the **Watson Brain** folder in your home folder (open it in Finder or as an Obsidian vault; edit a line and Watson picks it up), and quietly keeps a short version in Claude Code's and Codex's own memory and in your Claude and ChatGPT personal instructions (when you're signed in to them inside Watson), so they know you without being told. Anything you wrote there yourself stays. See it all in AI agents → Brain; one switch turns the sharing off.
- **Claude Duet in your notch.** With the Claude Duet Mac app installed, it works in the background and the notch is its face. Tap the live button to call it, type to it, read its answers, and allow or deny what it asks, even during a call. Links it mentions get their own buttons under the call. Because the app does the work, it can use your Mac (turn that on in Claude Duet → Settings → This Mac). Its logo opens the app under the notch; the logo again puts it away. The notch glows violet with a Stop while it controls your Mac. Prefer the web chat? Settings → Your agents.
- **Approve from the notch.** When Claude Duet needs your OK to go on, its card comes down from the notch by itself with everything on it: which apps, what it may do, the warnings and how long it lasts. Decline or Allow there, without opening the app. Watson never answers for you.
- **Notes that know when to leave.** "Claude is working" shows for a few seconds, then the notch rests with your agents, and a green dot marks who's at work. × puts a note away for good. Hover any note to reach all your agents.
- **Skydive.** Watson knows when ChatGPT's Skydive is controlling your Mac and can stop it. Say or type "open Skydive" to start it.
- **Clear notes from your agents.** While Claude works the notch shows "Claude", three little moving dots and the chat's name (several chats: "Claude ••• 3 chats"). When it's done it says "Claude finished" and the chat's name; tap it to go straight to that chat. A personal agent's answer or question opens right in the notch, where you can read it, reply or approve.
- **No repeated notifications.** Messages, Mail, Slack and other apps never pop up on the notch: your Mac already shows them. The notch only shows your agents (an answer, a question for you, work finished) and Watson's own notes. Ask "what did I miss" to hear the others.
- **Reminder heads-ups.** Watson gives you a quiet note 6 hours and again 1 hour before a reminder is due (if it isn't done yet). They stay on the dashboard's Notifications page for 12 hours: tick one off there with ✓, or put it away with ×. Mark the reminder done anywhere and its notes disappear.
- **AirPods keep their controls.** With AirPods as your Mac's microphone, Watson listens through the Mac's own mic instead, so your AirPods stay in music mode: a press pauses or skips the song, and music keeps its full quality.
- **A balanced notch.** While a song plays, the cover and the dancing bars sit on the left and your agents on the right; hover and Watson's face joins your agents. On Macs with a camera notch, everything sits in the wings beside the camera.
- **Mac muted? Watson writes instead.** When your Mac's sound is off, a report shows as a small note on the pill ("Claude finished… · tap to read"); tap it to read the whole thing. With AirPods or headphones on, Watson reads it aloud as usual. If notifications are off (the bell on Today), nothing pops up at all.
- **Fill a form** ("fill out this form for me"): Watson reads the form in front of you, fills what it knows,
  asks you once for the rest, and never touches passwords, card numbers or one-time codes. The whole form
  shows on a card; it's submitted only when you press Submit there, and only if the page still matches.
- **Spreadsheets** ("put 450 for food in my budget spreadsheet"): Excel (.xlsx) and CSV files. Every change
  is listed on a card first ("B3: empty → 450"); a copy of the file is kept in Watson's backups. If the
  workbook is open in Excel, close it first (or Watson types the values in for you).
- **Type or copy** ("type my address here", "copy that"): into the app you were in, never pressing Return.
- **Group chats** ("text the family group chat…"): Messages group chats by name. If Watson can't find it,
  it lists your groups and offers another way (copy it and open Slack or WhatsApp, or ask an AI that's
  connected to it).
- **Google Calendar, Gmail, Drive, Notion, Slack…** ("add a weekly team sync with my Zoom link"): Watson
  asks what it needs, then has Claude or ChatGPT do it through their own connector. It checks the account
  you're looking at is the one connected; if it isn't, a card shows how to connect it in three steps.
- **Spotify, exactly**: Settings → Music → Connect Spotify (or the card shown the first time you play
  something): Spotify's page opens in your browser, you press Agree, done. Watson then plays the exact song,
  episode or playlist (Spotify Premium is needed for that; otherwise Watson quietly uses the Spotify app, which
  only ever presses a result titled like what you asked). Your own Spotify developer app can replace Watson's
  under Settings → Advanced → Spotify.
- **Not now**: press × on a card that waits for you and it folds into the pill ("Needs your OK · tap to
  open"); tap it later and it's exactly as you left it. Esc or Cancel on the card throws it away.

## Record a lecture or a call

Be in the room, not in your notes. Say **"Record this lecture"** or **"Record the Zoom call"**, or press
**Record** in the menu bar popover (or right-click the pill → Record). The pill shows a red dot, the class
or meeting name from your calendar, and the time.

- **A lecture** records the room through the mic. **A call** also records what your Mac plays (Zoom, Meet,
  Teams: everyone else on the call), so both sides are in the transcript. The menu bar button picks a call
  when a call app is open.
- It's turned into text **on your Mac** by Apple's speech recognition as it goes. The audio is never kept
  or sent anywhere. The first time, macOS may download its speech model.
- When it's over, hover the pill and press the red square, or say **"Stop recording"**. A card shows what
  was heard; pick a **summary** (key points, detailed notes, study guide, action items), where to **save**
  it (Apple Notes, a Markdown file in Documents › Watson Notes, or just on screen) and **which AI** writes
  it. Watson hands the transcript to that AI as a file, with its usual Send card first, so it uses your own
  plan, not Watson's API budget. The notes land as a formatted note with the date in its title.
- All in one go: **"Stop recording and make a study guide in Apple Notes."**
- While it records, the orb turns into sound waves that move with what it hears. Hover the pill for ■
  (finish). If the Mac goes to sleep it pauses (▶ resumes); if Watson quits or the power goes, it keeps
  everything heard so far and offers it back at the next start.
- The sound is saved on your Mac with the transcript: **Listen** and **Transcript** on the card, and every
  recording is in the dashboard's **Library**.
- Recording a call needs Screen & System Audio Recording for Watson. Some places require everyone's
  consent to be recorded: the red dot stays on the pill the whole time.

## Little things, right on your Mac

- **"What's 18% of 64?"**, "12 times 7", "square root of 144": answered instantly, no AI.
- **"Start a focus session"** (or "focus for 50 minutes"): a timer whose light fills the pill's lower edge; a
  5-minute break starts when it ends.
- **"Keep my Mac awake for 2 hours"** / **"Let my Mac sleep"**: the pill shows the time left.
- **"Set a pasta timer for 8 minutes"**, "cancel the timer", **"pause"**, "next song", "resume", **"open Safari"**:
  done right away with no AI call (anything less plain, like a song by name, still goes to Claude).
- **Now playing:** while Spotify or Apple Music plays (and nothing else is on), the pill shows the app's logo, the
  song and the artist; hover it for **play/pause** and **next**. In notch style it peeks sideways: the logo left of
  the camera, small bars on the right. It comes from the apps' own announcements, so nothing is polled.
- The pill notes small things for a moment: **Copied** (how much, never what), **Screenshot saved**, **Charging**.
  Each can be turned off in Settings → Look.
- Typing into another app by voice, a soft **glow sits at your text cursor** and swells as you speak; while Watson
  speaks, its light and orb pulse with its own voice.
- Settings → Look also has **Style** (Dark, or frosted Glass) and an **Accent** colour for buttons and highlights.
- **Quiet news from your AI tools:** when something you didn't ask Watson for happens (Claude Code or Codex finishes
  a long task you started yourself, a chat Watson used earlier gets a new message, an AI app shows a notification),
  Watson doesn't interrupt. Only that tool's logo appears on the pill or notch for 15 seconds; click it and Watson
  tells you in a sentence. Things you asked Watson to hand off are still reported as before.
- Changing the voice in Settings plays one sample of exactly that voice (a quick run of changes plays only the last).
- **Little surprises:** Watson's face cheers when a focus session ends or you tick off the last of today's
  reminders on Today, blushes when you just say "thanks", celebrates days in a row (3, 7, 14, 30…), wears a Santa
  hat in Christmas week and a top hat at New Year (if you haven't picked a hat), and yawns if you come by late at
  night. Each plays once, nothing is spoken and no AI is used. Off in Settings → On the pill → Little surprises.
- **Your agents (up to eight):** by default it's just Watson. Add them with the **+** beside your agents on Today, in
  setup, Settings → Your agents, the dashboard (AI agents → Personal), or right-click Watson → Personal agents (all the same
  list). The first three sit in the notch. Say "show ChatGPT my screen" (or drop a file on the notch and ask) and the agent
  gets a picture of the window you're in along with your words. This works talking or typing straight to the agent too
  (the typing box with ChatGPT picked, its Option key, "Hey ChatGPT, look at my screen"), and in a live call the screen
  button on the call bar puts a picture of your window into its chat while you keep talking. Private windows (mail,
  messages, banks, password managers) are never pictured.
  Where they sit: in a notch without a camera, after Watson's face; on a Mac with a camera notch, in the wing to the
  right of the camera (Watson's face keeps the left); with the pill or circle, each agent is its own little black island
  beside Watson's, like a split Dynamic Island. Each logo opens its own agent; clicking another switches the panel. The logo
  opens the agent's own web app at phone width, so it looks like its phone app; you sign in there once. Watson's face
  opens Watson's chat. With both open they hang side by side under the notch. The agent's logo in Watson's ask box puts
  your words (or Watson's last answer) into the agent's message box; the face button on the agent's bar puts what you
  selected there into Watson's box. Nothing is sent until you press Send. Watson stays on the Mac (screen, Reminders,
  Notes, Calendar, Messages, files); the agent does email, research, bookings and its own accounts. The page closes
  itself after 10 minutes unused to save memory (never while the agent is still working); you stay signed in.
  Files the agent makes for you (a resume, a PDF, a spreadsheet) download from its open window into your Downloads folder
  (never over a file already there); Watson says "Downloaded · Resume.pdf" and a click on the notification shows it in
  Finder. Programs and installers are never downloaded, and an agent working out of sight can't download anything.
  - **When an agent needs you:** if an agent stops to ask (permission to upload a file, to sign, a question), the notch
    says "Claude Duet needs you" with its logo. Click it to read the question with the agent's own buttons (Deny, Allow
    once…); a click presses that exact button in the agent's page, and only if the same question is still there. Its
    answers keep their links, and charts it draws show as pictures in the notch.
  - **A key for each agent:** **⌥1** talks to the first agent beside Watson, **⌥2** the second, **⌥3** the third (works
    in any app). Press it, say what you want, press it again to send (or just stop talking). The key shows on each
    agent's card and in its door's tooltip. Turn them off in Settings → Advanced → Shortcuts → Agent shortcuts.
  - **Talk to them by name:** with "Hey Watson" on (Settings → Voice), say **"Hey Claude, …"** or **"Hey Duet, …"** (or
    "Hey Dots", "Hey Grok", "Hey Muse" for the others you chose). The notch comes down with that agent's logo and your words
    as you say them; when you stop, they go into the agent's own chat in the background: no window, no app pages. While it
    works the island shows "Claude · working"; its answer comes back as a note ("Claude answered" and its first words).
    Tap it to read the whole answer in the notch, then type a reply (Enter sends; it stays open and the new answer
    appears in place) or tap the mic to answer by voice. × puts it away; the logo or ↗ opens the agent's full app beside
    the notch. Words that ask it to act (send, buy, delete…) show an OK card first. Watson hidden: a quiet Mac
    notification instead. You need to be signed in to the agent once (tap its logo).
  - **Their news on the island:** while an agent's page is open in the background (you closed its panel or switched to
    another agent), what it tells you shows on Watson's island with its logo for a few seconds, like Watson's own notes:
    the page's own notifications ("Trip plan ready"), an answer that finished (its Stop button went away), or new messages
    in its title. Its door gets a small dot until you look. A click on the note opens that agent's chat. It follows the
    notification bell: with notifications off or during Do Not Disturb, Sleep or Driving, only the dot changes; while
    Watson is talking or waiting for your OK, the note waits until Watson is free; while Watson is hidden, a quiet Mac
    notification comes instead. Only the note's title and words are used; nothing else on the page is
    read. A page that was closed after 10 minutes can't send news (open the agent again).
  - **Their home in the dashboard:** AI agents → **Personal**. A card per agent, in the order they sit beside Watson: what
    it last told you, a box that types a message into its own chat (you press Send there), Open chat, move closer or
    further from Watson, change its look (the card widens to show the editor), and remove. Agents not chosen yet are tiles
    to add. Right-click Watson → Personal agents → Open in Dashboard… goes straight there, and so does the picker's "Talk to
    them and change their look".
  - **No double work:** with an agent chosen, Watson no longer sorts or drafts email or reaches online accounts itself.
    Ask Watson "triage my inbox" or "find me a cheaper flight" and it writes the request for the agent and shows it on a
    Send card (you can edit it); once you press Send it goes into the agent's own chat in the background and the answer
    comes back in the notch, like "Hey Claude". Watson picks the agent that has the account the job needs (Connections). Watson keeps what it does best: your screen and this Mac's apps.
  - **Their look:** each its real company logo (Muse has its own blue "M"), or a buddy you dress up (the dashboard card's
    pen, or Settings → AI apps under Personal agents → Buddy): a little 3D bot in one of 18 types (clover, flower, star,
    ghost, droid, cat, cloud and more), 16 colours, four finishes (fuzzy felt, glossy toy, soft, flat), eyes alone or with
    a mouth, a hat (beret, beanie, party hat, crown), glasses (round, square, shades), headphones and a bow tie, with a
    colour for what it wears. It rests still in the notch and gets busy while its agent works for you; on the editor's
    stage it breathes, blinks and hops when you poke it. Buddies made before carry over as near as they go.
    It also pops awake when its panel opens and hops when Watson types something in for you.
- On a big external display (wider than a laptop's), the pill and circle are drawn a little bigger, up to 15%.

## Quick messages

**"Text Mom I'm on my way"** or **"WhatsApp Sam the address"**: Watson finds them in Contacts and shows a
card with their photo, number and the message as it will look (click it to edit). Nothing goes until you
press **Send**. Messages sends it (iMessage, or a text message); WhatsApp opens the chat with the words in
and sends. Several people with that name: Watson asks which.

### Suggestions on Today

When your day calls for it, a small pill at the top of Today shows a few coloured icons and one line ("Record HIST 201 ·
1 more"). Click it to see each suggestion with **Start** and **×**. They follow your calendar: before or during a class
or meeting (join the call, record it, say you're running late), right after one (make notes from the recording, add
homework or follow-ups, draft a follow-up email), the next meeting within the hour (get ready), and reminders due today.
Recording always asks first whether it's **online** (the call's sound and your mic, so your words and the others' stay
apart, and the notes use the invitees' names where it's clear who spoke) or **in person** (the room). Anything that
would send something shows Watson's usual OK card first. On a quiet day there's no pill at all.

## Search everything

Ask **"What did Sam say about the trip?"**, **"find my notes on the budget"** or **"did I ever ask Claude about
taxes?"**, or type in **Search everything** at the top of Today. Watson looks in Notes, Mail, Calendar,
Reminders, your files, your recordings' transcripts, what you saved (links, Files, the shelf, the clipboard) and your
past conversations with Watson and your AIs, all at once, and shows one list with the best match first. Chips narrow
it to one place, and a click opens the thing in its own app. It understands names ("from Sam"), places ("in my notes")
and times ("last week"). It all happens on your Mac: nothing is sent anywhere or kept. When you ask out loud, Watson
answers from what it found in a sentence or two.

## Library

The dashboard's **Library** keeps what Watson made or kept for you, grouped by day: recordings (listen,
read the transcript, open their notes), the notes AIs wrote from them (Apple Notes or Markdown), and
websites you asked it to keep (**"Save this page"**). Filter by Recordings, Notes or Websites, or search.
When the dashboard is open it hangs from the pill as one shape, growing out of it.

Click a row to ask Watson about it. **Press and hold** (or right-click) a row for Open, Ask Watson about it, Select
and Delete. **Select** (or ⌘-click) picks several: a bar shows how many, with **Ask Watson** (ask about all of them
at once: "compare these", "make one study guide") and **Delete**. Deleting always asks first; recordings go to the
Trash (so they can still be put back), and notes and websites only leave the list (Apple Notes and your files keep them).

### Skills

**AI agents → Skills** gathers your skills from every app on this Mac in one place: the ones you made in
Claude Code (`~/.claude/skills`), the ones in Claude's desktop app, Codex's (`~/.codex/skills`), and
skills Watson made with you. The same skill in several apps shows once, with a badge for each app. Watson
only reads them; nothing is copied in. (Library's Skills button takes you there too.)

- **Find one**: type in the search box, or use the chips: **Yours / Built-in / All**, a topic (Code, Writing,
  Design, Documents, Research, Marketing, Data, Work: worked out from each skill's words), which app has it,
  and (once you've linked some) which AI always gets it.
- **See what it does**: click a skill. It opens in place with its instructions.
- **Use it now**: in an open skill, pick an AI, type what it should do and press **Send to …**. The request
  goes with the skill (by name to Claude when Claude has it, otherwise the skill's instructions are pasted
  along), on the Send card first: nothing is typed until you press Send.
- **Always use with**: pick the AIs (or **Every AI**) that should get this skill with every request Watson
  hands them. Or say "always use my landing-pages skill with Grok".
- **Make one**: **+ New skill**. Write how you want it done in a sentence or two and press **Write it for
  me** (one small, cheap AI call turns it into a skill you can edit), or fill in Name, When to use it and
  Instructions yourself. On an AI's computer, **Make it a skill** under a finished answer starts one from
  that request. Or say "save that as a skill". Your own skills have **Edit** and **Remove**; another app's
  skill has **Make my own copy**.
- **Share**: **+ Claude Code** / **+ Codex** in an open skill (or say "share bug-audit with Codex"). A card
  asks first; then the skill's folder is copied into that app's skills folder.
- **Watson knows when**: when your own skills fit what you ask, Watson sees their names and what they're
  for, and passes them along when it hands the job to an AI ("Ask Grok to write Sam's tutoring report"
  carries your tutoring-reports skill). "Ask Claude to run a bug audit" adds "Use my bug-audit skill."
  when Claude has it. **"Create a landing page for my bakery with Grok"** or **"write me a prompt for…"**:
  Watson may ask two or three quick questions, then writes the prompt with your matching skills folded in.
- Cost: plain hand-offs use no AI for skills; a prompt is one Haiku call; only a whole app, site or
  landing page uses one Sonnet call. Skills stay on your Mac; only the matching ones go to Claude, and
  only when you ask for a prompt.

## Modes

The dashboard's **Modes** section (under Widgets) has starters that give Watson a job for a while, each with the orb in its
own shape and colour: **Study Buddy** (quizzes you one question at a time), **Language Tutor** (keeps you
talking, corrects gently), **Pitch Practice**, **Hard Conversation** (Watson plays the other person),
**Quiz Night** (six rounds), **On the Move** (everything spoken, short), **Inbox Zero** (works through your
unread mail) and **Life Admin**. Tap **Start**, or say "start Study Buddy" / "stop the mode" (switched on
this Mac, no API call). While one is on, the pill's orb takes its shape and colour. A live mode keeps
listening after each answer (longer for quizzes) and treats what you say as your answer.

**Your own**: name it and describe it in your words; it's kept on this Mac. **Share** saves a mode as a
small `.watson-mode.json` file; **Add from file…** brings a friend's in (checked and clipped on the way).
A mode adds one short paragraph (120 words at most) to the prompt only while it's on, so the prompt cache
holds until you switch.

## How it's built

| Part | What it does |
|---|---|
| `src/main` (Electron, TypeScript) | Window, hotkeys, menu-bar icon, the brain, tools, hand-offs, pinned widgets |
| `src/renderer` (React) | The pill, panel, review editor, widgets, widget windows and Settings |
| `helper/WatsonHelper.swift` | Native helper. On-device speech recognition; the voice, with echo cancellation so you can interrupt; Accessibility, for typing into other apps and reading their answers; EventKit, for Calendar and Reminders |
| `src/shared` | Types shared by both sides |

### The brain (`src/main/brain.ts`)

- **On your Claude plan, or with an API key.** Settings → Claude → *Thinks with*: **My Claude plan** sends every
  question through Claude Code on this Mac (install it once from claude.com/code; Watson opens Claude's sign-in page
  for you). Nothing is billed per question and your plan's usage limits apply; each answer starts a second or two
  slower. **API key** uses the Anthropic API directly, as below.
- **Claude Haiku 5.5** answers most questions, for about $0.0002 each.
- **Claude Sonnet 5.5** is used only for requests that look like they need reasoning.
- Only the last 6 exchanges are sent, as plain text, and none after 10 quiet minutes (a new topic
  doesn't pay for an old one).
- The system prompt stays the same all day, so it can be cached.
- A **daily budget** (default $0.50) stops API calls once it's reached.

| Tool | Source | Cost |
|---|---|---|
| Weather | Open-Meteo | free |
| Stocks | Yahoo Finance chart data, with a Stooq fallback | free |
| Calendar (read, add, change, delete) | Apple Calendar via EventKit (all your accounts) | free |
| Reminders (read, add, check off) | Apple Reminders via EventKit | free |
| Timers and alarms | Local; a countdown in the pill, a chime, a spoken alert and a notification | free |
| Mac controls | Volume, mute, dark/light mode, sleep the display | free |
| Brain | What Watson knows about you (areas, facts, preferences) in `brain.json` on this Mac; "remember that…" saves at once | a daily digest: one Haiku call, well under 1¢ |
| Clipboard | Reads copied text when you ask ("summarize what I copied") | free |
| Find files | Spotlight (`mdfind`) in your home folder | free |
| Notes (recent, search, read, create) | Apple Notes via AppleScript | free |
| Contacts (find, read-only) | Apple Contacts via AppleScript: phones, emails, birthday, address | free |
| Mail (unread, search; read-only) | Apple Mail via AppleScript: unread count and the newest 8 | free |
| Shortcuts (list, run) | `/usr/bin/shortcuts`; running one always asks you first | free |
| World clock | Time zones from Open-Meteo | free |
| Battery | `pmset` | free |
| Music | Spotify or Apple Music via AppleScript; a named song on Spotify via its own search, played in the background without bringing Spotify forward (no developer key) | free |
| Open apps, sites and files | macOS `open` | free |
| `show_panel` | Cards, lists, tables, stats and charts | — |
| `pin_widget` | Floating widget windows on any screen | — |
| `delegate` | Hands a request to one of your AI agents (optionally with a screenshot) | — |
| `look` | Reads the window you were in, or a named app or website, as text (read only) | text only; a screenshot only when you ask Watson to look/see, or the window has no readable text |
| Web search | Claude's web search tool | about $0.01 per search; can be turned off |

### Widgets

Apple doesn't let other apps embed macOS widgets. Watson reads the same data (EventKit,
Notes, Contacts, Mail, pmset, Spotify or Music) and draws its own widgets in the same style.

- **Watson on the side**: the panel's side button pops Watson out of the notch into a window you can place anywhere
  (beside an article, a homework page, on another monitor) and resize. It keeps the conversation, graphs and formulas,
  takes questions from its own box or the mic, and "Back to the notch" flies it back.
- **Math**: answers show the working with proper formulas, and Watson draws graphs of functions with the roots and
  vertex marked.
- **A note as a widget**: in the widget gallery pick Notes, then which note (or "Latest notes"). On the dashboard,
  type in "Add a line" to add to it, or click Edit to change a plain note right there (Watson keeps a copy first).
  Notes with checklists or pictures can only be added to; Open shows them in Notes.
- **Your AI team** (dashboard → AI agents): each AI's desk shows what it is to you, worked out from what you ask it
  ("💻 Coder", "🎓 Tutor", "📣 Marketing Manager"…); hover it for a pie of what you use it for. Click a desk for its
  computer: today and this week, its recent chats (click one to continue it), your coding sessions, and a box to ask it
  something. Watson uses the same roles to pick which AI gets a task when you don't name one.
- **Your calendar on Today** looks like Calendar's day view: click an event to change its title, time, place or
  calendar (or delete it, with a second click), drag it to move it, drag its lower edge to make it longer, and
  double-click an empty time for a new event. Changes go straight into the Mac's Calendar, whichever account the event
  is in (iCloud, Google, Exchange), and Today updates when Calendar changes anywhere else. By voice: "move my dentist
  to 3", "rename Friday's lunch", "cancel my investor call" (deleting asks first). Subscribed or linked calendars are
  read-only.
- Say "pin my calendar", "put the weather on my other screen", or hover any widget and click 📌.
- A pinned widget floats above other windows, can be dragged anywhere on any display,
  remembers where it is, and refreshes itself.
- Hover a pinned widget and click × to remove it.

**Any app's widget (Canvas, a bank, iPhone widgets).** macOS runs those widgets only on the desktop and in
Notification Center, and no app can embed them. So put the widget on your desktop once (right-click the
desktop → Edit Widgets → drag it out; it can stay covered by windows) and Watson mirrors it:

**Watson's own widgets.** Dashboard → **Widgets → Watson** is yours to arrange, like the desktop: the
**+** tile opens a gallery (Weather, Calendar, Reminders, Stocks, World Clock, Battery, Now Playing, Notes,
Mail, Timers, and websites) with live previews in Small, Medium and Large; click one or drag it onto the
dashboard. Weather asks for **My Location** or a city, Stocks for a symbol, World Clock for cities.
**Edit** lets you drag tiles into a new order and remove them with ⊖; a right-click changes the size, the
city or symbol, pins a widget to the screen or removes it. Or just say "add a weather widget for Tokyo to
my dashboard", "add Tesla stock to my widgets", "remove the clock widget". New installs start with
weather, calendar, reminders, a world clock and the battery.

**Website widgets.** In the gallery under **Websites** (Canvas, Google Calendar, Gmail, GitHub, Notion,
YouTube, and more: Tesla, Robinhood, Strava, Duolingo, ESPN, Hacker News, flight status, package
tracking) or **Any Website**, pick a size and Watson's own browser window opens on the site. Sign in
yourself (Watson never sees, types or keeps passwords; the cookies stay in that window's storage on this
Mac), then **Select Area** (drag over the part to show) or **Whole Page**, and **Done**. The tile is a live
picture of that area, taken in a hidden window every 10 minutes while the dashboard is open (right-click →
Refresh, Change Area, Open, Sign In Again). A click opens the site to use it yourself. When the site wants
you to sign in again the tile says so. "What's due on Canvas?" reads the area's text (never a picture).
Watson never clicks, types or buys anything there. Google blocks sign-in inside apps; its desktop widget
(under On this Mac) is the alternative.

Or say it: "add my Canvas widget", "a widget for GitHub notifications", "add tesla.com to my widgets".
Watson adds the tile, opens its sign-in window in front of you ("Sign in to Canvas — I'll take it from
there"), and once the page is signed in it picks the area itself (Canvas's To Do list, or the whole page),
shows **Added**, closes the window and says so. Canvas asks which school first (or opens Canvas's school
finder). "Change the area of my Canvas widget" opens the picker.

### Watson's Brain

Dashboard → **Brain** shows what Watson knows about you, grouped into areas of life (School, a project,
Business, Finance, Health, Personal…), each with facts, people, goals and routines, plus your preferences
and up to three gentle suggestions. Click anything to edit it, ⊖ to forget it, **Update now** to learn
from recent conversations (shows the tiny cost), **Forget everything** to start over. It all stays in
`brain.json` on this Mac.

- **Learning is cheap:** at most once a day, and only after 8 new conversations, one Haiku call reads the
  new turns (clipped to about 3k tokens) and the current profile and answers with small changes, which are
  checked and capped (8 areas, 12 items each, 120 characters). Passwords, keys, card and account numbers are
  never kept, and nothing medical unless you ask Watson to remember it. About $0.0005–0.001 a day.
- **It helps:** a few lines about you go into Watson's system prompt (rebuilt only when the Brain changes,
  so the prompt cache keeps working), and requests handed to your AI apps get a short "Context about me"
  line about that area ("+ context" on the card). Never for free AI websites; **Share context with your AI
  apps** turns it off.
- **Its orb:** each area has a shape and colour (click its little orb to change them). Watson's orb — a
  slowly turning cloud of dots — becomes that shape when a request is about the area, and goes back to a
  sphere when it's done.
- "What do you know about me?" · "That's wrong, I study at Utah State" · "Forget that I…"

- Dashboard → **Widgets → On this Mac** shows every desktop widget at its real size, refreshed on this Mac
  every 90 s while the dashboard is open (no API calls; pictures stay in memory, never saved or logged).
  The **+** tile shows the three steps above.
- **Click a widget** to ask Watson about it: only that widget's picture is sent, and the answer appears
  beside it. **📌** floats it on the screen as a live mirror.
- "Pin my Stocks widget" pins it; "add my Canvas widget to the dashboard" opens the Widgets tab.
- Without Screen Recording the section shows one row with a button to that switch in System Settings.

### Safety

- Anything that sends, deletes, buys, posts, merges or deploys shows the full request and waits
  for you to say "send" or click **Send**.
- **"Hey Watson, what's the weather"** works in one breath, and the wake word only listens closely when someone is
  talking; it rests while the screen is locked or asleep, and in Low Power Mode.
- **Mail triage sorts newsletters and receipts on your Mac**; only mail from people goes to Claude, and mail it
  already sorted is never sent again.
- **Call recordings without headphones**: the other side's words that your mic picked up are removed from your
  side of the transcript.
- **Secrets stay on your Mac.** API keys, tokens, private keys and card numbers in what you say, copy or
  show Watson are replaced by a label (`[hidden:api-key]`) before anything goes to Claude or into history.
- **An OK is for exactly what's on the card.** Each card carries a hash of its payload (recipient,
  text, date…). You can edit a hand-off's text on the card; Send then approves the text as it stands.
  If the payload changes after you looked (an edit lands, a new version arrives), an OK for the old one
  is refused and the card says *Changed · check it, then approve again*. What runs is the frozen copy you
  approved, never a regenerated one.
- **Watson only says "Done" when it checked.** Actions report done, unverified or failed: a calendar
  event is read back by its id, a reminder looked for in its list (or gone, when checked off), a note
  searched for, a hand-off's text looked for in the AI's window. If it can't confirm, Watson says "I've
  prepared it, but couldn't confirm it went through", enforced in code on the reply, not only asked of
  the model. At most one clarifying question per request.
- **"Can you…?"** answers come from a check of this Mac (permissions, key, agents, hold key), shown as
  a card with **Set up** next to anything missing.
- **Stop means stop.** Esc or the hotkey stops the work, not just the voice: a tool still running is
  no longer waited for, and a hand-off the stopped turn started is called off if it wasn't typed yet.
- Text you dictated, edited and sent yourself in review mode doesn't ask again.
- Watson only opens web links and documents. It refuses to open scripts or installers. It can't
  delete events, reminders or notes, and Contacts are read-only. Mail is read-only apart from drafts,
  which Watson leaves open in Mail for you to send. A click on a contact's
  phone or email only opens the Mac's own "Call?" prompt or an empty new email.
- A shortcut runs only after you click **Run it**: shortcuts can send messages or delete things.
- Keys are typed into Settings and encrypted with macOS Keychain.
- **Looking at your screen is read only.** Watson reads the window's text through Accessibility and
  never clicks, types, trades or changes anything there. A screenshot (one window, at most 1280 px,
  JPEG) is taken only when you ask it to look/see/screenshot, or when the window has no readable text,
  and it goes to the model in that turn only: the conversation memory keeps text alone, and pictures
  are never logged. Screenshots need **Screen Recording** (System Settings → Privacy & Security →
  Screen & System Audio Recording → Watson); macOS asks the first time one is taken.
- **Desktop widgets** ("check my homework on Canvas", "what's on my widgets"): widgets aren't readable as
  text, so Watson takes one numbered picture of them (about 180 px per small widget, at most 1280 px,
  JPEG, Screen Recording needed) for that turn only, and draws the answer as a list or table. `look`
  falls back to it when the named app isn't open. It never clicks a widget.

## Connecting other software

- **Other AI apps use Watson (MCP server).** Settings → **Connect other AI apps**: turn on *Let other
  AI apps use Watson*, then **Add to Claude** (Watson shows the exact change to Claude desktop's
  `claude_desktop_config.json`, asks, keeps a backup, then writes it; restart Claude) or **Copy** the
  JSON for another MCP app. Tools: `calendar`, `reminders`, `weather`, `about_me` (Brain notes, no
  people; empty when sharing is off), `widgets` (website widgets' text, desktop widgets' names),
  `notify` ("tell me when you're done"), `open_dashboard`, and `add_event` / `add_reminder`, which
  wait for your OK on Watson's card. The entry (`out/main/mcp.js`, run by Watson's own binary with
  `ELECTRON_RUN_AS_NODE=1`) talks to the running Watson over an owner-only socket in its data folder
  with a random token rotated each launch. Off by default; local only.
- **Choose your AIs (dashboard → AI agents → Hand-offs → Choose AIs).** One list of every AI Watson knows, with two
  switches each: **Watson uses** (Watson may hand work to it; turning one on picks its Mac app if you have it, else
  its website) and **On this page** (its desk shows here; a hidden desk still shows while it works or needs you).
  Filter by All / Watson uses / On this page.
- **Each AI itself on its computer (dashboard → AI agents → Hand-offs).** Click a desk and its computer shows the real
  thing. An AI you use as a Mac app (Grok Bot, the Claude app, ChatGPT…) appears as a live picture of its own window,
  updated about once a second; click it to jump into the app. (It needs Screen Recording; if that's off, the screen has a
  **Turn it on** button. If the app is closed, **Open Grok Bot** starts it behind your windows.) An AI you use on the web
  shows its real site (claude.ai, chatgpt.com, grok.com…) signed in as you, drawn at its desktop layout to fit; ‹ and ↻ to go back or
  reload; **Activity** shows what Watson asked it; **Open app** opens the real Mac app (or the site in your browser). Sign in
  once: a personal agent's site shares its sign-in with its notch door. A personal agent's buddy sits at its AI's desk,
  with its key (⌥1…). Watson never reads these pages.
- **Connections (dashboard → AI agents → Connections).** One place for everything Watson can reach:
  - *Your team*, at the top: Watson's card (this Mac: your screen, Reminders, Calendar, Messages, files, and each Mac
    app with a green dot when it's allowed) and one card per personal agent (what it's best at, its key ⌥1/⌥2/⌥3, and
    the accounts it reaches through its home app, e.g. Claude Duet → Gmail, Google Calendar; + Add). Watson uses this map
    to pick the agent that has the account a job needs.
  - *Your AI apps*: the other AIs (not personal agents) and what Claude or ChatGPT reaches with its own connectors (Gmail, Google Calendar…).
    Watson learns them from hand-offs, reads Claude desktop's own servers, or you add them. Each AI's desk shows
    their logos; hover for the list, and hover a row for the account it uses.
  - *Watson's connections*: apps Watson uses itself through MCP. Pick a ready-made one (Notion, Linear, Jira &
    Confluence, Sentry, Hugging Face, GitHub, Figma, a folder, a browser), paste any MCP address or command, or
    copy the servers Claude, Claude Code, Cursor, Windsurf or Codex already use. Web apps sign in through their
    own page in your browser (or take a key); keys and sign-ins live in your Keychain.
  - Anything that sends, changes or deletes shows a card with the app, the action and every value first. When an
    app asks you something mid-task (which team, which project), Watson shows its question as a card.
  - Cost: the model sees one `use_tool_server` tool (loaded only when needed) and each app's tools as one short
    line each; a request that names a connection gets its tool lines right away, so there's no extra round trip.
- **Mail.** "Triage my inbox" sorts the newest unread mail into Needs reply, FYI and Newsletters (one
  Haiku call on clipped senders, subjects and snippets; never a free website). "Draft a reply to Ana
  saying …" opens a draft in Mail and shows it on a card; Watson never sends mail.
- **Updates.** Once a day (at launch and on wake) Watson asks GitHub for the latest release of
  `danksluker-alt/Watson`; a newer one shows a quiet card with **Download** (the DMG in your browser)
  and **Skip**. Settings → About has the version and **Check for updates**. Nothing installs itself.

## Developing on your Mac (Apple Silicon)

You need Node 20+ and the Swift compiler. If you don't have Xcode, run `xcode-select --install`.

Keep the project **outside** iCloud-synced folders (Desktop and Documents when "Desktop & Documents
Folders" is on). With "Optimize Mac Storage", iCloud offloads files in `node_modules` and the app
hangs at launch while reading them. `~/Developer/Watson` is a good place.

```bash
git clone https://github.com/<you>/Watson.git && cd Watson
npm install
npm run helper     # builds the Swift helper into helper/build/
npm run dev        # runs Watson in development
```

The first run sets Watson up in a short chat; everything can also be done in Settings:

1. Paste your **Anthropic API key** (console.anthropic.com → API keys).
2. Allow **Microphone**, **Speech Recognition**, **Calendars**, **Reminders** and **Location** when macOS asks.
   Location is for the weather and "near me" answers: Watson asks the Mac where it is (city level, kept
   30 minutes, looked up again after sleep), and only the city goes to Claude ("user is in Provo, Utah").
   Without it, Settings → Widgets → **Home city** (empty = Automatic) or a guess from the time zone is used.
3. Turn on **Accessibility** for hand-offs and dictation: System Settings → Privacy & Security →
   Accessibility. In development the entry is "Electron"; in the built app it's "Watson".
4. Under **AI apps**, turn on the assistants you use: ChatGPT, Claude, Gemini, Grok, Perplexity, Microsoft
   Copilot, DeepSeek, Meta AI and Le Chat, one row each. Each uses its Mac app if it's installed, else its
   chat website. Other AI apps found on your Mac (Codex, Cursor…) get an **Add** button; any app can be
   picked from a list, and any chat website added by URL.
5. Optional: download a **Premium voice** (System Settings → Accessibility → Spoken Content →
   System Voice → Manage Voices) and pick it under Voice.

### Build the app

```bash
npm run dist
```

This builds `release/mac-arm64/Watson.app` with its icon, signs it (`scripts/sign-identity.sh` picks
the certificate) and packs it into the installer `release/Watson-<version>-arm64.dmg` (Watson plus an
Applications shortcut). `npm run dmg` repacks an app that's already built. The script then mounts the
disk image read-only and checks the copy inside: signature valid, helper present, and no Kokoro voice
model (it downloads on first launch).

Builds are signed with your free **Apple Development** certificate when you have one (Xcode →
Settings → Accounts, with any Apple ID), so macOS keeps Watson's permissions across rebuilds. Without
one the build is signed ad hoc and macOS asks for permissions again after each rebuild. Either way the
app isn't notarized, so other people open it the first time with right-click → **Open** (see
**Install**).

To publish a release for the update check: bump `version` in `package.json`, `npm run dist`, then
`npm run release` (or `npm run release -- notes.md`), which runs `gh release create v<version>` with the
DMG on `danksluker-alt/Watson`.

The GitHub Actions workflows in `.github/workflows` only run when started by hand
(Actions → Run workflow); pushes don't trigger them.

## Things to say

- "What did Ana say about lunch?" · "Find my notes on the budget" · "Where's that thing about Paris?" (one search
  across Notes, Mail, Calendar, Reminders, files, recordings and past conversations)
- "Good morning, Watson" · "Brief me" (the Daily brief: greeting, weather, today's events, reminders due,
  headlines from BBC/NPR RSS; stocks, scores, a quote and unread mail one tap away). The phrase is matched
  on the Mac, so it costs at most one small call (to sum up the headlines). Edit it, add phrases or a
  schedule, or make your own routine under Dashboard → Automations → Routines; "add the stock market to my brief"
- "My computer is slow" or "speed up my Mac without closing my Chrome tabs" (a Mac health card: CPU and memory
  hogs, disk, uptime, Trash, app caches; fixes like quitting apps with no windows open or Chrome's Memory Saver,
  which sleeps unused tabs without closing them; apps you named are left alone; tick the fixes you want or just say
  "yes, do it" / "clear the caches", Watson asks once, then does exactly those)
- Skill tips: when what you ask Claude Code or Codex fits one of your skills, the notch shows it; tap to copy it
- Record a lecture or meeting, then one tap: a summary in Apple Notes (recordings live in the dashboard's Library)
- Claude Duet for jobs on your Mac or in Chrome: Watson hands them to Duet in the Claude app, or to a Claude Duet Mac
  app as soon as one is installed
- "Organize my desktop" (preview, then files move into folders on the Desktop; nothing is deleted; "undo that")
- "Plan my week: econ midterm 4 hours, gym 3 times" (proposed blocks around your calendar; pick some or
  Add all; they go to a "Watson" calendar; "undo that" removes them)
- "Add a meeting tomorrow at 2:30 and lunch with Sam on Friday at 12" (several events at once)
- "Set a pasta timer for 9 minutes" · "Wake me up at 7" · "Cancel the pasta timer"
- "Turn the volume down" · "Mute" · "Switch to dark mode"
- "Remember I parked on level 3, spot B12" · "Where did I park?" · "What do you know about me?" · "Forget that I…"
- "Summarize what I copied" · "Translate this to Spanish"
- "Find my tax return PDF" · "Mark *buy milk* as done"
- "Send my resume to Claude and ask it to apply for product design jobs" · "Add this file to my School files"
- "What's the weather this weekend?" · "How's Tesla doing this month?"
- "What's on my calendar today?" · "Add lunch with Ana tomorrow at 1"
- "Remind me to call Mom at 6" · "Show my reminders"
- "Show my recent notes" · "Make a note: ideas for the launch…"
- "What's Ana's phone number?" · "Any unread email?" · "Find the email about the invoice"
- "Show my shortcuts" · "Run my shortcut Morning" (asks first)
- "What time is it in Tokyo and London?" · "How's my battery?"
- "Play Midnight City" · "next song" · "pause"
- "Pin the weather to my other screen" · "Remove the pinned widgets" · "Pin my Stocks widget"
- "Add a weather widget for Tokyo to my dashboard" · "Add Tesla stock to my widgets" · "Remove the clock widget"
- "Add my Canvas widget" · "Add a widget for GitHub notifications" · "Add tesla.com to my widgets"
- "Stop calling me sir, call me Dan" · "Be more casual" · "Reset your personality"
- "Ask Grok what people on X are saying about the new iPhone"
- "Ask Claude and Grok which of these two flights is the better deal" · "Ask everyone…" (compared side by side)
- "Send that to Claude and turn it into a short email" (passes the last answer along)
- "Ask Claude to make the hero headline on my website shorter and open a PR"
- "Have Claude draft an email to Sarah that the launch moved to Friday" (asks before sending)
- "What's on my screen?" · "Look at Robinhood and summarize my portfolio" · "What does this Canvas page say is due?"
- "Send a screenshot of this to Claude and ask what's wrong"
- "Tell Claude, same chat: make it shorter" · "Ask Claude in a new chat…"

## How hand-offs work

1. The brain picks the agent and writes a clean prompt, or you write it yourself in review mode.
2. Requests that send, delete, buy or publish need your OK first.
3. The helper sends the text:
   - **App agents:** it brings the app forward, opens a new chat through the app's own menu
     ("New Chat"; for Claude it first picks Go → Claude, because ⌘N in Claude's Code view starts a
     coding session) or the chat that was picked (see below), focuses the message box, pastes and
     presses Return. If it can't find the message box, or can't open the picked chat and see its
     title, it sends nothing and says so.
   - **Website agents:** it opens the chat URL in your default browser, waits for the message box, pastes and presses Return.
   - Then it puts your clipboard back and returns you to the app you were in.
4. Watson reads the app's windows through Accessibility. It finds the window holding your prompt
   and takes what comes after it. When the text stops changing and the Stop button is gone,
   the answer is done.
5. Haiku turns the answer into 1–3 spoken sentences, plus a panel for code, steps or data.
   The full answer is one click away.

**Several at once** ("ask Claude and Grok…"): Watson types into one app at a time, then waits for
all of them side by side. When they're in, one Haiku call compares them (each answer clipped) into
a spoken verdict and one line per AI; the panel and the Watson window show them in columns with the
full answers a click away. If one AI fails, the others are still compared.

**Passing an answer along** ("send that to Claude…"): the last answer (or every answer from the last
comparison) is pasted after your request. Only your own words decide whether Watson asks before
sending; the passed-along answer doesn't.

**Files to an AI** ("send my resume to Claude and ask it to apply for some jobs"): Watson finds the file
in your Files library first (dashboard → Files), then with Spotlight. When two files are about as likely,
or none fits, the file picker opens on the likeliest folder; it never guesses silently. The confirmation
always shows the file names (and warns above 25 MB). The files are pasted into the app's message box
before the text, and Watson checks their chips appeared: if they didn't, nothing is sent and it says so.

**When an AI asks you something** you answer in Watson, never in the app. Questions are read on your Mac,
without a model call: a numbered choice becomes options to tap, a yes/no question gets Confirm and
Reject, an open question a reply box, and an app's own permission prompt (Claude's *Allow once* /
*Always allow* / *Deny*) its exact buttons. Nothing is picked for you; an approval shows which button
Watson will press, and it presses only that one, after you confirm. A native Open dialog in the app gets
a *Choose the file…* button (Watson's picker, then the path goes into the dialog). Voice works too: "the
second one", "yes go ahead", "deny", "tell it to skip the intern role". Answers go into the same chat.

**Watching and alerts.** After an answer Watson keeps an eye on that chat for two hours (cheap window
reads that slow down while nothing changes; no model calls until something new appears), so long agentic
work can ask for approval or report back later. When an AI asks, finishes or posts something new, the pill
turns amber with a count, a notification goes out if you aren't looking at Watson (a click opens the
card), and one short line is spoken if you aren't in the middle of something (and no Focus is on). One
reminder at most, a notification after 10 minutes. The list is under **Waiting on you** in the menu bar
popover and the dashboard's AI agents tab.

**Files library** (dashboard → Files): drop files in or use **Add files**; Watson suggests a category from
the name (Resume & CV, School, Work, Personal, Bloom app; add, rename or remove your own). Each file has
Open, Reveal, Send to… and a category. Only references are kept: Remove never touches the file. A file that
moved shows as missing with a re-link (Spotlight usually finds it). "Add this file to my School files"
opens the picker for that category.

**Which chat.** The brain chooses: the *same chat* when you follow up on what you last asked that AI
(or say "same chat"), a *new chat* for a fresh task, and *ask* when it isn't sure (a new request soon
after a hand-off to that AI). Asking reads the app's sidebar (read only) and shows a card: New chat,
Current chat: *title*, the chat Watson used last, and up to six recent chats. Tap one or say its
number; nothing is typed before you pick, and Esc or **Don't send** leaves the request in the pill.
Watson remembers each AI's last chat (its title, read after the answer) for this session. Text you
send from the dictation box goes into the chat Watson used with that AI in the last 30 minutes if
it's still the open one, else Watson asks (when there are chats to choose from), else a new chat.
For website agents the chat list is best effort: only when that site's tab is in front.

**Screenshots to an AI** ("send a screenshot of this to Claude…"): only when you say so. Watson
captures the window you were in before anything comes forward, pastes the picture into the AI's
message box, then the text, and puts your clipboard back. If the box doesn't take the picture, the
text goes alone and Watson tells you.

**The apps don't need to be open.** Watson opens a closed app first and waits for it to start. Leave it
running while it answers; it can stay in the background.

**Sleep and restarts.** A hand-off waiting for its answer survives the Mac sleeping: waiting counts awake
time only, windows that are slow to answer just after waking don't count as failures, and the pill says
"Waiting for Claude…" again. It's also written down (`handoffs.json`, until the answer is read), so after
Watson restarts it goes back to reading that AI's window for up to 6 hours. It never types a request a
second time on its own.

Every hand-off starts with something you asked for. Watson never loops on its own.

## Free answers (no API key needed)

Easy, low-stakes questions — math homework worked step by step, "define…", "explain…", "summarize
what's on my screen" — go to a **free AI website** instead of your Anthropic key: ChatGPT, Gemini,
Perplexity or Copilot, whichever are turned on in Settings → AI apps (Settings → *Use free AI websites
for simple questions*, on by default; the order is under Advanced).

- **Picking:** clear cases are recognized on the Mac with no model call at all (`freeRoute` in
  `src/shared/freeAnswer.ts`); anything personal, actionable or naming an AI stays with Watson. The
  model can also choose a free site itself (`ask_free`). Private screens (mail, messages, banking,
  passwords) never go to a website; their text is read by Watson's own model as before.
- **Sending:** always a new chat (ChatGPT's temporary chat), the question plus a one-line note asking
  for Markdown, LaTeX math, tables and a ```` ```chart ```` block when useful. Screen questions send the
  window's *text*, never a screenshot.
- **Limits:** a free-limit, sign-in, captcha or error wall sets that site aside (until the time it
  states, else 3 hours; saved in `free-cooldowns.json`) and the next is tried, up to three. Watson
  never signs in or solves captchas. If none can answer, Watson's own model does.
- **Reading:** the site's own **Copy** button on the newest answer (helper `ax.copyLast`) gives the
  Markdown with its LaTeX; your clipboard is put back right after. Web pages only write the clipboard
  while in front, so the browser may come forward for a moment. If there's no Copy button, or the copy
  doesn't match the answer on screen, the window text is used.
- **Cost:** Watson speaks the answer's first sentence itself (math read as words): no API call.

**Rich answers.** Markdown renders math with KaTeX (bundled with its fonts: `$…$`, `\(…\)`, `$$…$$`,
`\[…\]`), tables, code with a copy button, and ```` ```chart ```` JSON through Watson's own charts.

**The side sheet.** Long answers (over ~600 characters or 8 lines), multi-step solutions, display
math, tables, code and charts slide in on the right edge of the pill's screen; the panel shows a small
"Opened on the right" card and Watson says one sentence. Short answers stay in the panel. Say "show it
on the side" or "keep it in the panel" to choose. The sheet doesn't take focus; it has Copy (Markdown),
Close (or Esc) and ‹ › for the last few answers. Drag its header anywhere (it remembers the spot per
display); drop it near the right edge or double-click the header to dock it again. When a docked sheet
is closed, push the pointer to the screen's right edge: a small tab peeks out, and a click brings the
last answer back.

## Tests

```bash
npm run typecheck
npm test            # unit tests (reply extraction, widgets, personality, schedules…)
npm run e2e         # end-to-end scenarios (on Linux: npm run e2e:linux)
```

`npm run e2e` runs the real app against two stand-ins:

- `tests/e2e/fake-helper.mjs` speaks the native helper's exact protocol. It simulates speech,
  the voice, barge-in, a Claude app (with a chat sidebar) and a browser running Grok that answer
  after a delay, window text and screenshots for "look", desktop widgets (a picture per widget from
  `tests/fixtures/widgets/`), and Calendar, Reminders, Notes, Contacts, Mail, Shortcuts, Spotify and the
  battery. `POST /screen {allowed:false}` turns Screen Recording off (`afterRestart: true`: on, but
  only after Watson restarts); `POST /location {unanswered:true, sticks:false}` makes the next location
  "Allow" not stick. Setup's **Open Settings** and **Restart Watson** are recorded, never real.
  `POST /ptt {state:"down"|"up"}` presses the hold-to-talk key; `/field` sets the text box that
  dictation types into (`ax.edit`); `POST /calendar {lose:true}` makes an add look saved but not read
  back; `POST /sleep {on:true}` makes window reads fail as on a waking Mac.
  battery. `POST /screen {allowed:false}` turns Screen Recording off. It also plays ChatGPT and
  Gemini websites for free answers (a worked answer with LaTeX, a table and a chart, and their Copy
  button); `POST /free {limited:["chatgpt.com"]}` makes a site show its free-limit wall.
- `tests/e2e/mock-api.mjs` plays the Claude API (streaming and tool calls) and the weather and
  stock services, and counts the images in each request (only screenshot turns may carry one).

On a laptop, run it in slices (`ONLY="pill|notch" npm run e2e`), one run at a time: the runner refuses to start a
second one and stops itself if the test app passes 2.5 GB of memory (`E2E_MEMORY_LIMIT_MB`). The frame-by-frame
motion checks keep every test window drawing nonstop, so they run only with `E2E_MOTION=1`.

It clicks through the everyday scenarios and saves screenshots to `screenshots/e2e/`. Between
scenarios the app's test seam stops running hand-offs and forgets remembered chats, so one scenario
can't reach into the next (scenarios that build on the one before say so with `keep`). It does
not cover the Swift layer or real model answers; try those on your Mac.

## Not built yet

- **Grok as Watson's own brain** through the xAI API. Settings already has the key field. Grok as
  an agent you hand off to already works.
- Using your Claude subscription as the brain: Pro/Max plans can't act as an API key for other
  apps. Hand-offs are the supported way to use your plan from Watson.
