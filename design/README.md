# Watson's look: one source for the Mac and the iPhone

`watson-design.json` holds Watson's colours, the light each state glows with, the orb's settings, corner
radii and motion. Both apps read it, so they always look alike:

- Mac: `src/shared/design.ts` (used by the light tokens and the particle orb)
- iPhone: `ios/Shared/WatsonDesign.swift` (the orb, the island and its light, panels, widgets, Dynamic Island)

Change a value in the JSON, then run:

```
npm run design
```

Both files are generated from the JSON (don't edit them by hand). `npm test` fails if they are out of
date.
