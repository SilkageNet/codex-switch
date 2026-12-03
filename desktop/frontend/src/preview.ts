import type { Board, ResetReminder, Usage, UsageTools } from './usage'
import type { AppUpdateStatus } from '../bindings/github.com/SilkageNet/codex-switch/desktop'

const now = Date.now()
const unix = Math.floor(now / 1000)
const previewParams = new URLSearchParams(location.search)
// Demo accounts and usage values are synthetic. Keep real account data out of this fixture.
const sample = [22, 31, 14, 43, 28, 58, 34, 49, 39, 25, 65, 44, 55, 36]
function usage(short: number, week: number, tokens: number): Usage {
  return {
    status: 'fresh',
    fetchedAt: new Date(now).toISOString(),
    planType: 'pro',
    rateLimits: {
      rateLimits: {
        primary: { usedPercent: short, windowDurationMins: 300, resetsAt: unix + 8350 },
        secondary: { usedPercent: week, windowDurationMins: 10080, resetsAt: unix + 405400 },
        credits: { hasCredits: true, unlimited: false, balance: '2400' },
      },
      rateLimitResetCredits: {
        availableCount: 2,
        credits: [{ status: 'available', resetType: 'full', expiresAt: unix + 1036800 }],
      },
    },
    tokenUsage: {
      summary: { lifetimeTokens: tokens, peakDailyTokens: 65e6, currentStreakDays: 6 },
      dailyUsageBuckets: sample.map((value, index) => ({
        startDate: new Date(now - (13 - index) * 864e5).toISOString().slice(0, 10),
        tokens: value * 1e6,
      })),
    },
  }
}

const board: Board = {
  canSwitch: true,
  canOpenCodex: true,
  canRequestQuit: true,
  codexBinary: '/example/codex',
  accounts: [
    {
      id: 'personal',
      active: true,
      alias: 'Personal',
      email: 'personal@example.com',
      wakeNotNeeded: true,
      usage: usage(previewParams.has('handoff') ? 88 : 18, 41, 1.28e9),
    },
    { id: 'studio', active: false, alias: 'Studio', email: 'studio@example.com', usage: usage(9, 23, 840e6) },
    {
      id: 'lab',
      active: false,
      alias: 'Lab',
      email: 'lab@example.com',
      usage: {
        ...usage(63, 89, 960e6),
        fetchedAt: new Date(now - 26 * 60000).toISOString(),
        error: 'Sign in again to refresh this account.',
      },
    },
  ],
}

if (previewParams.has('reset')) {
  const weekly = board.accounts[0].usage?.rateLimits?.rateLimits?.secondary
  if (weekly) {
    weekly.usedPercent = 0
    weekly.resetsAt = unix + 7 * 86400
  }
}

let simulatedQuitFailure = true
const tools: UsageTools = {
  alerts: false, resetReminder: 'off', shortcut: false, excluded: [], previousId: '', switchedTo: '',
  pace: previewParams.has('handoff')
    ? { personal: [{ minutes: 300, resetsAt: unix + 8350, usedPerHour: 8.2, exhaustsAt: unix + 5268 }] }
    : {},
}

let updateStatus: AppUpdateStatus = { version: '0.8.0', phase: 'idle', automatic: false, supported: true }

export const preview = {
  async Dashboard() {
    return structuredClone(board)
  },
  async Refresh(id: string) {
    for (const item of board.accounts)
      if (!id || item.id === id) {
        if (!item.usage) item.usage = usage(0, 0, 0)
        if (!item.usage.error) item.usage.fetchedAt = new Date().toISOString()
      }
    return structuredClone(board)
  },
  async Wake(id: string) {
    const account = board.accounts.find((item) => item.id === id)
    if (account?.usage?.error) {
      throw new Error('Sign in again to wake this account.')
    }
    if (account) account.wakeNotNeeded = true
    return this.Refresh(id)
  },
  async RefreshMinutes() {
    return Number(localStorage.getItem('codex-switch.preview.refresh-minutes') ?? 15)
  },
  async SetRefreshMinutes(minutes: number) {
    localStorage.setItem('codex-switch.preview.refresh-minutes', String(minutes))
  },
  async UsageTools() {
    return structuredClone(tools)
  },
  async SetResetReminder(scope: ResetReminder) {
    tools.resetReminder = scope
  },
  async SetUsageAlerts(enabled: boolean) {
    tools.alerts = enabled
  },
  async SetUsageExcluded(id: string, excluded: boolean) {
    tools.excluded = tools.excluded.filter((saved) => saved !== id)
    if (excluded) tools.excluded.push(id)
  },
  async SetQuickSwitch(enabled: boolean) {
    tools.shortcut = enabled
  },
  async SaveWeeklyCard(encoded: string) {
    const link = document.createElement('a')
    link.download = 'codex-switch-weekly.png'
    link.href = `data:image/png;base64,${encoded}`
    link.click()
    return true
  },
  async AppUpdateStatus() {
    return { ...updateStatus }
  },
  async CheckAppUpdate() {
    updateStatus = { ...updateStatus, phase: 'available', latest: '0.9.0' }
  },
  async InstallAppUpdate() {
    updateStatus = { ...updateStatus, version: '0.9.0', phase: 'current', latest: undefined }
  },
  async SetAutomaticUpdates(automatic: boolean) {
    updateStatus = { ...updateStatus, automatic }
  },
  async AutoWakeEnabled() {
    return localStorage.getItem('codex-switch.preview.auto-wake') === 'true'
  },
  async SetAutoWake(enabled: boolean) {
    localStorage.setItem('codex-switch.preview.auto-wake', String(enabled))
  },
  async Switch(id: string, quit: boolean) {
    if (!quit || simulatedQuitFailure) {
      simulatedQuitFailure = false
      return { status: 'needs-exit' }
    }
    const previous = board.accounts.find((item) => item.active)
    if (previous && previous.id !== id) {
      tools.previousId = previous.id
      tools.switchedTo = id
    }
    board.accounts.forEach((item) => {
      item.active = item.id === id
    })
    return { status: 'done' }
  },
  async Login(alias: string, id: string) {
    if (id) {
      const account = board.accounts.find((item) => item.id === id)
      if (account?.usage) delete account.usage.error
    } else board.accounts.push({ id: alias, alias, active: false })
  },
  async Import(alias: string) {
    board.accounts.forEach((item) => {
      item.active = false
    })
    board.accounts.push({ id: alias, alias, active: true })
  },
  async EnableSwitching() {
    board.canSwitch = true
  },
}

if (previewParams.has('many')) {
  for (const [index, alias] of ['Build', 'Ops', 'Design', 'Release', 'Research', 'Long account alias for testing'].entries()) {
    board.accounts.push({ id: `extra-${index}`, alias, active: false, usage: usage(8 + index * 9, 6 + index * 12, 2e9) })
  }
}
