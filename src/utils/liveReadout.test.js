import test from 'node:test'
import assert from 'node:assert/strict'
import { createTracker, updateTracker } from './faceTracker.js'
import {
  canAutoCapture,
  getStickerWindows,
  pushHistory,
  summarizeReadout,
  uprightDegrees,
  voteColors,
} from './liveReadout.js'

function gridAt(cx, cy, pitch, degrees = 0) {
  const a = (degrees * Math.PI) / 180
  const points = []
  for (let row = -1; row <= 1; row++) {
    for (let col = -1; col <= 1; col++) {
      const x = col * pitch
      const y = row * pitch
      points.push([cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)])
    }
  }
  return points
}

function fitFrom(points, observedCount = 9) {
  return {
    gridPoints: points,
    corners: [points[0], points[2], points[8], points[6]],
    observed: points.map((_, i) => i < observedCount),
    observedCount,
    pitch: 10,
  }
}

function readyTracker(points, observedCount = 9) {
  let state = createTracker()
  for (let i = 0; i < 6; i++) state = updateTracker(state, fitFrom(points, observedCount), i * 80)
  return state
}

const STABLE = Array.from({ length: 9 }, () => ({ color: 'red', votes: 5, total: 5, stable: true }))

test('windows: nine, in row-major order, centered on each sticker', () => {
  const windows = getStickerWindows(gridAt(100, 80, 10), 1, 256, 144)
  assert.equal(windows.length, 9)
  windows.forEach((w, i) => assert.equal(w.index, i))
  assert.equal(windows[4].size, 4)
  assert.equal(windows[4].x, 98)
  assert.equal(windows[4].y, 78)
})

test('windows scale up to the full-size frame', () => {
  const windows = getStickerWindows(gridAt(100, 80, 10), 2, 512, 288)
  assert.equal(windows[4].size, 7)
  assert.ok(windows[4].x <= 200 && windows[4].x + windows[4].size >= 200)
  assert.ok(windows[4].y <= 160 && windows[4].y + windows[4].size >= 160)
})

test('windows near the frame edge stay inside the frame', () => {
  const windows = getStickerWindows(gridAt(4, 4, 10), 1, 256, 144)
  windows.forEach((w) => {
    assert.ok(w.x >= 0 && w.y >= 0)
    assert.ok(w.x + w.size <= 256 && w.y + w.size <= 144)
  })
})

test('windows: bad input gives an empty list', () => {
  assert.deepEqual(getStickerWindows(null, 1, 100, 100), [])
  assert.deepEqual(getStickerWindows([[0, 0]], 1, 100, 100), [])
})

test('summarizeReadout counts uncertain stickers and marks predicted ones', () => {
  const results = Array.from({ length: 9 }, (_, i) => ({
    color: 'red',
    confidence: 0.8,
    uncertain: i === 3 || i === 8,
  }))
  const observed = Array.from({ length: 9 }, (_, i) => i !== 8)
  const summary = summarizeReadout(results, observed)
  assert.equal(summary.uncertainCount, 2)
  assert.equal(summary.predicted[8], true)
  assert.equal(summary.predicted[0], false)
})

const reading = (colors, uncertain = Array(9).fill(false)) => ({ colors, uncertain })

test('voting: a color must win at least 3 recent readings', () => {
  let history = []
  const red = Array(9).fill('red')
  const orange = Array(9).fill('orange')
  history = pushHistory(history, reading(red))
  history = pushHistory(history, reading(red))
  assert.equal(voteColors(history)[0].stable, false)
  history = pushHistory(history, reading(orange))
  history = pushHistory(history, reading(red))
  const votes = voteColors(history)
  assert.equal(votes[0].color, 'red')
  assert.equal(votes[0].votes, 3)
  assert.equal(votes[0].stable, true)
})

test('voting: uncertain readings do not vote', () => {
  const colors = Array(9).fill('red')
  const history = [
    reading(colors),
    reading(colors),
    reading(colors, Array(9).fill(true)),
    reading(colors, Array(9).fill(true)),
    reading(colors, Array(9).fill(true)),
  ]
  const votes = voteColors(history)
  assert.equal(votes[0].votes, 2)
  assert.equal(votes[0].stable, false)
})

test('history keeps only the latest readings', () => {
  let history = []
  for (let i = 0; i < 9; i++) history = pushHistory(history, reading(Array(9).fill('red')))
  assert.equal(history.length, 5)
})

test('uprightDegrees measures the tilt of the face', () => {
  assert.ok(Math.abs(uprightDegrees(gridAt(100, 80, 10, 0))) < 1e-9)
  assert.ok(Math.abs(uprightDegrees(gridAt(100, 80, 10, 10)) - 10) < 1e-6)
  assert.ok(Math.abs(uprightDegrees(gridAt(100, 80, 10, -20)) + 20) < 1e-6)
})

test('auto capture: allowed only for a fresh, steady, upright, stable reading', () => {
  assert.equal(canAutoCapture(readyTracker(gridAt(100, 80, 10)), STABLE), true)
})

test('auto capture: a held (stale) face is never allowed', () => {
  const held = updateTracker(readyTracker(gridAt(100, 80, 10)), null, 700)
  assert.equal(canAutoCapture(held, STABLE), false)
})

test('auto capture: any unstable or missing color blocks it', () => {
  const tracker = readyTracker(gridAt(100, 80, 10))
  const unstable = STABLE.map((v, i) => (i === 4 ? { ...v, stable: false } : v))
  const colorless = STABLE.map((v, i) => (i === 0 ? { ...v, color: null } : v))
  assert.equal(canAutoCapture(tracker, unstable), false)
  assert.equal(canAutoCapture(tracker, colorless), false)
  assert.equal(canAutoCapture(tracker, []), false)
})

test('auto capture: a face tilted too far is blocked', () => {
  assert.equal(canAutoCapture(readyTracker(gridAt(100, 80, 10, 40)), STABLE), false)
  assert.equal(canAutoCapture(readyTracker(gridAt(100, 80, 10, 15)), STABLE), true)
})

test('auto capture: fewer than 8 seen stickers is blocked', () => {
  assert.equal(canAutoCapture(readyTracker(gridAt(100, 80, 10), 7), STABLE), false)
  assert.equal(canAutoCapture(readyTracker(gridAt(100, 80, 10), 8), STABLE), true)
})