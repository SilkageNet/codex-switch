export type Window = { usedPercent: number; windowDurationMins?: number | null; resetsAt?: number | null }
export type Rate = {
  limitId?: string | null
  limitName?: string | null
  primary?: Window | null
  secondary?: Window | null
  credits?: { hasCredits: boolean; unlimited: boolean; balance?: string | null } | null
  individualLimit?: { limit: string; used: string; remainingPercent: number; resetsAt: number } | null
}
export type Bucket = { startDate: string; tokens: number }
export type Usage = {
  status: string
  fetchedAt?: string
  planType?: string
  error?: string
  partial?: string[] | null
  rateLimits?: {
    rateLimits: Rate
    rateLimitsByLimitId?: Record<string, Rate | undefined> | null
    rateLimitResetCredits?: {
      availableCount: number
      credits?:
        | { status: string; resetType: string; expiresAt?: number | null; title?: string | null }[]
        | null
    } | null
  } | null
  tokenUsage?: {
    summary: {
      lifetimeTokens?: number | null
      peakDailyTokens?: number | null
      currentStreakDays?: number | null
      longestStreakDays?: number | null
      longestRunningTurnSec?: number | null
    }
    dailyUsageBuckets?: Bucket[] | null
  } | null
}
export type Account = { id: string; alias: string; email?: string; avatarUrl?: string; active: boolean; wakeNotNeeded?: boolean; wakePending?: boolean; quotaBlocked?: boolean; usage?: Usage | null }
export type Board = {
  accounts: Account[]
  liveEmail?: string
  liveState?: string
  canSwitch: boolean
  canOpenCodex: boolean
  canRequestQuit: boolean
  codexBinary?: string
  executableError?: string
  cacheError?: string
}

export function primaryRate(usage?: Usage | null) {
  return usage?.rateLimits?.rateLimitsByLimitId?.codex ?? usage?.rateLimits?.rateLimits
}

export function windows(rate?: Rate | null) {
  return [rate?.primary, rate?.secondary]
    .filter((window): window is Window => window != null)
    .sort((a, b) => (a.windowDurationMins ?? Infinity) - (b.windowDurationMins ?? Infinity))
}

export function remaining(window: Window) {
  return Math.max(0, Math.min(100, 100 - window.usedPercent))
}

export function tightestQuota(usage?: Usage | null) {
  if (!usage || usage.status === 'unavailable') return undefined
  const rate = primaryRate(usage)
  return [rate?.primary, rate?.secondary]
    .filter((window) => window != null)
    .reduce<Window | undefined>((tightest, window) =>
      !tightest || window.usedPercent > tightest.usedPercent ? window : tightest, undefined)
}

export function combineActivity(accounts: Account[]) {
  const byDay = new Map<string, number>()
  let lifetime: number | undefined
  for (const { usage } of accounts) {
    const activity = usage?.tokenUsage
    const total = activity?.summary.lifetimeTokens
    if (total != null) lifetime = (lifetime ?? 0) + total
    for (const bucket of activity?.dailyUsageBuckets ?? []) {
      const day = bucket.startDate.slice(0, 10)
      byDay.set(day, (byDay.get(day) ?? 0) + bucket.tokens)
    }
  }
  return { lifetime, daily: Array.from(byDay, ([startDate, tokens]) => ({ startDate, tokens })) }
}

export const lowQuotaThreshold = 30

export function parseDate(value?: string) {
  return value && !value.startsWith('0001-') && Number.isFinite(Date.parse(value)) ? new Date(value) : null
}

export function expires(usage?: Usage | null, now = Date.now()) {
  const timestamps = (usage?.rateLimits?.rateLimitResetCredits?.credits ?? [])
    .filter(
      (credit) =>
        credit.status.toLowerCase() === 'available' &&
        credit.expiresAt != null &&
        credit.expiresAt * 1000 > now,
    )
    .map((credit) => credit.expiresAt!)
  return timestamps.length > 0 ? Math.min(...timestamps) : null
}

export function trend(buckets: Bucket[] | null | undefined, end: Date, days = 14) {
  const byDay = new Map((buckets ?? []).map((bucket) => [bucket.startDate.slice(0, 10), bucket.tokens]))
  const result = Array.from({ length: days }, (_, index) => {
    const date = new Date(
      Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() - days + index + 1),
    )
    const key = date.toISOString().slice(0, 10)
    return { day: key, tokens: byDay.get(key) ?? null }
  })
  return result.some((bucket) => bucket.tokens != null) ? result : []
}

export type UsagePace = { minutes: number; resetsAt: number; usedPerHour: number; exhaustsAt?: number }
export type ResetReminder = 'off' | 'current' | 'all'
export type UsageTools = {
  alerts: boolean
  resetReminder: ResetReminder
  shortcut: boolean
  excluded: string[]
  previousId: string
  switchedTo: string
  pace: Record<string, UsagePace[] | null | undefined>
}

export function quotaIsFresh(usage: Usage | null | undefined, now: number, intervalMinutes: number) {
  const fetched = parseDate(usage?.fetchedAt)?.getTime()
  return fetched != null && fetched <= now && now - fetched <= (intervalMinutes + 2) * 60000 &&
    usage?.status !== 'unavailable' && !usage?.error
}

export function nextAccount(accounts: Account[], excluded: string[], now: number, intervalMinutes: number) {
  const active = accounts.find((account) => account.active)
  if (!active || !quotaIsFresh(active.usage, now, intervalMinutes)) return undefined
  const activeQuota = tightestQuota(active.usage)
  if (!activeQuota || (!active.quotaBlocked && remaining(activeQuota) > 20) ||
      (activeQuota.resetsAt && activeQuota.resetsAt * 1000 <= now)) {
    return undefined
  }
  let best: { account: Account; quota: Window } | undefined
  for (const account of accounts) {
    if (account.active || account.quotaBlocked || excluded.includes(account.id) || !quotaIsFresh(account.usage, now, intervalMinutes)) continue
    const rate = primaryRate(account.usage)
    const available = windows(rate)
    if (available.some((window) => window.resetsAt && window.resetsAt * 1000 <= now)) continue
    const quota = tightestQuota(account.usage)
    if (!quota || remaining(quota) <= 20 || (best && remaining(quota) <= remaining(best.quota))) continue
    best = { account, quota }
  }
  return best
}

export function provisionalWindow(window: Window, fetchedAt: number) {
  return window.usedPercent === 0 && !!window.resetsAt && !!window.windowDurationMins &&
    window.resetsAt * 1000 - fetchedAt >= window.windowDurationMins * 60000 - 10000
}

export function remainingWindowTime(window: Window, now: number, fetchedAt: number) {
  if (!window.resetsAt || !window.windowDurationMins || window.windowDurationMins <= 0 ||
      provisionalWindow(window, fetchedAt)) return null
  const left = window.resetsAt * 1000 - now
  const duration = window.windowDurationMins * 60000
  return left > 0 && left <= duration ? (left / duration) * 100 : null
}

export function weeklyUsage(accounts: Account[], now: number) {
  const { daily } = combineActivity(accounts)
  const days = trend(daily, new Date(now), 7)
  const total = days.reduce((sum, day) => sum + (day.tokens ?? 0), 0)
  const peak = days.reduce((max, day) => Math.max(max, day.tokens ?? 0), 0)
  return { days, total, peak, covered: days.filter((day) => day.tokens != null).length }
}
