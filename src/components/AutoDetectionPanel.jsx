import { useEffect, useRef, useState } from 'react'
import { buildReferences, classifyFace } from '../utils/colorClassifier'
import {
  EVALUATION_FRAMES,
  summarizeEvaluation,
} from '../utils/detectionEvaluation'
import { createTracker, updateTracker } from '../utils/faceTracker'
import { medianColor } from '../utils/faceSampler'
import { fitLattice } from '../utils/latticeFit'
import { fitLatticeTolerant } from '../utils/latticeTolerant'
import {
  canAutoCapture,
  getStickerWindows,
  pushHistory,
  summarizeReadout,
  voteColors,
} from '../utils/liveReadout'
import { EDGE_THRESHOLD, findStickerRegions } from '../utils/stickerRegions'

const WIDTHS = [256, 384, 512]
const OVERLAY_WIDTH = 640
const MIN_INTERVAL_MS = 80 // at most about 12 detections per second
const REPORT_INTERVAL_MS = 250 // how often the numbers on screen refresh
const REFERENCES = buildReferences()

function label(color) {
  return color ? color.charAt(0).toUpperCase() + color.slice(1) : '—'
}

// Draws what the detector sees. Coordinates are in work-frame pixels.
// Solid green = live detection. Dashed amber = last face, held briefly.
// Filled dots = stickers actually seen. Hollow dots = predicted positions.
function drawOverlay(canvas, context, frame, candidates, tracker) {
  const scale = canvas.width / frame.width
  context.clearRect(0, 0, canvas.width, canvas.height)

  context.setLineDash([])
  context.lineWidth = 1.5
  context.strokeStyle = 'rgba(255, 255, 255, 0.6)'
  candidates.forEach((c) => {
    const side = c.size * scale
    context.strokeRect(c.x * scale - side / 2, c.y * scale - side / 2, side, side)
  })

  if (!tracker.gridPoints) return
  const live = tracker.status === 'tracking'
  const color = live ? '#3ecf8e' : '#f5a524'

  context.beginPath()
  tracker.corners.forEach(([x, y], i) => {
    if (i === 0) context.moveTo(x * scale, y * scale)
    else context.lineTo(x * scale, y * scale)
  })
  context.closePath()
  context.lineJoin = 'round'
  context.lineWidth = 7 // dark halo, so the outline shows on any background
  context.strokeStyle = 'rgba(0, 0, 0, 0.75)'
  context.stroke()
  context.lineWidth = 3
  context.strokeStyle = color
  context.setLineDash(live ? [] : [10, 6])
  context.stroke()
  context.setLineDash([])

  context.font = '600 15px system-ui, sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  tracker.gridPoints.forEach(([x, y], i) => {
    const seen = Boolean(tracker.observed && tracker.observed[i])
    context.beginPath()
    context.arc(x * scale, y * scale, 11, 0, Math.PI * 2)
    if (live && seen) {
      context.fillStyle = color
      context.fill()
      context.fillStyle = '#04120b'
    } else {
      context.fillStyle = 'rgba(0, 0, 0, 0.6)'
      context.fill()
      context.lineWidth = 2
      context.strokeStyle = color
      context.stroke()
      context.fillStyle = color
    }
    context.fillText(String(i), x * scale, y * scale + 1)
  })
}

