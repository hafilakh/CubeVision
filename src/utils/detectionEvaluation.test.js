import test from 'node:test'
import assert from 'node:assert/strict'
import { summarizeEvaluation } from './detectionEvaluation.js'

test('cube in view: 80% or more passes', () => {
  assert.equal(summarizeEvaluation('cube', 100, 80).passed, true)
  assert.equal(summarizeEvaluation('cube', 100, 97).passed, true)
})

test('cube in view: below 80% fails', () => {
  const result = summarizeEvaluation('cube', 100, 79)
  assert.equal(result.passed, false)
  assert.match(result.message, /79%/)
})

test('empty background: any detection fails', () => {
  assert.equal(summarizeEvaluation('empty', 100, 0).passed, true)
  const result = summarizeEvaluation('empty', 100, 1)
  assert.equal(result.passed, false)
  assert.match(result.message, /1 of 100/)
})

test('no frames never passes', () => {
  assert.equal(summarizeEvaluation('cube', 0, 0).passed, false)
  assert.equal(summarizeEvaluation('empty', 0, 0).passed, false)
})