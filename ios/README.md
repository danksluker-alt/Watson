# Watson for iPhone

Talk to Watson on your iPhone: one long conversation, voice in and out, your Calendar, Reminders and
Contacts, Home Screen and Lock Screen widgets, and Watson's status in the Dynamic Island while it works.

## Put it on your iPhone (on a Mac, about 10 minutes)

1. Install Xcode from the App Store, and XcodeGen: `brew install xcodegen`.
2. In Terminal: `cd ~/Developer/Watson/ios && xcodegen` (makes `Watson.xcodeproj`).
3. Open `Watson.xcodeproj`. For each target (**Watson** and **WatsonWidgets**): Signing & Capabilities →
   Team → your Apple ID (Xcode → Settings → Accounts to add it; free is fine).
   If Xcode says the bundle ID isn't available, change `bundleIdPrefix` and the two
   `PRODUCT_BUNDLE_IDENTIFIER`s in `project.yml` (e.g. `app.yourname.watson`), then run `xcodegen` again.
4. Plug in your iPhone, pick it at the top of Xcode, press Run (▶).
   First time: on the iPhone, Settings → Privacy & Security → Developer Mode → On (it restarts), then
   Settings → General → VPN & Device Management → your Apple ID → Trust.
5. In Watson: Settings (gear) → paste your Claude API key.

With a free Apple ID the app works for 7 days; then plug in and press Run again.

The app and its widgets share an App Group (`group.app.watsonvoice.phone`). If you changed the bundle IDs,
change the group the same way in `project.yml` and in `Shared/WatsonShared.swift`. If Xcode can't sign the
App Group with your account, delete the two `entitlements:` blocks in `project.yml` and run `xcodegen`
again: everything works, and the widgets show their defaults instead of your own data.

## Using it

- Tap the orb and talk; it sends when you stop. Tap again to stop it listening, thinking or talking.
- Widgets (long-press the Home Screen or Lock Screen → Edit → Add Widget → Watson). They show what only
  Watson knows, not a copy of Apple's widgets:
  - **Watson**: what it last did for you, and how long ago; tap to talk.
  - **Done for you**: today's events added, reminders, things remembered.
  - **Quick asks**: four one-tap requests: the ones you ask most, plus one for the time of day
    (Brief me in the morning, Plan tomorrow in the evening). Tap one and Watson answers.
  - **Remembered**: "Watson, remember I parked on level 3, spot B12", there on your Home or Lock Screen.
  - Lock Screen: the orb (tap to talk), what Watson remembers or last did.
- Action button / Siri: in Shortcuts, "Ask Watson" opens it listening ("Hey Siri, ask Watson").
- The Dynamic Island shows what Watson is doing (Listening → Thinking → Working → Done) and the answer's
  first line for a few seconds.

## What it uses

- `claude-haiku-5-5` through the Claude Messages API (plain HTTPS: there is no official Swift SDK), low
  effort, short history, a fixed system prompt so the prompt cache can hold.
- The key is kept in the iPhone's Keychain; the conversation in the app's own files. Nothing else leaves
  the phone except your requests to Anthropic.

## Limits for now

- With a free Apple ID, the Dynamic Island updates only while Watson runs (no push from the Mac).
- Not yet: messages, the Mac's hand-offs to other AIs, or a link to the Mac app.
