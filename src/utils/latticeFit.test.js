import test from 'node:test'
import assert from 'node:assert/strict'
import { applyHomography } from './homography.js'
import { fitLattice } from './latticeFit.js'

const GRID = []
for (let row = -1; row <= 1; row++) {
  for (let col = -1; col <= 1; col++) GRID.push([col, row])
}

function makeHomography({ cx = 320, cy = 240, pitch = 40, degrees = 0, p = 0, q = 0 }) {
  const a = (degrees * Math.PI) / 180
  return [
    pitch * Math.cos(a), -pitch * Math.sin(a), cx,
    pitch * Math.sin(a), pitch * Math.cos(a), cy,
    p, q, 1,
  ]
}

function seeded(seed) {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

function span(h, a, b) {
  const [x1, y1] = applyHomography(h, a)
  const [x2, y2] = applyHomography(h, b)
  return Math.hypot(x2 - x1, y2 - y1)
}

function latticeCandidates(h, { jitter = 0, random = seeded(1) } = {}) {
  const noise = () => (random() - 0.5) * 2 * jitter
  return GRID.map(([col, row]) => {
    const [x, y] = applyHomography(h, [col, row])
    const local =
      (span(h, [col - 0.5, row], [col + 0.5, row]) +
        span(h, [col, row - 0.5], [col, row + 0.5])) / 2
    return {
      x: x + noise() * local,
      y: y + noise() * local,
      size: (local / 1.15) * (1 + noise()),
    }
  })
}

function expected(h) {
  return GRID.map((g) => applyHomography(h, g))
}

function errors(actual, wanted) {
  return actual.map((p, i) => Math.hypot(p[0] - wanted[i][0], p[1] - wanted[i][1]))
}

test('finds the grid at several rotations and perspectives, in screen order', () => {
  for (const degrees of [0, 15, -25, 35]) {
    for (const [p, q] of [[0, 0], [0.03, 0.02], [-0.02, 0.03]]) {
      const h = makeHomography({ degrees, p, q })
      const fit = fitLattice(latticeCandidates(h))
      assert.ok(fit, `${degrees} degrees, p=${p}, q=${q}`)
      assert.ok(Math.max(...errors(fit.gridPoints, expected(h))) < 1e-3)
      assert.equal(fit.corners.length, 4)
      assert.ok(fit.score > 0.95)
    }
  }
})

test('a grid turned 90 degrees is found, with the right points and center', () => {
  const h = makeHomography({ degrees: 90 })
  const fit = fitLattice(latticeCandidates(h))
  assert.ok(fit)
  const key = (p) => `${Math.round(p[0])},${Math.round(p[1])}`
  assert.deepEqual(fit.gridPoints.map(key).sort(), expected(h).map(key).sort())
  assert.equal(key(fit.gridPoints[4]), '320,240')
})

test('tolerates small position and size noise', () => {
  const h = makeHomography({ degrees: 10, p: 0.02, q: -0.01 })
  const fit = fitLattice(latticeCandidates(h, { jitter: 0.03, random: seeded(7) }))
  assert.ok(fit)
  assert.ok(Math.max(...errors(fit.gridPoints, expected(h))) < 6)
})

test('ignores distant false candidates', () => {
  const h = makeHomography({})
  const candidates = [
    ...latticeCandidates(h),
    { x: 20, y: 20, size: 35 },
    { x: 600, y: 450, size: 35 },
    { x: 100, y: 400, size: 20 },
  ]
  const fit = fitLattice(candidates)
  assert.ok(fit)
  assert.ok(Math.max(...errors(fit.gridPoints, expected(h))) < 1e-3)
})

test('rejects a face with a missing sticker', () => {
  const h = makeHomography({})
  const withoutCorner = latticeCandidates(h).filter((_, i) => i !== 0)
  const withoutCenter = latticeCandidates(h).filter((_, i) => i !== 4)
  assert.equal(fitLattice(withoutCorner), null)
  assert.equal(fitLattice(withoutCenter), null)
})

test('rejects stickers of very different sizes', () => {
  const candidates = latticeCandidates(makeHomography({}))
  candidates[0] = { ...candidates[0], size: candidates[0].size * 3 }
  assert.equal(fitLattice(candidates), null)
})

test('rejects points that are not on a grid', () => {
  const candidates = latticeCandidates(makeHomography({}))
  candidates[0] = { ...candidates[0], x: candidates[0].x - 40 }
  candidates[2] = { ...candidates[2], y: candidates[2].y - 40 }
  candidates[6] = { ...candidates[6], y: candidates[6].y + 40 }
  assert.equal(fitLattice(candidates), null)
})

test('rejects a sparse scatter of points', () => {
  const random = seeded(3)
  const scatter = Array.from({ length: 12 }, () => ({
    x: random() * 640,
    y: random() * 480,
    size: 30,
  }))
  assert.equal(fitLattice(scatter), null)
})

test('handles bad input without throwing', () => {
  assert.equal(fitLattice(null), null)
  assert.equal(fitLattice([]), null)
  assert.equal(fitLattice([{ x: NaN, y: 0, size: 10 }]), null)
})

test('fitting never changes its input', () => {
  const frozen = Object.freeze(
    latticeCandidates(makeHomography({})).map((c) => Object.freeze(c))
  )
  assert.doesNotThrow(() => fitLattice(frozen))
})