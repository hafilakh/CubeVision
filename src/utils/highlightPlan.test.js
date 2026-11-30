import test from 'node:test'
import assert from 'node:assert/strict'
import { validateCube } from './cubeValidator.js'
import { createSolvedCube } from './cubeMoves.js'
import { getStickerPlacements } from './cubeLayout.js'
import {
  buildValidationGuidance,
  getHighlights,
} from './validationGuidance.js'
import {
  buildHighlightStyles,
  focusDirection,
  stickerToFlatIndex,
} from './highlightPlan.js'

const COLORS = {
  U: 'white',
  D: 'yellow',
  F: 'green',
  B: 'blue',
  R: 'red',
  L: 'orange',
}

const placements = getStickerPlacements()

function cubeWith(change) {
  const cube = createSolvedCube(COLORS)
  change(cube)
  return cube
}

function stylesFor(cube, pick = null) {
  const guidance = buildValidationGuidance(cube, validateCube(cube))
  return buildHighlightStyles(getHighlights(guidance, cube, pick))
}

function indexesWith(styles, style) {
  return styles.flatMap((value, i) => (value === style ? [i] : []))
}

test('stickerToFlatIndex agrees with the 3D layout for all 54 stickers', () => {
  placements.forEach((p) => {
    assert.equal(stickerToFlatIndex(p.faceId, p.index), p.flatIndex)
  })
})

test('stickerToFlatIndex rejects invalid stickers', () => {
  assert.equal(stickerToFlatIndex('X', 0), -1)
  assert.equal(stickerToFlatIndex('U', 9), -1)
  assert.equal(stickerToFlatIndex('U', -1), -1)
  assert.equal(stickerToFlatIndex('U', 1.5), -1)
})

test('buildHighlightStyles: nothing in, nothing out', () => {
  assert.deepEqual(buildHighlightStyles(null), Array(54).fill(null))
  assert.deepEqual(
    buildHighlightStyles({ confirmed: [], related: [], empty: [] }),
    Array(54).fill(null)
  )
})

test('buildHighlightStyles: confirmed beats related beats empty', () => {
  const styles = buildHighlightStyles({
    confirmed: [{ face: 'U', index: 0 }],
    related: [{ face: 'U', index: 0 }, { face: 'U', index: 1 }],
    empty: [{ face: 'U', index: 1 }, { face: 'U', index: 2 }],
  })
  assert.equal(styles[0], 'confirmed')
  assert.equal(styles[1], 'related')
  assert.equal(styles[2], 'empty')
  assert.equal(styles.filter(Boolean).length, 3)
})

test('buildHighlightStyles ignores invalid stickers and keeps its input unchanged', () => {
  const input = Object.freeze({
    confirmed: Object.freeze([{ face: 'Z', index: 0 }, { face: 'F', index: 99 }]),
    related: Object.freeze([]),
    empty: Object.freeze([]),
  })
  assert.deepEqual(buildHighlightStyles(input), Array(54).fill(null))
})

test('solved cube: no highlights', () => {
  assert.deepEqual(stylesFor(createSolvedCube(COLORS)), Array(54).fill(null))
})

test('impossible corners: confirmed rings sit on two physical corners', () => {
  const cube = cubeWith((c) => {
    c.R[0] = 'white'
    c.U[2] = 'red'
  })
  const styles = stylesFor(cube)
  const confirmed = indexesWith(styles, 'confirmed')
  assert.equal(confirmed.length, 6)
  assert.equal(styles.filter(Boolean).length, 6)

  const corners = new Set(confirmed.map((i) => placements[i].position.join(',')))
  assert.equal(corners.size, 2)
  corners.forEach((corner) => {
    const count = confirmed.filter(
      (i) => placements[i].position.join(',') === corner
    ).length
    assert.equal(count, 3)
  })
})

test('color counts: nothing until selected, then related only', () => {
  const cube = cubeWith((c) => {
    c.U[1] = 'red'
  })
  assert.deepEqual(stylesFor(cube), Array(54).fill(null))

  const styles = stylesFor(cube, 'counts:color:red')
  const related = indexesWith(styles, 'related')
  assert.equal(related.length, 10)
  assert.equal(styles.filter(Boolean).length, 10)
  related.forEach((i) => {
    assert.equal(cube[placements[i].faceId][placements[i].index], 'red')
  })
})

test('duplicate pieces: related only after selection', () => {
  const cube = cubeWith((c) => {
    c.B[1] = 'red'
    c.R[7] = 'blue'
  })
  assert.deepEqual(stylesFor(cube), Array(54).fill(null))
  const styles = stylesFor(cube, 'pieces:duplicate:edge:UR')
  assert.equal(indexesWith(styles, 'related').length, 4)
  assert.equal(styles.filter(Boolean).length, 4)
})

test('incomplete cube: empty highlights only for the selected item', () => {
  const cube = cubeWith((c) => {
    c.F[0] = null
    c.F[1] = null
    c.U[8] = null
  })
  assert.deepEqual(stylesFor(cube), Array(54).fill(null))
  const styles = stylesFor(cube, 'completeness:missing:F')
  assert.equal(indexesWith(styles, 'empty').length, 2)
  assert.equal(styles.filter(Boolean).length, 2)
})

test('twist, flip and swap errors never produce highlights, even when selected', () => {
  const cubes = [
    [cubeWith((c) => { c.U[7] = 'green'; c.F[1] = 'white' }), 'parity:edge-flip'],
    [cubeWith((c) => { c.U[8] = 'red'; c.R[0] = 'green'; c.F[2] = 'white' }), 'parity:corner-twist'],
    [cubeWith((c) => { c.F[1] = 'red'; c.R[1] = 'green' }), 'parity:permutation'],
  ]
  cubes.forEach(([cube, id]) => {
    assert.deepEqual(stylesFor(cube), Array(54).fill(null))
    assert.deepEqual(stylesFor(cube, id), Array(54).fill(null))
  })
})

test('focusDirection points toward each face, and is a unit vector', () => {
  placements
    .filter((p) => p.index === 4)
    .forEach((center) => {
      const direction = focusDirection(center.faceId)
      assert.ok(Math.abs(Math.hypot(...direction) - 1) < 1e-9)
      const alignment = direction.reduce((sum, v, i) => sum + v * center.normal[i], 0)
      assert.ok(alignment > 0.9, `${center.faceId} alignment ${alignment}`)
    })
})

test('focusDirection returns null for an unknown face', () => {
  assert.equal(focusDirection('X'), null)
})