import { useState } from 'react'
import {
  Activity,
  AlertCircle,
  ArrowLeftRight,
  ChevronDown,
  Clock3,
  Coins,
  KeyRound,
  RefreshCw,
  RotateCcw,
} from 'lucide-react'
import { absolute, age, compact, countdown, duration, full, t } from './format'
import {
  expires,
  parseDate,
  primaryRate,
  remaining,
  trend,
  windows,
  type Account,
  type Window,
} from './usage'

function quotaWindowLabel(window: Window) {
  if (window.windowDurationMins === 300) return t('5 hours', '5 小时')
  if (window.windowDurationMins === 10080) return t('7 days', '7 天')
  return duration(window.windowDurationMins)
}

const ticks = 24

function QuotaReadout({ name, window, now }: { name: string; window: Window; now: number }) {
  const value = remaining(window)
  const reset = window.resetsAt || null
  return (
    <div className={`quota-readout${value <= 10 ? ' critical' : value <= 30 ? ' low' : ''}`}>
      <div className="readout-header">
        <span className="quota-name" title={name}>
          {name}
        </span>
        <span className="quota-time" title={reset ? absolute(reset) : undefined}>
          {reset && <Clock3 aria-hidden size={11} />}
          {reset ? (reset * 1000 > now ? countdown(reset, now) : t('Due', '待刷新')) : '—'}
        </span>
      </div>
      <strong className="quota-value">
        {value}
        <span>%</span>
      </strong>
      <span
        className="quota-meter"
        role="meter"
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
      >
        {Array.from({ length: ticks }, (_, index) => {
          const cover = Math.min(1, Math.max(0, (value * ticks) / 100 - index))
          return (
            <i key={index}>
              <span style={{ width: `${cover * 100}%` }} />
            </i>
          )
        })}
      </span>
    </div>
  )
}

