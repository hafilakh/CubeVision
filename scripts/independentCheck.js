/* global process */
// Usage: node scripts/independentCheck.js mycube.txt
// File format, one face per line, 9 letters (w y r o b g) read row by row
// exactly as the app shows each face:   U wwwwwwwww
import { readFileSync } from 'node:fs'
import { validateCube } from '../src/utils/cubeValidator.js'
import {
  CORNER_SLOTS,
  EDGE_SLOTS,
  FACES,
  analyze,
  flipEdge,
  twistCorner,
} from './referenceChecker.js'

const NAMES = { w: 'white', y: 'yellow', r: 'red', o: 'orange', b: 'blue', g: 'green' }
const path = process.argv[2] ?? 'mycube.txt'

const cube = {}
for (const line of readFileSync(path, 'utf8').split('\n')) {
  const match = /^\s*([URFDLB])\s+([wyrobg]{9})\s*$/i.exec(line)
  if (match) cube[match[1].toUpperCase()] = [...match[2].toLowerCase()].map((c) => NAMES[c])
}
for (const face of FACES) {
  if (!cube[face]) {
    console.log(`Missing or malformed line for face ${face}`)
    process.exit(1)
  }
}

const report = analyze(cube)
const app = validateCube(cube)
console.log(`Independent checker: ${report.legal ? 'LEGAL' : 'ILLEGAL'}`)
console.log(`App validator:       ${app.status.toUpperCase()}`)
console.log(
  report.legal === (app.status === 'valid')
    ? 'The two AGREE.'
    : '*** The two DISAGREE: possible validator bug. Send me this output. ***'
)

if (report.problems.length > 0) {
  console.log('\nProblems found by the independent checker:')
  report.problems.forEach((problem) => console.log(`  - ${problem}`))
}

console.log('\nCorners (slot: stickers read clockwise -> piece found, twist 0/1/2)')
report.corners.forEach((c) =>
  console.log(
    `  ${c.slot.padEnd(4)} ${c.colors.join('/').padEnd(24)} -> ${c.piece ?? 'NOT A REAL CORNER'}${c.piece ? `   twist ${c.twist}` : ''}`
  )
)
console.log(`  Twist total: ${report.twistSum} (must be a multiple of 3)`)

console.log('\nEdges (slot: stickers -> piece found, flip 0/1)')
report.edges.forEach((e) =>
  console.log(
    `  ${e.slot.padEnd(3)} ${e.colors.join('/').padEnd(16)} -> ${e.piece ?? 'NOT A REAL EDGE'}${e.piece ? `   flip ${e.flip}` : ''}`
  )
)
console.log(`  Flip total: ${report.flipSum} (must be even)`)
if (report.cornerParity !== null) {
  console.log(`  Permutation parity: corners ${report.cornerParity}, edges ${report.edgeParity} (must match)`)
}

if (report.legal) {
  console.log('\nThis cube is legal. Nothing to fix.')
  process.exit(0)
}

// Try to find the smallest change that makes the cube legal: one, then two.
const ops = []
CORNER_SLOTS.forEach((slot, i) => {
  const group = `corner ${slot.map((s) => s.face).join('')}`
  ops.push({ group, label: `${group}, rotate its 3 stickers one way`, apply: (c) => twistCorner(c, i, 1) })
  ops.push({ group, label: `${group}, rotate its 3 stickers the other way`, apply: (c) => twistCorner(c, i, -1) })
})
EDGE_SLOTS.forEach((slot, i) => {
  const group = `edge ${slot.map((s) => s.face).join('')}`
  ops.push({ group, label: `${group}, swap its 2 stickers`, apply: (c) => flipEdge(c, i) })
})

function changes(from, to) {
  const lines = []
  for (const face of FACES) {
    from[face].forEach((color, i) => {
      if (color !== to[face][i]) {
        lines.push(`        ${face} face, row ${Math.floor(i / 3) + 1}, column ${(i % 3) + 1}: ${color} -> ${to[face][i]}`)
      }
    })
  }
  return lines
}

const singles = ops.filter((op) => analyze(op.apply(cube)).legal)
console.log('\nSmallest fixes (compare these with your PHYSICAL cube):')
if (singles.length > 0) {
  singles.slice(0, 10).forEach((op) => {
    console.log(`  * ${op.label}`)
    changes(cube, op.apply(cube)).forEach((line) => console.log(line))
  })
} else {
  const pairs = []
  for (let a = 0; a < ops.length; a++) {
    for (let b = a + 1; b < ops.length; b++) {
      if (ops[a].group === ops[b].group) continue
      const next = ops[b].apply(ops[a].apply(cube))
      if (analyze(next).legal) pairs.push({ label: `${ops[a].label} AND ${ops[b].label}`, next })
    }
  }
  if (pairs.length === 0) {
    console.log('  No fix with one or two corner or edge changes. Several entry errors are likely.')
  }
  pairs.slice(0, 10).forEach((pair) => {
    console.log(`  * ${pair.label}`)
    changes(cube, pair.next).forEach((line) => console.log(line))
  })
}