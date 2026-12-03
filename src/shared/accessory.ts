// Headphones connecting: a quiet note on the resting pill or notch (an earbuds icon, "Connected", the battery), never a
// big island moment, since macOS shows its own. The battery comes from `system_profiler SPBluetoothDataType -json`
// (AirPods report left/right/case, others one level). Pure, tested in tests/accessory.test.ts.

/** The lowest bud's battery ("82%"), or a single device level, for the device with this name; null when unknown. */
export function batteryOf(json: unknown, name: string): number | null {
  const want = name.trim().toLowerCase()
  const root = (json as { SPBluetoothDataType?: unknown[] } | null)?.SPBluetoothDataType
  if (!Array.isArray(root)) return null
  const devices: [string, Record<string, unknown>][] = []
  for (const block of root) {
    const connected = (block as Record<string, unknown> | null)?.device_connected
    if (!Array.isArray(connected)) continue
    for (const entry of connected) if (entry && typeof entry === 'object') for (const [k, v] of Object.entries(entry)) if (v && typeof v === 'object') devices.push([k, v as Record<string, unknown>])
  }
  const found = devices.find(([k]) => k.trim().toLowerCase() === want) ?? devices.find(([k]) => want && (k.toLowerCase().includes(want) || want.includes(k.toLowerCase())))
  if (!found) return null
  const pct = (v: unknown) => (typeof v === 'string' && /^\d{1,3}\s*%$/.test(v.trim()) ? Number(v.trim().replace('%', '')) : null)
  const d = found[1]
  const buds = [pct(d.device_batteryLevelLeft), pct(d.device_batteryLevelRight)].filter((x): x is number => x !== null)
  if (buds.length) return Math.min(...buds)
  return pct(d.device_batteryLevelMain) ?? pct(d.device_batteryLevel) ?? null
}

/** The pill's words: "Connected" and the battery when known. */
export function accessoryLine(battery: number | null | undefined): { text: string; peek: string } {
  return battery == null ? { text: 'Connected', peek: 'On' } : { text: 'Connected', peek: `${battery}%` }
}
