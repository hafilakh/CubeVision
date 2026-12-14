// Finds a 3x3 sticker grid among candidate squares. Pure JavaScript.
//
// A candidate is { x, y, size }: the center of a possible sticker in frame
// pixels and its approximate side length. The grid is labeled by screen
// direction on the UNMIRRORED frame: "right" is the neighbor closest to the
// image's +x direction, then it goes clockwise on screen. So for a cube held
// roughly upright, index 0 is the top-left sticker, as in the fixed-grid mode.
import { applyHomography, solveHomography } from './homography.js'

// Distance between neighboring sticker centers, as a multiple of sticker size.
export const PITCH_PER_SIZE = 1.2
// How far away (in pitches) a neighbor can be.
export const MAX_NEIGHBOR_DISTANCE = 2.0
// Largest allowed error of any sticker from its predicted place, in pitches.
export const MAX_RESIDUAL = 0.3

const EDGE_TO_CORNER_RATIO = [1.15, 1.8] // ideal is about 1.41
const SIZE_RATIO = [0.6, 1.67]

// Grid offsets [column, row] of the 8 neighbors, going clockwise on screen
// from the one on the right.
const RING = [
  [1, 0], [1, 1], [0, 1], [-1, 1],
  [-1, 0], [-1, -1], [0, -1], [1, -1],
]
const OUTLINE = [[-1.5, -1.5], [1.5, -1.5], [1.5, 1.5], [-1.5, 1.5]]

function isCandidate(c) {
  return (
    Boolean(c) &&
    Number.isFinite(c.x) &&
    Number.isFinite(c.y) &&
    Number.isFinite(c.size) &&
    c.size > 0
  )
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function isConvex(points) {
  let sign = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    const c = points[(i + 2) % points.length]
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    if (cross === 0) return false
    const direction = Math.sign(cross)
    if (sign === 0) sign = direction
    else if (direction !== sign) return false
  }
  return true
}

// Tries to build a grid with candidate `index` as the center sticker.
function fitAround(index, candidates) {
  const center = candidates[index]
  const pitch = center.size * PITCH_PER_SIZE

  const neighbors = []
  candidates.forEach((other, j) => {
    if (j === index) return
    const dx = other.x - center.x
    const dy = other.y - center.y
    const distance = Math.hypot(dx, dy)
    if (distance > 0 && distance <= MAX_NEIGHBOR_DISTANCE * pitch) {
      neighbors.push({ other, distance, angle: Math.atan2(dy, dx) })
    }
  })
  if (neighbors.length < 8) return null

  neighbors.sort((a, b) => a.distance - b.distance)
  const ring = neighbors.slice(0, 8).sort((a, b) => a.angle - b.angle)

  // Edge neighbors and corner neighbors alternate around the center, and
  // corner neighbors are farther away.
  const evenMean = mean([0, 2, 4, 6].map((i) => ring[i].distance))
  const oddMean = mean([1, 3, 5, 7].map((i) => ring[i].distance))
  const edgeParity = evenMean <= oddMean ? 0 : 1
  const ratio = Math.max(evenMean, oddMean) / Math.min(evenMean, oddMean)
  if (ratio < EDGE_TO_CORNER_RATIO[0] || ratio > EDGE_TO_CORNER_RATIO[1]) return null

  // The edge neighbor closest to pointing right becomes "right".
  let start = -1
  let smallest = Infinity
  ring.forEach((neighbor, i) => {
    if (i % 2 === edgeParity && Math.abs(neighbor.angle) < smallest) {
      smallest = Math.abs(neighbor.angle)
      start = i
    }
  })

  const labeled = [{ grid: [0, 0], candidate: center }]
  RING.forEach((grid, k) => {
    labeled.push({ grid, candidate: ring[(start + k) % 8].other })
  })

  const sizes = labeled.map((item) => item.candidate.size)
  const middle = median(sizes)
  if (sizes.some((s) => s < SIZE_RATIO[0] * middle || s > SIZE_RATIO[1] * middle)) {
    return null
  }

  const homography = solveHomography(
    labeled.map((item) => item.grid),
    labeled.map((item) => [item.candidate.x, item.candidate.y])
  )
  if (!homography) return null

  let maxResidual = 0
  let totalResidual = 0
  for (const item of labeled) {
    const predicted = applyHomography(homography, item.grid)
    if (!predicted) return null
    const error = Math.hypot(
      predicted[0] - item.candidate.x,
      predicted[1] - item.candidate.y
    )
    maxResidual = Math.max(maxResidual, error)
    totalResidual += error
  }
  if (maxResidual > MAX_RESIDUAL * pitch) return null

  const corners = OUTLINE.map((point) => applyHomography(homography, point))
  if (corners.some((corner) => corner === null) || !isConvex(corners)) return null

  const gridPoints = []
  for (let row = -1; row <= 1; row++) {
    for (let col = -1; col <= 1; col++) {
      const point = applyHomography(homography, [col, row])
      if (!point) return null
      gridPoints.push(point)
    }
  }

  return {
    homography,
    gridPoints, // 9 sticker centers, row by row, as seen on screen
    corners, // outline of the face: top-left, top-right, bottom-right, bottom-left
    pitch,
    maxResidual,
    score: Math.max(0, 1 - totalResidual / 9 / (MAX_RESIDUAL * pitch)),
  }
}

// Returns the best 3x3 grid found, or null if none is reliable.
export function fitLattice(candidates) {
  if (!Array.isArray(candidates)) return null
  const valid = candidates.filter(isCandidate)
  if (valid.length < 9) return null

  let best = null
  for (let i = 0; i < valid.length; i++) {
    const fit = fitAround(i, valid)
    if (fit && (!best || fit.score > best.score)) best = fit
  }
  return best
}