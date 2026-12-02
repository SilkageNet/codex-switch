import assert from 'node:assert/strict'
import test from 'node:test'
import { collapsed, hudMode, updateHUD } from '../src/hudState.ts'

test('a quick pass across the rail cannot open a stale preview', () => {
  const first = updateHUD(collapsed, { type: 'hover', id: 'one' })
  const second = updateHUD(first, { type: 'hover', id: 'two' })
  assert.equal(updateHUD(second, { type: 'timer', expected: first }), second)
  assert.equal(updateHUD(second, { type: 'unhover', id: 'one' }), second)
  const left = updateHUD(second, { type: 'unhover', id: 'two' })
  assert.equal(updateHUD(left, { type: 'timer', expected: second }), collapsed)
})

test('crossing the gap keeps the preview open and leaving animates before collapsing', () => {
  const pending = updateHUD(collapsed, { type: 'hover', id: 'one' })
  const preview = updateHUD(pending, { type: 'timer', expected: pending })
  const leaving = updateHUD(preview, { type: 'leave' })
  const back = updateHUD(leaving, { type: 'enter' })
  assert.deepEqual(back, preview)
  assert.equal(updateHUD(back, { type: 'timer', expected: leaving }), back)
  const leaveAgain = updateHUD(back, { type: 'leave' })
  const closing = updateHUD(leaveAgain, { type: 'timer', expected: leaveAgain })
  assert.equal(hudMode(closing), 'preview')
  assert.equal(updateHUD(closing, { type: 'timer', expected: closing }), collapsed)
})

test('a pinned account ignores pointer changes until another account is clicked', () => {
  const one = updateHUD(collapsed, { type: 'select', id: 'one' })
  assert.equal(updateHUD(one, { type: 'hover', id: 'two' }), one)
  assert.equal(updateHUD(one, { type: 'leave' }), one)
  const two = updateHUD(one, { type: 'select', id: 'two', toggle: true })
  assert.deepEqual(two, { phase: 'pinned', id: 'two' })
  const closing = updateHUD(two, { type: 'select', id: 'two', toggle: true })
  assert.equal(hudMode(closing), 'pinned')
  assert.equal(updateHUD(closing, { type: 'timer', expected: closing }), collapsed)
})
