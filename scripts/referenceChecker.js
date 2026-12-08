// Independent reference for cube legality. Used only by diagnostics and
// tests; the app does not import it.
//
// It does NOT reuse cubeValidator.js. The slot tables are derived below from
// 3D geometry, and permutation parity is counted by cycles instead of
// inversions, so a mistake in the app's tables cannot hide here.
//
// Cube format: { U: [9], R: [9], F: [9], D: [9], L: [9], B: [9] } of color names.
// Coordinates: x right, y up, z toward the viewer. Net layout, seen from
// outside the cube: U has Back at the top, D has Front at the top, and
// R, F, L, B have Up at the top. Stickers 0-8 run left to right, top to bottom.

export const FACES = ['U', 'R', 'F', 'D', 'L', 'B']

// n = direction the face points, top / right = directions in its 3x3 grid.
const BASIS = {
  U: { n: [0, 1, 0], top: [0, 0, -1], right: [1, 0, 0] },
  D: { n: [0, -1, 0], top: [0, 0, 1], right: [1, 0, 0] },
  F: { n: [0, 0, 1], top: [0, 1, 0], right: [1, 0, 0] },
  B: { n: [0, 0, -1], top: [0, 1, 0], right: [-1, 0, 0] },
  R: { n: [1, 0, 0], top: [0, 1, 0], right: [0, 0, -1] },
  L: { n: [-1, 0, 0], top: [0, 1, 0], right: [0, 0, 1] },
}

const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const toSlot = (sticker) => ({ face: sticker.face, index: sticker.index })
const slotName = (slot) => slot.map((s) => s.face).join('')
const sortKey = (letters) => [...letters].sort().join('')

// All 54 stickers with their cubie position (each coordinate -1, 0 or 1).
const STICKERS = FACES.flatMap((face) => {
  const { n, top, right } = BASIS[face]
  return Array.from({ length: 9 }, (_, index) => {
    const col = (index % 3) - 1
    const row = Math.floor(index / 3) - 1
    const pos = n.map((v, i) => v + col * right[i] - row * top[i])
    return { face, index, pos, normal: n }
  })
})

const cubies = new Map()
for (const sticker of STICKERS) {
  const k = sticker.pos.join(',')
  if (!cubies.has(k)) cubies.set(k, [])
  cubies.get(k).push(sticker)
}
const cubieList = [...cubies.values()]

// Corner slots: first sticker on U/D, then the other two clockwise
// as seen from outside the corner.
export const CORNER_SLOTS = cubieList
  .filter((stickers) => stickers.length === 3)
  .map((stickers) => {
    const p = stickers[0].pos
    const first = stickers.find((s) => s.normal[1] !== 0)
    const [a, b] = stickers.filter((s) => s !== first)
    const clockwise = dot(cross(first.normal, a.normal), p) < 0
    return (clockwise ? [first, a, b] : [first, b, a]).map(toSlot)
  })

// Edge slots: first sticker on U/D if the edge touches U or D, else on F/B.
const rank = (s) => (s.normal[1] !== 0 ? 0 : s.normal[2] !== 0 ? 1 : 2)
export const EDGE_SLOTS = cubieList
  .filter((stickers) => stickers.length === 2)
  .map((stickers) =>
    [...stickers].sort((a, b) => rank(a) - rank(b)).map(toSlot)
  )

const homeCorner = new Map(
  CORNER_SLOTS.map((slot, i) => [sortKey(slot.map((s) => s.face)), i])
)
const homeEdge = new Map(
  EDGE_SLOTS.map((slot, i) => [sortKey(slot.map((s) => s.face)), i])
)

// Parity of a permutation by counting cycles: (size - cycles) mod 2.
function parityByCycles(permutation) {
  const seen = new Array(permutation.length).fill(false)
  let cycles = 0
  permutation.forEach((_, start) => {
    if (seen[start]) return
    cycles++
    for (let at = start; !seen[at]; at = permutation[at]) seen[at] = true
  })
  return (permutation.length - cycles) % 2
}

