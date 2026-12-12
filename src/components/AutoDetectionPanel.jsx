import { useEffect, useRef, useState } from 'react'
import { fitLattice } from '../utils/latticeFit'
import { EDGE_THRESHOLD, findStickerRegions } from '../utils/stickerRegions'
import {
  EVALUATION_FRAMES,
  summarizeEvaluation,
} from '../utils/detectionEvaluation'

const WORK_WIDTH = 256 // detection runs on a small copy of each video frame
const OVERLAY_WIDTH = 640
const MIN_INTERVAL_MS = 80 // at most about 12 detections per second
const REPORT_INTERVAL_MS = 250 // how often the numbers on screen refresh

// Draws what the detector sees. Coordinates are in work-frame pixels.
function drawOverlay(canvas, context, frame, candidates, fit) {
  const scale = canvas.width / frame.width
  context.clearRect(0, 0, canvas.width, canvas.height)

  context.lineWidth = 2
  context.strokeStyle = 'rgba(255, 255, 255, 0.75)'
  candidates.forEach((c) => {
    const side = c.size * scale
    context.strokeRect(c.x * scale - side / 2, c.y * scale - side / 2, side, side)
  })

  if (!fit) return

  context.lineWidth = 3
  context.strokeStyle = '#3ecf8e'
  context.beginPath()
  fit.corners.forEach(([x, y], i) => {
    if (i === 0) context.moveTo(x * scale, y * scale)
    else context.lineTo(x * scale, y * scale)
  })
  context.closePath()
  context.stroke()

  context.font = '600 16px system-ui, sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  fit.gridPoints.forEach(([x, y], i) => {
    context.fillStyle = '#3ecf8e'
    context.beginPath()
    context.arc(x * scale, y * scale, 12, 0, Math.PI * 2)
    context.fill()
    context.fillStyle = '#04120b'
    context.fillText(String(i), x * scale, y * scale + 1)
  })
}

// Runs the detector on the live video and draws it on the overlay canvas.
// Mounted only while the camera is live in automatic mode, so leaving that
// mode stops everything and resets this panel.
function AutoDetectionPanel({ videoRef, overlayRef }) {
  const [threshold, setThreshold] = useState(EDGE_THRESHOLD)
  const [view, setView] = useState({ stats: null, evaluation: null })
  const thresholdRef = useRef(threshold)
  const liveRef = useRef(null)
  const evalRef = useRef(null)
  const snapshotRef = useRef(null)
  const [copyLabel, setCopyLabel] = useState('Copy last frame')

  useEffect(() => {
    thresholdRef.current = threshold
  }, [threshold])

  useEffect(() => {
    const video = videoRef.current
    const overlay = overlayRef.current
    if (!video || !overlay) return undefined

    const work = document.createElement('canvas')
    const workContext = work.getContext('2d', { willReadFrequently: true })
    const overlayContext = overlay.getContext('2d')
    if (!workContext || !overlayContext) return undefined

    let frameId = 0
    let last = 0
    let cancelled = false
    let rateStart = performance.now()
    let rateFrames = 0

    function tick(now) {
      if (cancelled) return
      frameId = requestAnimationFrame(tick)
      if (now - last < MIN_INTERVAL_MS) return
      last = now
      if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return

      const width = Math.min(WORK_WIDTH, video.videoWidth)
      const height = Math.max(
        1,
        Math.round((width * video.videoHeight) / video.videoWidth)
      )
      if (work.width !== width || work.height !== height) {
        work.width = width
        work.height = height
      }
      workContext.imageSmoothingQuality = 'high'
      workContext.drawImage(video, 0, 0, width, height)
      const image = workContext.getImageData(0, 0, width, height)
      const frame = { width, height, data: image.data }

      const started = performance.now()
      const candidates = findStickerRegions(frame, {
        edgeThreshold: thresholdRef.current,
      })
      const fit = fitLattice(candidates)
      const elapsed = performance.now() - started

      const overlayHeight = Math.round((OVERLAY_WIDTH * height) / width)
      if (overlay.width !== OVERLAY_WIDTH || overlay.height !== overlayHeight) {
        overlay.width = OVERLAY_WIDTH
        overlay.height = overlayHeight
      }
      drawOverlay(overlay, overlayContext, frame, candidates, fit)

      rateFrames += 1
      snapshotRef.current = {
        width,
        height,
        found: Boolean(fit),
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
        run.counts.push(candidates.length)
      }
      liveRef.current = {
        candidates: candidates.length,
        found: Boolean(fit),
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
      setView({
        stats: live ? { ...live, perSecond } : null,
        evaluation: run
          ? { mode: run.mode, frames: run.frames, found: run.found, counts: [...run.counts] }
          : null,
      })
    }, REPORT_INTERVAL_MS)

    return () => {
      cancelled = true
      cancelAnimationFrame(frameId)
      clearInterval(timer)
    }
  }, [videoRef, overlayRef])

  function startEvaluation(mode) {
    evalRef.current = { mode, frames: 0, found: 0, counts: [] }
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

  const { stats, evaluation } = view
  const finished = evaluation && evaluation.frames >= EVALUATION_FRAMES
  const summary = finished
    ? summarizeEvaluation(evaluation.mode, evaluation.frames, evaluation.found)
    : null
  const sortedCounts =
    evaluation && evaluation.counts.length > 0
      ? [...evaluation.counts].sort((a, b) => a - b)
      : null
  const countText = sortedCounts
    ? `Candidates per frame: min ${sortedCounts[0]}, median ${sortedCounts[sortedCounts.length >> 1]
    }, max ${sortedCounts[sortedCounts.length - 1]}.`
    : ''
  return (
    <div className="scanner-debug">
      <h3>Automatic detection (testing)</h3>
      <p className="scanner-hint">
        White boxes are sticker candidates. A green outline with numbered dots
        means a face was found. Dot 0 should be the top-left sticker as you see
        it on screen, and 2 the top-right.
      </p>

      <ul className="scanner-debug-list">
        <li>
          Candidates: <strong>{stats ? stats.candidates : '—'}</strong>
        </li>
        <li>
          Face found:{' '}
          <strong>{stats ? (stats.found ? 'yes' : 'no') : '—'}</strong>
          {stats && stats.found && ` (fit ${Math.round(stats.score * 100)}%)`}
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
        {countText && <span> {countText}</span>}
      </p>
    </div>
  )
}

export default AutoDetectionPanel