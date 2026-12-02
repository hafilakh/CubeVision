// Pure playback logic for the solution. No React, no Three.js.
// The cube for any step is always calculated from the ORIGINAL entered cube
// plus the first N moves, so it can never drift or be left half-changed.
import { applyMove } from './cubeMoves.js'

const MOVE_PATTERN = /^([URFDLB])(['2])?$/

const FACE_LETTERS = ['U', 'R', 'F', 'D', 'L', 'B']

// All 18 standard moves: R, R', R2 for each of the six faces.
export const ALL_MOVES = FACE_LETTERS.flatMap((face) => [
  face,
  `${face}'`,
  `${face}2`,
])

export const SPEEDS = [0.5, 1, 1.5, 2]
export const DEFAULT_SPEED = 1
export const BASE_MOVE_MS = 600

export function isValidMove(move) {
  return typeof move === 'string' && MOVE_PATTERN.test(move)
}

// "R'" -> { face: 'R', quarterTurns: 1, clockwise: false }
// For a half turn, direction does not matter, so clockwise is true.
export function parseMove(move) {
  const match = typeof move === 'string' ? MOVE_PATTERN.exec(move) : null
  if (!match) throw new Error(`Unknown move "${move}".`)
  const [, face, suffix] = match
  return {
    face,
    quarterTurns: suffix === '2' ? 2 : 1,
    clockwise: suffix !== "'",
  }
}

// The move that undoes the given move: R <-> R', and R2 undoes itself.
export function invertMove(move) {
  const { face } = parseMove(move)
  if (move.endsWith("'")) return face
  if (move.endsWith('2')) return move
  return `${face}'`
}

// The cube after the first `step` moves. Never changes startCube.
export function getCubeAtStep(startCube, moves, step) {
  if (!Number.isInteger(step) || step < 0 || step > moves.length) {
    throw new RangeError(
      `Step ${step} is outside 0 to ${moves.length}.`
    )
  }
  let cube = startCube
  for (let i = 0; i < step; i++) {
    parseMove(moves[i]) // rejects unknown moves with a clear message
    cube = applyMove(cube, moves[i])
  }
  return cube
}

// All states at once: states[k] is the cube after k moves.
export function buildStates(startCube, moves) {
  const states = [startCube]
  moves.forEach((move) => {
    parseMove(move)
    states.push(applyMove(states[states.length - 1], move))
  })
  return states
}

// How long one move animation lasts. Reduced motion means "instant".
export function getMoveDuration(speed = DEFAULT_SPEED, reducedMotion = false) {
  if (reducedMotion) return 0
  const safeSpeed = SPEEDS.includes(speed) ? speed : DEFAULT_SPEED
  return Math.round(BASE_MOVE_MS / safeSpeed)
}

// ---- Playback state ----
// step = how many moves have been played (0 = original cube).
export function createPlaybackState(moveCount, speed = DEFAULT_SPEED) {
  return {
    moveCount,
    step: 0,
    playing: false,
    speed: SPEEDS.includes(speed) ? speed : DEFAULT_SPEED,
  }
}

// Actions: play, pause, toggle, next, previous, advance, reset, setSpeed.
//   next / previous  = manual stepping, always pauses playback
//   advance          = automatic step while playing; ignored if not playing,
//                      so a late timer can never move a paused playback
export function playbackReducer(state, action) {
  switch (action.type) {
    case 'play': {
      if (state.moveCount === 0 || state.playing) return state
      // Pressing Play at the very end starts again from the beginning.
      const step = state.step >= state.moveCount ? 0 : state.step
      return { ...state, step, playing: true }
    }
    case 'pause':
      return state.playing ? { ...state, playing: false } : state
    case 'toggle':
      return playbackReducer(state, {
        type: state.playing ? 'pause' : 'play',
      })
    case 'next': {
      if (state.step >= state.moveCount) return state
      return { ...state, step: state.step + 1, playing: false }
    }
    case 'previous': {
      if (state.step <= 0) return state
      return { ...state, step: state.step - 1, playing: false }
    }
    case 'advance': {
      if (!state.playing || state.step >= state.moveCount) return state
      const step = state.step + 1
      return { ...state, step, playing: step < state.moveCount }
    }
    case 'reset':
      return { ...state, step: 0, playing: false }
    case 'setSpeed':
      return SPEEDS.includes(action.speed)
        ? { ...state, speed: action.speed }
        : state
    default:
      return state
  }
}