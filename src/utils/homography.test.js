import test from 'node:test'
import assert from 'node:assert/strict'
import { applyHomography, solveHomography } from './homography.js'

const GRID = []
for (let row = -1; row <= 1; row++) {
  for (let col = -1; col <= 1; col++) GRID.push([col, row])
}

function project(h, points) {
  return points.map((point) => applyHomography(h, point))
}

function assertSame(actual, expected, tolerance = 1e-5) {
  actual.forEach((point, i) => {
    assert.ok(point, `point ${i} should exist`)
    assert.ok(
      Math.abs(point[0] - expected[i][0]) <= tolerance &&
        Math.abs(point[1] - expected[i][1]) <= tolerance,
      `point ${i}: got ${point}, expected ${expected[i]}`
    )
  })
}

test('identity: points map to themselves', () => {
  const h = solveHomography(GRID, GRID)
  assertSame(project(h, GRID), GRID)
})

test('recovers a rotation, scale and shift', () => {
  const angle = (25 * Math.PI) / 180
  const known = [
    40 * Math.cos(angle), -40 * Math.sin(angle), 320,
    40 * Math.sin(angle), 40 * Math.cos(angle), 240,
    0, 0, 1,
  ]
  const to = project(known, GRID)
  const solved = solveHomography(GRID, to)
  assertSame(project(solved, GRID), to)
  assertSame(project(solved, [[1.5, 1.5]]), project(known, [[1.5, 1.5]]))
})

test('recovers a perspective transform', () => {
  const known = [38, 6, 300, -4, 35, 220, 0.03, 0.02, 1]
  const to = project(known, GRID)
  const solved = solveHomography(GRID, to)
  assertSame(project(solved, GRID), to)
  assertSame(project(solved, [[1.5, -1.5], [-1.5, 1.5]]), project(known, [[1.5, -1.5], [-1.5, 1.5]]))
})

test('works with exactly four points', () => {
  const known = [38, 6, 300, -4, 35, 220, 0.03, 0.02, 1]
  const four = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
  const solved = solveHomography(four, project(known, four))
  assertSame(project(solved, [[0, 0]]), project(known, [[0, 0]]))
})

test('returns null for too few points or mismatched lists', () => {
  assert.equal(solveHomography(GRID.slice(0, 3), GRID.slice(0, 3)), null)
  assert.equal(solveHomography(GRID, GRID.slice(0, 5)), null)
  assert.equal(solveHomography(null, GRID), null)
})

test('returns null when all points lie on one line', () => {
  const from = [[0, 0], [1, 0], [2, 0], [3, 0]]
  const to = [[0, 0], [1, 1], [2, 2], [3, 3]]
  assert.equal(solveHomography(from, to), null)
})

test('applyHomography returns null for a point that maps to infinity', () => {
  assert.equal(applyHomography([1, 0, 0, 0, 1, 0, 1, 0, 0], [0, 0]), null)
})

test('solving never changes its inputs', () => {
  const from = Object.freeze(GRID.map((p) => Object.freeze([...p])))
  const to = Object.freeze(GRID.map(([u, v]) => Object.freeze([u * 10 + 100, v * 10 + 50])))
  assert.doesNotThrow(() => solveHomography(from, to))
})