// Pure cube-validation logic. No React in this file.
//
// Cube format (same as CubeInput): { U: [9], R: [9], F: [9], D: [9], L: [9], B: [9] }
// Each face is 9 stickers, numbered 0-8 left to right, top to bottom,
// viewed from OUTSIDE the cube as in an unfolded net:
//   U: Back at top | D: Front at top | R, F, L, B: Up at top.
// A sticker is a color name, or null if not entered yet.
//
// Every problem is reported twice: as the plain sentence the UI has always
// shown (`message`), and as a diagnostic object the UI can point at.
// A diagnostic has: id, level, code, certainty, blame, message, faces,
// stickers ([{ face, index }]), piece (or null), plus a few code-specific fields.
//   certainty: 'confirmed' (a piece is known to be impossible),
//              'related'   (pieces that cannot all be right together),
//              'global'    (a whole-cube issue with no location)
//   blame:     'exact'  these stickers are the problem,
//              'one-of' at least one of these stickers is wrong, unknown which,
//              'none'   no sticker can be blamed

export const FACE_IDS = ['U', 'R', 'F', 'D', 'L', 'B']
export const FACE_NAMES = {
  U: 'Up',
  R: 'Right',
  F: 'Front',
  D: 'Down',
  L: 'Left',
  B: 'Back',
}
export const CENTER_INDEX = 4
export const STICKERS_PER_COLOR = 9
export const COLOR_NAMES = ['white', 'yellow', 'red', 'orange', 'blue', 'green']

// Which face touches each edge of a face's 3x3 grid (for the UI).
export const FACE_VIEWS = {
  U: { top: 'B', bottom: 'F', left: 'L', right: 'R' },
  R: { top: 'U', bottom: 'D', left: 'F', right: 'B' },
  F: { top: 'U', bottom: 'D', left: 'L', right: 'R' },
  D: { top: 'F', bottom: 'B', left: 'L', right: 'R' },
  L: { top: 'U', bottom: 'D', left: 'B', right: 'F' },
  B: { top: 'U', bottom: 'D', left: 'R', right: 'L' },
}

export const OPPOSITE = { U: 'D', D: 'U', F: 'B', B: 'F', R: 'L', L: 'R' }

// ---- Cubie tables --------------------------------------------------------
// Each slot lists [face, stickerIndex] pairs. Corner slots are in CLOCKWISE
// order, starting with the sticker on the U or D face.

const CORNER_SLOTS = [
  [['U', 8], ['R', 0], ['F', 2]], // URF
  [['U', 6], ['F', 0], ['L', 2]], // UFL
  [['U', 0], ['L', 0], ['B', 2]], // ULB
  [['U', 2], ['B', 0], ['R', 2]], // UBR
  [['D', 2], ['F', 8], ['R', 6]], // DFR
  [['D', 0], ['L', 8], ['F', 6]], // DLF
  [['D', 6], ['B', 8], ['L', 6]], // DBL
  [['D', 8], ['R', 8], ['B', 6]], // DRB
]

// The solved colors of each corner piece, in the same clockwise order.
const CORNER_COLORS = [
  ['U', 'R', 'F'],
  ['U', 'F', 'L'],
  ['U', 'L', 'B'],
  ['U', 'B', 'R'],
  ['D', 'F', 'R'],
  ['D', 'L', 'F'],
  ['D', 'B', 'L'],
  ['D', 'R', 'B'],
]

const EDGE_SLOTS = [
  [['U', 5], ['R', 1]], // UR
  [['U', 7], ['F', 1]], // UF
  [['U', 3], ['L', 1]], // UL
  [['U', 1], ['B', 1]], // UB
  [['D', 5], ['R', 7]], // DR
  [['D', 1], ['F', 7]], // DF
  [['D', 3], ['L', 7]], // DL
  [['D', 7], ['B', 7]], // DB
  [['F', 5], ['R', 3]], // FR
  [['F', 3], ['L', 5]], // FL
  [['B', 5], ['L', 3]], // BL
  [['B', 3], ['R', 5]], // BR
]

const EDGE_COLORS = [
  ['U', 'R'], ['U', 'F'], ['U', 'L'], ['U', 'B'],
  ['D', 'R'], ['D', 'F'], ['D', 'L'], ['D', 'B'],
  ['F', 'R'], ['F', 'L'], ['B', 'L'], ['B', 'R'],
]

