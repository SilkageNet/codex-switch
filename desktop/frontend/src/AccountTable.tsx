import { Fragment } from 'react'
import { AlertCircle, ArrowLeftRight, ChevronRight, Clock3, RefreshCw } from 'lucide-react'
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

const empty = '—'

function creditBalance(account: Account) {
  return primaryRate(account.usage)?.credits ?? account.usage?.rateLimits?.rateLimits.credits
}

function creditValue(account: Account) {
  const credits = creditBalance(account)
  if (credits?.unlimited) return '∞'
  const value = credits?.balance?.trim()
  return value || empty
}

function resetCredits(account: Account) {
  return account.usage?.rateLimits?.rateLimitResetCredits
}

function Quota({ window, now, label }: { window?: Window; now: number; label?: string }) {
  if (!window) return <span className="unavailable">{empty}</span>
  const value = remaining(window)
  const timestamp = window.resetsAt || null
  const waiting = timestamp !== null && timestamp * 1000 <= now
  const reset = timestamp ? countdown(timestamp, now) : null
  const title = timestamp ? t(`Resets ${absolute(timestamp)}`, `${absolute(timestamp)}重置`) : undefined
  return (
    <div className={`quota${value <= 10 ? ' critical' : value <= 30 ? ' low' : ''}`} title={title}>
      <div className="quota-top">
        <strong>{value}%</strong>
        {label && <span>{label}</span>}
        {reset && (
          <span className="reset-time" aria-label={title}>
            <Clock3 size={12} />
            {waiting ? t('Refresh', '待刷新') : reset}
          </span>
        )}
      </div>
      <span
        className="quota-track"
        role="meter"
        aria-label={label || t('Quota left', '剩余额度')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
      >
        <span style={{ width: `${value}%` }} />
      </span>
    </div>
  )
}

function Activity({ account, now }: { account: Account; now: number }) {
  const usage = account.usage
  const summary = usage?.tokenUsage?.summary
  const series = trend(usage?.tokenUsage?.dailyUsageBuckets, parseDate(usage?.fetchedAt) ?? new Date(now))
  const maximum = Math.max(1, ...series.map((bucket) => bucket.tokens ?? 0))
  if (!series.length && summary?.peakDailyTokens == null && summary?.currentStreakDays == null) return null
  return (
    <section className="activity" aria-label={t('Daily token usage', '每日 Token 用量')}>
      {series.length > 0 && (
        <div className="trend">
          <h3>{t('Daily tokens · 14 days', '每日 Token · 14 天')}</h3>
          <div className="bars" role="group" aria-label={t('Daily tokens, UTC', '每日 Token（UTC）')}>
            {series.map((bucket) => (
              <div
                className={`bar${bucket.tokens === null ? ' missing' : ''}`}
                key={bucket.day}
                title={`${bucket.day} · ${full(bucket.tokens)}`}
              >
                <span style={{ height: `${(Math.max(0, bucket.tokens ?? 0) / maximum) * 100}%` }} />
              </div>
            ))}
          </div>
        </div>
      )}
      <dl className="metrics">
        {summary?.peakDailyTokens != null && (
          <div>
            <dt>{t('Daily peak', '单日峰值')}</dt>
            <dd title={full(summary.peakDailyTokens)}>{compact(summary.peakDailyTokens)}</dd>
          </div>
        )}
        {summary?.currentStreakDays != null && (
          <div>
            <dt>{t('Streak', '连续使用')}</dt>
            <dd>{t(`${summary.currentStreakDays}d`, `${summary.currentStreakDays}天`)}</dd>
          </div>
        )}
      </dl>
    </section>
  )
}

function AccountDetails({
  account,
  now,
  reconnect,
  canReconnect,
}: {
  account: Account
  now: number
  reconnect: () => void
  canReconnect: boolean
}) {
  const usage = account.usage
  const status = parseDate(usage?.fetchedAt)
  const grants =
    resetCredits(account)?.credits?.filter(
      (credit) => credit.status.toLowerCase() === 'available' && credit.expiresAt != null,
    ) ?? []
  const rates = Object.entries(usage?.rateLimits?.rateLimitsByLimitId ?? {}).filter(
    ([id, rate]) => id !== 'codex' && rate && rate !== primaryRate(usage) && windows(rate).length > 0,
  )
  return (
    <div className="details">
      {usage?.error && (
        <div className="inline-error" role="status">
          <AlertCircle size={14} />
          {usage.error}
        </div>
      )}
      <Activity account={account} now={now} />
      {rates.map(([id, rate]) => (
        <section className="extra-limits" key={id}>
          <h3>{rate?.limitName || id}</h3>
          <div>
            {windows(rate).map((window, index) => (
              <Quota key={index} window={window} now={now} label={duration(window.windowDurationMins)} />
            ))}
          </div>
        </section>
      ))}
      {grants.length > 0 && (
        <span className="expiry">
          {t('Reset expiry', '重置券到期')} {grants.map((credit) => absolute(credit.expiresAt!)).join(' · ')}
        </span>
      )}
      <div className="detail-actions">
        {status && (
          <span title={status.toLocaleString()}>
            {t('Updated', '更新于')} {age(status, now)}
          </span>
        )}
        {account.usage?.planType && <span className="detail-plan">{account.usage.planType}</span>}
        <button className="text-button" disabled={!canReconnect} onClick={reconnect}>
          {t('Reconnect', '重新授权')}
        </button>
      </div>
    </div>
  )
}

export function AccountTable({
  accounts,
  now,
  expanded,
  busy,
  canSwitch,
  canReconnect,
  toggle,
  refresh,
  switchTo,
  reconnect,
}: {
  accounts: Account[]
  now: number
  expanded: string | null
  busy: string
  canSwitch: boolean
  canReconnect: boolean
  toggle: (id: string) => void
  refresh: (id: string) => void
  switchTo: (id: string) => void
  reconnect: (id: string) => void
}) {
  const allPeriods = accounts.flatMap((account) =>
    windows(primaryRate(account.usage)).map((window) => window.windowDurationMins ?? 0),
  )
  const periods = [...new Set(allPeriods)].sort((a, b) => a - b)
  const quotaColumns = periods.length > 0 && periods.length <= 2 ? periods : [null]
  const showCredits = accounts.some((account) => creditValue(account) !== empty)
  const showResets = accounts.some((account) => resetCredits(account) != null)
  const columnCount = 3 + quotaColumns.length + Number(showCredits) + Number(showResets)
  return (
    <table className="account-table" aria-label={t('Accounts', '账号')}>
      <thead>
        <tr>
          <th scope="col" className="identity-column">
            {t('Account', '账号')}
          </th>
          {quotaColumns.map((period) => (
            <th key={period ?? 'all'} className="quota-column" scope="col">
              {period
                ? t(`${duration(period)} left`, `${duration(period)}剩余`)
                : t('Quota left', '剩余额度')}
            </th>
          ))}
          <th scope="col" className="number-column">
            {t('Total tokens', '累计 Token')}
          </th>
          {showCredits && (
            <th scope="col" className="number-column">
              {t('Credits', '点数')}
            </th>
          )}
          {showResets && (
            <th scope="col" className="reset-column">
              {t('Resets', '重置券')}
            </th>
          )}
          <th scope="col" className="action-column">
            <span className="sr-only">{t('Actions', '操作')}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {[...accounts]
          .sort((a, b) => Number(b.active) - Number(a.active))
          .map((account) => {
            const usage = account.usage
            const limits = windows(primaryRate(usage))
            const isOpen = expanded === account.id
            const snapshot = parseDate(usage?.fetchedAt)
            const failure = usage?.error
            const stale = snapshot && now - snapshot.valueOf() > 300000
            const tokens = usage?.tokenUsage?.summary.lifetimeTokens
            const nextReset = expires(usage, now)
            return (
              <Fragment key={account.id}>
                <tr className={`${account.active ? 'current ' : ''}${isOpen ? 'expanded' : ''}`}>
                  <th scope="row">
                    <button
                      className="account-name"
                      onClick={() => toggle(account.id)}
                      aria-expanded={isOpen}
                      aria-label={t(`Usage for ${account.alias}`, `${account.alias}用量`)}
                    >
                      <ChevronRight className="disclosure" size={14} />
                      <span className="identity">
                        <span className="identity-line">
                          <strong title={account.email || account.alias}>{account.alias}</strong>
                          {account.active && <span className="current-label">{t('Active', '当前')}</span>}
                          {failure ? (
                            <AlertCircle
                              className="failure"
                              size={13}
                              aria-label={t('Refresh failed', '刷新失败')}
                            >
                              <title>{t('Refresh failed', '刷新失败')}</title>
                            </AlertCircle>
                          ) : stale ? (
                            <Clock3 className="stale" size={12} aria-label={t('Cached', '缓存')}>
                              <title>
                                {t('Cached', '缓存')} · {age(snapshot, now)}
                              </title>
                            </Clock3>
                          ) : null}
                        </span>
                      </span>
                    </button>
                  </th>
                  {quotaColumns.map((period) => (
                    <td className="quota-cell" key={period ?? 'all'}>
                      {period === null && limits.length > 0 ? (
                        limits.map((window, index) => (
                          <Quota
                            key={index}
                            window={window}
                            now={now}
                            label={duration(window.windowDurationMins)}
                          />
                        ))
                      ) : (
                        <Quota
                          window={limits.find((window) => (window.windowDurationMins ?? 0) === period)}
                          now={now}
                        />
                      )}
                    </td>
                  ))}
                  <td className="number" title={full(tokens)}>
                    {compact(tokens)}
                  </td>
                  {showCredits && (
                    <td className="number" title={creditValue(account)}>
                      {creditValue(account)}
                    </td>
                  )}
                  {showResets && (
                    <td
                      className="number"
                      title={
                        nextReset
                          ? t(`Expires ${absolute(nextReset)}`, `${absolute(nextReset)}到期`)
                          : undefined
                      }
                    >
                      {resetCredits(account)?.availableCount ?? empty}
                    </td>
                  )}
                  <td>
                    <div className="row-actions">
                      <button
                        className="icon-button"
                        disabled={!!busy}
                        onClick={() => refresh(account.id)}
                        title={t('Refresh usage', '刷新用量')}
                        aria-label={t(`Refresh ${account.alias}`, `刷新 ${account.alias}`)}
                      >
                        <RefreshCw
                          size={15}
                          className={busy === account.id || busy === 'refresh' ? 'spin' : ''}
                        />
                      </button>
                      {!account.active && (
                        <button
                          className="icon-button switch-button"
                          disabled={!!busy || !canSwitch}
                          title={t('Switch account', '切换账号')}
                          aria-label={t(`Switch to ${account.alias}`, `切换到 ${account.alias}`)}
                          onClick={() => switchTo(account.id)}
                        >
                          <ArrowLeftRight size={17} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
                {isOpen && (
                  <tr className="detail-row">
                    <td colSpan={columnCount}>
                      <AccountDetails
                        account={account}
                        now={now}
                        canReconnect={canReconnect}
                        reconnect={() => reconnect(account.id)}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
      </tbody>
    </table>
  )
}
