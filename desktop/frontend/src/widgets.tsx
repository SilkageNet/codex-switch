import { Activity, AlertCircle, Clock3, Coins, RotateCcw } from 'lucide-react'
import { type Account, type Usage, type Window, expires, parseDate, remaining, trend } from './usage'
import { absolute, age, compact, countdown, duration, full, t } from './format'

export function Avatar({ account, large = false }: { account: Account; large?: boolean }) {
  const index = Array.from(account.alias).reduce((sum, letter) => sum + (letter.codePointAt(0) ?? 0), 0) % 4
  const letters = Array.from(account.alias.trim()).slice(0, 2).join('').toUpperCase()
  return (
    <span aria-hidden className={`avatar tone-${index}${large ? ' avatar-large' : ''}`}>
      {letters}
    </span>
  )
}

export function Meter({
  window,
  now,
  compact: mini = false,
}: {
  window: Window
  now: number
  compact?: boolean
}) {
  const value = remaining(window)
  const reset = window.resetsAt && countdown(window.resetsAt, now)
  const expired = window.resetsAt != null && window.resetsAt * 1000 <= now
  return (
    <div
      className={`meter ${mini ? 'meter-mini' : ''} ${value <= 10 ? 'critical' : value <= 30 ? 'caution' : ''}`}
    >
      <div className="meter-head">
        <span>{duration(window.windowDurationMins)}</span>
        <strong>
          {value}
          <small>%</small>
        </strong>
      </div>
      <div
        className="track"
        role="meter"
        aria-label={`${duration(window.windowDurationMins)} ${t('remaining quota', '剩余额度')}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
      >
        <div style={{ width: `${value}%` }} />
      </div>
      {reset && (
        <div className="reset-time" title={absolute(window.resetsAt!)}>
          <Clock3 size={13} />
          {expired ? reset : t(`Resets in ${reset}`, `${reset}后重置`)}
        </div>
      )}
    </div>
  )
}

export function Statistics({ usage, now }: { usage?: Usage | null; now: number }) {
  const summary = usage?.tokenUsage?.summary
  const series = trend(usage?.tokenUsage?.dailyUsageBuckets, parseDate(usage?.fetchedAt) ?? new Date(now))
  const maximum = Math.max(1, ...series.map((bucket) => bucket.tokens ?? 0))
  return (
    <section className="statistics" aria-label={t('Token statistics', '用量统计')}>
      <div className="statistics-heading">
        <span>
          <Activity size={15} />
          {t('Token usage', 'Token 用量')}
        </span>
        <span className="period">{t('14 days', '近 14 天')}</span>
      </div>
      <strong className="lifetime" title={full(summary?.lifetimeTokens)}>
        {compact(summary?.lifetimeTokens)}
      </strong>
      <span className="lifetime-label">{t('Lifetime tokens', '累计 Token')}</span>
      {series.length > 0 ? (
        <div
          className="bars"
          role="group"
          aria-label={t('Daily tokens over 14 days, UTC', '近 14 天每日 Token（UTC）')}
        >
          {series.map((bucket) => (
            <div
              key={bucket.day}
              className={`bar-slot${bucket.tokens == null ? ' missing' : ''}`}
              title={`${bucket.day} · ${full(bucket.tokens)}`}
            >
              <div
                style={{
                  height: `${bucket.tokens == null ? 0 : Math.max(7, (bucket.tokens / maximum) * 100)}%`,
                }}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="chart-empty">{t('No daily data', '暂无每日数据')}</div>
      )}
      <div className="statistics-foot">
        <span>
          {t('Daily peak', '单日峰值')}{' '}
          <b title={full(summary?.peakDailyTokens)}>{compact(summary?.peakDailyTokens)}</b>
        </span>
        <span>
          {t('Streak', '连续使用')}{' '}
          <b>
            {summary?.currentStreakDays == null
              ? '—'
              : t(`${summary.currentStreakDays}d`, `${summary.currentStreakDays}天`)}
          </b>
        </span>
      </div>
    </section>
  )
}

export function UsageBadges({
  usage,
  now,
  balance,
}: {
  usage?: Usage | null
  now: number
  balance?: string
}) {
  const summary = usage?.rateLimits?.rateLimitResetCredits
  const next = expires(usage, now)
  if (!balance && !summary) return null
  return (
    <div className="usage-badges">
      {balance && (
        <span className="chip">
          <Coins size={15} /> <strong>{balance}</strong> {t('Credits', '额度点数')}
        </span>
      )}
      {summary && (
        <span className="chip" title={next ? absolute(next) : undefined}>
          <RotateCcw size={15} /> <strong>{summary.availableCount}</strong> {t('Resets', '次重置')}
          {next && (
            <span className="chip-muted">
              · {t(`Expires in ${countdown(next, now)}`, `${countdown(next, now)}后到期`)}
            </span>
          )}
        </span>
      )}
    </div>
  )
}

export function Freshness({ usage, now }: { usage?: Usage | null; now: number }) {
  const date = parseDate(usage?.fetchedAt)
  const stale = date && now - date.valueOf() > 300000
  if (usage?.error)
    return (
      <span className="freshness failed" title={usage.error}>
        <AlertCircle size={13} />
        {date ? t('Cached · refresh failed', '缓存 · 刷新失败') : t('Refresh failed', '刷新失败')}
      </span>
    )
  if (!date) return <span className="freshness">{t('No usage yet', '暂无用量')}</span>
  return (
    <span className="freshness" title={date.toLocaleString()}>
      <span className={stale ? 'status-dot muted' : 'status-dot'} />
      {stale ? t('Cached', '缓存') + ' · ' : ''}
      {age(date, now)}
    </span>
  )
}