// Full legality report for a complete cube.
export function analyze(cube) {
  const report = {
    legal: false,
    problems: [],
    corners: [],
    edges: [],
    twistSum: null,
    flipSum: null,
    cornerParity: null,
    edgeParity: null,
  }

  const letterOf = {}
  for (const face of FACES) {
    const color = cube[face][4]
    if (color == null || letterOf[color]) {
      report.problems.push(`Face ${face} has a missing or repeated center color.`)
    } else {
      letterOf[color] = face
    }
  }
  if (report.problems.length > 0) return report
  for (const face of FACES) {
    for (const color of cube[face]) {
      if (letterOf[color] === undefined) {
        report.problems.push(`Sticker color "${color}" matches no center.`)
        return report
      }
    }
  }

  const read = (slot) => slot.map((s) => letterOf[cube[s.face][s.index]])
  const colorsOf = (slot) => slot.map((s) => cube[s.face][s.index])
  const cornerPerm = []
  const edgePerm = []
  let twistSum = 0
  let flipSum = 0

  CORNER_SLOTS.forEach((slot, position) => {
    const letters = read(slot)
    const entry = { slot: slotName(slot), colors: colorsOf(slot), piece: null, twist: null }
    const home = homeCorner.get(sortKey(letters))
    if (home === undefined) {
      report.problems.push(
        `Corner slot ${entry.slot} shows ${entry.colors.join(', ')}, which is not a real corner.`
      )
    } else {
      const t = letters.findIndex((l) => l === 'U' || l === 'D')
      const rotated = [0, 1, 2].map((k) => letters[(t + k) % 3])
      if (rotated.join('') !== slotName(CORNER_SLOTS[home])) {
        report.problems.push(
          `Corner slot ${entry.slot} shows ${entry.colors.join(', ')} in a mirror-image order no real corner has.`
        )
      } else {
        entry.piece = slotName(CORNER_SLOTS[home])
        entry.twist = t
        cornerPerm[position] = home
        twistSum += t
      }
    }
    report.corners.push(entry)
  })

  EDGE_SLOTS.forEach((slot, position) => {
    const letters = read(slot)
    const entry = { slot: slotName(slot), colors: colorsOf(slot), piece: null, flip: null }
    const home = homeEdge.get(sortKey(letters))
    if (home === undefined) {
      report.problems.push(
        `Edge slot ${entry.slot} shows ${entry.colors.join(', ')}, which is not a real edge.`
      )
    } else {
      const flip = letters[0] === EDGE_SLOTS[home][0].face ? 0 : 1
      entry.piece = slotName(EDGE_SLOTS[home])
      entry.flip = flip
      edgePerm[position] = home
      flipSum += flip
    }
    report.edges.push(entry)
  })

  report.twistSum = twistSum
  report.flipSum = flipSum
  if (report.problems.length > 0) return report

  if (new Set(cornerPerm).size !== 8) {
    report.problems.push('Some corner piece appears more than once.')
  }
  if (new Set(edgePerm).size !== 12) {
    report.problems.push('Some edge piece appears more than once.')
  }
  if (report.problems.length > 0) return report

  report.cornerParity = parityByCycles(cornerPerm)
  report.edgeParity = parityByCycles(edgePerm)
  if (twistSum % 3 !== 0) {
    report.problems.push(`Corner twists add up to ${twistSum}; they must add up to a multiple of 3.`)
  }
  if (flipSum % 2 !== 0) {
    report.problems.push(`Edge flips add up to ${flipSum}; they must add up to an even number.`)
  }
  if (report.cornerParity !== report.edgeParity) {
    report.problems.push('Corner and edge permutation parity do not match.')
  }
  report.legal = report.problems.length === 0
  return report
}

// ---- Helpers that deliberately damage a cube (for tests and diagnosis) ----

export function clone(cube) {
  return Object.fromEntries(
    Object.entries(cube).map(([face, stickers]) => [face, [...stickers]])
  )
}

// Rotates the three stickers of one corner slot. direction: 1 or -1.
export function twistCorner(cube, slotIndex, direction = 1) {
  const next = clone(cube)
  const slot = CORNER_SLOTS[slotIndex]
  const colors = slot.map((s) => cube[s.face][s.index])
  slot.forEach((s, i) => {
    next[s.face][s.index] = colors[(i + (direction === 1 ? 1 : 2)) % 3]
  })
  return next
}

// Swaps the two stickers of one edge slot.
export function flipEdge(cube, slotIndex) {
  const next = clone(cube)
  const [a, b] = EDGE_SLOTS[slotIndex]
  next[a.face][a.index] = cube[b.face][b.index]
  next[b.face][b.index] = cube[a.face][a.index]
  return next
}

// Swaps the contents of two corner slots (or two edge slots).
export function swapSlots(cube, kind, i, j) {
  const slots = kind === 'corner' ? CORNER_SLOTS : EDGE_SLOTS
  const next = clone(cube)
  slots[i].forEach((a, k) => {
    const b = slots[j][k]
    next[a.face][a.index] = cube[b.face][b.index]
    next[b.face][b.index] = cube[a.face][a.index]
  })
  return next
}