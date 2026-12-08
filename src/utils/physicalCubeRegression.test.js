import test from 'node:test'
import assert from 'node:assert/strict'
import { validateCube } from './cubeValidator.js'
import { buildValidationGuidance, getHighlights } from './validationGuidance.js'
import { buildHighlightStyles } from './highlightPlan.js'
import { CORNER_SLOTS, analyze, twistCorner } from '../../scripts/referenceChecker.js'

// A cube the app rejected. Every piece is real and the edges are fine, but
// the corner twists add up to 5, which no real cube can have.
const NAMES = { w: 'white', y: 'yellow', r: 'red', o: 'orange', b: 'blue', g: 'green' }
const FIXTURE = {
  U: 'wwwwwwwww',
  D: 'ooyryyryr',
  F: 'ggggggyyb',
  B: 'bbbbbbygy',
  R: 'rrrrrrobb',
  L: 'oooooogyg',
}
const cube = Object.fromEntries(
  Object.entries(FIXTURE).map(([face, letters]) => [
    face,
    [...letters].map((c) => NAMES[c]),
  ])
)

function guidanceItems(guidance) {
  const groups = Array.isArray(guidance.groups)
    ? guidance.groups
    : Object.values(guidance.groups)
  return groups.flatMap((group) =>
    Array.isArray(group) ? group : (group.items ?? group.issues ?? [])
  )
}

test('the twisted-corner cube is rejected for corner twist only', () => {
  const result = validateCube(cube)
  assert.equal(result.status, 'invalid')
  assert.equal(result.levels.find((l) => l.status === 'failed').id, 'parity')
  assert.deepEqual(result.diagnostics.map((d) => d.code), ['corner-twist'])
})

test('the independent checker agrees and reports the same numbers', () => {
  const report = analyze(cube)
  assert.equal(report.legal, false)
  assert.equal(report.twistSum, 5)
  assert.equal(report.flipSum, 2)
  assert.equal(report.cornerParity, report.edgeParity)
})

test('guidance explains the twist but highlights no stickers', () => {
  const guidance = buildValidationGuidance(cube, validateCube(cube))
  const twist = guidanceItems(guidance).find((i) => i.code === 'corner-twist')
  assert.ok(twist, 'a corner-twist guidance item should exist')
  assert.equal((twist.faces ?? []).length, 0)
  assert.equal((twist.stickers ?? []).length, 0)
  for (const selected of [null, twist.id]) {
    const styles = buildHighlightStyles(getHighlights(guidance, cube, selected))
    assert.equal(styles.some(Boolean), false, 'no sticker may be highlighted')
  }
})

test('any one corner could be the culprit, so the app cannot pick one', () => {
  CORNER_SLOTS.forEach((_, i) => {
    const fixes = [1, -1].filter((direction) => {
      const fixed = twistCorner(cube, i, direction)
      const reference = analyze(fixed).legal
      assert.equal(validateCube(fixed).status === 'valid', reference)
      return reference
    })
    assert.equal(fixes.length, 1, `corner ${i} should have exactly one fixing twist`)
  })
})