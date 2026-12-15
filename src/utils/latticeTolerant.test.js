
import test from 'node:test'
import assert from 'node:assert/strict'
import { applyHomography } from './homography.js'
import { fitLattice } from './latticeFit.js'
import { fitLatticeTolerant } from './latticeTolerant.js'

const GRID = []

for (let row = -1; row <= 1; row++) {
  for (let col = -1; col <= 1; col++) {
    GRID.push([col, row])
  }
}

function makeHomography({
  cx = 320,
  cy = 240,
  pitch = 40,
  degrees = 0,
  p = 0,
  q = 0,
} = {}) {
  const a = (degrees * Math.PI) / 180

  return [
    pitch * Math.cos(a),
    -pitch * Math.sin(a),
    cx,
    pitch * Math.sin(a),
    pitch * Math.cos(a),
    cy,
    p,
    q,
    1,
  ]
}

function seeded(seed) {
  let state = seed

  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

function span(h, a, b) {
  const [x1, y1] = applyHomography(h, a)
  const [x2, y2] = applyHomography(h, b)

  return Math.hypot(x2 - x1, y2 - y1)
}

function latticeCandidates(
  h,
  { jitter = 0, random = seeded(1) } = {}
) {
  const noise = () => (random() - 0.5) * 2 * jitter

  return GRID.map(([col, row]) => {
    const [x, y] = applyHomography(h, [col, row])

    const local =
      (
        span(h, [col - 0.5, row], [col + 0.5, row]) +
        span(h, [col, row - 0.5], [col, row + 0.5])
      ) / 2

    return {
      x: x + noise() * local,
      y: y + noise() * local,
      size: (local / 1.15) * (1 + noise()),
    }
  })
}

function expected(h) {
  return GRID.map((g) => applyHomography(h, g))
}

function worst(actual, wanted) {
  return Math.max(
    ...actual.map((pt, i) =>
      Math.hypot(
        pt[0] - wanted[i][0],
        pt[1] - wanted[i][1]
      )
    )
  )
}

test('a full grid gives the same points as the strict fitter', () => {
  for (const degrees of [0, 15, -25, 35]) {
    for (const [p, q] of [
      [0, 0],
      [0.03, 0.02],
      [-0.02, 0.03],
    ]) {
      const h = makeHomography({ degrees, p, q })
      const candidates = latticeCandidates(h)

      const tolerant = fitLatticeTolerant(candidates)
      const strict = fitLattice(candidates)

      assert.ok(tolerant, `${degrees} degrees`)
      assert.equal(tolerant.observedCount, 9)
      assert.ok(tolerant.observed.every(Boolean))
      assert.ok(worst(tolerant.gridPoints, expected(h)) < 1e-3)
      assert.ok(worst(tolerant.gridPoints, strict.gridPoints) < 1e-3)
    }
  }
})

test('one missing sticker: the grid is found and the gap is marked predicted', () => {
  for (const degrees of [0, 20, -30]) {
    const h = makeHomography({ degrees })

    for (let missing = 0; missing < 9; missing++) {
      const candidates = latticeCandidates(h).filter(
        (_, i) => i !== missing
      )

      const fit = fitLatticeTolerant(candidates)

      assert.ok(
        fit,
        `${degrees} degrees, missing sticker ${missing}`
      )

      assert.equal(
        fit.observedCount,
        8,
        `${degrees} degrees, missing sticker ${missing}`
      )

      fit.observed.forEach((seen, k) => {
        assert.equal(
          seen,
          k !== missing,
          `${degrees} degrees, missing sticker ${missing}, cell ${k}`
        )
      })

      assert.ok(
        worst(fit.gridPoints, expected(h)) < 1e-3,
        `${degrees} degrees, missing sticker ${missing}: incorrect grid positions`
      )
    }
  }
})

test('one missing sticker under perspective', () => {
  const h = makeHomography({
    degrees: 10,
    p: 0.03,
    q: 0.02,
  })

  for (const missing of [0, 8, 4]) {
    const fit = fitLatticeTolerant(
      latticeCandidates(h).filter((_, i) => i !== missing)
    )

    assert.ok(fit, `missing ${missing}`)
    assert.ok(worst(fit.gridPoints, expected(h)) < 1e-3)
  }
})

test('two missing stickers are still accepted', () => {
  const h = makeHomography({ degrees: 15 })

  for (const pair of [
    [0, 8],
    [2, 4],
    [1, 5],
    [3, 7],
    [0, 2],
  ]) {
    const candidates = latticeCandidates(h).filter(
      (_, i) => !pair.includes(i)
    )

    const fit = fitLatticeTolerant(candidates)

    assert.ok(fit, `missing ${pair}`)
    assert.equal(fit.observedCount, 7)
    assert.ok(worst(fit.gridPoints, expected(h)) < 1e-3)
  }
})

test('three missing stickers are rejected', () => {
  const h = makeHomography({})

  for (const trio of [
    [0, 1, 2],
    [0, 4, 8],
    [3, 4, 5],
  ]) {
    const candidates = latticeCandidates(h).filter(
      (_, i) => !trio.includes(i)
    )

    assert.equal(
      fitLatticeTolerant(candidates),
      null,
      `missing ${trio}`
    )
  }
})

test('the minimum can be raised to demand every sticker', () => {
  const candidates = latticeCandidates(
    makeHomography({})
  ).filter((_, i) => i !== 0)

  assert.equal(
    fitLatticeTolerant(candidates, { minPoints: 9 }),
    null
  )
})

test('a grid turned 90 degrees with one sticker missing is found', () => {
  const h = makeHomography({ degrees: 90 })

  const fit = fitLatticeTolerant(
    latticeCandidates(h).filter((_, i) => i !== 1)
  )

  assert.ok(fit)
  assert.equal(fit.observedCount, 8)

  const key = (p) =>
    `${Math.round(p[0])},${Math.round(p[1])}`

  assert.deepEqual(
    fit.gridPoints.map(key).sort(),
    expected(h).map(key).sort()
  )
})

test('tolerates small noise with a sticker missing', () => {
  const h = makeHomography({
    degrees: 10,
    p: 0.02,
    q: -0.01,
  })

  const candidates = latticeCandidates(h, {
    jitter: 0.03,
    random: seeded(7),
  }).filter((_, i) => i !== 2)

  const fit = fitLatticeTolerant(candidates)

  assert.ok(fit)
  assert.ok(worst(fit.gridPoints, expected(h)) < 6)
})

test('ignores far-away and nearby stray candidates', () => {
  const h = makeHomography({})
  const all = latticeCandidates(h)

  const [cornerX, cornerY] = expected(h)[0]

  const candidates = [
    ...all.filter((_, i) => i !== 0),
    {
      x: cornerX - 20,
      y: cornerY - 20,
      size: 35,
    },
    {
      x: 20,
      y: 20,
      size: 35,
    },
    {
      x: 600,
      y: 450,
      size: 35,
    },
  ]

  const fit = fitLatticeTolerant(candidates)

  assert.ok(fit)
  assert.equal(fit.observedCount, 8)
  assert.ok(worst(fit.gridPoints, expected(h)) < 1e-3)
})

test('a candidate of the wrong size is dropped, not trusted', () => {
  const candidates = latticeCandidates(makeHomography({}))

  candidates[3] = {
    ...candidates[3],
    size: candidates[3].size * 3,
  }

  const fit = fitLatticeTolerant(candidates)

  assert.ok(fit)
  assert.equal(fit.observedCount, 8)
  assert.equal(fit.observed[3], false)
})

test('points that are not on a grid are rejected', () => {
  const candidates = latticeCandidates(makeHomography({}))

  for (const i of [0, 2, 6]) {
    candidates[i] = {
      ...candidates[i],
      x: candidates[i].x + 24,
      y: candidates[i].y + 24,
    }
  }

  assert.equal(fitLatticeTolerant(candidates), null)
})

test('random scatter never produces a face (100 sets)', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const random = seeded(seed * 104729)

    const scatter = Array.from({ length: 25 }, () => ({
      x: random() * 640,
      y: random() * 480,
      size: 35,
    }))

    assert.equal(
      fitLatticeTolerant(scatter),
      null,
      `set ${seed}`
    )
  }
})

test('bad input does not throw, and input is never changed', () => {
  assert.equal(fitLatticeTolerant(null), null)
  assert.equal(fitLatticeTolerant([]), null)

  assert.equal(
    fitLatticeTolerant([{ x: NaN, y: 0, size: 10 }]),
    null
  )

  const frozen = Object.freeze(
    latticeCandidates(makeHomography({})).map(
      (c) => Object.freeze(c)
    )
  )

  assert.doesNotThrow(() => fitLatticeTolerant(frozen))
})
