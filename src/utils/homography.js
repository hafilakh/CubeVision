// Perspective math. Pure JavaScript, no browser code.
// A homography is nine numbers (a 3x3 matrix, row by row) that maps points
// on a flat grid to points in a camera image.

const RELATIVE_PIVOT_LIMIT = 1e-10

// Solves matrix * x = vector. Returns null if the system is degenerate.
function solveLinear(matrix, vector) {
  const n = vector.length
  const a = matrix.map((row, i) => [...row, vector[i]])
  let largest = 0
  matrix.forEach((row) =>
    row.forEach((value) => {
      largest = Math.max(largest, Math.abs(value))
    })
  )

  for (let col = 0; col < n; col++) {
    let pivot = col
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row
    }
    if (Math.abs(a[pivot][col]) <= RELATIVE_PIVOT_LIMIT * largest) return null
    ;[a[col], a[pivot]] = [a[pivot], a[col]]
    for (let row = col + 1; row < n; row++) {
      const factor = a[row][col] / a[col][col]
      for (let k = col; k <= n; k++) a[row][k] -= factor * a[col][k]
    }
  }

  const x = Array(n).fill(0)
  for (let row = n - 1; row >= 0; row--) {
    let sum = a[row][n]
    for (let k = row + 1; k < n; k++) sum -= a[row][k] * x[k]
    x[row] = sum / a[row][row]
  }
  return x
}

// Finds the homography that maps each `from` point [u, v] to the matching
// `to` point [x, y]. Needs at least four pairs; with more, it finds the
// best least-squares fit. Returns nine numbers, or null if impossible
// (too few points, or points that all lie on one line).
export function solveHomography(from, to) {
  if (!Array.isArray(from) || !Array.isArray(to)) return null
  if (from.length < 4 || from.length !== to.length) return null

  // Shift and scale the destination points so the numbers stay small.
  const count = to.length
  let cx = 0
  let cy = 0
  to.forEach(([x, y]) => {
    cx += x
    cy += y
  })
  cx /= count
  cy /= count
  let spread = 0
  to.forEach(([x, y]) => {
    spread += Math.hypot(x - cx, y - cy)
  })
  spread /= count
  if (!(spread > 1e-9)) return null

  const ata = Array.from({ length: 8 }, () => Array(8).fill(0))
  const atb = Array(8).fill(0)
  const addRow = (row, value) => {
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) ata[i][j] += row[i] * row[j]
      atb[i] += row[i] * value
    }
  }
  from.forEach(([u, v], i) => {
    const x = (to[i][0] - cx) / spread
    const y = (to[i][1] - cy) / spread
    addRow([u, v, 1, 0, 0, 0, -x * u, -x * v], x)
    addRow([0, 0, 0, u, v, 1, -y * u, -y * v], y)
  })

  const h = solveLinear(ata, atb)
  if (!h || !h.every(Number.isFinite)) return null

  // Undo the shift and scale: H = T^-1 * H'.
  const [h0, h1, h2, h3, h4, h5, h6, h7] = h
  return [
    spread * h0 + cx * h6,
    spread * h1 + cx * h7,
    spread * h2 + cx,
    spread * h3 + cy * h6,
    spread * h4 + cy * h7,
    spread * h5 + cy,
    h6,
    h7,
    1,
  ]
}

// Maps one point. Returns [x, y], or null if the point maps to infinity.
export function applyHomography(h, [u, v]) {
  const w = h[6] * u + h[7] * v + h[8]
  if (Math.abs(w) < 1e-12) return null
  return [(h[0] * u + h[1] * v + h[2]) / w, (h[3] * u + h[4] * v + h[5]) / w]
}