import test from 'node:test'
import assert from 'node:assert/strict'
import { combineActivity, expires, nextAccount, parseDate, remaining, remainingWindowTime, trend, weeklyUsage, windows, type Account } from '../src/usage.ts'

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

test('handoff chooses the strongest usable account and respects exclusions and stale data', () => {
  const now = Date.parse('2026-12-03T08:00:00Z')
  const sample = (id: string, usedPercent: number, age = 0, reset = 3600): Account => ({
    id, alias: id, active: id === 'active',
    usage: {
      status: 'fresh',
      fetchedAt: new Date(now - age * 60000).toISOString(),
      rateLimits: { rateLimits: { primary: { usedPercent, resetsAt: now / 1000 + reset } } },
    },
  })
  const error = sample('error', 0)
  error.usage!.error = 'offline'
  const blocked = { ...sample('blocked', 0), quotaBlocked: true }
  const accounts = [blocked, sample('active', 80), sample('good', 34), sample('best', 18), sample('old', 2, 18), sample('ended', 1, 0, -1), error]
  assert.equal(nextAccount(accounts, [], now, 15)?.account.id, 'best')
  assert.equal(nextAccount(accounts, ['best'], now, 15)?.account.id, 'good')
  assert.equal(nextAccount(accounts, ['best', 'good'], now, 15), undefined)
  assert.equal(nextAccount([sample('active', 20), ...accounts.filter((account) => !account.active)], [], now, 15), undefined)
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
