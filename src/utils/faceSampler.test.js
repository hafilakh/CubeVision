import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_RGB, buildReferences, classifyFace } from './colorClassifier.js'
import { centerGuide, getSampleRegions, medianColor, sampleFace } from './faceSampler.js'

function makeFrame(width, height, colorAt) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = colorAt(x, y)
      const at = (y * width + x) * 4
      data[at] = r
      data[at + 1] = g
      data[at + 2] = b
      data[at + 3] = 255
    }
  }
  return { width, height, data }
}

// 90x90 frame of nine 30x30 blocks (row by row), with optional dark gaps
// of `gap` pixels on both sides of every block border.
function blockFrame(palette, gap = 0) {
  const dark = (v) => v % 30 < gap || v % 30 >= 30 - gap
  return makeFrame(90, 90, (x, y) => {
    if (dark(x) || dark(y)) return [0, 0, 0]
    return palette[Math.floor(y / 30) * 3 + Math.floor(x / 30)]
  })
}

const GUIDE = { x: 0, y: 0, side: 90 }
const PALETTE = Array.from({ length: 9 }, (_, i) => [10 + i * 20, 200 - i * 15, 30 + i * 10])

test('centerGuide is a centered square that fits in the frame', () => {
  assert.deepEqual(centerGuide(640, 480), { x: 176, y: 96, side: 288 })
  for (const [w, h] of [[301, 203], [203, 301], [100, 100]]) {
    const g = centerGuide(w, h)
    assert.ok(g.x >= 0 && g.y >= 0 && g.x + g.side <= w && g.y + g.side <= h)
  }
})

test('nine sample regions: row by row, inside their cells, not overlapping', () => {
  const regions = getSampleRegions(GUIDE)
  assert.equal(regions.length, 9)
  regions.forEach((region, i) => {
    assert.equal(region.index, i)
    const col = i % 3
    const row = Math.floor(i / 3)
    assert.ok(region.x >= col * 30 && region.x + region.size <= (col + 1) * 30)
    assert.ok(region.y >= row * 30 && region.y + region.size <= (row + 1) * 30)
  })
  assert.ok(regions[1].x > regions[0].x && regions[1].y === regions[0].y)
  assert.ok(regions[3].y > regions[0].y && regions[3].x === regions[0].x)
  for (let a = 0; a < 9; a++) {
    for (let b = a + 1; b < 9; b++) {
      const p = regions[a]
      const q = regions[b]
      const overlap =
        p.x < q.x + q.size && q.x < p.x + p.size &&
        p.y < q.y + q.size && q.y < p.y + p.size
      assert.equal(overlap, false, `regions ${a} and ${b}`)
    }
  }
})

test('sampleFace reads each sticker, ignoring the dark gaps between them', () => {
  assert.deepEqual(sampleFace(blockFrame(PALETTE, 3), GUIDE), PALETTE)
})

test('a few glare pixels cannot change the median', () => {
  const frame = blockFrame(PALETTE)
  const center = getSampleRegions(GUIDE)[4]
  for (let i = 0; i < 8; i++) {
    const at = (center.y * frame.width + center.x + i) * 4
    frame.data[at] = 255
    frame.data[at + 1] = 255
    frame.data[at + 2] = 255
  }
  assert.deepEqual(sampleFace(frame, GUIDE)[4], PALETTE[4])
})

test('regions partly outside the frame are clamped, fully outside throw', () => {
  const frame = blockFrame(PALETTE)
  assert.deepEqual(medianColor(frame, { x: 85, y: 85, size: 12 }), PALETTE[8])
  assert.throws(() => medianColor(frame, { x: 100, y: 100, size: 12 }), RangeError)
})

test('a tinted face is read correctly after calibrating from its center', () => {
  const layout = ['red', 'green', 'orange', 'yellow', 'green', 'blue', 'white', 'green', 'red']
  const tint = [0.7, 0.6, 0.5]
  const palette = layout.map((color) => DEFAULT_RGB[color].map((v, i) => v * tint[i]))
  const samples = sampleFace(blockFrame(palette, 3), GUIDE)
  const references = buildReferences({ green: samples[4] })
  const results = classifyFace(samples, references)
  assert.deepEqual(results.map((r) => r.color), layout)
  results.forEach((r, i) => assert.equal(r.uncertain, false, `sticker ${i}`))
})