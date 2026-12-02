import test from 'node:test'
import assert from 'node:assert/strict'
import { expires, parseDate, remaining, trend, windows } from '../src/usage.ts'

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
