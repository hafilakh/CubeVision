// Turns validator output into beginner-friendly guidance. No React here.
// It never changes the cube, never invents a fix, and never blames a
// sticker unless the validator could establish it.
import {
  CENTER_INDEX,
  FACE_IDS,
  FACE_NAMES,
  OPPOSITE,
} from './cubeValidator.js'

const GROUPS = [
  {
    id: 'incomplete',
    title: 'Not entered yet',
    description:
      'Fill these stickers first. Problems are checked once every sticker is in.',
  },
  {
    id: 'confirmed',
    title: 'Confirmed problems',
    description:
      'These pieces cannot exist on a real cube, so at least one sticker in each is wrong. CubeVision cannot tell which one.',
  },
  {
    id: 'related',
    title: 'Related pieces',
    description:
      'These pieces cannot all be right together, but CubeVision cannot say which one is wrong.',
  },
  {
    id: 'global',
    title: 'Whole-cube issues',
    description:
      'These affect the cube as a whole, so no single sticker is highlighted.',
  },
]

const COLOR_HINT =
  'Colors that are easy to mix up: red and orange, white and yellow, blue and green. Compare each corner and edge with your physical cube.'

// ---- Small helpers -------------------------------------------------------

const keyOf = (sticker) => `${sticker.face}${sticker.index}`

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function joinWords(words) {
  if (words.length <= 1) return words.join('')
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

// 'URF' -> 'Up-Right-Front'
function placeName(letters) {
  return letters
    .split('')
    .map((letter) => FACE_NAMES[letter])
    .join('-')
}

// 'UR' -> 'white-red', using the colors of this cube's centers.
function pieceColors(cube, letters) {
  return letters
    .split('')
    .map((letter) => cube[letter][CENTER_INDEX])
    .join('-')
}

function faceOfColor(cube, color) {
  return FACE_IDS.find((id) => cube[id][CENTER_INDEX] === color)
}

function findOppositePair(cube, colors) {
  for (let i = 0; i < colors.length; i++) {
    for (let j = i + 1; j < colors.length; j++) {
      const a = faceOfColor(cube, colors[i])
      const b = faceOfColor(cube, colors[j])
      if (a && b && OPPOSITE[a] === b) return [colors[i], colors[j]]
    }
  }
  return [colors[0], colors[1]]
}

// The face with the most stickers in the list (ties go to U, R, F, D, L, B order).
function mostCommonFace(stickers) {
  if (stickers.length === 0) return null
  const counts = {}
  stickers.forEach((sticker) => {
    counts[sticker.face] = (counts[sticker.face] || 0) + 1
  })
  let best = null
  FACE_IDS.forEach((id) => {
    if ((counts[id] || 0) > (best ? counts[best] : 0)) best = id
  })
  return best
}

// Every sticker of one color, across all faces (centers included).
export function getColorStickers(cube, color) {
  return FACE_IDS.flatMap((face) =>
    cube[face].flatMap((sticker, index) =>
      sticker === color ? [{ face, index }] : []
    )
  )
}

// ---- Plain-English text for each kind of diagnostic ---------------------

function describeImpossiblePiece(item, cube) {
  const kind = item.piece.kind
  const place = `${placeName(item.piece.name)} ${kind}`
  const shown = joinWords(item.colors)
  const unsure = `At least one of its ${item.stickers.length} stickers is entered wrongly, but CubeVision cannot tell which one.`

  if (item.reason === 'repeated-color') {
    return {
      title: `${capitalize(place)} repeats a color`,
      explanation: `A real ${kind} never shows the same color twice. This one shows ${shown}. ${unsure}`,
      hint: null,
    }
  }
  if (item.reason === 'opposite-colors') {
    const [a, b] = findOppositePair(cube, item.colors)
    return {
      title: `${capitalize(place)} mixes opposite colors`,
      explanation: `This ${kind} shows ${a} and ${b} together, but those colors are on opposite sides of the cube, so they can never touch. ${unsure}`,
      hint: null,
    }
  }
  if (item.reason === 'mirror-order') {
    return {
      title: `${capitalize(place)} has its colors in the wrong order`,
      explanation: `The colors ${shown} do belong together on a real ${kind}, but not arranged like this. Two of its stickers may be swapped. ${unsure}`,
      hint: null,
    }
  }
  return {
    title: `${capitalize(place)} cannot exist`,
    explanation: `${item.message} ${unsure}`,
    hint: null,
  }
}

function describe(item, cube) {
  switch (item.code) {
    case 'missing-stickers':
      return {
        title: `${FACE_NAMES[item.faces[0]]} face: ${plural(item.stickers.length, 'sticker')} left to enter`,
        explanation: 'Fill in the empty stickers (dashed outline) on this face.',
        hint: null,
      }
    case 'duplicate-center':
      return {
        title: 'Two faces share a center color',
        explanation: item.message,
        hint: null,
      }
    case 'color-count': {
      const need = item.expected - item.count
      const label = capitalize(item.color)
      const state =
        need > 0
          ? `${label} has ${item.count} of ${item.expected} stickers. ${need} more ${need === 1 ? 'is' : 'are'} needed, which means some other color has too many.`
          : `${label} has ${item.count} stickers, which is ${-need} too many. Some other color has too few.`
      return {
        title: `${label}: ${item.count} of ${item.expected} stickers`,
        explanation: `${state} The count includes the fixed center. The extra or missing stickers could be anywhere, so CubeVision cannot point at one. Select this item to see every ${item.color} sticker you entered.`,
        hint: null,
      }
    }
    case 'unknown-color':
      return { title: 'Unknown color', explanation: item.message, hint: null }
    case 'impossible-piece':
      return describeImpossiblePiece(item, cube)
    case 'duplicate-piece': {
      const colors = pieceColors(cube, item.piece.name)
      const places = joinWords(
        item.slots.map((slot) => `the ${placeName(slot)} ${item.piece.kind}`)
      )
      return {
        title: `The ${colors} ${item.piece.kind} appears ${item.times} times`,
        explanation: `It shows up at ${places}. A real cube has each piece exactly once, so at least one of these places is entered wrongly. CubeVision cannot tell which.`,
        hint: null,
      }
    }
    case 'missing-piece': {
      const colors = pieceColors(cube, item.piece.name)
      return {
        title: `The ${colors} ${item.piece.kind} is missing`,
        explanation: `A real cube has this ${item.piece.kind} exactly once, but none of the places you entered shows it. Some stickers are probably entered with the wrong color, and CubeVision cannot tell where.`,
        hint: null,
      }
    }
    case 'corner-twist':
      return {
        title: 'A corner looks twisted in place',
        explanation:
          'Every piece you entered is possible, but the corner twists do not add up. On a real cube you cannot twist a single corner on its own. This often means one corner has its three colors rotated, for example entered as white-green-red instead of white-red-green. CubeVision cannot tell which corner, so none is highlighted.',
        hint: COLOR_HINT,
      }
    case 'edge-flip':
      return {
        title: 'An edge looks flipped in place',
        explanation:
          'Every piece you entered is possible, but the edge flips do not add up. On a real cube you cannot flip a single edge on its own. This often means one edge has its two colors swapped between its two sides. CubeVision cannot tell which edge, so none is highlighted.',
        hint: COLOR_HINT,
      }
    case 'permutation-parity':
      return {
        title: 'Two pieces look swapped',
        explanation:
          'Every piece you entered is possible, but they are arranged in a way a real cube cannot reach, as if exactly two pieces were swapped. CubeVision cannot tell which two, so none is highlighted.',
        hint: COLOR_HINT,
      }
    default:
      return { title: item.message, explanation: item.message, hint: null }
  }
}

// ---- Headline and summary ------------------------------------------------

function summarize(result, items, lowerBound, startFaceId) {
  if (result.status === 'valid') {
    return {
      headline: 'Valid: every check passed',
      summary: 'The colors you entered could belong to a legal cube.',
    }
  }

  if (result.status === 'incomplete') {
    const total = items
      .filter((item) => item.code === 'missing-stickers')
      .reduce((sum, item) => sum + item.stickers.length, 0)
    return {
      headline: `Incomplete: ${plural(total, 'sticker')} still to enter`,
      summary:
        'Keep entering colors. Problems are checked once every sticker is filled in.',
    }
  }

  const failed = result.levels.find((level) => level.status === 'failed')

  if (failed && failed.id === 'counts') {
    const phrases = items
      .filter((item) => item.code === 'color-count')
      .map((item) => {
        const need = result.diagnostics.find((d) => d.id === item.id)
        const gap = need.expected - need.count
        const label = capitalize(item.color)
        return gap > 0 ? `${label} needs ${gap} more` : `${label} has ${-gap} too many`
      })
    return {
      headline: 'Color counts are off',
      summary:
        phrases.length > 0
          ? `${joinWords(phrases)}. CubeVision cannot tell which stickers are wrong, only that these counts do not match a real cube.`
          : items[0].explanation,
    }
  }

  if (failed && failed.id === 'pieces') {
    if (lowerBound > 0) {
      return {
        headline: `${plural(lowerBound, 'piece')} cannot exist on a real cube`,
        summary: [
          `Each one needs at least one changed sticker, so at least ${plural(lowerBound, 'sticker')} must change.`,
          startFaceId ? `Start with the ${FACE_NAMES[startFaceId]} face.` : '',
        ]
          .filter(Boolean)
          .join(' '),
      }
    }
    return {
      headline: 'Some pieces appear twice and others are missing',
      summary:
        'Every piece should appear exactly once. Compare the related pieces below with your physical cube.',
    }
  }

  return {
    headline: 'The pieces are possible, but the cube as a whole is not',
    summary:
      'Twists, flips or swaps do not add up the way they do on a real cube. No single sticker can be blamed, so none is highlighted.',
  }
}

// ---- Public API ----------------------------------------------------------

// cube: the entered cube. result: the output of validateCube(cube).
export function buildValidationGuidance(cube, result) {
  const items = result.diagnostics.map((d) => {
    const text = describe(d, cube)
    return {
      id: d.id,
      code: d.code,
      level: d.level,
      group: d.level === 'completeness' ? 'incomplete' : d.certainty,
      certainty: d.certainty,
      blame: d.blame,
      title: text.title,
      explanation: text.explanation,
      hint: text.hint,
      technical: d.message,
      faces: d.faces,
      stickers: d.stickers,
      color: d.color ?? null,
    }
  })

  const groups = GROUPS.map((group) => ({
    ...group,
    items: items.filter((item) => item.group === group.id),
  })).filter((group) => group.items.length > 0)

  const confirmedItems = items.filter((item) => item.group === 'confirmed')
  const confirmedMap = new Map()
  confirmedItems.forEach((item) =>
    item.stickers.forEach((s) => confirmedMap.set(keyOf(s), { face: s.face, index: s.index }))
  )
  const confirmedStickers = [...confirmedMap.values()]

  const faceIssues = Object.fromEntries(
    FACE_IDS.map((id) => [id, { confirmed: 0, related: 0, empty: 0 }])
  )
  items.forEach((item) => {
    if (item.group === 'incomplete') {
      faceIssues[item.faces[0]].empty += item.stickers.length
    } else if (item.group === 'confirmed' || item.group === 'related') {
      item.faces.forEach((face) => {
        faceIssues[face][item.group] += 1
      })
    }
  })

  const lowerBound = items.filter((item) => item.code === 'impossible-piece').length

  let startFaceId = mostCommonFace(confirmedStickers)
  if (!startFaceId) {
    startFaceId = mostCommonFace(
      items.filter((item) => item.group === 'incomplete').flatMap((item) => item.stickers)
    )
  }
  if (!startFaceId) {
    const firstRelated = items.find((item) => item.group === 'related')
    startFaceId = firstRelated ? firstRelated.faces[0] : null
  }

  const { headline, summary } = summarize(result, items, lowerBound, startFaceId)

  return {
    status: result.status,
    headline,
    summary,
    lowerBound,
    groups,
    confirmedStickers,
    faceIssues,
    startFaceId,
    levels: result.levels,
  }
}

// Which stickers to outline right now.
// Confirmed problems are always shown. A selected item adds its own stickers:
// 'related' for related pieces and for every sticker of a selected color count,
// 'empty' for a selected not-entered item. Confirmed wins when a sticker is in two lists.
export function getHighlights(guidance, cube, selectedId = null) {
  const confirmed = new Map()
  const related = new Map()
  const empty = new Map()
  const add = (bucket, stickers) =>
    stickers.forEach((s) => bucket.set(keyOf(s), { face: s.face, index: s.index }))

  add(confirmed, guidance.confirmedStickers)

  const selected = guidance.groups
    .flatMap((group) => group.items)
    .find((item) => item.id === selectedId)

  if (selected) {
    if (selected.code === 'color-count') {
      add(related, getColorStickers(cube, selected.color))
    } else if (selected.group === 'incomplete') {
      add(empty, selected.stickers)
    } else if (selected.group === 'confirmed') {
      add(confirmed, selected.stickers)
    } else if (selected.group === 'related') {
      add(related, selected.stickers)
    }
  }

  for (const key of confirmed.keys()) related.delete(key)

  return {
    confirmed: [...confirmed.values()],
    related: [...related.values()],
    empty: [...empty.values()],
  }
}