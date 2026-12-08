import {
  buildHighlightStyles,
  stickerToFlatIndex,
} from '../utils/highlightPlan'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  SPEEDS,
  createPlaybackState,
  getCubeAtStep,
  getMoveDuration,
  invertMove,
  playbackReducer,
} from '../utils/solutionPlayback'
import { solveCubeAsync, warmUpSolver } from '../utils/solveCubeAsync'
import CubeViewer from './CubeViewer'
import {
  FACE_NAMES,
  FACE_VIEWS,
  getMissingByFace,
  validateCube,
} from '../utils/cubeValidator'
import { describeMove } from '../utils/describeMove'
import {
  buildValidationGuidance,
  getHighlights,
} from '../utils/validationGuidance'

const CENTER_INDEX = 4
const EDITABLE_PER_FACE = 8
const STICKERS_PER_COLOR = 9
const EMPTY_MOVES = []

const COLORS = [
  { name: 'white', label: 'White' },
  { name: 'yellow', label: 'Yellow' },
  { name: 'red', label: 'Red' },
  { name: 'orange', label: 'Orange' },
  { name: 'blue', label: 'Blue' },
  { name: 'green', label: 'Green' },
]

// Face-to-color mapping. To use a different orientation, edit the
// `color` values here. Each face needs a different, valid color name.
const FACES = [
  { id: 'U', name: 'Up', color: 'white' },
  { id: 'D', name: 'Down', color: 'yellow' },
  { id: 'F', name: 'Front', color: 'green' },
  { id: 'B', name: 'Back', color: 'blue' },
  { id: 'R', name: 'Right', color: 'red' },
  { id: 'L', name: 'Left', color: 'orange' },
]

const TOTAL_EDITABLE = FACES.length * EDITABLE_PER_FACE

const LEVEL_STATUS_TEXT = {
  passed: 'Passed',
  failed: 'Failed',
  skipped: 'Not checked',
}

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function createEmptyFace(centerColor) {
  const face = Array(9).fill(null)
  face[CENTER_INDEX] = centerColor
  return face
}

function createEmptyCube() {
  return Object.fromEntries(
    FACES.map((face) => [face.id, createEmptyFace(face.color)])
  )
}

function getColorLabel(name) {
  const match = COLORS.find((color) => color.name === name)
  return match ? match.label : name
}

function countColored(stickers) {
  return stickers.filter(
    (color, index) => index !== CENTER_INDEX && color !== null
  ).length
}

function describeSticker(faceName, index, color) {
  const row = Math.floor(index / 3) + 1
  const column = (index % 3) + 1
  const state = color ? getColorLabel(color) : 'empty'
  const locked = index === CENTER_INDEX ? ', center, locked' : ''
  return `${faceName} face, row ${row}, column ${column}: ${state}${locked}`
}

// { U: 'white', R: 'red', ... } read from the six fixed centers.
function getCenterColors(cube) {
  return Object.fromEntries(
    FACES.map((face) => [
      face.id,
      getColorLabel(cube[face.id][CENTER_INDEX]).toLowerCase(),
    ])
  )
}
// True for the "corner twists do not cancel out" diagnostic.
function isTwistIssue(item) {
  return item.code === 'corner-twist' || String(item.id).includes('corner-twist')
}
// Turns guidance.groups into [{ id, title, items }], skipping empty groups.
function normalizeGroups(guidance) {
  if (!guidance || !guidance.groups) return []
  const entries = Array.isArray(guidance.groups)
    ? guidance.groups.map((group, i) => [group.id ?? `group-${i}`, group])
    : Object.entries(guidance.groups)

  return entries
    .map(([key, group]) => {
      const isList = Array.isArray(group)
      return {
        id: key,
        title: isList ? key : (group.title ?? group.label ?? key),
        items: isList ? group : (group.items ?? group.issues ?? []),
      }
    })
    .filter((group) => group.items.length > 0)
}

