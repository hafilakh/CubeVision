// Pure color classification for the camera scanner. No React, no camera.
//
// Colors are compared in CIE Lab, with lightness counted at half weight so
// brighter or dimmer lighting matters less than the actual hue. Every answer
// comes with a confidence, and weak answers are flagged as uncertain
// instead of being guessed.

export const CUBE_COLORS = ['white', 'yellow', 'red', 'orange', 'blue', 'green']

// Typical webcam values under neutral room light. They are only a starting
// point: buildReferences() adjusts them using colors measured from the real
// cube's centers.
export const DEFAULT_RGB = {
  white: [220, 220, 225],
  yellow: [230, 210, 40],
  red: [180, 30, 40],
  orange: [240, 110, 20],
  blue: [20, 70, 170],
  green: [30, 150, 70],
}

export const LIGHTNESS_WEIGHT = 0.5
export const MAX_DISTANCE = 50 // farther than this from every reference = no match
export const MIN_CONFIDENCE = 0.3 // below this, the sticker is flagged
export const MIN_REFERENCE_SEPARATION = 20 // closer references cannot be told apart

const WHITE_POINT = [0.95047, 1, 1.08883] // D65

const clamp = (value, low, high) => Math.min(high, Math.max(low, value))

function isRgb(value) {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((channel) => Number.isFinite(channel))
  )
}

function assertRgb(value) {
  if (!isRgb(value)) {
    throw new TypeError('A color must be [red, green, blue] numbers.')
  }
}

function linear(channel) {
  const c = clamp(channel, 0, 255) / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function labCurve(t) {
  return t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116
}

// [r, g, b] (0-255) -> [L, a, b]
export function rgbToLab(rgb) {
  assertRgb(rgb)
  const r = linear(rgb[0])
  const g = linear(rgb[1])
  const b = linear(rgb[2])
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / WHITE_POINT[0]
  const y = (0.2126729 * r + 0.7151522 * g + 0.072175 * b) / WHITE_POINT[1]
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / WHITE_POINT[2]
  const fx = labCurve(x)
  const fy = labCurve(y)
  const fz = labCurve(z)
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

export function labDistance(a, b) {
  const dl = (a[0] - b[0]) * LIGHTNESS_WEIGHT
  const da = a[1] - b[1]
  const db = a[2] - b[2]
  return Math.sqrt(dl * dl + da * da + db * db)
}

// measured: colors read from real face centers, e.g. { white: [r, g, b] }.
// Colors that were measured are used exactly. The others are the defaults
// adjusted by the lighting seen so far (a per-channel gain), so even one
// measured center improves all six references.
export function buildReferences(measured = {}) {
  const known = CUBE_COLORS.filter((color) => isRgb(measured[color]))
  const gains = [0, 1, 2].map((channel) => {
    if (known.length === 0) return 1
    const defaults = known.reduce((sum, c) => sum + DEFAULT_RGB[c][channel], 0)
    const seen = known.reduce((sum, c) => sum + measured[c][channel], 0)
    return clamp(seen / defaults, 0.2, 4)
  })

  const references = {}
  for (const color of CUBE_COLORS) {
    const rgb = known.includes(color)
      ? [...measured[color]]
      : DEFAULT_RGB[color].map((value, channel) =>
          clamp(value * gains[channel], 0, 255)
        )
    references[color] = { rgb, lab: rgbToLab(rgb) }
  }
  return references
}

// Reference colors that are too close to tell apart, which means the
// calibration cannot be trusted (for example a glare-washed center).
export function findCloseReferences(
  references,
  minimum = MIN_REFERENCE_SEPARATION
) {
  const close = []
  for (let i = 0; i < CUBE_COLORS.length; i++) {
    for (let j = i + 1; j < CUBE_COLORS.length; j++) {
      const a = CUBE_COLORS[i]
      const b = CUBE_COLORS[j]
      const distance = labDistance(references[a].lab, references[b].lab)
      if (distance < minimum) close.push({ a, b, distance })
    }
  }
  return close
}

// Returns { color, confidence (0-1), uncertain, distance, runnerUp, runnerUpDistance }.
// Confidence is high only when the color is close to one reference AND clearly
// closer to it than to the next one.
export function classifyColor(rgb, references = buildReferences()) {
  assertRgb(rgb)
  const lab = rgbToLab(rgb)
  const ranked = CUBE_COLORS.map((color) => ({
    color,
    distance: labDistance(lab, references[color].lab),
  })).sort((a, b) => a.distance - b.distance)

  const [best, second] = ranked
  const margin =
    second.distance > 0 ? (second.distance - best.distance) / second.distance : 0
  const closeness = Math.max(0, 1 - best.distance / MAX_DISTANCE)
  const confidence = margin * closeness

  return {
    color: best.color,
    confidence,
    uncertain: confidence < MIN_CONFIDENCE,
    distance: best.distance,
    runnerUp: second.color,
    runnerUpDistance: second.distance,
  }
}

// Classifies the nine sampled colors of one face, in sticker order 0-8.
export function classifyFace(samples, references = buildReferences()) {
  if (!Array.isArray(samples) || samples.length !== 9) {
    throw new RangeError('A face needs exactly 9 sampled colors.')
  }
  return samples.map((rgb) => classifyColor(rgb, references))
}