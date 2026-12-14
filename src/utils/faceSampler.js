// Pure helpers that turn a camera frame into nine sticker colors.
// No React, no camera. A frame is ImageData-like: { width, height, data },
// where data holds RGBA bytes, row by row.
//
// The frame is NOT mirrored, so stickers come out in the order a person sees
// the face from outside the cube: 0-8, left to right, top to bottom, which
// is the numbering the rest of the app uses.

export const GUIDE_FRACTION = 0.6 // guide square size, relative to the shorter frame side
export const SAMPLE_FRACTION = 0.4 // how much of each sticker cell is sampled

// A square guide centered in the frame: { x, y, side } in pixels.
export function centerGuide(width, height, fraction = GUIDE_FRACTION) {
  const side = Math.floor(Math.min(width, height) * fraction)
  return {
    x: Math.floor((width - side) / 2),
    y: Math.floor((height - side) / 2),
    side,
  }
}

// Nine square sample regions, one in the middle of each sticker cell.
// Staying away from the cell edges avoids the gaps between stickers.
export function getSampleRegions(guide, fraction = SAMPLE_FRACTION) {
  const cell = guide.side / 3
  const size = Math.max(1, Math.floor(cell * fraction))
  return Array.from({ length: 9 }, (_, index) => {
    const col = index % 3
    const row = Math.floor(index / 3)
    return {
      index,
      size,
      x: Math.floor(guide.x + col * cell + (cell - size) / 2),
      y: Math.floor(guide.y + row * cell + (cell - size) / 2),
    }
  })
}

function median(values) {
  values.sort((a, b) => a - b)
  const middle = values.length >> 1
  return values.length % 2 === 1
    ? values[middle]
    : (values[middle - 1] + values[middle]) / 2
}

// Per-channel median of a region. A few glare or shadow pixels cannot move
// a median, which an average would not guarantee. Parts outside the frame
// are ignored; a region fully outside throws.
export function medianColor(frame, region) {
  const { width, height, data } = frame
  const reds = []
  const greens = []
  const blues = []
  const x1 = Math.min(width, region.x + region.size)
  const y1 = Math.min(height, region.y + region.size)

  for (let y = Math.max(0, region.y); y < y1; y++) {
    for (let x = Math.max(0, region.x); x < x1; x++) {
      const at = (y * width + x) * 4
      reds.push(data[at])
      greens.push(data[at + 1])
      blues.push(data[at + 2])
    }
  }

  if (reds.length === 0) {
    throw new RangeError('The sample region is outside the frame.')
  }
  return [median(reds), median(greens), median(blues)]
}

// The nine sticker colors of a face, as [r, g, b], in sticker order 0-8.
export function sampleFace(frame, guide) {
  return getSampleRegions(guide).map((region) => medianColor(frame, region))
}