function CubeInput() {
  // All six faces live in one object: { U: [9], D: [9], F: [9], ... }
  const [cube, setCube] = useState(createEmptyCube)
  const [selectedFaceId, setSelectedFaceId] = useState(FACES[0].id)
  const [selectedColor, setSelectedColor] = useState('red')
  // Each entry: { cube: <whole cube before an action>, faceId: <face it changed> }
  const [history, setHistory] = useState([])
  // Turns on after the first manual check. From then on, validation and
  // guidance are recalculated automatically whenever the cube changes.
  const [validationEnabled, setValidationEnabled] = useState(false)
  const [selectedIssueId, setSelectedIssueId] = useState(null)
  const [focusRequest, setFocusRequest] = useState(null)
  // { cube: <the cube being solved>, status: 'loading' | 'done' | 'failed',
  //   outcome?: <solver output>, message?: <text> }
  const [solution, setSolution] = useState(null)
  const confirmRef = useRef(null)
  // Solution playback. The entered cube is never changed by playback.
  const [playback, setPlayback] = useState(() => createPlaybackState(0))
  const [playbackFor, setPlaybackFor] = useState(EMPTY_MOVES)
  const [moveRequest, setMoveRequest] = useState(null)
  const [animating, setAnimating] = useState(false)
  const pendingRef = useRef(null) // { nonce, kind: 'forward' | 'back' }
  const nonceRef = useRef(0)
  const stepsRef = useRef(null) // the scrollable written-steps list

  // Everything below is calculated from state, never stored separately.
  const selectedFace = FACES.find((face) => face.id === selectedFaceId)
  const stickers = cube[selectedFaceId]
  const faceCount = countColored(stickers)
  const totalCount = FACES.reduce(
    (sum, face) => sum + countColored(cube[face.id]),
    0
  )
  const allStickers = FACES.flatMap((face) => cube[face.id])
  const colorCounts = COLORS.map((color) => ({
    ...color,
    count: allStickers.filter((sticker) => sticker === color.name).length,
  }))
  const overfilled = colorCounts.filter(
    (color) => color.count > STICKERS_PER_COLOR
  )

  const missingByFace = getMissingByFace(cube)
  const isComplete = missingByFace.length === 0
  // Automatically validate after the first manual check.
  const result = validationEnabled ? validateCube(cube) : null
  const guidance = result ? buildValidationGuidance(cube, result) : null

  const guidanceGroups = normalizeGroups(guidance)
  const guidanceItems = guidanceGroups.flatMap((group) => group.items)
  // A selection only counts while that diagnostic still exists.
  const activeIssueId = guidanceItems.some((item) => item.id === selectedIssueId)
    ? selectedIssueId
    : null

  const highlights = guidance
    ? getHighlights(guidance, cube, activeIssueId)
    : null
  const highlightStyles = buildHighlightStyles(highlights)

  // Same idea for solutions. A solver answer that arrives after the cube
  // changed is stored, but never shown, because its cube no longer matches.
  const solveEntry = solution && solution.cube === cube ? solution : null
  const isSolving = solveEntry !== null && solveEntry.status === 'loading'
  const canSolve =
    result !== null &&
    result.status === 'valid' &&
    !isSolving &&
    !animating &&
    !playback.playing

  // The moves to play, or none. Changes whenever the solution stops
  // matching the entered cube, which resets playback.
  const playbackMoves = useMemo(
    () =>
      solveEntry &&
      solveEntry.status === 'done' &&
      solveEntry.outcome.status === 'solved' &&
      !solveEntry.outcome.alreadySolved
        ? solveEntry.outcome.moves
        : EMPTY_MOVES,
    [solveEntry]
  )
  if (playbackFor !== playbackMoves) {
    setPlaybackFor(playbackMoves)
    setPlayback(createPlaybackState(playbackMoves.length, playback.speed))
  }
  const safeStep = Math.min(playback.step, playbackMoves.length)
  // Memoized on purpose: a new object every render would cancel animations.
  const viewerCube = useMemo(
    () =>
      playbackMoves.length > 0
        ? getCubeAtStep(cube, playbackMoves, safeStep)
        : cube,
    [cube, playbackMoves, safeStep]
  )

  const startMove = useCallback(
    (move, kind) => {
      nonceRef.current += 1
      const nonce = nonceRef.current
      pendingRef.current = { nonce, kind }
      setAnimating(true)
      setMoveRequest({
        move,
        nonce,
        duration: getMoveDuration(playback.speed, prefersReducedMotion()),
      })
    },
    [playback.speed]
  )

  // Keep the current instruction in view by scrolling only the steps list.
  // (scrollIntoView is avoided because it can scroll the whole page.)
  useEffect(() => {
    const list = stepsRef.current
    if (!list) return
    const behavior = prefersReducedMotion() ? 'auto' : 'smooth'

    if (safeStep === 0) {
      list.scrollTo({ top: 0, behavior })
      return
    }
    const item =
      list.querySelector('[aria-current="step"]') ?? list.lastElementChild
    if (!item) return
    const top = item.offsetTop - (list.clientHeight - item.clientHeight) / 2
    list.scrollTo({ top: Math.max(0, top), behavior })
  }, [safeStep, playbackMoves])

  // While playing, request the next move as soon as the last one finished.
  // With reduced motion, moves are instant, so wait between them instead.
  useEffect(() => {
    if (!playback.playing || animating) return
    if (playback.step >= playbackMoves.length) return
    const delay = prefersReducedMotion()
      ? getMoveDuration(playback.speed, false)
      : 0
    const timer = setTimeout(
      () => startMove(playbackMoves[playback.step], 'forward'),
      delay
    )
    return () => clearTimeout(timer)
  }, [
    playback.playing,
    playback.step,
    playback.speed,
    animating,
    playbackMoves,
    startMove,
  ])

  const view = FACE_VIEWS[selectedFaceId]
  function describeNeighbor(side) {
    const neighborId = view[side]
    const centerColor = cube[neighborId][CENTER_INDEX]
    return `${FACE_NAMES[neighborId]} (${getColorLabel(centerColor).toLowerCase()})`
  }

  function saveSnapshot(faceId) {
    setHistory((current) => [...current, { cube, faceId }])
  }

  function paintSticker(index) {
    if (index === CENTER_INDEX) return
    if (stickers[index] === selectedColor) return // not a real change

    const nextFace = stickers.map((color, i) =>
      i === index ? selectedColor : color
    )

    saveSnapshot(selectedFaceId)
    setSelectedIssueId(null)
    setCube({ ...cube, [selectedFaceId]: nextFace })
  }

  function resetFace() {
    if (faceCount === 0) return // already empty, nothing to save

    saveSnapshot(selectedFaceId)
    setSelectedIssueId(null)
    setCube({
      ...cube,
      [selectedFaceId]: createEmptyFace(selectedFace.color),
    })
  }

  function resetAll() {
    if (totalCount === 0) return

    saveSnapshot(null) // null means "no single face was affected"
    setSelectedIssueId(null)
    setCube(createEmptyCube())
  }

  function undo() {
    if (history.length === 0) return

    const lastEntry = history[history.length - 1]

    setCube(lastEntry.cube)
    setSelectedIssueId(null)
    if (lastEntry.faceId) setSelectedFaceId(lastEntry.faceId)
    setHistory((current) => current.slice(0, -1))
  }

  function handleValidate() {
    if (!isComplete) return
    const outcome = validateCube(cube)
    setValidationEnabled(true)
    // Start the solver's one-time setup early, so Solve feels faster.
    if (outcome.status === 'valid') {
      warmUpSolver().catch(() => {})
    }
  }

  // nonce changes on every request, so focusing the same face twice works.
  function jumpToFace(faceId) {
    setSelectedFaceId(faceId)
    setFocusRequest((current) => ({
      face: faceId,
      nonce: (current?.nonce ?? 0) + 1,
    }))
  }

  function handleSelectIssue(item) {
    const isSame = item.id === activeIssueId
    setSelectedIssueId(isSame ? null : item.id)
    // Global errors (twist, flip, parity) have no faces, so nothing moves.
    if (!isSame && item.faces && item.faces.length > 0) {
      jumpToFace(item.faces[0])
    }
  }

  function renderTechnical(technical) {
    if (!technical || (Array.isArray(technical) && technical.length === 0)) {
      return null
    }
    return (
      <details className="guidance-technical">
        <summary>Technical details</summary>
        {Array.isArray(technical) ? (
          <ul>
            {technical.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        ) : (
          <p>{technical}</p>
        )}
      </details>
    )
  }

  function renderGuidance() {
    if (guidanceGroups.length === 0) return null
    return (
      <div className="guidance">
        {guidanceGroups.map((group) => (
          <section key={group.id} className="guidance-group">
            <h5>{group.title}</h5>
            <ul className="guidance-list">
              {group.items.map((item) => {
                const isSelected = item.id === activeIssueId
                const faces = item.faces ?? []
                return (
                  <li
                    key={item.id}
                    className={`guidance-item ${isSelected ? 'is-selected' : ''}`}
                  >
                    <button
                      type="button"
                      className="guidance-select"
                      onClick={() => handleSelectIssue(item)}
                      aria-pressed={isSelected}
                    >
                      <span className="guidance-title">{item.title}</span>
                      <span className="guidance-explanation">
                        {item.explanation}
                      </span>
                    </button>
                    {item.hint && (
                      <p className="guidance-hint">
                        <strong>Try this:</strong> {item.hint}
                      </p>
                    )}
                                        {isTwistIssue(item) && (
                      <details className="guidance-technical">
                        <summary>How to find the twisted corner</summary>
                        <ol>
                          <li>
                            The app cannot tell which corner is the problem.
                            Turning any single corner the right way would make
                            these colors legal, so pointing at one would be a
                            guess.
                          </li>
                          <li>
                            First check for typing mistakes. Hold your cube
                            with white on top and green facing you. For each
                            corner, read its three stickers clockwise,
                            starting with the white or yellow one, and compare
                            them with what you entered.
                          </li>
                          <li>
                            If every corner matches, the real cube has a
                            twisted corner. This happens when a cube was taken
                            apart or a corner was popped out and put back
                            rotated. It cannot be solved as it is. Turn a
                            corner back in place, enter the cube again, and
                            try a different corner if it is still rejected.
                          </li>
                        </ol>
                      </details>
                    )}
                    {faces.length > 0 && (
                      <div className="guidance-faces">
                        {faces.map((faceId) => (
                          <button
                            key={faceId}
                            type="button"
                            className="btn-secondary guidance-jump"
                            onClick={() => jumpToFace(faceId)}
                          >
                            Show {FACE_NAMES[faceId] ?? faceId} face
                          </button>
                        ))}
                      </div>
                    )}
                    {renderTechnical(item.technical)}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    )
  }

  function dispatchPlayback(action) {
    setPlayback((current) => playbackReducer(current, action))
  }

  // Called by the viewer when a move ends. The step changes only here.
  function handleMoveComplete({ nonce, completed }) {
    const pending = pendingRef.current
    if (!pending || pending.nonce !== nonce) return // stale or reset
    pendingRef.current = null
    setAnimating(false)
    if (!completed) {
      dispatchPlayback({ type: 'pause' })
      return
    }
    setPlayback((current) =>
      playbackReducer(current, {
        type:
          pending.kind === 'back'
            ? 'previous'
            : current.playing
              ? 'advance'
              : 'next',
      })
    )
  }

  function handleTogglePlay() {
    if (animating && !playback.playing) return
    dispatchPlayback({ type: 'toggle' })
  }

  function handleNext() {
    if (animating || safeStep >= playbackMoves.length) return
    dispatchPlayback({ type: 'pause' })
    startMove(playbackMoves[safeStep], 'forward')
  }

  function handlePrevious() {
    if (animating || safeStep <= 0) return
    dispatchPlayback({ type: 'pause' })
    startMove(invertMove(playbackMoves[safeStep - 1]), 'back')
  }

  function handleResetPlayback() {
    if (safeStep === 0) return
    pendingRef.current = null // a cancelled turn is then ignored
    setAnimating(false)
    dispatchPlayback({ type: 'reset' })
  }

  function handleSpeedChange(event) {
    dispatchPlayback({ type: 'setSpeed', speed: Number(event.target.value) })
  }

  // Shortcuts work only while focus is inside the playback controls,
  // so they never interfere with typing or the 3D view's arrow keys.
  function handlePlaybackKeyDown(event) {
    if (event.target.tagName === 'SELECT') return
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      handleNext()
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      handlePrevious()
    } else if (event.key === 'Home') {
      event.preventDefault()
      handleResetPlayback()
    }
  }

  async function handleSolve() {
    if (!canSolve) return

    const requestCube = cube // remember which cube this request is for
    setSolution({ cube: requestCube, status: 'loading' })

    try {
      const outcome = await solveCubeAsync(requestCube)
      // Only keep the answer if this request is still the current one.
      setSolution((current) =>
        current && current.cube === requestCube
          ? { cube: requestCube, status: 'done', outcome }
          : current
      )
    } catch (error) {
      setSolution((current) =>
        current && current.cube === requestCube
          ? { cube: requestCube, status: 'failed', message: error.message }
          : current
      )
    }
  }

  function openResetAllDialog() {
    confirmRef.current?.showModal()
  }

  function closeResetAllDialog() {
    confirmRef.current?.close()
  }

  function confirmResetAll() {
    resetAll()
    closeResetAllDialog()
  }

  function renderSolution() {
    if (!solveEntry) return null

    if (solveEntry.status === 'loading') {
      return (
        <div className="solve-loading" role="status">
          <span className="spinner" aria-hidden="true" />
          <span>
            Calculating the solution. The first solve can take several seconds
            while the solver sets itself up.
          </span>
        </div>
      )
    }

    if (solveEntry.status === 'failed') {
      return (
        <div className="solution is-error" role="alert">
          <h4>The solver ran into a problem</h4>
          <p className="solution-note">
            {solveEntry.message} Try again, or reload the page if it keeps
            happening.
          </p>
        </div>
      )
    }

    const outcome = solveEntry.outcome

    if (outcome.status !== 'solved') {
      return (
        <div className="solution is-error" role="alert">
          <h4>No solution was produced</h4>
          <p className="solution-note">{outcome.message}</p>
        </div>
      )
    }

    if (outcome.alreadySolved) {
      return (
        <div className="solution" role="region" aria-label="Solution">
          <h4>Already solved</h4>
          <p className="solution-note">
            Your cube is already solved, so no moves are needed.
          </p>
        </div>
      )
    }

    const centers = getCenterColors(cube)
    const total = outcome.moves.length
    const atStart = safeStep === 0
    const atEnd = safeStep >= total
    const busyNotPlaying = animating && !playback.playing
    return (
      <div className="solution" role="region" aria-label="Solution">
        <h4>
          Solution found: {total} {total === 1 ? 'move' : 'moves'}
        </h4>
        <p className="solution-line">{outcome.moves.join(' ')}</p>
        <p className="solution-note">
          Hold the cube with the {centers.U} center on top and the{' '}
          {centers.F} center facing you. Clockwise and counterclockwise always
          mean as you look straight at the face being turned.
        </p>
        <div
          className="playback"
          role="group"
          aria-label="Solution playback"
          onKeyDown={handlePlaybackKeyDown}
        >
          <p className="playback-status" aria-live="polite">
            Step {safeStep} of {total}
            {!atEnd
              ? ` · Next move: ${outcome.moves[safeStep]}`
              : ' · Solution complete'}
          </p>
          <div className="playback-controls">
            <button
              type="button"
              className="btn-secondary"
              onClick={handleResetPlayback}
              aria-disabled={atStart}
            >
              Reset playback
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={handlePrevious}
              aria-disabled={atStart || animating}
            >
              Previous move
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={handleTogglePlay}
              aria-disabled={busyNotPlaying}
            >
              {playback.playing ? 'Pause' : atEnd ? 'Replay' : 'Play'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={handleNext}
              aria-disabled={atEnd || animating}
            >
              Next move
            </button>
            <label className="playback-speed">
              Speed
              <select value={playback.speed} onChange={handleSpeedChange}>
                {SPEEDS.map((speed) => (
                  <option key={speed} value={speed}>
                    {speed}x
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="playback-hint">
            Keyboard: with focus on these controls, Left arrow is previous,
            Right arrow is next, and Home resets.
          </p>
        </div>
        <ol className="solution-steps" ref={stepsRef}>
          {outcome.moves.map((move, index) => {
            const stepState =
              index < safeStep
                ? 'is-done'
                : index === safeStep
                  ? 'is-current'
                  : 'is-upcoming'
            return (
              <li
                key={`${index}-${move}`}
                className={`solution-step ${stepState}`}
                aria-current={stepState === 'is-current' ? 'step' : undefined}
              >
                {stepState !== 'is-upcoming' && (
                  <span className="step-status">
                    {stepState === 'is-done' ? 'Completed. ' : 'Current step. '}
                  </span>
                )}
                <span className="step-number">{index + 1}</span>
                <span className="step-move">{move}</span>
                <span className="step-text">{describeMove(move, centers)}</span>
              </li>
            )
          })}
        </ol>
      </div>
    )
  }

  return (
    <section className="cube-input" id="enter-cube">
      <div className="cube-input-inner">
        <h2>Enter your cube colors</h2>
        <p className="cube-input-intro">
          Choose a face, pick a color, then click each sticker to match your
          physical cube. Look at every face from outside the cube: Up with the
          Back side at the top, Down with the Front side at the top, and every
          other face with Up at the top. Each face&apos;s center is fixed.
        </p>

        <div className="face-selector" role="group" aria-label="Cube faces">
          {FACES.map((face) => {
            const count = countColored(cube[face.id])
            const isSelected = face.id === selectedFaceId
            const issues = guidance?.faceIssues[face.id]
            const warningCount = issues
              ? issues.confirmed + issues.related + issues.empty
              : 0
            const warningLabel =
              warningCount > 0
                ? `, ${warningCount} validation ${
                    warningCount === 1 ? 'warning' : 'warnings'
                  }`
                : ''
            return (
              <button
                key={face.id}
                type="button"
                className={`face-tab ${isSelected ? 'is-selected' : ''}`}
                onClick={() => setSelectedFaceId(face.id)}
                aria-pressed={isSelected}
                aria-label={`${face.name} face, ${getColorLabel(
                  face.color
                )} center, ${count} of ${EDITABLE_PER_FACE} stickers colored${warningLabel}`}
              >
                <span className="face-tab-head">
                  <span
                    className={`face-tab-dot cell-${face.color}`}
                    aria-hidden="true"
                  />
                  {face.name} ({face.id})
                  {warningCount > 0 && (
                    <span className="face-tab-warning" aria-hidden="true">
                      ⚠ {warningCount}
                    </span>
                  )}
                </span>
                <span className="face-tab-bar" aria-hidden="true">
                  <span
                    className="face-tab-fill"
                    style={{ width: `${(count / EDITABLE_PER_FACE) * 100}%` }}
                  />
                </span>
                <span className="face-tab-count" aria-hidden="true">
                  {count} / {EDITABLE_PER_FACE}
                </span>
              </button>
            )
          })}
        </div>

        <div className="cube-input-layout">
          <div className="face-panel">
            <h3 className="face-title">
              {selectedFace.name} face ({selectedFace.id}) ·{' '}
              {getColorLabel(selectedFace.color)} center
            </h3>
            <p className="face-orientation">
              Top edge touches {describeNeighbor('top')}, bottom{' '}
              {describeNeighbor('bottom')}, left {describeNeighbor('left')},
              right {describeNeighbor('right')}.
            </p>
            <div className="face-grid">
              {stickers.map((color, index) => {
                const isCenter = index === CENTER_INDEX
                const highlight =
                  highlightStyles[stickerToFlatIndex(selectedFaceId, index)]
                return (
                  <button
                    key={index}
                    type="button"
                    className={`sticker ${
                      color ? `cell-${color}` : 'sticker-empty'
                    } ${isCenter ? 'sticker-locked' : ''} ${
                      highlight ? `highlight-${highlight}` : ''
                    }`}
                    onClick={() => paintSticker(index)}
                    aria-disabled={isCenter}
                    aria-label={`${describeSticker(selectedFace.name, index, color)}${
                      highlight ? `, ${highlight} validation issue` : ''
                    }`}
                  >
                    {highlight && (
                      <span className="sticker-warning" aria-hidden="true">
                        {highlight === 'empty' ? '?' : '!'}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="controls">
            <h3>Color palette</h3>
            <div className="palette" role="group" aria-label="Color palette">
              {COLORS.map((color) => (
                <button
                  key={color.name}
                  type="button"
                  className={`swatch cell-${color.name} ${
                    selectedColor === color.name ? 'is-selected' : ''
                  }`}
                  onClick={() => setSelectedColor(color.name)}
                  aria-pressed={selectedColor === color.name}
                  aria-label={color.label}
                  title={color.label}
                />
              ))}
            </div>

            <p className="selected-readout">
              Selected color: <strong>{getColorLabel(selectedColor)}</strong>
            </p>

            <p className="face-status" aria-live="polite">
              This face: {faceCount} of {EDITABLE_PER_FACE} stickers entered
            </p>
            <p className="face-status" aria-live="polite">
              All faces: {totalCount} of {TOTAL_EDITABLE} stickers entered
            </p>
            <p className="progress-note">
              Progress counts entered stickers. It does not check that the
              cube is valid.
            </p>

            <div className="face-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={undo}
                disabled={history.length === 0}
              >
                Undo
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={resetFace}
                disabled={faceCount === 0}
              >
                Reset face
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={openResetAllDialog}
                disabled={totalCount === 0}
              >
                Reset all faces
              </button>
            </div>

            <h3 className="counts-title">Color counts</h3>
            <ul className="color-counts">
              {colorCounts.map((color) => (
                <li
                  key={color.name}
                  className={`color-count ${
                    color.count > STICKERS_PER_COLOR ? 'is-over' : ''
                  }`}
                >
                  <span
                    className={`count-dot cell-${color.name}`}
                    aria-hidden="true"
                  />
                  {color.label}
                  <span className="count-value">
                    {color.count} / {STICKERS_PER_COLOR}
                  </span>
                </li>
              ))}
            </ul>
            <div aria-live="polite">
              {overfilled.map((color) => (
                <p key={color.name} className="count-warning">
                  Warning: {color.label} has {color.count} stickers. A cube
                  has exactly {STICKERS_PER_COLOR} of each color.
                </p>
              ))}
            </div>

            <div className="validation">
              <h3 className="counts-title">Check the cube</h3>
              <button
                type="button"
                className="btn-primary"
                onClick={handleValidate}
                disabled={!isComplete}
              >
                Validate cube
              </button>

              {!isComplete && (
                <p className="validation-hint">
                  Enter every sticker first. Still missing:{' '}
                  {missingByFace
                    .map((face) => `${face.name} ${face.count}`)
                    .join(', ')}
                  .
                </p>
              )}

              {result && (
                <div
                  className={`validation-result is-${result.status}`}
                  role="status"
                >
                  <h4>
                    {result.status === 'valid'
                      ? 'Valid: every check passed'
                      : result.status === 'invalid'
                        ? 'Invalid: this cannot be a real cube yet'
                        : 'Incomplete: some stickers are missing'}
                  </h4>
                  {guidance && guidance.summary && (
                    <p className="validation-summary">{guidance.summary}</p>
                  )}

                  {renderGuidance()}

                  {result.status === 'valid' && (
                    <p className="validation-note">
                      These checks show the colors you entered could belong to
                      a legal cube that can be solved. They cannot show that
                      you entered what your physical cube really looks like.
                    </p>
                  )}

                  <details className="guidance-technical">
                    <summary>All four validation checks</summary>
                    <ol className="validation-levels">
                      {result.levels.map((level) => (
                        <li
                          key={level.id}
                          className={`level is-${level.status}`}
                        >
                          <span className="level-title">
                            {level.title}
                            <span className="level-status">
                              {LEVEL_STATUS_TEXT[level.status]}
                            </span>
                          </span>
                          {level.problems.length > 0 && (
                            <ul className="level-problems">
                              {level.problems.map((problem) => (
                                <li key={problem}>{problem}</li>
                              ))}
                            </ul>
                          )}
                        </li>
                      ))}
                    </ol>
                  </details>
                </div>
              )}
            </div>

            <div className="solve">
              <h3 className="counts-title">Solve the cube</h3>
              <button
                type="button"
                className="btn-primary"
                onClick={handleSolve}
                disabled={!canSolve}
              >
                {isSolving ? 'Solving...' : 'Solve cube'}
              </button>

              {!isSolving && !(result && result.status === 'valid') && (
                <p className="solve-hint">
                  Validate the cube first. Solving is available once every
                  check passes.
                </p>
              )}

              {renderSolution()}
            </div>
          </div>
        </div>

        <CubeViewer
          cube={viewerCube}
          highlights={highlights}
          focusRequest={focusRequest}
          moveRequest={moveRequest}
          onMoveComplete={handleMoveComplete}
        />
      </div>

      <dialog
        ref={confirmRef}
        className="confirm-dialog"
        aria-labelledby="confirm-title"
      >
        <h3 id="confirm-title">Reset all faces?</h3>
        <p>
          This clears all {TOTAL_EDITABLE} editable stickers on every face.
          The six centers stay fixed. You can undo this.
        </p>
        <div className="dialog-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={closeResetAllDialog}
          >
            Cancel
          </button>
          <button type="button" className="btn-danger" onClick={confirmResetAll}>
            Reset all faces
          </button>
        </div>
      </dialog>
    </section>
  )
}

export default CubeInput  