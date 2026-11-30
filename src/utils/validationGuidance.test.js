import test from 'node:test'
import assert from 'node:assert/strict'
import { validateCube } from './cubeValidator.js'
import { createSolvedCube } from './cubeMoves.js'
import {
  buildValidationGuidance,
  getColorStickers,
  getHighlights,
} from './validationGuidance.js'

const COLORS = {
  U: 'white',
  D: 'yellow',
  F: 'green',
  B: 'blue',
  R: 'red',
  L: 'orange',
}

const solved = createSolvedCube(COLORS)

function modified(cube, change) {
  const copy = Object.fromEntries(
    Object.entries(cube).map(([id, stickers]) => [id, [...stickers]])
  )
  change(copy)
  return copy
}

function deepFreeze(cube) {
  Object.values(cube).forEach((face) => Object.freeze(face))
  return Object.freeze(cube)
}

function guide(cube) {
  return buildValidationGuidance(cube, validateCube(cube))
}

function items(guidance) {
  return guidance.groups.flatMap((group) => group.items)
}

const NONE = { confirmed: [], related: [], empty: [] }

test('valid cube: no groups, no highlights', () => {
  const guidance = guide(solved)
  assert.equal(guidance.status, 'valid')
  assert.equal(guidance.headline, 'Valid: every check passed')
  assert.deepEqual(guidance.groups, [])
  assert.deepEqual(guidance.confirmedStickers, [])
  assert.equal(guidance.startFaceId, null)
  assert.deepEqual(getHighlights(guidance, solved), NONE)
})

test('incomplete cube: neutral group, per-face counts, empty highlights on select', () => {
  const cube = modified(solved, (c) => {
    c.F[0] = null
    c.F[1] = null
    c.U[8] = null
  })
  const guidance = guide(cube)
  assert.equal(guidance.status, 'incomplete')
  assert.equal(guidance.headline, 'Incomplete: 3 stickers still to enter')
  assert.deepEqual(guidance.groups.map((g) => g.id), ['incomplete'])
  assert.equal(guidance.startFaceId, 'F')
  assert.equal(guidance.faceIssues.F.empty, 2)
  assert.equal(guidance.faceIssues.U.empty, 1)
  assert.equal(guidance.faceIssues.F.confirmed, 0)

  // Nothing is outlined until the user picks an item.
  assert.deepEqual(getHighlights(guidance, cube), NONE)
  const picked = getHighlights(guidance, cube, 'completeness:missing:F')
  assert.equal(picked.empty.length, 2)
  assert.deepEqual(picked.confirmed, [])
})

test('wrong counts: global items; selecting one shows related stickers, never confirmed', () => {
  const cube = modified(solved, (c) => {
    c.U[1] = 'red'
  })
  const guidance = guide(cube)
  assert.equal(guidance.headline, 'Color counts are off')
  assert.match(guidance.summary, /White needs 1 more and Red has 1 too many/)
  assert.deepEqual(guidance.groups.map((g) => g.id), ['global'])
  assert.deepEqual(guidance.confirmedStickers, [])
  assert.deepEqual(getHighlights(guidance, cube), NONE)

  const picked = getHighlights(guidance, cube, 'counts:color:red')
  assert.equal(picked.related.length, 10)
  assert.equal(picked.related.length, getColorStickers(cube, 'red').length)
  assert.deepEqual(picked.confirmed, [])
})

test('impossible corners: confirmed group, lower bound, start face, honest wording', () => {
  const cube = modified(solved, (c) => {
    c.R[0] = 'white'
    c.U[2] = 'red'
  })
  const guidance = guide(cube)
  assert.deepEqual(guidance.groups.map((g) => g.id), ['confirmed'])
  assert.equal(guidance.lowerBound, 2)
  assert.equal(guidance.headline, '2 pieces cannot exist on a real cube')
  assert.match(guidance.summary, /at least 2 stickers must change/)
  assert.match(guidance.summary, /Start with the Up face\./)
  assert.equal(guidance.confirmedStickers.length, 6)
  assert.equal(guidance.startFaceId, 'U')
  assert.equal(guidance.faceIssues.U.confirmed, 2)

  for (const item of items(guidance)) {
    assert.equal(item.certainty, 'confirmed')
    assert.equal(item.blame, 'one-of')
    assert.match(item.explanation, /cannot tell which/)
  }

  const defaults = getHighlights(guidance, cube)
  assert.equal(defaults.confirmed.length, 6)
  // Selecting a confirmed item must not add duplicates.
  const picked = getHighlights(guidance, cube, 'pieces:impossible:corner:URF')
  assert.equal(picked.confirmed.length, 6)
})

