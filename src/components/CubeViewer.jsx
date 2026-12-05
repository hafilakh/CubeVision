import { useEffect, useMemo, useRef, useState } from 'react'
import { buildHighlightStyles } from '../utils/highlightPlan'

const KEY_STEP = Math.PI / 12
const KEY_ROTATIONS = {
  ArrowLeft: [KEY_STEP, 0],
  ArrowRight: [KEY_STEP, 0],
  ArrowUp: [0, -KEY_STEP],
  ArrowDown: [0, KEY_STEP],
}

// Shows the cube it is given in 3D. It never changes the cube.
//
// moveRequest = { move, nonce, duration } plays one layer turn. Each request
// must be a new object with a new nonce. onMoveComplete is called with
// { move, nonce, completed } when the request ends.
function CubeViewer({
  cube,
  highlights = null,
  focusRequest = null,
  moveRequest = null,
  onMoveComplete = null,
}) {
  const stageRef = useRef(null)
  const sceneRef = useRef(null)
  const cubeRef = useRef(cube)
  const styles = useMemo(() => buildHighlightStyles(highlights), [highlights])
  const stylesRef = useRef(styles)
  const handledNonceRef = useRef(null)
  const onMoveCompleteRef = useRef(onMoveComplete)
  const unmountedRef = useRef(false)
  const hasHighlights = styles.some(Boolean)
  const [status, setStatus] = useState('loading') // loading | ready | unavailable

  // Create the 3D scene once. Three.js is loaded only now, as its own file.
  useEffect(() => {
    let cancelled = false
    let scene = null

    import('../three/cubeScene.js')
      .then(({ CubeScene }) => {
        if (cancelled || !stageRef.current) return
        scene = new CubeScene(stageRef.current)
        sceneRef.current = scene
        scene.setCubeState(cubeRef.current)
        scene.setHighlights(stylesRef.current)
        setStatus('ready')
      })
      .catch(() => {
        if (!cancelled) setStatus('unavailable')
      })

    return () => {
      cancelled = true
      sceneRef.current = null
      if (scene) scene.dispose()
    }
  }, [])

  // Redraw whenever the entered cube changes.
  useEffect(() => {
    cubeRef.current = cube
    if (sceneRef.current) sceneRef.current.setCubeState(cube)
  }, [cube])

  // Show or hide outlines whenever the highlight list changes.
  useEffect(() => {
    stylesRef.current = styles
    if (sceneRef.current) sceneRef.current.setHighlights(styles)
  }, [styles])

  // Turn the camera when a new focus request arrives. Each request must
  // be a new object, such as { face: 'F', nonce: 3 }.
  useEffect(() => {
    if (focusRequest && sceneRef.current) {
      sceneRef.current.focusOn(focusRequest.face)
    }
  }, [focusRequest])

  // Always call the newest onMoveComplete, and ignore results after unmount.
  useEffect(() => {
    onMoveCompleteRef.current = onMoveComplete
  }, [onMoveComplete])

  useEffect(() => {
    unmountedRef.current = false
    return () => {
      unmountedRef.current = true
    }
  }, [])
  // Play one layer turn per new request. A nonce we have already handled is
  // ignored. While the scene is still loading the request waits. If the 3D
  // view is unavailable, the move is reported as done so playback still
  // steps through the solution without animation.
  useEffect(() => {
    if (!moveRequest) return
    if (handledNonceRef.current === moveRequest.nonce) return
    const { move, nonce, duration = 600 } = moveRequest

    if (status === 'unavailable') {
      handledNonceRef.current = nonce
      Promise.resolve().then(() => {
        if (!unmountedRef.current) {
          onMoveCompleteRef.current?.({ move, nonce, completed: true })
        }
      })
      return
    }

    if (!sceneRef.current) return
    handledNonceRef.current = nonce
    sceneRef.current.animateMove(move, duration).then((completed) => {
      if (unmountedRef.current) return
      onMoveCompleteRef.current?.({ move, nonce, completed })
    })
  }, [moveRequest, status])
  function handleKeyDown(event) {
    const rotation = KEY_ROTATIONS[event.key]
    if (!rotation || !sceneRef.current) return
    event.preventDefault()
    sceneRef.current.rotateBy(...rotation)
  }

  return (
    <section className="cube-viewer" aria-labelledby="viewer-title">
      <div className="viewer-header">
        <h3 id="viewer-title">Your cube in 3D</h3>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => sceneRef.current?.resetView()}
          disabled={status !== 'ready'}
        >
          Reset view
        </button>
      </div>

      <div className="viewer-frame">
        <div
          ref={stageRef}
          className="viewer-stage"
          tabIndex={0}
          role="group"
          aria-label="Interactive 3D view of the cube you entered"
          aria-describedby="viewer-hint"
          onKeyDown={handleKeyDown}
        />
        {status === 'loading' && (
          <p className="viewer-message" role="status">
            Loading 3D view...
          </p>
        )}
        {status === 'unavailable' && (
          <p className="viewer-message" role="status">
            The 3D view is not available on this device or browser. You can
            still enter and validate colors with the face grids above.
          </p>
        )}
      </div>

      <p id="viewer-hint" className="viewer-hint">
        Drag to rotate, scroll or pinch to zoom, or use the arrow keys. This
        view only moves the camera. It mirrors the colors you entered, and
        gray stickers are not entered yet.
      </p>
      {hasHighlights && (
        <p className="viewer-hint">
          Outlines mark problems: a solid ring is a confirmed impossible
          piece, corner brackets mark related pieces, and a thin ring marks
          stickers not entered yet.
        </p>
      )}
    </section>
  )
}

export default CubeViewer