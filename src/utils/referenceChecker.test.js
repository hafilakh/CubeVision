import test from 'node:test'
import assert from 'node:assert/strict'
import { validateCube } from './cubeValidator.js'
import { applyMove, applyMoves, createSolvedCube, scrambleMoves } from './cubeMoves.js'
import {
  CORNER_SLOTS,
  EDGE_SLOTS,
  FACES,
  analyze,
  clone,
  flipEdge,
  swapSlots,
  twistCorner,
} from '../../scripts/referenceChecker.js'

const COLORS = { U: 'white', D: 'yellow', F: 'green', B: 'blue', R: 'red', L: 'orange' }
const solved = createSolvedCube(COLORS)
const scrambled = [1, 2, 3, 4, 5, 6].map((seed) =>
  applyMoves(solved, scrambleMoves(25, seed))
)
const name = (slot) => slot.map((s) => s.face).join('')

// Both the independent checker and the app validator must give this verdict.
function check(cube, expectedLegal, label) {
  assert.equal(analyze(cube).legal, expectedLegal, `reference wrong: ${label}`)
  assert.equal(
    validateCube(cube).status === 'valid',
    expectedLegal,
    `app validator wrong: ${label}`
  )
}

test('reference slot tables are derived correctly from geometry', () => {
  assert.deepEqual(CORNER_SLOTS.map(name).sort(), [
    'DBL', 'DFR', 'DLF', 'DRB', 'UBR', 'UFL', 'ULB', 'URF',
  ])
  assert.deepEqual(EDGE_SLOTS.map(name).sort(), [
    'BL', 'BR', 'DB', 'DF', 'DL', 'DR', 'FL', 'FR', 'UB', 'UF', 'UL', 'UR',
  ])
  assert.ok(CORNER_SLOTS.every((slot) => slot[0].face === 'U' || slot[0].face === 'D'))
  const covered = new Set(
    [...CORNER_SLOTS, ...EDGE_SLOTS].flat().map((s) => `${s.face}${s.index}`)
  )
  assert.equal(covered.size, 48)
})

test('solved cube, every single move and scrambles are legal for both', () => {
  check(solved, true, 'solved')
  for (const face of FACES) {
    for (const suffix of ['', "'", '2']) {
      check(applyMove(solved, face + suffix), true, `${face}${suffix}`)
    }
  }
  scrambled.forEach((cube, i) => check(cube, true, `scramble ${i}`))
})

test('a single twisted corner is illegal for both (all corners, both ways)', () => {
  scrambled.slice(0, 3).forEach((cube, s) => {
    CORNER_SLOTS.forEach((_, i) => {
      check(twistCorner(cube, i, 1), false, `scramble ${s}, corner ${i}, +1`)
      check(twistCorner(cube, i, -1), false, `scramble ${s}, corner ${i}, -1`)
    })
  })
})

test('opposite twists on two corners cancel and stay legal for both', () => {
  const cube = scrambled[0]
  CORNER_SLOTS.forEach((_, i) => {
    CORNER_SLOTS.forEach((__, j) => {
      if (i === j) return
      const both = twistCorner(twistCorner(cube, i, 1), j, -1)
      check(both, true, `corner ${i} +1 and corner ${j} -1`)
    })
  })
})

test('a single flipped edge is illegal, and two flipped edges are legal', () => {
  const cube = scrambled[1]
  EDGE_SLOTS.forEach((_, i) => check(flipEdge(cube, i), false, `edge ${i}`))
  EDGE_SLOTS.forEach((_, i) => {
    EDGE_SLOTS.forEach((__, j) => {
      if (j <= i) return
      check(flipEdge(flipEdge(cube, i), j), true, `edges ${i} and ${j}`)
    })
  })
})

test('swapping exactly two corners or two edges is illegal for both', () => {
  const cube = scrambled[2]
  for (let i = 0; i < 8; i++) {
    for (let j = i + 1; j < 8; j++) {
      check(swapSlots(cube, 'corner', i, j), false, `corners ${i}, ${j}`)
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let j = i + 1; j < 12; j++) {
      check(swapSlots(cube, 'edge', i, j), false, `edges ${i}, ${j}`)
    }
  }
})

test('validator and reference agree on random sticker shuffles', () => {
  const cells = FACES.flatMap((f) => [0, 1, 2, 3, 5, 6, 7, 8].map((i) => [f, i]))
  for (let seed = 1; seed <= 300; seed++) {
    const colors = cells.map(([f, i]) => scrambled[0][f][i])
    let state = seed
    const next = (limit) => {
      state = (state * 1664525 + 1013904223) >>> 0
      return state % limit
    }
    for (let i = colors.length - 1; i > 0; i--) {
      const j = next(i + 1)
      const tmp = colors[i]
      colors[i] = colors[j]
      colors[j] = tmp
    }
    const cube = clone(scrambled[0])
    cells.forEach(([f, i], k) => {
      cube[f][i] = colors[k]
    })
    assert.equal(
      validateCube(cube).status === 'valid',
      analyze(cube).legal,
      `shuffle ${seed}: validator and reference disagree`
    )
  }
})