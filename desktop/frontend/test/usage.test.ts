import test from 'node:test'
import assert from 'node:assert/strict'
import { combineActivity, expires, parseDate, remaining, trend, windows } from '../src/usage.ts'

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
