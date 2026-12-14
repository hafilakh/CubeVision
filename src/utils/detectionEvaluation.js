// Judges the 100-frame detection tests. Pure JavaScript.
export const EVALUATION_FRAMES = 100
export const MIN_DETECTION_RATE = 0.8

// mode: 'cube' (a cube is in view) or 'empty' (no cube in view).
export function summarizeEvaluation(mode, frames, found) {
  const rate = frames > 0 ? found / frames : 0
  const percent = Math.round(rate * 100)

  if (mode === 'empty') {
    const passed = frames > 0 && found === 0
    return {
      rate,
      percent,
      passed,
      message: passed
        ? `Pass: no face was reported in ${frames} frames without a cube.`
        : `Fail: a face was reported in ${found} of ${frames} frames without a cube.`,
    }
  }

  const passed = frames > 0 && rate >= MIN_DETECTION_RATE
  return {
    rate,
    percent,
    passed,
    message: `${passed ? 'Pass' : 'Fail'}: the face was found in ${found} of ${frames} frames (${percent}%). The target is at least ${Math.round(MIN_DETECTION_RATE * 100)}%.`,
  }
}