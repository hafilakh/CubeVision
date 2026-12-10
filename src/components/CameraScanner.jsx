import { useCallback, useEffect, useRef, useState } from 'react'
import {
  formatConfidence,
  getGuide,
  guideToPercent,
  scanFrame,
} from '../utils/scanFrame'
import AutoDetectionPanel from './AutoDetectionPanel'

const CONSTRAINTS = {
  video: { width: { ideal: 1280 }, height: { ideal: 720 } },
  audio: false,
}

const PLACEHOLDERS = {
  idle: 'The camera is off. Press Start camera to begin.',
  starting: 'Starting the camera. If your browser asks, choose Allow.',
  denied:
    'Camera access is blocked. Allow the camera for this site in your browser settings, then press Start camera again.',
  unavailable:
    'No camera was found, or it was disconnected. Connect a camera and try again.',
  error:
    'The camera could not start. Another app may be using it. Close other apps that use the camera and try again.',
  unsupported:
    'This browser cannot use the camera here. The camera needs a modern browser and a secure page (https or localhost).',
}

function cameraSupported() {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)
  )
}

function statusForError(error) {
  const name = error && error.name
  if (
    name === 'NotAllowedError' ||
    name === 'SecurityError' ||
    name === 'PermissionDeniedError'
  ) {
    return 'denied'
  }
  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    name === 'OverconstrainedError'
  ) {
    return 'unavailable'
  }
  return 'error'
}

function readSize(video) {
  const width = video.videoWidth
  const height = video.videoHeight
  return width > 0 && height > 0 ? { width, height } : null
}

// Copies the current video frame into a temporary canvas and reads its
// pixels. The picture is not mirrored. Nothing is saved or sent anywhere.
function captureFrame(video) {
  const size = readSize(video)
  if (!size || video.readyState < 2) return null
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.drawImage(video, 0, 0, size.width, size.height)
  const image = context.getImageData(0, 0, size.width, size.height)
  canvas.width = 0
  canvas.height = 0
  return { width: size.width, height: size.height, data: image.data }
}

function label(color) {
  return color ? color.charAt(0).toUpperCase() + color.slice(1) : 'Unknown'
}