test('opposite colors on an edge are named in plain English', () => {
  const cube = modified(solved, (c) => {
    c.F[1] = 'yellow'
    c.D[1] = 'green'
  })
  const guidance = guide(cube)
  const uf = items(guidance).find((item) => item.id === 'pieces:impossible:edge:UF')
  assert.match(uf.title, /Up-Front edge mixes opposite colors/)
  assert.match(uf.explanation, /white and yellow/)
  assert.match(uf.explanation, /opposite sides of the cube/)
})

test('duplicate and missing pieces: related stickers only on selection', () => {
  const cube = modified(solved, (c) => {
    c.B[1] = 'red'
    c.R[7] = 'blue'
  })
  const guidance = guide(cube)
  assert.deepEqual(guidance.groups.map((g) => g.id), ['related', 'global'])
  assert.equal(guidance.headline, 'Some pieces appear twice and others are missing')
  assert.equal(guidance.lowerBound, 0)
  assert.deepEqual(getHighlights(guidance, cube), NONE)

  const picked = getHighlights(guidance, cube, 'pieces:duplicate:edge:UR')
  assert.equal(picked.related.length, 4)
  assert.deepEqual(picked.confirmed, [])

  // Missing pieces have no location, so selecting one highlights nothing.
  assert.deepEqual(getHighlights(guidance, cube, 'pieces:missing:edge:UB'), NONE)
})

test('twist, flip, and swap errors are global and never highlight stickers', () => {
  const cubes = [
    modified(solved, (c) => {
      c.U[7] = 'green'
      c.F[1] = 'white'
    }),
    modified(solved, (c) => {
      c.U[8] = 'red'
      c.R[0] = 'green'
      c.F[2] = 'white'
    }),
    modified(solved, (c) => {
      c.F[1] = 'red'
      c.R[1] = 'green'
    }),
  ]
  for (const cube of cubes) {
    const guidance = guide(cube)
    assert.deepEqual(guidance.groups.map((g) => g.id), ['global'])
    assert.equal(
      guidance.headline,
      'The pieces are possible, but the cube as a whole is not'
    )
    assert.deepEqual(guidance.confirmedStickers, [])
    assert.equal(guidance.startFaceId, null)
    for (const faceId of Object.keys(guidance.faceIssues)) {
      assert.deepEqual(guidance.faceIssues[faceId], { confirmed: 0, related: 0, empty: 0 })
    }
    const id = items(guidance)[0].id
    assert.deepEqual(getHighlights(guidance, cube, id), NONE)
    assert.ok(items(guidance)[0].hint)
  }
})

test('an unknown selection behaves like no selection', () => {
  const cube = modified(solved, (c) => {
    c.R[0] = 'white'
    c.U[2] = 'red'
  })
  const guidance = guide(cube)
  assert.deepEqual(
    getHighlights(guidance, cube, 'does-not-exist'),
    getHighlights(guidance, cube)
  )
})

test('guidance is plain data and never changes the cube', () => {
  const cubes = [
    modified(solved, (c) => {
      c.F[0] = null
    }),
    modified(solved, (c) => {
      c.U[1] = 'red'
    }),
    modified(solved, (c) => {
      c.R[0] = 'white'
      c.U[2] = 'red'
    }),
  ]
  for (const cube of cubes) {
    const before = JSON.stringify(cube)
    const frozen = deepFreeze(modified(cube, () => {}))
    const guidance = buildValidationGuidance(frozen, validateCube(frozen))
    getHighlights(guidance, frozen, items(guidance)[0].id)
    assert.equal(JSON.stringify(frozen), before)
    assert.deepEqual(structuredClone(guidance), guidance)
  }
})