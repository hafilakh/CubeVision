// Helpers for reading colors at tracked sticker positions. Pure JavaScript.
// The detector works on a small copy of each frame; colors are sampled from
// the full-size video, so positions are scaled up by `scale`.
import { isCaptureReady } from './faceTracker.js'

export const SAMPLE_FRACTION_OF_PITCH = 0.35
export const MIN_WINDOW = 2
export const HISTORY_LENGTH = 5
export const MIN_VOTES = 3
export const MAX_TILT_DEGREES = 25

function localPitch(points, index) {
  const col = index % 3
  const row = (index - col) / 3
  const neighbors = []
  if (col > 0) neighbors.push(points[index - 1])
  if (col < 2) neighbors.push(points[index + 1])
  if (row > 0) neighbors.push(points[index - 3])
  if (row < 2) neighbors.push(points[index + 3])
  const sum = neighbors.reduce(
    (total, p) => total + Math.hypot(p[0] - points[index][0], p[1] - points[index][1]),
    0
  )
  return sum / neighbors.length
}

// Nine small square windows (full-frame pixels), one in the middle of each
// tracked sticker, in row-major order. Each is sized from the local spacing,
// so it follows perspective, and is kept inside the frame.
export function getStickerWindows(
  gridPoints,
  scale,
  frameWidth,
  frameHeight,
  fraction = SAMPLE_FRACTION_OF_PITCH
) {
  if (!Array.isArray(gridPoints) || gridPoints.length !== 9) return []
  return gridPoints.map((point, index) => {
    const size = Math.max(MIN_WINDOW, Math.round(localPitch(gridPoints, index) * scale * fraction))
    const x = Math.round(point[0] * scale - size / 2)
    const y = Math.round(point[1] * scale - size / 2)
    return {
      index,
      size,
      x: Math.min(Math.max(0, x), Math.max(0, frameWidth - size)),
      y: Math.min(Math.max(0, y), Math.max(0, frameHeight - size)),
    }
  })
}

// results: classifyFace() output (9 items). observed: tracker.observed.
export function summarizeReadout(results, observed) {
  return {
    colors: results.map((r) => r.color),
    confidence: results.map((r) => r.confidence),
    uncertain: results.map((r) => r.uncertain),
    predicted: observed.map((seen) => !seen),
    uncertainCount: results.filter((r) => r.uncertain).length,
  }
}

export function pushHistory(history, summary) {
  return [...history, summary].slice(-HISTORY_LENGTH)
}

// A color is "stable" when it won at least MIN_VOTES of the recent readings.
// Uncertain readings do not vote.
export function voteColors(history) {
  return Array.from({ length: 9 }, (_, k) => {
    const tally = {}
    history.forEach((entry) => {
      if (!entry.uncertain[k]) tally[entry.colors[k]] = (tally[entry.colors[k]] || 0) + 1
    })
    let color = null
    let votes = 0
    Object.entries(tally).forEach(([name, count]) => {
      if (count > votes) {
        color = name
        votes = count
      }
    })
    return { color, votes, total: history.length, stable: votes >= MIN_VOTES }
  })
}

// Angle of the face's rows against the screen's horizontal, in degrees.
export function uprightDegrees(gridPoints) {
  const dx = gridPoints[2][0] - gridPoints[0][0] + (gridPoints[8][0] - gridPoints[6][0])
  const dy = gridPoints[2][1] - gridPoints[0][1] + (gridPoints[8][1] - gridPoints[6][1])
  return (Math.atan2(dy, dx) * 180) / Math.PI
}

// The rule for automatic capture: a FRESH, steady detection, enough stickers
// actually seen, every color stable over recent frames, and a face that is
// held roughly upright. Held or uncertain readings can never pass.
export function canAutoCapture(tracker, votes, options = {}) {
  if (!isCaptureReady(tracker, options)) return false
  if (!Array.isArray(votes) || votes.length !== 9) return false
  if (!votes.every((vote) => vote.stable && vote.color)) return false
  const limit = options.maxTilt ?? MAX_TILT_DEGREES
  return Math.abs(uprightDegrees(tracker.gridPoints)) <= limit
}