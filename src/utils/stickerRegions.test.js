import test from 'node:test'
import assert from 'node:assert/strict'
import { applyHomography } from './homography.js'
import { fitLattice } from './latticeFit.js'
import { findStickerRegions } from './stickerRegions.js'

const WIDTH = 256
const HEIGHT = 144
const PLASTIC = [22, 22, 22]
const BACKGROUND = [120, 120, 120]

const STICKERS = [
  [230, 230, 235], [235, 215, 45], [185, 35, 45],
  [240, 115, 25], [25, 75, 175], [35, 155, 75],
  [200, 60, 200], [60, 200, 200], [240, 160, 160],
]

function seeded(seed) {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

function makeHomography({ cx = 128, cy = 72, pitch = 28, degrees = 0, p = 0, q = 0 } = {}) {
  const a = (degrees * Math.PI) / 180
  return [
    pitch * Math.cos(a), -pitch * Math.sin(a), cx,
    pitch * Math.sin(a), pitch * Math.cos(a), cy,
    p, q, 1,
  ]
}

function quadFor(h, u0, v0, u1, v1) {
  return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map((g) => applyHomography(h, g))
}

function insideQuad(quad, px, py) {
  let sign = 0
  for (let i = 0; i < 4; i++) {
    const a = quad[i]
    const b = quad[(i + 1) % 4]
    const cross = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])
    if (cross === 0) continue
    const direction = Math.sign(cross)
    if (sign === 0) sign = direction
    else if (direction !== sign) return false
  }
  return true
}

// Draws a gray background, optionally a cube face (black plastic with nine
// flat stickers), and optional square distractors.
function renderFrame({ h = null, colors = STICKERS, noise = 0, seed = 1, squares = [] } = {}) {
  const random = seeded(seed)
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4)
  const board = h ? quadFor(h, -1.6, -1.6, 1.6, 1.6) : null
  const stickers = h
    ? colors.map((rgb, i) => {
        const col = i % 3
        const row = Math.floor(i / 3)
        return { rgb, quad: quadFor(h, col - 1.41, row - 1.41, col - 0.59, row - 0.59) }
      })
    : []

  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      let rgb = BACKGROUND
      if (board && insideQuad(board, x + 0.5, y + 0.5)) {
        rgb = PLASTIC
        for (const sticker of stickers) {
          if (insideQuad(sticker.quad, x + 0.5, y + 0.5)) rgb = sticker.rgb
        }
      }
      for (const s of squares) {
        if (x >= s.x && x < s.x + s.size && y >= s.y && y < s.y + s.size) rgb = s.rgb
      }
      const at = (y * WIDTH + x) * 4
      for (let c = 0; c < 3; c++) data[at + c] = rgb[c] + (random() - 0.5) * 2 * noise
      data[at + 3] = 255
    }
  }
  return { width: WIDTH, height: HEIGHT, data }
}

const GRID = []
for (let row = -1; row <= 1; row++) {
  for (let col = -1; col <= 1; col++) GRID.push([col, row])
}

function expected(h) {
  return GRID.map((g) => applyHomography(h, g))
}

function worstError(actual, wanted) {
  return Math.max(
    ...actual.map((pt, i) => Math.hypot(pt[0] - wanted[i][0], pt[1] - wanted[i][1]))
  )
}

function pixelAt(frame, point) {
  const x = Math.floor(point[0])
  const y = Math.floor(point[1])
  const at = (y * frame.width + x) * 4
  return [frame.data[at], frame.data[at + 1], frame.data[at + 2]]
}

test('finds nine sticker regions on a plain upright face', () => {
  const h = makeHomography()
  const found = findStickerRegions(renderFrame({ h }))
  assert.equal(found.length, 9)
  for (const [x, y] of expected(h)) {
    assert.ok(
      found.some((c) => Math.hypot(c.x - x, c.y - y) < 1.5),
      `no candidate near ${x},${y}`
    )
  }
})

test('the detected grid matches the real one at several angles and perspectives', () => {
  for (const degrees of [0, 20, -30]) {
    for (const [p, q] of [[0, 0], [0.01, 0.008], [-0.008, 0.01]]) {
      const h = makeHomography({ degrees, p, q })
      const fit = fitLattice(findStickerRegions(renderFrame({ h })))
      assert.ok(fit, `${degrees} degrees, p=${p}, q=${q}`)
      assert.ok(worstError(fit.gridPoints, expected(h)) < 2.5)
    }
  }
})

test('sticker order is unmirrored: dot i sits on sticker i', () => {
  for (const degrees of [0, 20, -30]) {
    const frame = renderFrame({ h: makeHomography({ degrees }) })
    const fit = fitLattice(findStickerRegions(frame))
    assert.ok(fit, `${degrees} degrees`)
    fit.gridPoints.forEach((point, i) => {
      assert.deepEqual(pixelAt(frame, point), STICKERS[i], `${degrees} degrees, dot ${i}`)
    })
  }
})

test('still works with mild image noise', () => {
  const h = makeHomography({ degrees: 10 })
  const fit = fitLattice(findStickerRegions(renderFrame({ h, noise: 3, seed: 5 })))
  assert.ok(fit)
  assert.ok(worstError(fit.gridPoints, expected(h)) < 3)
})

test('finds the face even with other squares in view', () => {
  const h = makeHomography({ degrees: 15 })
  const squares = [
    { x: 8, y: 8, size: 20, rgb: [200, 60, 60] },
    { x: 225, y: 10, size: 18, rgb: [60, 200, 60] },
    { x: 12, y: 112, size: 22, rgb: [60, 60, 200] },
  ]
  const fit = fitLattice(findStickerRegions(renderFrame({ h, squares })))
  assert.ok(fit)
  assert.ok(worstError(fit.gridPoints, expected(h)) < 2.5)
})

test('an empty background never produces a face (100 noisy frames)', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const frame = renderFrame({ noise: 3, seed })
    assert.equal(fitLattice(findStickerRegions(frame)), null, `frame ${seed}`)
  }
})

test('scattered squares never produce a face (100 frames)', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const random = seeded(seed * 7919)
    const squares = Array.from({ length: 20 }, () => ({
      x: 10 + Math.floor(random() * 220),
      y: 10 + Math.floor(random() * 110),
      size: 14 + Math.floor(random() * 12),
      rgb: [80 + random() * 175, 80 + random() * 175, 80 + random() * 175],
    }))
    const frame = renderFrame({ noise: 3, seed, squares })
    assert.equal(fitLattice(findStickerRegions(frame)), null, `frame ${seed}`)
  }
})

test('an all-black board has no sticker candidates', () => {
  const colors = Array(9).fill(PLASTIC)
  assert.deepEqual(findStickerRegions(renderFrame({ h: makeHomography(), colors })), [])
})

test('a very high edge threshold finds nothing', () => {
  const frame = renderFrame({ h: makeHomography() })
  assert.deepEqual(findStickerRegions(frame, { edgeThreshold: 1000 }), [])
})

test('invalid frames give no candidates, and frames are never changed', () => {
  assert.deepEqual(findStickerRegions(null), [])
  assert.deepEqual(
    findStickerRegions({ width: 4, height: 4, data: new Uint8ClampedArray(3) }),
    []
  )
  const frame = renderFrame({ h: makeHomography() })
  const before = Array.from(frame.data)
  findStickerRegions(frame)
  assert.deepEqual(Array.from(frame.data), before)
})
