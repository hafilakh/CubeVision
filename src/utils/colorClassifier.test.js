import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CUBE_COLORS,
  DEFAULT_RGB,
  buildReferences,
  classifyColor,
  classifyFace,
  findCloseReferences,
  rgbToLab,
} from './colorClassifier.js'

const near = (actual, expected, tolerance, label) =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: ${actual} vs ${expected}`
  )

// A color cast: every channel is scaled, like dim, warm light.
const CAST = [0.6, 0.5, 0.3]
const cast = (rgb) => rgb.map((value, i) => value * CAST[i])

test('rgbToLab matches known sRGB values', () => {
  const known = [
    [[255, 255, 255], [100, 0, 0]],
    [[0, 0, 0], [0, 0, 0]],
    [[255, 0, 0], [53.24, 80.09, 67.2]],
    [[0, 255, 0], [87.73, -86.18, 83.18]],
    [[0, 0, 255], [32.3, 79.19, -107.86]],
  ]
  known.forEach(([rgb, lab]) => {
    const result = rgbToLab(rgb)
    lab.forEach((expected, i) =>
      near(result[i], expected, 0.15, `${rgb} channel ${i}`)
    )
  })
})

test('the default colors are clearly different from each other', () => {
  assert.deepEqual(findCloseReferences(buildReferences()), [])
})

test('each default color is recognised exactly, with full confidence', () => {
  CUBE_COLORS.forEach((color) => {
    const result = classifyColor(DEFAULT_RGB[color])
    assert.equal(result.color, color)
    assert.ok(result.confidence >= 0.99, `${color}: ${result.confidence}`)
    assert.equal(result.uncertain, false)
  })
})

test('small amounts of noise do not change the answer', () => {
  const noise = [
    [6, -6, 4],
    [-5, 5, -6],
    [4, 4, 4],
    [-6, -4, 6],
  ]
  CUBE_COLORS.forEach((color) => {
    noise.forEach((offset) => {
      const rgb = DEFAULT_RGB[color].map((v, i) =>
        Math.min(255, Math.max(0, v + offset[i]))
      )
      assert.equal(classifyColor(rgb).color, color, `${color} + ${offset}`)
    })
  })
})

test('a color halfway between red and orange is flagged, not guessed', () => {
  const result = classifyColor([210, 70, 30])
  assert.equal(result.uncertain, true)
  assert.deepEqual([result.color, result.runnerUp].sort(), ['orange', 'red'])
})

test('colors that match nothing are flagged', () => {
  for (const rgb of [[255, 0, 255], [0, 0, 0]]) {
    assert.equal(classifyColor(rgb).uncertain, true, `${rgb}`)
  }
})

test('calibrating with the white center predicts the other colors under a cast', () => {
  const references = buildReferences({ white: cast(DEFAULT_RGB.white) })
  CUBE_COLORS.forEach((color) => {
    const result = classifyColor(cast(DEFAULT_RGB[color]), references)
    assert.equal(result.color, color)
    assert.ok(result.confidence >= 0.99, `${color}: ${result.confidence}`)
  })
})

test('without calibration, a strong color cast is flagged instead of trusted', () => {
  assert.equal(classifyColor(cast(DEFAULT_RGB.white)).uncertain, true)
})

test('calibration never lowers confidence', () => {
  const references = buildReferences({ white: cast(DEFAULT_RGB.white) })
  CUBE_COLORS.forEach((color) => {
    const sample = cast(DEFAULT_RGB[color])
    const before = classifyColor(sample).confidence
    const after = classifyColor(sample, references).confidence
    assert.ok(after >= before - 1e-9, `${color}: ${before} -> ${after}`)
  })
})

test('measured centers replace the defaults exactly', () => {
  const measured = Object.fromEntries(
    CUBE_COLORS.map((color) => [color, cast(DEFAULT_RGB[color])])
  )
  const references = buildReferences(measured)
  CUBE_COLORS.forEach((color) =>
    assert.deepEqual(references[color].rgb, measured[color])
  )
})

test('near-identical measured centers are reported as unreliable', () => {
  const references = buildReferences({
    red: [180, 30, 40],
    orange: [185, 35, 40],
  })
  const pairs = findCloseReferences(references)
  assert.ok(pairs.some((pair) => [pair.a, pair.b].sort().join() === 'orange,red'))
})

test('invalid colors are rejected', () => {
  assert.throws(() => classifyColor([1, 2]), TypeError)
  assert.throws(() => classifyColor([NaN, 0, 0]), TypeError)
  assert.throws(() => classifyColor('red'), TypeError)
})

test('classifyFace classifies exactly nine stickers', () => {
  const face = Array.from(
    { length: 9 },
    (_, i) => DEFAULT_RGB[CUBE_COLORS[i % 6]]
  )
  const results = classifyFace(face)
  assert.deepEqual(
    results.map((r) => r.color),
    face.map((_, i) => CUBE_COLORS[i % 6])
  )
  assert.throws(() => classifyFace(face.slice(0, 8)), RangeError)
})