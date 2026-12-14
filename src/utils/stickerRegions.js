// Finds sticker-like flat color regions in a camera frame. Pure JavaScript.
// A frame is { width, height, data } with RGBA bytes, not mirrored.
//
// Idea: stickers are flat colors separated by black plastic. Mark every pixel
// next to a strong color change, then group the remaining pixels into
// connected regions. A region that is small, squarish, solid and bright is
// a sticker candidate.
import { isValidFrame } from './scanFrame.js'

export const EDGE_THRESHOLD = 40 // summed R+G+B difference that counts as an edge
export const MIN_AREA = 20 // pixels
export const MAX_SIDE_FRACTION = 0.3 // a sticker is at most 30% of the shorter frame side
export const MAX_ELONGATION = 1.5 // long axis / short axis; 1 is a perfect square
export const MIN_SOLIDITY = 0.75 // area compared with a solid square of the same spread
export const MAX_SOLIDITY = 1.25
export const MIN_BRIGHTNESS = 60 // black plastic is darker than this (strongest channel)
const EROSION_PIXELS = 2 // edge marking trims about 1 pixel off each side

function markEdges(frame, threshold) {
  const { width, height, data } = frame
  const edge = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const p = i * 4
      if (x + 1 < width) {
        const q = p + 4
        const d =
          Math.abs(data[p] - data[q]) +
          Math.abs(data[p + 1] - data[q + 1]) +
          Math.abs(data[p + 2] - data[q + 2])
        if (d > threshold) {
          edge[i] = 1
          edge[i + 1] = 1
        }
      }
      if (y + 1 < height) {
        const q = p + width * 4
        const d =
          Math.abs(data[p] - data[q]) +
          Math.abs(data[p + 1] - data[q + 1]) +
          Math.abs(data[p + 2] - data[q + 2])
        if (d > threshold) {
          edge[i] = 1
          edge[i + width] = 1
        }
      }
    }
  }
  return edge
}

// Returns candidates [{ x, y, size, area, color, elongation, solidity }] in
// frame pixels: (x, y) is the region's center and size its approximate side.
export function findStickerRegions(frame, options = {}) {
  if (!isValidFrame(frame)) return []
  const threshold = Number.isFinite(options.edgeThreshold)
    ? options.edgeThreshold
    : EDGE_THRESHOLD
  const { width, height, data } = frame
  const total = width * height

  const edge = markEdges(frame, threshold)
  const seen = new Uint8Array(total)
  const stack = new Int32Array(total)
  const maxSide = MAX_SIDE_FRACTION * Math.min(width, height)
  const maxArea = maxSide * maxSide
  const found = []

  for (let start = 0; start < total; start++) {
    if (edge[start] || seen[start]) continue

    let top = 0
    stack[top++] = start
    seen[start] = 1
    let area = 0
    let sumX = 0
    let sumY = 0
    let sumXX = 0
    let sumYY = 0
    let sumXY = 0
    let sumR = 0
    let sumG = 0
    let sumB = 0
    let touchesBorder = false

    while (top > 0) {
      const i = stack[--top]
      const x = i % width
      const y = (i - x) / width
      area += 1
      sumX += x
      sumY += y
      sumXX += x * x
      sumYY += y * y
      sumXY += x * y
      const p = i * 4
      sumR += data[p]
      sumG += data[p + 1]
      sumB += data[p + 2]
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        touchesBorder = true
      }
      if (x > 0 && !edge[i - 1] && !seen[i - 1]) {
        seen[i - 1] = 1
        stack[top++] = i - 1
      }
      if (x < width - 1 && !edge[i + 1] && !seen[i + 1]) {
        seen[i + 1] = 1
        stack[top++] = i + 1
      }
      if (y > 0 && !edge[i - width] && !seen[i - width]) {
        seen[i - width] = 1
        stack[top++] = i - width
      }
      if (y < height - 1 && !edge[i + width] && !seen[i + width]) {
        seen[i + width] = 1
        stack[top++] = i + width
      }
    }

    if (touchesBorder || area < MIN_AREA || area > maxArea) continue

    const meanX = sumX / area
    const meanY = sumY / area
    // Each pixel covers a unit square, which adds 1/12 to the variance.
    const varXX = sumXX / area - meanX * meanX + 1 / 12
    const varYY = sumYY / area - meanY * meanY + 1 / 12
    const varXY = sumXY / area - meanX * meanY
    const trace = varXX + varYY
    const det = varXX * varYY - varXY * varXY
    const spread = Math.sqrt(Math.max(0, (trace * trace) / 4 - det))
    const long = trace / 2 + spread
    const short = trace / 2 - spread
    if (short <= 0) continue

    const elongation = Math.sqrt(long / short)
    const solidity = area / (12 * Math.sqrt(long * short))
    if (elongation > MAX_ELONGATION) continue
    if (solidity < MIN_SOLIDITY || solidity > MAX_SOLIDITY) continue

    if (Math.max(sumR, sumG, sumB) / area < MIN_BRIGHTNESS) continue

    found.push({
      x: meanX + 0.5,
      y: meanY + 0.5,
      size: Math.sqrt(area) + EROSION_PIXELS,
      area,
      color: [
        Math.round(sumR / area),
        Math.round(sumG / area),
        Math.round(sumB / area),
      ],
      elongation,
      solidity,
    })
  }
  return found
}