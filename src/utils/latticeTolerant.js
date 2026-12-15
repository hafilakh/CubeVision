
 // Finds a 3x3 sticker grid even when one or two stickers are missing.
// Pure JavaScript. Same candidate format as latticeFit.js: { x, y, size }.
// Labeling is by screen direction on the UNMIRRORED frame, as in
// latticeFit.js: index 0 is the top-left sticker of a roughly upright face.

import { applyHomography, solveHomography } from './homography.js'
import { MAX_RESIDUAL, PITCH_PER_SIZE } from './latticeFit.js'

export const MIN_POINTS = 7

const SEARCH_RADIUS = 3.2 // in pitches
const BASIS_LENGTH = [0.6, 1.6]
const MIN_BASIS_SINE = 0.82
const MAX_CELL_ERROR = 0.35
const SIZE_RATIO = [0.6, 1.67]
const OUTLINE = [
  [-1.5, -1.5],
  [1.5, -1.5],
  [1.5, 1.5],
  [-1.5, 1.5],
]

function isCandidate(c) {
  return (
    Boolean(c) &&
    Number.isFinite(c.x) &&
    Number.isFinite(c.y) &&
    Number.isFinite(c.size) &&
    c.size > 0
  )
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1

  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2
}

function isConvex(points) {
  let sign = 0

  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    const c = points[(i + 2) % points.length]

    const cross =
      (b[0] - a[0]) * (c[1] - b[1]) -
      (b[1] - a[1]) * (c[0] - b[0])

    if (cross === 0) return false

    const direction = Math.sign(cross)

    if (sign === 0) sign = direction
    else if (direction !== sign) return false
  }

  return true
}

// Assign neighboring candidates to whole-number grid cells.
function assignCells(near, a, b) {
  const det = a.x * b.y - a.y * b.x

  if (Math.abs(det) < 1e-9) return null

  const cells = new Map()

  near.forEach((n) => {
    const i = (n.dx * b.y - n.dy * b.x) / det
    const j = (a.x * n.dy - a.y * n.dx) / det

    const ri = Math.round(i)
    const rj = Math.round(j)

    if (
      (ri === 0 && rj === 0) ||
      Math.abs(ri) > 2 ||
      Math.abs(rj) > 2
    ) return

    const error = Math.hypot(i - ri, j - rj)

    if (error > MAX_CELL_ERROR) return

    const key = `${ri},${rj}`
    const existing = cells.get(key)

    if (!existing || error < existing.error) {
      cells.set(key, {
        i: ri,
        j: rj,
        error,
        candidate: n.other,
      })
    }
  })

  return cells
}

// Select the unambiguous 3x3 window containing the most points.
function chooseWindow(cells) {
  let best = null
  let tie = false

  for (let si = -2; si <= 0; si++) {
    for (let sj = -2; sj <= 0; sj++) {
      let count = 1

      cells.forEach((cell) => {
        if (
          cell.i >= si &&
          cell.i <= si + 2 &&
          cell.j >= sj &&
          cell.j <= sj + 2
        ) {
          count++
        }
      })

      if (!best || count > best.count) {
        best = { si, sj, count }
        tie = false
      } else if (count === best.count) {
        tie = true
      }
    }
  }

  return tie ? null : best
}

