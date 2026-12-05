import test from 'node:test'
import assert from 'node:assert/strict'
import { combineActivity, expires, parseDate, remaining, remainingWindowTime, trend, weeklyUsage, windows, type Account } from '../src/usage.ts'

test('a weekly-only quota survives and zero remaining is distinct from missing data', () => {
  assert.deepEqual(windows(undefined), [])
  const weekly = { usedPercent: 100, windowDurationMins: 10080 }
  assert.deepEqual(windows({ secondary: weekly }), [weekly])
  assert.equal(remaining(weekly), 0)
  assert.equal(remaining({ usedPercent: -1 }), 100)
})

test('the usage chart preserves missing days and genuine zeroes', () => {
  const result = trend(
    [
      { startDate: '2026-12-02', tokens: 0 },
      { startDate: '2026-12-01', tokens: 42 },
    ],
    new Date('2026-12-02T00:00:00Z'),
    3,
  )
  assert.deepEqual(
    result.map((day) => day.tokens),
    [null, 42, 0],
  )
  assert.deepEqual(trend([], new Date('2026-12-02T00:00:00Z')), [])
  assert.equal(parseDate('0001-01-01T00:00:00Z'), null)
})

test('only future expiries of available resets are shown', () => {
  assert.equal(
    expires(
      {
        status: 'fresh',
        rateLimits: {
          rateLimits: {},
          rateLimitResetCredits: {
            availableCount: 2,
            credits: [
              { status: 'used', resetType: 'full', expiresAt: 11 },
              { status: 'available', resetType: 'full', expiresAt: 13 },
              { status: 'available', resetType: 'full', expiresAt: 9 },
              { status: 'available', resetType: 'full', expiresAt: 12 },
            ],
          },
        },
      },
      10000,
    ),
    12,
  )
})

test('overview sums matching UTC days and leaves missing activity undefined', () => {
  const first = {
    id: 'first', alias: 'First', active: true,
    usage: { status: 'fresh', tokenUsage: {
      summary: { lifetimeTokens: 81 },
      dailyUsageBuckets: [{ startDate: '2026-12-02', tokens: 5 }],
    } },
  }
  const second = {
    id: 'second', alias: 'Second', active: false,
    usage: { status: 'fresh', tokenUsage: {
      summary: { lifetimeTokens: 19 },
      dailyUsageBuckets: [{ startDate: '2026-12-02T00:00:00Z', tokens: 3 }],
    } },
  }
  assert.deepEqual(combineActivity([]), { lifetime: undefined, daily: [] })
  assert.deepEqual(combineActivity([first, second]), {
    lifetime: 100,
    daily: [{ startDate: '2026-12-02', tokens: 8 }],
  })
})

test('time-left tick omits missing, expired and out-of-window reset times', () => {
  const now = Date.parse('2026-12-03T08:00:00Z')
  const window = { usedPercent: 90, windowDurationMins: 300, resetsAt: now / 1000 + 9000 }
  assert.equal(remainingWindowTime(window, now, now), 50)
  assert.equal(remainingWindowTime({ ...window, resetsAt: now / 1000 }, now, now), null)
  assert.equal(remainingWindowTime({ ...window, resetsAt: now / 1000 + 30000 }, now, now), null)
  assert.equal(remainingWindowTime({ ...window, windowDurationMins: null }, now, now), null)
})

test('idle placeholder never becomes a countdown as the cached reading ages', () => {
  const fetchedAt = Date.parse('2026-12-03T08:00:00Z')
  const later = fetchedAt + 10 * 60000
  const window = { usedPercent: 0, windowDurationMins: 300, resetsAt: fetchedAt / 1000 + 300 * 60 }
  assert.equal(remainingWindowTime(window, later, fetchedAt), null)
  assert.ok(remainingWindowTime({ ...window, resetsAt: window.resetsAt - 60 }, later, fetchedAt)! > 0)
  assert.ok(remainingWindowTime({ ...window, usedPercent: 1 }, later, fetchedAt)! > 0)
})

test('weekly card payload contains only dates and aggregate usage and preserves missing days', () => {
  const report = weeklyUsage([
    { id: 'sample-id', alias: 'private-alias', email: 'secret@example.test', active: true, usage: {
      status: 'fresh', tokenUsage: { summary: { lifetimeTokens: 7000 }, dailyUsageBuckets: [
        { startDate: '2026-11-26', tokens: 100 },
        { startDate: '2026-12-02', tokens: 42 },
        { startDate: '2026-12-03', tokens: 0 },
      ] },
    } },
  ], Date.parse('2026-12-03T08:00:00Z'))
  assert.equal(report.total, 42)
  assert.equal(report.peak, 42)
  assert.equal(report.covered, 2)
  assert.deepEqual(report.days.map((day) => day.tokens), [null, null, null, null, null, 42, 0])
  assert.doesNotMatch(JSON.stringify(report), /sample-id|private-alias|secret@|7000/)
})
