import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compile, sample, ticks } from '../src/shared/graph.ts'

const at = (e: string, x: number) => compile(e)(x)

test('reads ordinary formulas', () => {
  assert.equal(at('x^2 - 3x + 2', 1), 0)
  assert.equal(at('y = 2x + 1', 3), 7)
  assert.equal(at('f(x) = (x+1)(x-1)', 3), 8)
  assert.equal(at('2^3^2', 0), 512)
  assert.equal(at('-x^2', 3), -9)
  assert.ok(Math.abs(at('sin(pi/2)', 0) - 1) < 1e-12)
  assert.ok(Math.abs(at('3 sin x', Math.PI / 2) - 3) < 1e-12)
  assert.equal(at('sqrt(x)', 9), 3)
  assert.equal(at('|x - 5|', 2), 3)
  assert.equal(at('x² + 1', 2), 5)
  assert.ok(Math.abs(at('\\frac{1}{x}', 4) - 0.25) < 1e-12)
  assert.ok(Math.abs(at('e^x', 1) - Math.E) < 1e-12)
  assert.ok(Math.abs(at('ln(e)', 0) - 1) < 1e-12)
  assert.equal(at('log(100)', 0), 2)
})

test('refuses anything that is not math (never runs code)', () => {
  for (const bad of ['process.exit()', 'x; alert(1)', 'y + 2', 'foo(x)', '(x+1', ''])
    assert.throws(() => compile(bad), bad)
})

test('sampling breaks at asymptotes and keeps a sensible y range', () => {
  const { lines, yMin, yMax } = sample(['1/x'], -5, 5)
  assert.ok(lines[0].points.some((p) => p === null), 'no break at x = 0')
  assert.ok(yMax < 100 && yMin > -100, `range ${yMin}..${yMax}`)
  const p = sample(['x^2'], -2, 2)
  assert.ok(p.yMin < 0.5 && p.yMax > 3.9)
})

test('ticks land on round numbers', () => {
  assert.deepEqual(ticks(-5, 5, 5), [-4, -2, 0, 2, 4])
  assert.deepEqual(ticks(0, 1, 5), [0, 0.2, 0.4, 0.6, 0.8, 1])
})

test('ticks never loop forever on a range too fine for the numbers', () => {
  assert.ok(ticks(1e16, 1e16 + 5).length <= 50)
  assert.deepEqual(ticks(0, Number.NaN), [])
  assert.deepEqual(ticks(3, 3), [])
})
