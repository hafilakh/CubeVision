import test from 'node:test'
import assert from 'node:assert/strict'
import { applyMove, applyMoves, createSolvedCube, scrambleMoves } from './cubeMoves.js'
import {
  ALL_MOVES,
  buildStates,
  createPlaybackState,
  getCubeAtStep,
  getMoveDuration,
  invertMove,
  isValidMove,
  parseMove,
  playbackReducer,
} from './solutionPlayback.js'

const COLORS = {
  U: 'white',
  R: 'red',
  F: 'green',
  D: 'yellow',
  L: 'orange',
  B: 'blue',
}
const solved = createSolvedCube(COLORS)

// A known scramble, and the solution that undoes it.
const scramble = scrambleMoves(12, 7)
const scrambled = applyMoves(solved, scramble)
const solution = [...scramble].reverse().map(invertMove)

test('there are exactly 18 valid moves', () => {
  assert.equal(ALL_MOVES.length, 18)
  assert.equal(new Set(ALL_MOVES).size, 18)
  ALL_MOVES.forEach((move) => assert.ok(isValidMove(move), move))
})

test('invalid moves are rejected', () => {
  for (const bad of ['X', 'R3', "R2'", 'r', '', "'R", null, undefined]) {
    assert.equal(isValidMove(bad), false, String(bad))
    assert.throws(() => parseMove(bad))
  }
})

test('parseMove reads face, size and direction', () => {
  assert.deepEqual(parseMove('R'), { face: 'R', quarterTurns: 1, clockwise: true })
  assert.deepEqual(parseMove("U'"), { face: 'U', quarterTurns: 1, clockwise: false })
  assert.deepEqual(parseMove('F2'), { face: 'F', quarterTurns: 2, clockwise: true })
})

test('invertMove flips direction and is its own opposite', () => {
  assert.equal(invertMove('R'), "R'")
  assert.equal(invertMove("R'"), 'R')
  assert.equal(invertMove('R2'), 'R2')
  ALL_MOVES.forEach((move) => assert.equal(invertMove(invertMove(move)), move))
})

test('every move followed by its inverse restores the cube', () => {
  ALL_MOVES.forEach((move) => {
    const after = applyMove(scrambled, move)
    assert.deepEqual(applyMove(after, invertMove(move)), scrambled, move)
  })
})

test('a double turn equals two quarter turns', () => {
  FACES_TO_CHECK.forEach((face) => {
    assert.deepEqual(
      applyMove(scrambled, `${face}2`),
      applyMove(applyMove(scrambled, face), face)
    )
  })
})
const FACES_TO_CHECK = ['U', 'R', 'F', 'D', 'L', 'B']

test('step 0 is the original cube and the last step is solved', () => {
  assert.deepEqual(getCubeAtStep(scrambled, solution, 0), scrambled)
  assert.deepEqual(getCubeAtStep(scrambled, solution, solution.length), solved)
})

test('getCubeAtStep never changes the original cube', () => {
  const copy = structuredClone(scrambled)
  getCubeAtStep(scrambled, solution, solution.length)
  buildStates(scrambled, solution)
  assert.deepEqual(scrambled, copy)
})

test('getCubeAtStep matches playing the moves one by one', () => {
  let cube = scrambled
  for (let step = 0; step <= solution.length; step++) {
    assert.deepEqual(getCubeAtStep(scrambled, solution, step), cube, `step ${step}`)
    if (step < solution.length) cube = applyMove(cube, solution[step])
  }
})

test('stepping backward undoes each move exactly', () => {
  const states = buildStates(scrambled, solution)
  assert.equal(states.length, solution.length + 1)
  solution.forEach((move, k) => {
    assert.deepEqual(applyMove(states[k + 1], invertMove(move)), states[k], `step ${k}`)
  })
})

test('getCubeAtStep rejects steps out of range and unknown moves', () => {
  assert.throws(() => getCubeAtStep(scrambled, solution, -1), RangeError)
  assert.throws(() => getCubeAtStep(scrambled, solution, solution.length + 1), RangeError)
  assert.throws(() => getCubeAtStep(scrambled, solution, 1.5), RangeError)
  assert.throws(() => getCubeAtStep(solved, ['Q'], 1))
})

test('an empty solution has one state: the original cube', () => {
  assert.deepEqual(buildStates(solved, []), [solved])
  assert.deepEqual(getCubeAtStep(solved, [], 0), solved)
})

test('move duration follows speed and reduced motion', () => {
  assert.equal(getMoveDuration(1), 600)
  assert.equal(getMoveDuration(2), 300)
  assert.equal(getMoveDuration(0.5), 1200)
  assert.equal(getMoveDuration(1, true), 0)
  assert.equal(getMoveDuration(99), 600) // unknown speed falls back
})

test('a new playback state starts at step 0, paused', () => {
  assert.deepEqual(createPlaybackState(3), {
    moveCount: 3,
    step: 0,
    playing: false,
    speed: 1,
  })
})

