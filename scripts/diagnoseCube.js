/* global process */
// Usage: node scripts/diagnoseCube.js mycube.txt
// File format, one face per line, 9 letters read row by row exactly as
// shown in the app (w y r o b g):
//   U wwwwwwwww
//   D ...
import { readFileSync } from 'node:fs'
import { validateCube, FACE_IDS } from '../src/utils/cubeValidator.js'

const NAMES = { w: 'white', y: 'yellow', r: 'red', o: 'orange', b: 'blue', g: 'green' }
const COLORS = Object.values(NAMES)
const path = process.argv[2]
if (!path) {
  console.log('Usage: node scripts/diagnoseCube.js <file>')
  process.exit(1)
}

const cube = {}
for (const line of readFileSync(path, 'utf8').split('\n')) {
  const match = /^\s*([URFDLB])\s+([wyrobg]{9})\s*$/i.exec(line)
  if (match) cube[match[1].toUpperCase()] = [...match[2].toLowerCase()].map((c) => NAMES[c])
}
for (const id of FACE_IDS) {
  if (!cube[id]) {
    console.log(`Missing or malformed line for face ${id}`)
    process.exit(1)
  }
}

const isValid = (c) => validateCube(c).status === 'valid'
const result = validateCube(cube)
console.log('Status:', result.status)
result.levels.forEach((level) => {
  console.log(`  ${level.title}: ${level.status}`)
  level.problems.forEach((problem) => console.log(`     - ${problem}`))
})
console.log('Centers (should be U white, D yellow, F green, B blue, R red, L orange):',
  FACE_IDS.map((id) => `${id}=${cube[id][4]}`).join(' '))
if (result.status === 'valid') process.exit(0)

const rotate = (f) => f.map((_, i) => f[3 * (2 - (i % 3)) + Math.floor(i / 3)])
const mirror = (f) => f.map((_, i) => f[3 * Math.floor(i / 3) + 2 - (i % 3)])
const variants = {
  'rotated 90° clockwise': rotate,
  'rotated 180°': (f) => rotate(rotate(f)),
  'rotated 90° counterclockwise': (f) => rotate(rotate(rotate(f))),
  'mirrored left-right': mirror,
  'mirrored, then rotated 90°': (f) => rotate(mirror(f)),
  'mirrored, then rotated 180°': (f) => rotate(rotate(mirror(f))),
  'mirrored, then rotated 270°': (f) => rotate(rotate(rotate(mirror(f)))),
}

console.log('\nFixes that would make it valid:')
let found = 0
for (const id of FACE_IDS) {
  for (const [name, fn] of Object.entries(variants)) {
    if (isValid({ ...cube, [id]: fn(cube[id]) })) {
      console.log(`  Face ${id} entered ${name}`)
      found++
    }
  }
}
for (const id of FACE_IDS) {
  for (let i = 0; i < 9; i++) {
    if (i === 4) continue
    for (const color of COLORS) {
      if (color === cube[id][i]) continue
      const face = [...cube[id]]
      face[i] = color
      if (isValid({ ...cube, [id]: face })) {
        console.log(`  One sticker: face ${id}, position ${i + 1} (row ${Math.floor(i / 3) + 1}, col ${(i % 3) + 1}) should be ${color}`)
        found++
      }
    }
  }
}
const cells = FACE_IDS.flatMap((id) => [0, 1, 2, 3, 5, 6, 7, 8].map((i) => [id, i]))
for (let a = 0; a < cells.length; a++) {
  for (let b = a + 1; b < cells.length; b++) {
    const [fa, ia] = cells[a]
    const [fb, ib] = cells[b]
    if (cube[fa][ia] === cube[fb][ib]) continue
    const next = { ...cube, [fa]: [...cube[fa]], [fb]: [...cube[fb]] }
    next[fa][ia] = cube[fb][ib]
    next[fb][ib] = cube[fa][ia]
    if (isValid(next)) {
      console.log(`  Swap: face ${fa} pos ${ia + 1} with face ${fb} pos ${ib + 1}`)
      if (++found > 25) process.exit(0)
    }
  }
}
if (found === 0) console.log('  None. The problem is not one simple entry mistake.')