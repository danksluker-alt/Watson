import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ORB_SHAPES, defaultLook, dotCount, isOrbShape, shapePoints } from '../src/shared/orbShapes.ts'

test('every shape: exactly n points, all inside [-1, 1], deterministic', () => {
  for (const shape of ORB_SHAPES) {
    for (const n of [1, 120, 333, 900]) {
      const p = shapePoints(shape, n)
      assert.equal(p.length, n * 3, `${shape} ${n}`)
      for (const v of p) assert.ok(Number.isFinite(v) && v >= -1 && v <= 1, `${shape}: ${v}`)
    }
    assert.deepEqual(shapePoints(shape, 200), shapePoints(shape, 200))
  }
})

test('shapes look like themselves', () => {
  const radius = (p: Float32Array, i: number) => Math.hypot(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])
  // Sphere: every dot on the same radius, top to bottom.
  const s = shapePoints('sphere', 400)
  for (let i = 0; i < 400; i++) assert.ok(Math.abs(radius(s, i) - 0.92) < 1e-3)
  // Disc: flat (small height), wide.
  const d = shapePoints('disc', 400)
  let maxY = 0
  let maxR = 0
  for (let i = 0; i < 400; i++) {
    maxY = Math.max(maxY, Math.abs(d[i * 3 + 1]))
    maxR = Math.max(maxR, Math.hypot(d[i * 3], d[i * 3 + 2]))
  }
  assert.ok(maxY < 0.25 && maxR > 0.85, `disc ${maxY} ${maxR}`)
  // Cube edges: every point has at least two coordinates at ±the half-side.
  const c = shapePoints('cube', 300)
  const half = Math.max(...Array.from(c).map(Math.abs))
  for (let i = 0; i < 300; i++) assert.ok([c[i * 3], c[i * 3 + 1], c[i * 3 + 2]].filter((v) => Math.abs(Math.abs(v) - half) < 1e-3).length >= 2)
  // Torus: a hole in the middle.
  const t = shapePoints('torus', 400)
  for (let i = 0; i < 400; i++) assert.ok(Math.hypot(t[i * 3], t[i * 3 + 2]) > 0.3)
})

test('dot count scales with size', () => {
  assert.ok(Math.abs(dotCount(22) - 120) <= 30)
  assert.equal(dotCount(220), 900)
  assert.equal(dotCount(4000), 900)
  assert.equal(dotCount(1), 120)
})

test('area looks: the owner’s shapes, valid names only', () => {
  assert.equal(defaultLook('School').shape, 'icosahedron')
  assert.equal(defaultLook('Bloom app').shape, 'cube')
  assert.equal(defaultLook('Business').shape, 'octahedron')
  assert.equal(defaultLook('Finance learning').shape, 'helix')
  assert.equal(defaultLook('Health').shape, 'torus')
  assert.equal(defaultLook('Personal').shape, 'disc')
  assert.ok(isOrbShape('helix') && !isOrbShape('blob') && !isOrbShape(3))
})
