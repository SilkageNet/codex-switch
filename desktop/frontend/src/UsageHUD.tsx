import { useState, type CSSProperties } from 'react'
import { AlertCircle, ChevronDown, Coins, Ticket, Zap } from 'lucide-react'
import { absolute, compact, countdown, duration, full, t } from './format'
import {
  expires,
  lowQuotaThreshold,
  parseDate,
  primaryRate,
  remaining,
  trend,
  windows,
  type Account,
  type Bucket,
  type Window,
} from './usage'

export function quotaWindowLabel(window: Window) {
  if (window.windowDurationMins === 300) return t('5 hours', '5 小时')
  if (window.windowDurationMins === 10080) return t('7 days', '7 天')
  return duration(window.windowDurationMins)
}

function QuotaReadout({ name, window, now }: { name: string; window: Window; now: number }) {
  const value = remaining(window)
  const reset = window.resetsAt || null
  return (
    <div className={`quota-readout${value <= lowQuotaThreshold ? ' low' : ''}`}>
      <div className="readout-header">
        <strong className="quota-value">
          {value}<span>%</span>
        </strong>
        <span className="quota-name" title={name}>{name}</span>
      </div>
      <span
        className="quota-meter"
        role="meter"
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
      >
        <span style={{ width: `${value}%` }} />
      </span>
      {reset && (
        <div className="quota-reset" title={absolute(reset)}>
          <span>{t('Reset', '重置')}</span>
          <time dateTime={new Date(reset * 1000).toISOString()}>
            {reset * 1000 > now ? countdown(reset, now) : t('Due', '待刷新')}
          </time>
        </div>
      )}
    </div>
  )
}

export type TokenRange = { days: 7 | 14; setDays: (days: 7 | 14) => void }

export function TokenActivity({ tokens, daily, end, range }: {
  tokens?: number | null; daily?: Bucket[] | null; end: Date; range: TokenRange
}) {
  const [point, setPoint] = useState<number | null>(null)
  const series = trend(daily, end).slice(-range.days)
  const max = Math.max(1, ...series.map((bucket) => bucket.tokens ?? 0))
  const hovered = point == null ? null : series[point]
  const latest = series.reduce((last, bucket, index) => (bucket.tokens == null ? last : index), -1)
  if (tokens == null && !series.length) return null
  return (
    <section className="token-activity" aria-label={t('Token usage', 'Token 用量')}>
      <header className="section-heading">
        <h2>{t('Tokens', 'Token')}</h2>
        {tokens != null && (
          <span className="token-total" title={`${t('Lifetime', '累计')} · ${full(tokens)}`}>
            <span>{t('Total', '累计')}</span>
            <strong>{compact(tokens)}</strong>
          </span>
        )}
        {series.length > 0 && (
          <div className="chart-range" role="group" aria-label={t('Chart range', '图表范围')}>
            {([7, 14] as const).map((days) => (
              <button key={days} type="button" aria-pressed={range.days === days}
                onClick={() => { setPoint(null); range.setDays(days) }}>
                {t(`${days}d`, `${days}天`)}
              </button>
            ))}
          </div>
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
          style={{ '--chart-days': series.length } as CSSProperties}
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
              className={`trend-bin${tokens == null ? ' no-bucket' : ''}${(point ?? latest) === index ? ' featured' : ''}${point === index ? ' highlighted' : ''}`}
              onPointerMove={() => setPoint(index)}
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
  const resets = t('Reset credits', '重置券')
  if (!balance && count == null) return null
  return (
    <div className="account-credits">
      {balance && (
        <span title={t('Credits balance', '点数余额')}>
          <Coins size={14} aria-hidden />
          <span className="sr-only">{t('Credits', '点数')}</span>
          <strong>
            {balance === '∞' || !Number.isFinite(Number(balance)) ? balance : full(Number(balance))}
          </strong>
        </span>
      )}
      {count != null && (
        <span
          title={next ? `${resets} · ${t(`Expires ${absolute(next)}`, `${absolute(next)}到期`)}` : resets}
        >
          <Ticket size={14} aria-hidden />
          <span className="sr-only">{resets}</span>
          <strong>{count}</strong>
        </span>
      )}
    </div>
  )
}

export function UsageHUD({ account, now, range, wake, wakeDisabled, wakeOpen }: {
  account: Account
  now: number
  range: TokenRange
  wake: () => void
  wakeDisabled: boolean
  wakeOpen: boolean
}) {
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
  return (
    <section className="hud-body" aria-label={t(`${account.alias} usage`, `${account.alias}用量`)}>
      {usage?.error && (
        <p className="inline-error" role="status" title={usage.error}>
          <AlertCircle size={13} /> <span>{usage.error}</span>
        </p>
      )}
      <div className="quota-grid" role="group" aria-label={t('Remaining quota', '剩余额度')}>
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
      <div className="quota-footer">
        <AccountCredits account={account} now={now} />
        <button type="button" className="icon-button wake-button" title={t('Wake account', '唤醒账号')}
          aria-label={t('Wake account', '唤醒账号')} aria-expanded={wakeOpen} disabled={wakeDisabled} onClick={wake}>
          <Zap size={14} aria-hidden />
        </button>
      </div>
      <TokenActivity
        key={account.id}
        tokens={usage?.tokenUsage?.summary.lifetimeTokens}
        daily={usage?.tokenUsage?.dailyUsageBuckets}
        end={parseDate(usage?.fetchedAt) ?? new Date(now)}
        range={range}
      />
    </section>
  )
}
