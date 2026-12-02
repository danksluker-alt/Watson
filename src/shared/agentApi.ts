// Picking an AI's model from its own list (pure, tested): the newest general Grok chat model a key can use.

/** e.g. ["grok-3", "grok-4-0709", "grok-4-fast-reasoning", "grok-2-image-1212"] → "grok-4-0709". */
export function pickGrokModel(ids: string[]): string {
  const chat = ids.filter((id) => /^grok-\d/.test(id) && !/image|vision|imagine|embed|tts|audio|video/.test(id))
  if (!chat.length) return 'grok-4'
  const version = (id: string) => Number(id.match(/^grok-(\d+(?:\.\d+)?)/)?.[1] ?? 0)
  // Newest version first; within it the full model (not -mini/-fast/-code), then the plain name.
  const lesser = (id: string) => (/mini|fast|code/.test(id) ? 1 : 0)
  return [...chat].sort((a, b) => version(b) - version(a) || lesser(a) - lesser(b) || a.length - b.length || a.localeCompare(b))[0]
}