test('play, advance and finish stops automatically at the end', () => {
  let state = playbackReducer(createPlaybackState(3), { type: 'play' })
  assert.equal(state.playing, true)
  state = playbackReducer(state, { type: 'advance' })
  state = playbackReducer(state, { type: 'advance' })
  assert.deepEqual([state.step, state.playing], [2, true])
  state = playbackReducer(state, { type: 'advance' })
  assert.deepEqual([state.step, state.playing], [3, false])
})

test('advance is ignored while paused (late timers are harmless)', () => {
  const state = createPlaybackState(3)
  assert.equal(playbackReducer(state, { type: 'advance' }), state)
})

test('manual next and previous pause playback and stay in range', () => {
  let state = playbackReducer(createPlaybackState(2), { type: 'play' })
  state = playbackReducer(state, { type: 'next' })
  assert.deepEqual([state.step, state.playing], [1, false])
  state = playbackReducer(state, { type: 'next' })
  assert.equal(state.step, 2)
  assert.equal(playbackReducer(state, { type: 'next' }), state)
  state = playbackReducer(state, { type: 'previous' })
  state = playbackReducer(state, { type: 'previous' })
  assert.equal(state.step, 0)
  assert.equal(playbackReducer(state, { type: 'previous' }), state)
})

test('play at the end restarts from the beginning', () => {
  const atEnd = { ...createPlaybackState(3), step: 3 }
  const state = playbackReducer(atEnd, { type: 'play' })
  assert.deepEqual([state.step, state.playing], [0, true])
})

test('play does nothing when there are no moves', () => {
  const state = createPlaybackState(0)
  assert.equal(playbackReducer(state, { type: 'play' }), state)
})

test('toggle switches between play and pause', () => {
  let state = playbackReducer(createPlaybackState(3), { type: 'toggle' })
  assert.equal(state.playing, true)
  state = playbackReducer(state, { type: 'toggle' })
  assert.equal(state.playing, false)
})

test('reset returns to step 0, paused, and keeps the speed', () => {
  let state = playbackReducer(createPlaybackState(3), { type: 'setSpeed', speed: 2 })
  state = playbackReducer(state, { type: 'play' })
  state = playbackReducer(state, { type: 'advance' })
  state = playbackReducer(state, { type: 'reset' })
  assert.deepEqual([state.step, state.playing, state.speed], [0, false, 2])
})

test('invalid speeds and unknown actions are ignored', () => {
  const state = createPlaybackState(3)
  assert.equal(playbackReducer(state, { type: 'setSpeed', speed: 7 }), state)
  assert.equal(playbackReducer(state, { type: 'nope' }), state)
})

test('changing speed while playing keeps step and playing state', () => {
  let state = playbackReducer(createPlaybackState(4), { type: 'play' })
  state = playbackReducer(state, { type: 'advance' })
  state = playbackReducer(state, { type: 'setSpeed', speed: 2 })
  assert.deepEqual([state.step, state.playing, state.speed], [1, true, 2])
})

test('reset while playing stops playback, and a late advance is ignored', () => {
  let state = playbackReducer(createPlaybackState(4), { type: 'play' })
  state = playbackReducer(state, { type: 'advance' })
  state = playbackReducer(state, { type: 'reset' })
  assert.deepEqual([state.step, state.playing], [0, false])
  assert.equal(playbackReducer(state, { type: 'advance' }), state)
})

test('rapid next and previous never leave the valid range', () => {
  const actions = [
    'next', 'next', 'previous', 'next', 'next', 'next', 'next', 'next',
    'previous', 'previous', 'previous', 'previous', 'previous', 'previous',
    'previous', 'previous',
  ]
  let state = createPlaybackState(5)
  for (const type of actions) {
    state = playbackReducer(state, { type })
    assert.ok(state.step >= 0 && state.step <= 5, `step ${state.step}`)
    assert.equal(state.playing, false)
  }
})

test('every move changes a solved cube and four quarter turns restore it', () => {
  ALL_MOVES.forEach((move) => {
    assert.notDeepEqual(applyMove(solved, move), solved, move)
  })
  ;['U', 'R', 'F', 'D', 'L', 'B'].forEach((face) => {
    let cube = solved
    for (let i = 0; i < 4; i++) cube = applyMove(cube, face)
    assert.deepEqual(cube, solved, face)
  })
})

test('all 18 moves give 18 different cubes from a solved cube', () => {
  const results = new Set(
    ALL_MOVES.map((move) => JSON.stringify(applyMove(solved, move)))
  )
  assert.equal(results.size, 18)
})

test('playing forward then backward returns to the original cube', () => {
  let cube = scrambled
  solution.forEach((move) => {
    cube = applyMove(cube, move)
  })
  for (let i = solution.length - 1; i >= 0; i--) {
    cube = applyMove(cube, invertMove(solution[i]))
  }
  assert.deepEqual(cube, scrambled)
})

test('an empty solution cannot be played', () => {
  let state = createPlaybackState(0)
  for (const type of ['play', 'next', 'previous', 'advance', 'toggle']) {
    state = playbackReducer(state, { type })
    assert.deepEqual([state.step, state.playing], [0, false], type)
  }
})