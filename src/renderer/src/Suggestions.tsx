// What a suggestion does when you take it (Today's AI work card shows the one that fits now: shared/suggestions.ts).
// Every path ends somewhere you can see: a question first where one is needed (online or in person), a Send card for a
// message, a draft that's never sent by itself.
import type { Suggestion } from '@shared/suggestions'

export function startSuggestion(s: Suggestion, openBox: () => void) {
  const a = s.action
  if (a.type === 'record') window.watson.askRecording(a.title, a.room)
  else if (a.type === 'join') window.watson.openExternal(a.url)
  else if (a.type === 'ask') window.watson.ask(a.text)
  else if (a.type === 'recording') window.watson.openLibrary('recording', a.id, 'card')
  else if (a.type === 'addTo') openBox()
  // Show = that page of the panel (Reminders has its own now).
  else if (a.type === 'show') window.dispatchEvent(new CustomEvent('watson:open-tab', { detail: a.card }))
}

