import { Avatar } from './AccountRail'
import { t } from './format'
import { quotaWindowLabel, TokenActivity, type TokenRange } from './UsageHUD'
import { combineActivity, lowQuotaThreshold, remaining, tightestQuota, trend, type Account } from './usage'

export function Overview({ accounts, now, range, select, weekly }: {
  accounts: Account[]; now: number; range: TokenRange; select: (id: string) => void; weekly: () => void
}) {
  const { lifetime, daily } = combineActivity(accounts)
  const end = new Date(now)
  if (!accounts.length) return <div className="empty">{t('No accounts', '暂无账号')}</div>
  return (
    <section className="overview">
      <div className="overview-list" role="group" aria-label={t('Remaining quota by account', '各账号剩余额度')}>
        {accounts.map((account) => {
          const quota = tightestQuota(account.usage)
          const value = quota ? remaining(quota) : null
          const label = quota ? quotaWindowLabel(quota) : t('No quota data', '暂无额度')
          return (
            <button type="button" className="overview-row" key={account.id} onClick={() => select(account.id)}
              title={`${account.alias} · ${label}`}
              aria-label={`${account.alias} · ${label}${value === null ? '' : ` · ${value}%`}`}>
              <Avatar account={account} />
              <strong className="overview-name">{account.alias}</strong>
              <span className="quota-meter" data-low={value !== null && value <= lowQuotaThreshold} aria-hidden>
                <span style={{ width: `${value ?? 0}%` }} />
              </span>
              <span className="overview-percent">{value === null ? '—' : `${value}%`}</span>
            </button>
          )
        })}
      </div>
      <TokenActivity tokens={lifetime} daily={daily} end={end} range={range}
        onReport={trend(daily, end, 7).length ? weekly : undefined} />
    </section>
  )
}