// Runs the detector on the live video, tracks the face, reads its colors and
// draws everything on the overlay canvas. Mounted only while the camera is
// live in automatic mode. Nothing is captured, saved or sent anywhere.
function AutoDetectionPanel({ videoRef, overlayRef }) {
  const [threshold, setThreshold] = useState(EDGE_THRESHOLD)
  const [workWidth, setWorkWidth] = useState(256)
  const [view, setView] = useState({
    stats: null,
    evaluation: null,
    tracking: null,
    readout: null,
  })
  const [copyLabel, setCopyLabel] = useState('Copy last frame')
  const thresholdRef = useRef(threshold)
  const widthRef = useRef(workWidth)
  const liveRef = useRef(null)
  const evalRef = useRef(null)
  const snapshotRef = useRef(null)
  const trackerRef = useRef(createTracker())
  const historyRef = useRef([])
  const readoutRef = useRef(null)

  useEffect(() => {
    thresholdRef.current = threshold
  }, [threshold])

  useEffect(() => {
    widthRef.current = workWidth
    // Positions change scale with the working size, so start tracking afresh.
    trackerRef.current = createTracker()
    historyRef.current = []
    readoutRef.current = null
  }, [workWidth])

  useEffect(() => {
    const video = videoRef.current
    const overlay = overlayRef.current
    if (!video || !overlay) return undefined

    const work = document.createElement('canvas')
    const workContext = work.getContext('2d', { willReadFrequently: true })
    const full = document.createElement('canvas')
    const fullContext = full.getContext('2d', { willReadFrequently: true })
    const overlayContext = overlay.getContext('2d')
    if (!workContext || !fullContext || !overlayContext) return undefined

    let frameId = 0
    let last = 0
    let cancelled = false
    let rateStart = performance.now()
    let rateFrames = 0

    // Reads the nine sticker colors from the FULL-size video frame.
    function readColors(tracker, scale) {
      if (full.width !== video.videoWidth || full.height !== video.videoHeight) {
        full.width = video.videoWidth
        full.height = video.videoHeight
      }
      fullContext.drawImage(video, 0, 0, full.width, full.height)
      const windows = getStickerWindows(tracker.gridPoints, scale, full.width, full.height)
      if (windows.length !== 9) return
      const samples = windows.map((w) => {
        const image = fullContext.getImageData(w.x, w.y, w.size, w.size)
        return medianColor(
          { width: w.size, height: w.size, data: image.data },
          { x: 0, y: 0, size: w.size }
        )
      })
      const summary = summarizeReadout(classifyFace(samples, REFERENCES), tracker.observed)
      historyRef.current = pushHistory(historyRef.current, summary)
      const votes = voteColors(historyRef.current)
      readoutRef.current = { summary, votes, ready: canAutoCapture(tracker, votes) }
    }

    function tick(now) {
      if (cancelled) return
      frameId = requestAnimationFrame(tick)
      if (now - last < MIN_INTERVAL_MS) return
      last = now
      if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return

      const width = Math.min(widthRef.current, video.videoWidth)
      const height = Math.max(1, Math.round((width * video.videoHeight) / video.videoWidth))
      if (work.width !== width || work.height !== height) {
        work.width = width
        work.height = height
      }
      workContext.imageSmoothingQuality = 'high'
      workContext.drawImage(video, 0, 0, width, height)
      const image = workContext.getImageData(0, 0, width, height)
      const frame = { width, height, data: image.data }

      const started = performance.now()
      const candidates = findStickerRegions(frame, { edgeThreshold: thresholdRef.current })
      const strict = fitLattice(candidates)
      const fit = fitLatticeTolerant(candidates)
      trackerRef.current = updateTracker(trackerRef.current, fit, now)
      const tracker = trackerRef.current

      if (tracker.fresh) {
        readColors(tracker, video.videoWidth / width)
      } else if (tracker.status === 'searching') {
        historyRef.current = []
        readoutRef.current = null
      }
      const elapsed = performance.now() - started

      const overlayHeight = Math.round((OVERLAY_WIDTH * height) / width)
      if (overlay.width !== OVERLAY_WIDTH || overlay.height !== overlayHeight) {
        overlay.width = OVERLAY_WIDTH
        overlay.height = overlayHeight
      }
      drawOverlay(overlay, overlayContext, frame, candidates, tracker)

      rateFrames += 1
      snapshotRef.current = {
        width,
        height,
        strictFound: Boolean(strict),
        tolerantFound: Boolean(fit),
        observedCount: fit ? fit.observedCount : 0,
        candidates: candidates.map((c) => ({
          x: Number(c.x.toFixed(1)),
          y: Number(c.y.toFixed(1)),
          size: Number(c.size.toFixed(1)),
          elongation: Number(c.elongation.toFixed(2)),
          solidity: Number(c.solidity.toFixed(2)),
          color: c.color,
        })),
      }
      const run = evalRef.current
      if (run && run.frames < EVALUATION_FRAMES) {
        run.frames += 1
        if (fit) run.found += 1
        if (strict) run.strict += 1
        if (tracker.status === 'holding') run.held += 1
        run.counts.push(candidates.length)
      }
      liveRef.current = {
        candidates: candidates.length,
        strict: Boolean(strict),
        tolerant: Boolean(fit),
        seen: fit ? fit.observedCount : 0,
        score: fit ? fit.score : 0,
        ms: elapsed,
      }
    }
    frameId = requestAnimationFrame(tick)

    const timer = setInterval(() => {
      const nowMs = performance.now()
      const perSecond = (rateFrames * 1000) / Math.max(1, nowMs - rateStart)
      rateFrames = 0
      rateStart = nowMs
      const live = liveRef.current
      const run = evalRef.current
      const tracker = trackerRef.current
      setView({
        stats: live ? { ...live, perSecond } : null,
        evaluation: run
          ? { ...run, counts: [...run.counts] }
          : null,
        tracking: {
          status: tracker.status,
          stableFrames: tracker.stableFrames,
          observedCount: tracker.observedCount,
          missedMs: tracker.missedMs,
        },
        readout: readoutRef.current,
      })
    }, REPORT_INTERVAL_MS)

    return () => {
      cancelled = true
      cancelAnimationFrame(frameId)
      clearInterval(timer)
    }
  }, [videoRef, overlayRef])

  function startEvaluation(mode) {
    evalRef.current = { mode, frames: 0, found: 0, strict: 0, held: 0, counts: [] }
  }

  async function copySnapshot() {
    const snapshot = snapshotRef.current
    if (!snapshot) return
    try {
      await navigator.clipboard.writeText(JSON.stringify(snapshot))
      setCopyLabel('Copied!')
    } catch {
      setCopyLabel('Copy failed')
    }
    setTimeout(() => setCopyLabel('Copy last frame'), 2000)
  }

  const { stats, evaluation, tracking, readout } = view
  const finished = evaluation && evaluation.frames >= EVALUATION_FRAMES
  const summary = finished
    ? summarizeEvaluation(evaluation.mode, evaluation.frames, evaluation.found)
    : null
  const sortedCounts =
    evaluation && evaluation.counts.length > 0
      ? [...evaluation.counts].sort((a, b) => a - b)
      : null
  const countText = sortedCounts
    ? `Candidates per frame: min ${sortedCounts[0]}, median ${
        sortedCounts[sortedCounts.length >> 1]
      }, max ${sortedCounts[sortedCounts.length - 1]}.`
    : ''
  const trackingText = !tracking
    ? '—'
    : tracking.status === 'tracking'
      ? `live, steady for ${tracking.stableFrames} frames`
      : tracking.status === 'holding'
        ? `holding the last face (lost ${(tracking.missedMs / 1000).toFixed(1)} s)`
        : 'searching'

  return (
    <div className="scanner-debug">
      <h3>Automatic detection (testing)</h3>
      <p className="scanner-hint">
        White boxes are sticker candidates. A solid green outline is a live
        detection. A dashed amber outline is the last face, held for a moment.
        Filled dots were seen, hollow dots are positions predicted from the
        grid. Dot 0 is the top-left sticker, 2 the top-right.
      </p>

      <ul className="scanner-debug-list">
        <li>
          Candidates: <strong>{stats ? stats.candidates : '—'}</strong>
        </li>
        <li>
          Strict fit (all 9): <strong>{stats ? (stats.strict ? 'yes' : 'no') : '—'}</strong>
        </li>
        <li>
          Tolerant fit (7 or more):{' '}
          <strong>{stats ? (stats.tolerant ? 'yes' : 'no') : '—'}</strong>
          {stats && stats.tolerant && ` (${stats.seen} seen, fit ${Math.round(stats.score * 100)}%)`}
        </li>
        <li>
          Tracking: <strong>{trackingText}</strong>
        </li>
        <li>
          Speed:{' '}
          <strong>
            {stats
              ? `${stats.perSecond.toFixed(1)} per second, ${stats.ms.toFixed(1)} ms each`
              : '—'}
          </strong>
        </li>
      </ul>

      <label htmlFor="edge-threshold">Edge threshold: {threshold}</label>
      <input
        id="edge-threshold"
        className="scanner-slider"
        type="range"
        min="20"
        max="80"
        step="5"
        value={threshold}
        onChange={(event) => setThreshold(Number(event.target.value))}
      />
      <p className="scanner-hint">
        Raise it if stickers break into pieces. Lower it if neighbors merge.
      </p>

      <label htmlFor="work-width">Detection size</label>
      <select
        id="work-width"
        className="scanner-select"
        value={workWidth}
        onChange={(event) => setWorkWidth(Number(event.target.value))}
      >
        {WIDTHS.map((w) => (
          <option key={w} value={w}>
            {w} px wide
          </option>
        ))}
      </select>

      <h4>Live colors</h4>
      {!readout || !tracking || tracking.status === 'searching' ? (
        <p className="scanner-hint">Show one face to the camera.</p>
      ) : (
        <>
          <ol
            className={`live-grid ${tracking.status === 'tracking' ? '' : 'is-held'}`}
            aria-label="Live sticker colors, row by row"
          >
            {readout.votes.map((vote, i) => {
              const predicted = readout.summary.predicted[i]
              return (
                <li
                  key={i}
                  className={`live-cell ${predicted ? 'is-predicted' : ''} ${
                    vote.stable ? '' : 'is-unstable'
                  }`}
                >
                  <span
                    className={`live-swatch ${vote.color ? `cell-${vote.color}` : 'is-empty'}`}
                    aria-hidden="true"
                  />
                  <span>{label(vote.color)}</span>
                  {predicted && <span className="live-mark">◌ predicted</span>}
                  {!vote.stable && <span className="live-mark">⚠ unsure</span>}
                </li>
              )
            })}
          </ol>
          <p className="scanner-hint" role="status">
            Would be ready to capture:{' '}
            <strong>{tracking.status === 'tracking' && readout.ready ? 'yes' : 'no'}</strong>.
            Nothing is captured yet. Colors use the default references, with
            no calibration.
          </p>
        </>
      )}

      <h4>{EVALUATION_FRAMES}-frame test</h4>
      <div className="scanner-eval-actions">
        <button type="button" className="btn-secondary" onClick={() => startEvaluation('cube')}>
          Test: cube in view
        </button>
        <button type="button" className="btn-secondary" onClick={() => startEvaluation('empty')}>
          Test: empty background
        </button>
        <button type="button" className="btn-secondary" onClick={copySnapshot}>
          {copyLabel}
        </button>
      </div>
      <p className="scanner-eval-result" role="status">
        {!evaluation && 'Hold the cube steady, or remove it, then pick a test.'}
        {evaluation && !finished && `Running: ${evaluation.frames} of ${EVALUATION_FRAMES} frames...`}
        {summary && (
          <span className={summary.passed ? 'is-pass' : 'is-fail'}>{summary.message}</span>
        )}
        {finished && (
          <span>
            {' '}
            Strict (all 9): {evaluation.strict} of {evaluation.frames}. Held frames:{' '}
            {evaluation.held}. {countText}
          </span>
        )}
      </p>
    </div>
  )
}

export default AutoDetectionPanel