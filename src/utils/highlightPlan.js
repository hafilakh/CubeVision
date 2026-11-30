// Pure helpers for 3D validation highlights. No React or Three.js here.
// Deliberately does NOT import cubeLayout.js, so the main bundle stays
// separate from the lazy-loaded 3D code. A test checks FACE_NORMALS against
// the real layout.
import { FACE_IDS } from './cubeValidator.js'

// The direction each face points (x right, y up, z toward the viewer).
const FACE_NORMALS = {
  U: [0, 1, 0],
  R: [1, 0, 0],
  F: [0, 0, 1],
  D: [0, -1, 0],
  L: [-1, 0, 0],
  B: [0, 0, -1],
}

const DEFAULT_HOME = [5, 4.3, 6]

// A sticker ({ face, index }) to its position in the 54-sticker list
// (U, R, F, D, L, B order, nine per face). Returns -1 if invalid.
export function stickerToFlatIndex(face, index) {
  const faceNumber = FACE_IDS.indexOf(face)
  if (faceNumber === -1 || !Number.isInteger(index) || index < 0 || index > 8) {
    return -1
  }
  return faceNumber * 9 + index
}

// Turns getHighlights() output into 54 styles:
// 'confirmed' | 'related' | 'empty' | null.
// If a sticker is in more than one list, confirmed wins, then related.
export function buildHighlightStyles(highlights) {
  const styles = Array(54).fill(null)
  if (!highlights) return styles

  const apply = (stickers, style) => {
    ;(stickers || []).forEach(({ face, index }) => {
      const flat = stickerToFlatIndex(face, index)
      if (flat !== -1 && styles[flat] === null) styles[flat] = style
    })
  }
  apply(highlights.confirmed, 'confirmed')
  apply(highlights.related, 'related')
  apply(highlights.empty, 'empty')
  return styles
}

// The direction from the cube to a camera that looks at a face, tilted a
// little toward the usual starting angle so the view stays natural.
// Returns a unit vector, or null for an unknown face.
export function focusDirection(faceId, home = DEFAULT_HOME) {
  const normal = FACE_NORMALS[faceId]
  if (!normal) return null
  const homeLength = Math.hypot(...home)
  const tilted = normal.map((value, i) => value + (0.35 * home[i]) / homeLength)
  const length = Math.hypot(...tilted)
  return tilted.map((value) => value / length)
}