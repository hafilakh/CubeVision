import test from 'node:test'
import assert from 'node:assert/strict'
import { createTracker, isCaptureReady, updateTracker } from './faceTracker.js'

function makeFit(cx, cy, { pitch = 10, observedCount = 9 } = {}) {
  const gridPoints = []
  for (let row = -1; row <= 1; row++) {
    for (let col = -1; col <= 1; col++) gridPoints.push([cx + col * pitch, cy + row * pitch])
  }
  return {
    gridPoints,
    corners: [
      [cx - 1.5 * pitch, cy - 1.5 * pitch],
      [cx + 1.5 * pitch, cy - 1.5 * pitch],
      [cx + 1.5 * pitch, cy + 1.5 * pitch],
      [cx - 1.5 * pitch, cy + 1.5 * pitch],
    ],
    observed: gridPoints.map((_, i) => i < observedCount),
    observedCount,
    pitch,
  }
}

function steady(count, options) {
  let state = createTracker()
  for (let i = 0; i < count; i++) state = updateTracker(state, makeFit(100, 80, options), i * 80)
  return state
}

test('a new tracker is searching and has no face', () => {
  const s = createTracker()
  assert.equal(s.status, 'searching')
  assert.equal(s.gridPoints, null)
  assert.equal(isCaptureReady(s), false)
})

test('the first detection starts a track', () => {
  const fit = makeFit(100, 80)
  const s = updateTracker(createTracker(), fit, 0)
  assert.equal(s.status, 'tracking')
  assert.equal(s.fresh, true)
  assert.equal(s.stableFrames, 0)
  assert.deepEqual(s.gridPoints, fit.gridPoints)
})

test('steady detections build stability and capture readiness', () => {
  assert.equal(isCaptureReady(steady(5)), false) // stableFrames is only 4
  const s = steady(6)
  assert.equal(s.stableFrames, 5)
  assert.equal(isCaptureReady(s), true)
})

test('smoothing moves the points part of the way', () => {
  let s = updateTracker(createTracker(), makeFit(100, 80), 0)
  s = updateTracker(s, makeFit(102, 80), 80)
  assert.ok(Math.abs(s.gridPoints[4][0] - 101) < 1e-9)
})

test('movement resets stability but keeps the track', () => {
  let s = steady(5)
  s = updateTracker(s, makeFit(105, 80), 400)
  assert.equal(s.status, 'tracking')
  assert.equal(s.stableFrames, 0)
  assert.ok(Math.abs(s.gridPoints[4][0] - 102.5) < 1e-9)
})

test('a far jump starts a new track without smoothing', () => {
  const s = updateTracker(steady(6), makeFit(140, 80), 480)
  assert.deepEqual(s.gridPoints, makeFit(140, 80).gridPoints)
  assert.equal(s.stableFrames, 0)
})

test('a short loss is held: stale, never fresh, never capture-ready', () => {
  const before = steady(6)
  const s = updateTracker(before, null, 700)
  assert.equal(s.status, 'holding')
  assert.equal(s.fresh, false)
  assert.equal(s.stableFrames, 0)
  assert.deepEqual(s.gridPoints, before.gridPoints)
  assert.equal(isCaptureReady(s), false)
})

test('a long loss ends the track', () => {
  const s = updateTracker(steady(6), null, 1000)
  assert.equal(s.status, 'searching')
  assert.equal(s.gridPoints, null)
})

test('reacquiring after a hold continues the same track', () => {
  let s = updateTracker(steady(6), null, 700)
  s = updateTracker(s, makeFit(100, 80), 780)
  assert.equal(s.status, 'tracking')
  assert.equal(s.fresh, true)
  assert.equal(s.stableFrames, 1)
})

test('searching with no detection stays searching', () => {
  const s = updateTracker(createTracker(), null, 0)
  assert.equal(s.status, 'searching')
  assert.equal(s.gridPoints, null)
})

test('too few stickers seen is never capture-ready', () => {
  const s = steady(10, { observedCount: 7 })
  assert.ok(s.stableFrames >= 5)
  assert.equal(isCaptureReady(s), false)
  assert.equal(isCaptureReady(s, { minObserved: 7 }), true)
})

test('predicted stickers are remembered as unseen while held', () => {
  const s = updateTracker(steady(6, { observedCount: 8 }), null, 700)
  assert.equal(s.observed[8], false)
  assert.equal(s.observedCount, 8)
})

test('inputs are never changed', () => {
  const freeze = (fit) => {
    fit.gridPoints.forEach((p) => Object.freeze(p))
    fit.corners.forEach((p) => Object.freeze(p))
    Object.freeze(fit.gridPoints)
    Object.freeze(fit.corners)
    Object.freeze(fit.observed)
    return Object.freeze(fit)
  }
  const state = Object.freeze(createTracker())
  const next = updateTracker(state, freeze(makeFit(100, 80)), 0)
  assert.doesNotThrow(() => updateTracker(next, freeze(makeFit(101, 80)), 80))
  assert.doesNotThrow(() => updateTracker(next, null, 200))
})