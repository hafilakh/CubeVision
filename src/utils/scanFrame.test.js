import test from 'node:test'
import assert from 'node:assert/strict'
import {
  formatConfidence,
  getGuide,
  guideToPercent,
  isValidFrame,
  scanFrame,
} from './scanFrame.js'

const BACKGROUND = [90, 90, 90]

// Nine clearly different colors, one per sticker, in row-major order.
const CELL_COLORS = [
  [255, 0, 0], [0, 255, 0], [0, 0, 255],
  [255, 255, 0], [255, 0, 255], [0, 255, 255],
  [250, 250, 250], [120, 40, 200], [10, 10, 10],
]

// Builds a frame whose guide square has a flat color in each third.
function makeFrame(width, height, colorAt) {
  const guide = getGuide(width, height)
  const data = new Uint8ClampedArray(width * height * 4)
  const cell = guide.side / 3
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let rgb = BACKGROUND
      const gx = x - guide.x
      const gy = y - guide.y
      if (gx >= 0 && gy >= 0 && gx < guide.side && gy < guide.side) {
        const col = Math.min(2, Math.floor(gx / cell))
        const row = Math.min(2, Math.floor(gy / cell))
        rgb = colorAt(row * 3 + col)
      }
      const at = (y * width + x) * 4
      data[at] = rgb[0]
      data[at + 1] = rgb[1]
      data[at + 2] = rgb[2]
      data[at + 3] = 255
    }
  }
  return { width, height, data }
}

test('isValidFrame accepts a proper frame and rejects broken ones', () => {
  const good = { width: 2, height: 2, data: new Uint8ClampedArray(16) }
  assert.equal(isValidFrame(good), true)
  assert.equal(isValidFrame(null), false)
  assert.equal(isValidFrame({ ...good, width: 0 }), false)
  assert.equal(isValidFrame({ ...good, height: 0 }), false)
  assert.equal(isValidFrame({ ...good, width: 2.5 }), false)
  assert.equal(isValidFrame({ ...good, data: new Uint8ClampedArray(15) }), false)
  assert.equal(isValidFrame({ ...good, data: null }), false)
})

test('scanFrame returns null for an unusable frame', () => {
  assert.equal(scanFrame(null), null)
  assert.equal(
    scanFrame({ width: 0, height: 0, data: new Uint8ClampedArray(0) }),
    null
  )
  assert.equal(
    scanFrame({ width: 4, height: 4, data: new Uint8ClampedArray(10) }),
    null
  )
})

test('guideToPercent converts pixels to percentages of the frame', () => {
  const p = guideToPercent({ x: 10, y: 20, side: 60 }, 200, 100)
  assert.ok(Math.abs(p.left - 5) < 1e-9)
  assert.ok(Math.abs(p.top - 20) < 1e-9)
  assert.ok(Math.abs(p.width - 30) < 1e-9)
  assert.ok(Math.abs(p.height - 60) < 1e-9)
})

test('the guide is a square that fits inside the frame at common sizes', () => {
  for (const [w, h] of [[320, 240], [640, 480], [1280, 720], [480, 640]]) {
    const g = getGuide(w, h)
    assert.ok(g.side > 0)
    assert.ok(g.x >= 0 && g.y >= 0)
    assert.ok(g.x + g.side <= w && g.y + g.side <= h)
  }
})

test('stickers are read in row-major order, unmirrored, at several sizes', () => {
  for (const [w, h] of [[320, 240], [640, 480], [1280, 720], [480, 640]]) {
    const frame = makeFrame(w, h, (i) => CELL_COLORS[i])
    const scan = scanFrame(frame)
    assert.equal(scan.samples.length, 9, `${w}x${h}`)
    CELL_COLORS.forEach((color, i) => {
      assert.deepEqual(Array.from(scan.samples[i]), color, `${w}x${h} sticker ${i}`)
    })
    // Row 0, column 2 (top right in the camera image) must stay at index 2.
    assert.deepEqual(Array.from(scan.samples[2]), [0, 0, 255])
    assert.equal(scan.results.length, 9)
  }
})

test('a uniform frame is classified the same way for all nine stickers', () => {
  const scan = scanFrame(makeFrame(640, 480, () => [245, 245, 245]))
  assert.equal(scan.results.length, 9)
  assert.equal(new Set(scan.results.map((r) => r.color)).size, 1)
})

test('scanning never changes the frame', () => {
  const frame = makeFrame(320, 240, (i) => CELL_COLORS[i])
  const before = Array.from(frame.data)
  scanFrame(frame)
  assert.deepEqual(Array.from(frame.data), before)
})

test('formatConfidence shows a clamped percentage', () => {
  assert.equal(formatConfidence(0.923), '92%')
  assert.equal(formatConfidence(1.4), '100%')
  assert.equal(formatConfidence(-1), '0%')
  assert.equal(formatConfidence(NaN), '—')
  assert.equal(formatConfidence(undefined), '—')
})