const CORNER_NAMES = CORNER_COLORS.map((letters) => letters.join(''))
const EDGE_NAMES = EDGE_COLORS.map((letters) => letters.join(''))

// ---- Small helpers -------------------------------------------------------

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

// 'URF' -> 'Up-Right-Front'
function slotName(name) {
  return name
    .split('')
    .map((letter) => FACE_NAMES[letter])
    .join('-')
}

function permutationParity(permutation) {
  let inversions = 0
  for (let i = 0; i < permutation.length; i++) {
    for (let j = i + 1; j < permutation.length; j++) {
      if (permutation[i] > permutation[j]) inversions++
    }
  }
  return inversions % 2
}

// Builds a diagnostic with safe defaults for the fields most do not use.
function diagnostic(fields) {
  return { faces: [], stickers: [], piece: null, blame: 'none', ...fields }
}

function facesOf(stickers) {
  return [...new Set(stickers.map((sticker) => sticker.face))]
}

function stickersOfSlot(slot) {
  return slot.map(([face, index]) => ({ face, index }))
}

// ---- Level 1: completeness ----------------------------------------------

export function getMissingByFace(cube) {
  return FACE_IDS.map((id) => ({
    id,
    name: FACE_NAMES[id],
    count: cube[id].filter((sticker) => sticker === null).length,
  })).filter((face) => face.count > 0)
}

function completenessDiagnostics(cube) {
  return FACE_IDS.flatMap((id) => {
    const stickers = []
    cube[id].forEach((color, index) => {
      if (color === null) stickers.push({ face: id, index })
    })
    if (stickers.length === 0) return []
    return [
      diagnostic({
        id: `completeness:missing:${id}`,
        level: 'completeness',
        code: 'missing-stickers',
        certainty: 'confirmed',
        blame: 'exact',
        message: `${FACE_NAMES[id]} face: ${plural(stickers.length, 'sticker')} not entered yet.`,
        faces: [id],
        stickers,
      }),
    ]
  })
}

// ---- Level 2: color counts ----------------------------------------------

function countDiagnostics(cube) {
  const found = []

  const centerOwner = {}
  FACE_IDS.forEach((id) => {
    const color = cube[id][CENTER_INDEX]
    if (centerOwner[color]) {
      found.push(
        diagnostic({
          id: `counts:center:${centerOwner[color]}${id}`,
          level: 'counts',
          code: 'duplicate-center',
          certainty: 'global',
          message: `The ${FACE_NAMES[centerOwner[color]]} and ${FACE_NAMES[id]} faces both have a ${color} center. Each face needs its own color.`,
          faces: [centerOwner[color], id],
          color,
        })
      )
    } else {
      centerOwner[color] = id
    }
  })

  const allStickers = FACE_IDS.flatMap((id) => cube[id])
  COLOR_NAMES.forEach((color) => {
    const count = allStickers.filter((sticker) => sticker === color).length
    if (count !== STICKERS_PER_COLOR) {
      found.push(
        diagnostic({
          id: `counts:color:${color}`,
          level: 'counts',
          code: 'color-count',
          certainty: 'global',
          message: `${capitalize(color)} appears ${plural(count, 'time')} but should appear exactly ${STICKERS_PER_COLOR} times.`,
          color,
          count,
          expected: STICKERS_PER_COLOR,
        })
      )
    }
  })

  allStickers.forEach((sticker) => {
    if (!COLOR_NAMES.includes(sticker)) {
      found.push(
        diagnostic({
          id: `counts:unknown:${sticker}`,
          level: 'counts',
          code: 'unknown-color',
          certainty: 'global',
          message: `Unknown color "${sticker}" found.`,
          color: sticker,
        })
      )
    }
  })

  // Same de-duplication as before: identical messages are shown once.
  const seen = new Set()
  return found.filter((item) => {
    if (seen.has(item.message)) return false
    seen.add(item.message)
    return true
  })
}

// ---- Level 3: real pieces -----------------------------------------------

