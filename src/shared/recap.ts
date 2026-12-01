/**
 * "Your week": last week's numbers for a quiet card on Monday's first hello. Pure (unit-tested); nothing
 * personal on it (counts and AI names only). Null when there was nothing to show.
 */
export type RecapItem = { label: string; value: string }

export function weeklyRecap(turns: { you: string; at: number }[], jobs: { agent: string; at: number; status: string }[], now: number): RecapItem[] | null {
  const end = new Date(now)
  end.setHours(0, 0, 0, 0)
  const start = end.getTime() - 7 * 86_400_000
  const inWeek = (at: number) => at >= start && at < end.getTime()
  const asked = turns.filter((t) => t.you.trim() && inWeek(t.at))
  const handed = jobs.filter((j) => inWeek(j.at))
  if (!asked.length && !handed.length) return null
  const days = new Set(asked.map((t) => new Date(t.at).toDateString())).size
  const counts = new Map<string, number>()
  for (const j of handed) counts.set(j.agent, (counts.get(j.agent) ?? 0) + 1)
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
  const answered = handed.filter((j) => j.status === 'done').length
  return [
    { label: 'Requests', value: String(asked.length) },
    { label: 'Hand-offs', value: handed.length ? `${answered}/${handed.length} answered` : '0' },
    ...(top ? [{ label: 'Most asked', value: top[0] }] : []),
    { label: 'Days with Watson', value: `${days} of 7` },
  ]
}