function TokenActivity({ account, now }: { account: Account; now: number }) {
  const [point, setPoint] = useState<number | null>(null)
  const usage = account.usage
  const tokens = usage?.tokenUsage?.summary.lifetimeTokens
  const series = trend(usage?.tokenUsage?.dailyUsageBuckets, parseDate(usage?.fetchedAt) ?? new Date(now))
  const max = Math.max(1, ...series.map((bucket) => bucket.tokens ?? 0))
  const hovered = point == null ? null : series[point]
  if (tokens == null && !series.length) return null
  return (
    <section className="token-activity" aria-label={t('Token usage', 'Token 用量')}>
      <header className="section-heading">
        <Activity size={13} className="trend-icon" aria-hidden />
        <h2>{t('Tokens', 'Token')}</h2>
        {series.length > 0 && <span className="section-context">{t('14d', '14 天')}</span>}
        {tokens != null && (
          <span className="token-total" title={`${t('Lifetime', '累计')} · ${full(tokens)}`}>
            <span>{t('Total', '累计')}</span>
            <strong>{compact(tokens)}</strong>
          </span>
        )}
      </header>
      {series.length > 0 && (
        <div
          className="token-trend"
          role="group"
          tabIndex={0}
          aria-label={t('Daily tokens in UTC', '每日 Token（UTC）')}
          onPointerLeave={() => setPoint(null)}
          onBlur={() => setPoint(null)}
          onFocus={() => setPoint(series.length - 1)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault()
              const delta = event.key === 'ArrowLeft' ? -1 : 1
              setPoint((current) =>
                Math.min(series.length - 1, Math.max(0, (current ?? series.length - 1) + delta)),
              )
            }
          }}
        >
          {series.map(({ day, tokens }, index) => (
            <div
              key={day}
              className={`trend-bin${tokens == null ? ' no-bucket' : ''}${point === index ? ' highlighted' : ''}`}
              onPointerEnter={() => setPoint(index)}
            >
              <span style={{ height: `${(Math.max(0, tokens ?? 0) / max) * 100}%` }} />
            </div>
          ))}
          {hovered && point != null && (
            <div
              className="trend-tooltip"
              role="status"
              style={{ left: `clamp(73px, ${((point + 0.5) / series.length) * 100}%, calc(100% - 73px))` }}
            >
              <span>{hovered.day}</span>
              <strong>{hovered.tokens == null ? t('No data', '无记录') : full(hovered.tokens)}</strong>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function AccountCredits({ account, now }: { account: Account; now: number }) {
  const limits = account.usage?.rateLimits
  const credits = primaryRate(account.usage)?.credits ?? limits?.rateLimits.credits
  const balance = credits?.unlimited ? '∞' : credits?.balance?.trim()
  const count = limits?.rateLimitResetCredits?.availableCount
  const next = expires(account.usage, now)
  if (!balance && count == null) return null
  return (
    <div className="account-credits">
      {balance && (
        <span title={t('Credits balance', '点数余额')}>
          <Coins size={13} />
          <span>{t('Credits', '点数')}</span>
          <strong>
            {balance === '∞' || !Number.isFinite(Number(balance)) ? balance : full(Number(balance))}
          </strong>
        </span>
      )}
      {count != null && (
        <span title={next ? t(`Expires ${absolute(next)}`, `${absolute(next)}到期`) : undefined}>
          <RotateCcw size={13} />
          <span>{t('Resets', '重置券')}</span>
          <strong>{count}</strong>
        </span>
      )}
    </div>
  )
}

export function UsageHUD({
  accounts,
  now,
  selection,
  busy,
  canSwitch,
  canReconnect,
  select,
  refresh,
  switchTo,
  reconnect,
}: {
  accounts: Account[]
  now: number
  selection: string | null
  busy: string
  canSwitch: boolean
  canReconnect: boolean
  select: (id: string) => void
  refresh: (id: string) => void
  switchTo: (id: string) => void
  reconnect: (id: string) => void
}) {
  const active = accounts.find((account) => account.active)
  const account = accounts.find((account) => account.id === selection) ?? active ?? accounts[0]
  const usage = account.usage
  const primary = primaryRate(usage)
  const primaryRows = windows(primary).map((window) => ({ name: quotaWindowLabel(window), window }))
  const extras = Object.entries(usage?.rateLimits?.rateLimitsByLimitId ?? {}).flatMap(([id, rate]) =>
    id === 'codex' || !rate || rate === primary
      ? []
      : windows(rate).map((window) => ({
          name: `${rate.limitName || id} · ${quotaWindowLabel(window)}`,
          window,
        })),
  )
  const date = parseDate(usage?.fetchedAt)
  return (
    <>
      <nav className="account-strip" aria-label={t('View account usage', '查看账号用量')}>
        {[...accounts]
          .sort((a, b) => Number(b.active) - Number(a.active))
          .map((item) => (
            <button
              className="account-tab"
              key={item.id}
              aria-pressed={item.id === account.id}
              aria-label={item.active ? t(`${item.alias}, active`, `${item.alias}，当前登录`) : item.alias}
              title={[item.active ? t('Active', '当前登录') : '', item.email || item.alias]
                .filter(Boolean)
                .join(' · ')}
              onClick={() => select(item.id)}
            >
              {item.active && <span className="active-dot" />}
              <span>{item.alias}</span>
            </button>
          ))}
      </nav>
      <section className="hud-body" aria-label={t(`${account.alias} usage`, `${account.alias}用量`)}>
        <header className="section-heading quota-heading">
          <h2>{t('Remaining', '剩余额度')}</h2>
          {usage?.planType && <span className="plan">{usage.planType}</span>}
          {date && (
            <span className="snapshot-time" title={date.toLocaleString()}>
              {age(date, now)}
            </span>
          )}
          <button
            className="icon-button"
            title={t('Refresh account', '刷新此账号')}
            aria-label={t(`Refresh ${account.alias}`, `刷新 ${account.alias}`)}
            disabled={!!busy}
            onClick={() => refresh(account.id)}
          >
            <RefreshCw size={14} className={busy === account.id || busy === 'refresh' ? 'spin' : ''} />
          </button>
        </header>
        {usage?.error && (
          <p className="inline-error" role="status" title={usage.error}>
            <AlertCircle size={13} /> <span>{usage.error}</span>
          </p>
        )}
        <div className="quota-grid">
          {primaryRows.map(({ name, window }, index) => (
            <QuotaReadout key={index} name={name} window={window} now={now} />
          ))}
          {!primaryRows.length && !extras.length && (
            <div className="usage-empty">{t('No quota data', '暂无额度')}</div>
          )}
        </div>
        {extras.length > 0 && (
          <details className="extra-quotas">
            <summary>
              <ChevronDown size={12} />
              {t('Other limits', '其他额度')}
            </summary>
            <div className="quota-grid">
              {extras.map(({ name, window }, index) => (
                <QuotaReadout key={index} name={name} window={window} now={now} />
              ))}
            </div>
          </details>
        )}
        <AccountCredits account={account} now={now} />
        <TokenActivity key={account.id} account={account} now={now} />
        <footer className="hud-actions">
          <button
            className="icon-button"
            disabled={!canReconnect}
            title={t('Reconnect', '重新授权')}
            aria-label={t('Reconnect', '重新授权')}
            onClick={() => reconnect(account.id)}
          >
            <KeyRound size={15} />
          </button>
          {!account.active && (
            <button
              className="button use-button"
              disabled={!!busy || !canSwitch}
              aria-label={t(`Switch to ${account.alias}`, `切换到 ${account.alias}`)}
              onClick={() => switchTo(account.id)}
            >
              <ArrowLeftRight size={14} />
              {t('Switch', '切换')}
            </button>
          )}
        </footer>
      </section>
    </>
  )
}