function buildFit(seed, cells, window, minPoints) {
  let used = [
    {
      gi: -window.si - 1,
      gj: -window.sj - 1,
      candidate: seed,
    },
  ]

  cells.forEach((cell) => {
    if (
      cell.i >= window.si &&
      cell.i <= window.si + 2 &&
      cell.j >= window.sj &&
      cell.j <= window.sj + 2
    ) {
      used.push({
        gi: cell.i - window.si - 1,
        gj: cell.j - window.sj - 1,
        candidate: cell.candidate,
      })
    }
  })

  // Reject candidates whose sizes do not match the other stickers.
  const middle = median(used.map((p) => p.candidate.size))

  used = used.filter(
    (p) =>
      p.candidate.size >= SIZE_RATIO[0] * middle &&
      p.candidate.size <= SIZE_RATIO[1] * middle
  )

  if (used.length < minPoints) return null

  const first = solveHomography(
    used.map((p) => [p.gi, p.gj]),
    used.map((p) => [p.candidate.x, p.candidate.y])
  )

  if (!first) return null

  const pitch =
    median(used.map((p) => p.candidate.size)) * PITCH_PER_SIZE

  let maxResidual = 0
  let totalResidual = 0

  for (const p of used) {
    const predicted = applyHomography(first, [p.gi, p.gj])

    if (!predicted) return null

    const error = Math.hypot(
      predicted[0] - p.candidate.x,
      predicted[1] - p.candidate.y
    )

    maxResidual = Math.max(maxResidual, error)
    totalResidual += error
  }

  if (maxResidual > MAX_RESIDUAL * pitch) return null

  const outline = OUTLINE.map((point) =>
    applyHomography(first, point)
  )

  if (
    outline.some((corner) => corner === null) ||
    !isConvex(outline)
  ) return null

  // Relabel columns and rows according to screen direction.
  const origin = applyHomography(first, [0, 0])
  const alongI = applyHomography(first, [1, 0])
  const alongJ = applyHomography(first, [0, 1])

  if (!origin || !alongI || !alongJ) return null

  const di = [
    alongI[0] - origin[0],
    alongI[1] - origin[1],
  ]

  const dj = [
    alongJ[0] - origin[0],
    alongJ[1] - origin[1],
  ]

  const options = [
    { axis: 'i', sign: 1, dir: di },
    { axis: 'i', sign: -1, dir: [-di[0], -di[1]] },
    { axis: 'j', sign: 1, dir: dj },
    { axis: 'j', sign: -1, dir: [-dj[0], -dj[1]] },
  ]

  const lean = (option) =>
    option.dir[0] / Math.hypot(option.dir[0], option.dir[1])

  const column = options.reduce((best, option) =>
    lean(option) > lean(best) ? option : best
  )

  const otherAxis = column.axis === 'i' ? 'j' : 'i'
  const otherDir = otherAxis === 'i' ? di : dj

  const cross =
    column.dir[0] * otherDir[1] -
    column.dir[1] * otherDir[0]

  const rowSign = cross >= 0 ? 1 : -1

  const labeled = used.map((p) => ({
    col: column.sign * (column.axis === 'i' ? p.gi : p.gj),
    row: rowSign * (otherAxis === 'i' ? p.gi : p.gj),
    candidate: p.candidate,
  }))

  const homography = solveHomography(
    labeled.map((l) => [l.col, l.row]),
    labeled.map((l) => [l.candidate.x, l.candidate.y])
  )

  if (!homography) return null

  const observed = Array(9).fill(false)

  labeled.forEach((l) => {
    observed[(l.row + 1) * 3 + (l.col + 1)] = true
  })

  const gridPoints = []

  for (let row = -1; row <= 1; row++) {
    for (let col = -1; col <= 1; col++) {
      const point = applyHomography(homography, [col, row])

      if (!point) return null

      gridPoints.push(point)
    }
  }

  const corners = OUTLINE.map((point) =>
    applyHomography(homography, point)
  )

  if (corners.some((corner) => corner === null)) return null

  const quality = Math.max(
    0,
    1 - totalResidual / used.length / (MAX_RESIDUAL * pitch)
  )

  return {
    homography,
    gridPoints,
    corners,
    pitch,
    maxResidual,
    quality,
    observed,
    observedCount: used.length,
    score: (quality * used.length) / 9,
  }
}

// Returns the best grid with at least seven observed stickers.
export function fitLatticeTolerant(
  candidates,
  { minPoints = MIN_POINTS } = {}
) {
  if (!Array.isArray(candidates)) return null

  const valid = candidates.filter(isCandidate)

  if (valid.length < minPoints) return null

  let best = null

  valid.forEach((seed, index) => {
    const pitch = seed.size * PITCH_PER_SIZE
    const near = []

    valid.forEach((other, j) => {
      if (j === index) return

      const dx = other.x - seed.x
      const dy = other.y - seed.y
      const distance = Math.hypot(dx, dy)

      if (distance > 0 && distance <= SEARCH_RADIUS * pitch) {
        near.push({ other, dx, dy, distance })
      }
    })

    if (near.length < minPoints - 1) return

    const usable = near.filter(
      (n) =>
        n.distance >= BASIS_LENGTH[0] * pitch &&
        n.distance <= BASIS_LENGTH[1] * pitch
    )

    for (let p = 0; p < usable.length; p++) {
      for (let q = p + 1; q < usable.length; q++) {
        const a = {
          x: usable[p].dx,
          y: usable[p].dy,
        }

        const b = {
          x: usable[q].dx,
          y: usable[q].dy,
        }

        const sine =
          Math.abs(a.x * b.y - a.y * b.x) /
          (usable[p].distance * usable[q].distance)

        if (sine < MIN_BASIS_SINE) continue

        const cells = assignCells(near, a, b)

        if (!cells) continue

        const window = chooseWindow(cells)

        if (!window || window.count < minPoints) continue

        const fit = buildFit(seed, cells, window, minPoints)

        // Prefer more observed stickers, then the better fit score.
        if (
          fit &&
          (
            !best ||
            fit.observedCount > best.observedCount ||
            (
              fit.observedCount === best.observedCount &&
              fit.score > best.score
            )
          )
        ) {
          best = fit
        }
      }
    }
  })

  return best
}