function CameraScanner() {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const requestRef = useRef(0)
  const [status, setStatus] = useState(() =>
    cameraSupported() ? 'idle' : 'unsupported'
  )
  const [frameSize, setFrameSize] = useState(null)
  const [capture, setCapture] = useState(null)
  const [notice, setNotice] = useState('')
  const overlayRef = useRef(null)
  const [mode, setMode] = useState('manual') // 'manual' or 'auto'
  const [showMeasurements, setShowMeasurements] = useState(false)

  // Stops every track and detaches the stream from the video.
  const releaseStream = useCallback(() => {
    const stream = streamRef.current
    streamRef.current = null
    if (stream) stream.getTracks().forEach((track) => track.stop())
    const video = videoRef.current
    if (video) video.srcObject = null
  }, [])

  // Also invalidates any camera request that has not answered yet, so a
  // late "Allow" cannot leave the camera running.
  const cancelPending = useCallback(() => {
    requestRef.current += 1
    releaseStream()
  }, [releaseStream])

  // Turn the camera off when the component goes away.
  useEffect(() => {
    return () => cancelPending()
  }, [cancelPending])

  // Keep the displayed frame size in step with the real video size.
  useEffect(() => {
    const video = videoRef.current
    if (!video) return undefined
    const sync = () => setFrameSize(readSize(video))
    video.addEventListener('loadedmetadata', sync)
    video.addEventListener('resize', sync)
    return () => {
      video.removeEventListener('loadedmetadata', sync)
      video.removeEventListener('resize', sync)
    }
  }, [])

  const startCamera = useCallback(async () => {
    if (!cameraSupported()) {
      setStatus('unsupported')
      return
    }
    cancelPending()
    const id = requestRef.current
    setStatus('starting')
    setNotice('')
    setCapture(null)

    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia(CONSTRAINTS)
    } catch (error) {
      if (id === requestRef.current) setStatus(statusForError(error))
      return
    }

    // The scanner was closed, restarted or removed while the browser was
    // asking for permission. Release the camera right away.
    if (id !== requestRef.current) {
      stream.getTracks().forEach((track) => track.stop())
      return
    }

    streamRef.current = stream
    stream.getVideoTracks().forEach((track) => {
      track.addEventListener('ended', () => {
        if (id !== requestRef.current) return
        releaseStream()
        setFrameSize(null)
        setStatus('unavailable')
      })
    })

    const video = videoRef.current
    if (!video) {
      releaseStream()
      return
    }
    video.srcObject = stream
    try {
      await video.play()
    } catch {
      if (id === requestRef.current) {
        releaseStream()
        setStatus('error')
      }
      return
    }
    if (id === requestRef.current) {
      setFrameSize(readSize(video))
      setStatus('live')
    }
  }, [cancelPending, releaseStream])

  const stopCamera = useCallback(() => {
    cancelPending()
    setStatus('idle')
    setFrameSize(null)
    setCapture(null)
    setNotice('')
  }, [cancelPending])

  function handleCapture() {
    const video = videoRef.current
    const frame = video ? captureFrame(video) : null
    if (!frame) {
      setNotice('The camera is not ready yet. Wait a moment and try again.')
      return
    }
    if (
      !frameSize ||
      frame.width !== frameSize.width ||
      frame.height !== frameSize.height
    ) {
      setFrameSize({ width: frame.width, height: frame.height })
      setNotice('The camera view just changed size. Line up the cube and capture again.')
      return
    }
    const scan = scanFrame(frame)
    if (!scan) {
      setNotice('That frame could not be read. Try again.')
      return
    }
    setNotice('')
    setCapture({ samples: scan.samples, results: scan.results })
  }
  // Copies the last capture's raw numbers so they can be pasted into the chat.
  async function copyReadings() {
    if (!capture) return
    const text = JSON.stringify({
      samples: capture.samples.map((rgb) => rgb.map(Math.round)),
      detected: capture.results.map((r) => ({
        color: r.color,
        confidence: Number(r.confidence.toFixed(2)),
        runnerUp: r.runnerUp,
      })),
    })
    try {
      await navigator.clipboard.writeText(text)
      setNotice('Readings copied. Paste them into the chat with the true colors.')
    } catch {
      setNotice('Could not copy automatically.')
    }
  }
  const isLive = status === 'live'
  const guide = frameSize ? getGuide(frameSize.width, frameSize.height) : null
  const percent = guide
    ? guideToPercent(guide, frameSize.width, frameSize.height)
    : null
  const uncertainCount = capture
    ? capture.results.filter((result) => result.uncertain).length
    : 0

  return (
    <section className="cube-scanner" id="scan" aria-labelledby="scanner-title">
      <div className="cube-scanner-inner">
        <h2 id="scanner-title">Scan with your camera</h2>
        <p className="scanner-intro">
          Hold one face of your cube flat toward the camera and line it up with
          the square. The detected colors are only shown here for checking.
          They are not added to your cube yet.
        </p>
        <p className="scanner-privacy">
          Camera images stay in your browser. Nothing is uploaded or saved.
        </p>

        <div className="scanner-layout">
          <div className="scanner-camera">
            <div className="scanner-mode" role="group" aria-label="Scanning mode">
              <button
                type="button"
                aria-pressed={mode === 'manual'}
                onClick={() => setMode('manual')}
              >
                Manual (fixed square)
              </button>
              <button
                type="button"
                aria-pressed={mode === 'auto'}
                onClick={() => setMode('auto')}
              >
                Automatic (testing)
              </button>
            </div>
            {mode === 'auto' && (
              <p className="scanner-mode-hint">
                Automatic mode looks for the cube anywhere in view. For now it
                only shows what it finds. It does not read colors yet.
              </p>
            )}
            <div
              className="scanner-stage"
              style={{
                aspectRatio:
                  isLive && frameSize
                    ? `${frameSize.width} / ${frameSize.height}`
                    : '4 / 3',
              }}
            >
              <video
                ref={videoRef}
                className="scanner-video"
                autoPlay
                muted
                playsInline
                aria-label="Live camera preview"
              />
              {isLive && mode === 'manual' && percent && (
                <div
                  className="scanner-guide"
                  aria-hidden="true"
                  style={{
                    left: `${percent.left}%`,
                    top: `${percent.top}%`,
                    width: `${percent.width}%`,
                    height: `${percent.height}%`,
                  }}
                >
                  {Array.from({ length: 9 }, (_, i) => (
                    <span key={i} />
                  ))}
                </div>
              )}

              {isLive && mode === 'auto' && (
                <canvas
                  ref={overlayRef}
                  className="scanner-overlay"
                  aria-hidden="true"
                />
              )} 
              {!isLive && (
                <p className="scanner-placeholder" role="status">
                  {PLACEHOLDERS[status]}
                </p>
              )}
            </div>

            <div className="scanner-actions">
              {!isLive && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={startCamera}
                  disabled={status === 'starting' || status === 'unsupported'}
                >
                  {status === 'starting' ? 'Starting...' : 'Start camera'}
                </button>
              )}
              {isLive && (
                <>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={handleCapture}
                    disabled={!frameSize || mode !== 'manual'}
                  >
                    Capture face
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={stopCamera}
                  >
                    Stop camera
                  </button>
                </>
              )}
            </div>
            {notice && (
              <p className="scanner-notice" role="status">
                {notice}
              </p>
            )}
          </div>

          <div className="scanner-result">
            {isLive && mode === 'auto' && (
              <AutoDetectionPanel videoRef={videoRef} overlayRef={overlayRef} />
            )}
            <h3>Detected colors</h3>
            {!capture && (
              <p className="scanner-hint">
                Start the camera, line up one face, and press Capture face.
              </p>
            )}
            {capture && (
              <>
                <p className="scanner-hint" role="status">
                  {uncertainCount === 0
                    ? 'All 9 stickers were read with good confidence.'
                    : `${uncertainCount} of 9 stickers need checking.`}{' '}
                  Confidence is an estimate, not a guarantee.
                </p>
                <ol
                  className="scan-grid"
                  aria-label="Detected sticker colors, row by row"
                >
                  {capture.results.map((result, index) => (
                    <li
                      key={index}
                      className={`scan-cell ${result.uncertain ? 'is-uncertain' : ''
                        }`}
                    >
                      <span className="scan-sr">
                        Row {Math.floor(index / 3) + 1}, column {(index % 3) + 1}
                        {index === 4 ? ', center' : ''}:{' '}
                      </span>
                      <span
                        className={`scan-swatch ${result.color ? `cell-${result.color}` : ''
                          }`}
                        aria-hidden="true"
                      />
                      <span className="scan-name">{label(result.color)}</span>
                      <span className="scan-confidence">
                        {formatConfidence(result.confidence)}
                      </span>
                      {showMeasurements && (
                        <span className="scan-measure">
                          rgb {capture.samples[index].map(Math.round).join(', ')}
                          <br />
                          next: {result.runnerUp}
                        </span>
                      )}
                      {result.uncertain && (
                        <span className="scan-flag">⚠ Check</span>
                      )}
                    </li>
                  ))}
                </ol>
                <div className="scanner-tools">
                  <label>
                    <input
                      type="checkbox"
                      checked={showMeasurements}
                      onChange={(event) => setShowMeasurements(event.target.checked)}
                    />{' '}
                    Show measurements
                  </label>
                  <button type="button" className="btn-secondary" onClick={copyReadings}>
                    Copy readings
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

export default CameraScanner