// Follows one detected face from frame to frame. Pure JavaScript.
// Coordinates are whatever the detector used (work-frame pixels).
export const TRACKER_DEFAULTS = Object.freeze({
  holdMs: 500, // keep showing a face that has just disappeared this long
  smoothing: 0.5, // weight of the newest detection (1 = no smoothing)
  stableMotion: 0.12, // average movement per frame, in pitches, that counts as steady
  jumpPitches: 1.5, // a face farther away than this is a NEW track
})

export const CAPTURE_DEFAULTS = Object.freeze({
  stableFrames: 5,
  minObserved: 8,
})

export function createTracker() {
  return {
    status: 'searching', // 'searching' | 'tracking' | 'holding'
    fresh: false, // true only when THIS frame produced a detection
    gridPoints: null,
    corners: null,
    observed: null,
    observedCount: 0,
    pitch: 0,
    stableFrames: 0,
    lastFreshAt: null,
    missedMs: 0,
  }
}

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
const copyPoints = (points) => points.map((p) => [p[0], p[1]])
const mix = (from, to, weight) => [
  from[0] + (to[0] - from[0]) * weight,
  from[1] + (to[1] - from[1]) * weight,
]

// fit: a result of fitLatticeTolerant (or null when nothing was found).
// now: a timestamp in milliseconds. Returns a NEW state; inputs are not changed.
export function updateTracker(state, fit, now, options = {}) {
  const o = { ...TRACKER_DEFAULTS, ...options }

  if (fit) {
    const known = state.gridPoints !== null && state.status !== 'searching'
    const base = {
      status: 'tracking',
      fresh: true,
      observed: [...fit.observed],
      observedCount: fit.observedCount,
      pitch: fit.pitch,
      lastFreshAt: now,
      missedMs: 0,
    }
    const jumped =
      known &&
      distance(fit.gridPoints[4], state.gridPoints[4]) >
        o.jumpPitches * Math.max(fit.pitch, state.pitch)

    if (!known || jumped) {
      return {
        ...base,
        gridPoints: copyPoints(fit.gridPoints),
        corners: copyPoints(fit.corners),
        stableFrames: 0,
      }
    }

    let moved = 0
    fit.gridPoints.forEach((point, i) => {
      moved += distance(point, state.gridPoints[i])
    })
    moved /= fit.gridPoints.length

    return {
      ...base,
      gridPoints: state.gridPoints.map((p, i) => mix(p, fit.gridPoints[i], o.smoothing)),
      corners: state.corners.map((p, i) => mix(p, fit.corners[i], o.smoothing)),
      stableFrames: moved <= o.stableMotion * fit.pitch ? state.stableFrames + 1 : 0,
    }
  }

  if (state.gridPoints === null || state.status === 'searching') return createTracker()

  const missedMs = now - state.lastFreshAt
  if (missedMs > o.holdMs) return createTracker()

  // Held: the old face is still drawn, but it is stale. Stale never counts as stable.
  return {
    ...state,
    status: 'holding',
    fresh: false,
    stableFrames: 0,
    missedMs,
    gridPoints: copyPoints(state.gridPoints),
    corners: copyPoints(state.corners),
    observed: [...state.observed],
  }
}

// True only for a FRESH, steady detection with enough stickers actually seen.
export function isCaptureReady(state, options = {}) {
  const o = { ...CAPTURE_DEFAULTS, ...options }
  return (
    state.status === 'tracking' &&
    state.fresh === true &&
    state.stableFrames >= o.stableFrames &&
    state.observedCount >= o.minObserved
  )
}