function identifyCorner(letters) {
  if (new Set(letters).size < 3) {
    return { error: 'a real corner never repeats a color', reason: 'repeated-color' }
  }
  const hasOpposite = letters.some((letter) => letters.includes(OPPOSITE[letter]))
  if (hasOpposite) {
    return {
      error: 'opposite-face colors (like white and yellow) can never share a corner',
      reason: 'opposite-colors',
    }
  }

  // Exactly one sticker is on the U or D face.
  const twist = letters.findIndex((letter) => letter === 'U' || letter === 'D')
  const ordered = [
    letters[twist],
    letters[(twist + 1) % 3],
    letters[(twist + 2) % 3],
  ]
  const piece = CORNER_COLORS.findIndex(
    (colors) => colors.join('') === ordered.join('')
  )
  if (piece === -1) {
    return {
      error: 'these colors are in a mirror-image order that no real corner has',
      reason: 'mirror-order',
    }
  }
  return { piece, twist }
}

function identifyEdge(letters) {
  const [first, second] = letters
  if (first === second) {
    return { error: 'a real edge never repeats a color', reason: 'repeated-color' }
  }
  if (OPPOSITE[first] === second) {
    return {
      error: 'opposite-face colors (like white and yellow) can never share an edge',
      reason: 'opposite-colors',
    }
  }
  const direct = EDGE_COLORS.findIndex(
    (colors) => colors[0] === first && colors[1] === second
  )
  if (direct !== -1) return { piece: direct, flip: 0 }

  const flipped = EDGE_COLORS.findIndex(
    (colors) => colors[0] === second && colors[1] === first
  )
  return { piece: flipped, flip: 1 }
}

function duplicateAndMissingDiagnostics(pieceAt, pieceNames, slots, kind, faceToColor) {
  const found = []
  pieceNames.forEach((name, piece) => {
    const positions = []
    pieceAt.forEach((placed, position) => {
      if (placed === piece) positions.push(position)
    })
    const times = positions.length
    const colors = name
      .split('')
      .map((letter) => faceToColor[letter])
      .join('-')

    if (times > 1) {
      const stickers = positions.flatMap((position) =>
        stickersOfSlot(slots[position])
      )
      found.push(
        diagnostic({
          id: `pieces:duplicate:${kind}:${name}`,
          level: 'pieces',
          code: 'duplicate-piece',
          certainty: 'related',
          blame: 'one-of',
          message: `The ${colors} ${kind} piece appears ${times} times (it should appear once).`,
          faces: facesOf(stickers),
          stickers,
          piece: { kind, name },
          slots: positions.map((position) => pieceNames[position]),
          times,
        })
      )
    }
    if (times === 0) {
      found.push(
        diagnostic({
          id: `pieces:missing:${kind}:${name}`,
          level: 'pieces',
          code: 'missing-piece',
          certainty: 'global',
          message: `The ${colors} ${kind} piece is missing.`,
          piece: { kind, name },
        })
      )
    }
  })
  return found
}

function analyzePieces(cube, colorToFace, faceToColor) {
  const diagnostics = []
  const cornerPiece = []
  const cornerTwist = []
  const edgePiece = []
  const edgeFlip = []

  CORNER_SLOTS.forEach((slots, position) => {
    const colors = slots.map(([face, index]) => cube[face][index])
    const letters = colors.map((color) => colorToFace[color])
    const found = identifyCorner(letters)
    if (found.error) {
      const stickers = stickersOfSlot(slots)
      diagnostics.push(
        diagnostic({
          id: `pieces:impossible:corner:${CORNER_NAMES[position]}`,
          level: 'pieces',
          code: 'impossible-piece',
          certainty: 'confirmed',
          blame: 'one-of',
          message: `The ${slotName(CORNER_NAMES[position])} corner shows ${colors.join(', ')}: ${found.error}.`,
          reason: found.reason,
          colors,
          faces: facesOf(stickers),
          stickers,
          piece: { kind: 'corner', name: CORNER_NAMES[position] },
        })
      )
    } else {
      cornerPiece[position] = found.piece
      cornerTwist[position] = found.twist
    }
  })

  EDGE_SLOTS.forEach((slots, position) => {
    const colors = slots.map(([face, index]) => cube[face][index])
    const letters = colors.map((color) => colorToFace[color])
    const found = identifyEdge(letters)
    if (found.error) {
      const stickers = stickersOfSlot(slots)
      diagnostics.push(
        diagnostic({
          id: `pieces:impossible:edge:${EDGE_NAMES[position]}`,
          level: 'pieces',
          code: 'impossible-piece',
          certainty: 'confirmed',
          blame: 'one-of',
          message: `The ${slotName(EDGE_NAMES[position])} edge shows ${colors.join(', ')}: ${found.error}.`,
          reason: found.reason,
          colors,
          faces: facesOf(stickers),
          stickers,
          piece: { kind: 'edge', name: EDGE_NAMES[position] },
        })
      )
    } else {
      edgePiece[position] = found.piece
      edgeFlip[position] = found.flip
    }
  })

  // Duplicates are only meaningful once every slot holds a real piece.
  if (diagnostics.length === 0) {
    diagnostics.push(
      ...duplicateAndMissingDiagnostics(cornerPiece, CORNER_NAMES, CORNER_SLOTS, 'corner', faceToColor),
      ...duplicateAndMissingDiagnostics(edgePiece, EDGE_NAMES, EDGE_SLOTS, 'edge', faceToColor)
    )
  }

  return { diagnostics, cornerPiece, cornerTwist, edgePiece, edgeFlip }
}

