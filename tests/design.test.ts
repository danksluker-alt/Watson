import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { DESIGN } from '../src/shared/design.ts'
import { dotCount, ORB_DEFAULT_COLOR } from '../src/shared/orbShapes.ts'

test('the Mac and iPhone design files are generated from the current design/watson-design.json', () => {
  const r = spawnSync(process.execPath, ['scripts/make-design.mjs', '--check'], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
})

test('the Mac reads its orb from the shared design', () => {
  assert.equal(ORB_DEFAULT_COLOR, DESIGN.orb.default)
  assert.equal(dotCount(28), 168)
  assert.equal(dotCount(400), 900)
  for (const mode of Object.values(DESIGN.light.modes)) {
    for (const c of [...('bleed' in mode ? mode.bleed : []), ...['rim', 'halo', 'edge'].map((k) => (mode as Record<string, unknown>)[k]).filter(Boolean)]) {
      assert.ok(c as string in DESIGN.light.colors, `unknown light colour ${c}`)
    }
  }
})
