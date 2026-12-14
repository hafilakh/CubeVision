// Glue between a captured camera frame and the color classifier.
// Pure JavaScript with no browser APIs, so it can be tested in Node.
// The frame is never mirrored: pixel (0, 0) is the camera's top-left.
import { buildReferences, classifyFace } from './colorClassifier.js'
import { GUIDE_FRACTION, centerGuide, sampleFace } from './faceSampler.js'

const DEFAULT_REFERENCES = buildReferences()

// A frame is { width, height, data } with RGBA bytes.
export function isValidFrame(frame) {
  return (
    Boolean(frame) &&
    Number.isInteger(frame.width) &&
    Number.isInteger(frame.height) &&
    frame.width > 0 &&
    frame.height > 0 &&
    Boolean(frame.data) &&
    frame.data.length === frame.width * frame.height * 4
  )
}

// The square the user lines the cube up with, in frame pixels.
export function getGuide(width, height) {
  return centerGuide(width, height, GUIDE_FRACTION)
}

// The same square as percentages of the frame, for positioning an overlay
// on top of a video that is displayed at the frame's own aspect ratio.
export function guideToPercent(guide, width, height) {
  return {
    left: (guide.x / width) * 100,
    top: (guide.y / height) * 100,
    width: (guide.side / width) * 100,
    height: (guide.side / height) * 100,
  }
}

// Reads the nine stickers inside the guide and classifies them.
// Returns { guide, samples, results }, or null if the frame cannot be used.
// results[i] is { color, confidence, uncertain, ... } in row-major order.
export function scanFrame(frame, references = DEFAULT_REFERENCES) {
  if (!isValidFrame(frame)) return null
  const guide = getGuide(frame.width, frame.height)
  if (!guide || guide.side < 9) return null
  const samples = sampleFace(frame, guide)
  const results = classifyFace(samples, references)
  return { guide, samples, results }
}

// 0.923 -> "92%". Anything that is not a number shows a dash.
export function formatConfidence(confidence) {
  if (typeof confidence !== 'number' || !Number.isFinite(confidence)) return '—'
  return `${Math.round(Math.min(1, Math.max(0, confidence)) * 100)}%`
}