// ---- Level 4: orientation and permutation rules --------------------------
// These are properties of the whole cube. They cannot say which piece is
// responsible, so they are always 'global' with no stickers.

function parityDiagnostics({ cornerPiece, cornerTwist, edgePiece, edgeFlip }) {
  const found = []

  const twistTotal = cornerTwist.reduce((sum, twist) => sum + twist, 0)
  if (twistTotal % 3 !== 0) {
    found.push(
      diagnostic({
        id: 'parity:corner-twist',
        level: 'parity',
        code: 'corner-twist',
        certainty: 'global',
        message:
          'Corner twists do not cancel out. On a real cube you cannot twist a single corner on its own, so at least one corner is twisted in place.',
      })
    )
  }

  const flipTotal = edgeFlip.reduce((sum, flip) => sum + flip, 0)
  if (flipTotal % 2 !== 0) {
    found.push(
      diagnostic({
        id: 'parity:edge-flip',
        level: 'parity',
        code: 'edge-flip',
        certainty: 'global',
        message:
          'Edge flips do not cancel out. On a real cube you cannot flip a single edge on its own, so at least one edge is flipped in place.',
      })
    )
  }

  if (permutationParity(cornerPiece) !== permutationParity(edgePiece)) {
    found.push(
      diagnostic({
        id: 'parity:permutation',
        level: 'parity',
        code: 'permutation-parity',
        certainty: 'global',
        message:
          'Edges and corners are out of step. A real cube cannot have exactly two pieces swapped, so this usually means two pieces are swapped.',
      })
    )
  }

  return found
}

// ---- Public API ----------------------------------------------------------

const LEVEL_TITLES = [
  { id: 'completeness', title: 'All 48 editable stickers entered' },
  { id: 'counts', title: 'Exactly nine stickers of each color' },
  { id: 'pieces', title: 'Every edge and corner is a real piece, once each' },
  { id: 'parity', title: 'Twist, flip and swap rules' },
]

function buildResult(status, levelDiagnostics) {
  const levels = LEVEL_TITLES.map((level, i) => {
    const found = levelDiagnostics[i]
    let levelStatus = 'skipped'
    if (found) levelStatus = found.length === 0 ? 'passed' : 'failed'
    return {
      ...level,
      status: levelStatus,
      problems: (found || []).map((item) => item.message),
    }
  })
  return { status, levels, diagnostics: levelDiagnostics.flat() }
}

// Returns { status: 'incomplete' | 'invalid' | 'valid', levels: [...], diagnostics: [...] }.
// Levels run in order and stop at the first level that fails, because
// later levels give confusing results when earlier ones are broken.
export function validateCube(cube) {
  const completeness = completenessDiagnostics(cube)
  if (completeness.length > 0) return buildResult('incomplete', [completeness])

  const counts = countDiagnostics(cube)
  if (counts.length > 0) return buildResult('invalid', [[], counts])

  const colorToFace = {}
  const faceToColor = {}
  FACE_IDS.forEach((id) => {
    const color = cube[id][CENTER_INDEX]
    colorToFace[color] = id
    faceToColor[id] = color
  })

  const pieces = analyzePieces(cube, colorToFace, faceToColor)
  if (pieces.diagnostics.length > 0) {
    return buildResult('invalid', [[], [], pieces.diagnostics])
  }

  const parity = parityDiagnostics(pieces)
  if (parity.length > 0) return buildResult('invalid', [[], [], [], parity])

  return buildResult('valid', [[], [], [], []])
}