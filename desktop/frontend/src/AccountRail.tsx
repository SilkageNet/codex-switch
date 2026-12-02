import type { CSSProperties } from 'react'
import { AlertCircle, Check, Clock3, Plus, Settings } from 'lucide-react'
import { absolute, countdown, t } from './format'
import { parseDate, primaryRate, remaining, windows, type Account, type Window } from './usage'

export function periodLabel(window: Window) {
  const minutes = window.windowDurationMins
  if (!minutes) return t('Limit', '额度')
  if (minutes % 1440 === 0) return `${minutes / 1440}${t('d', ' 天')}`
  if (minutes % 60 === 0) return `${minutes / 60}${t('h', ' 小时')}`
  return `${minutes}${t('m', ' 分钟')}`
}

function isStale(account: Account, now: number, limits: Window[]) {
  const snapshot = parseDate(account.usage?.fetchedAt)
  return Boolean(
    account.usage?.error ||
    !snapshot ||
    now - snapshot.valueOf() > 17 * 60000 ||
    limits.some((window) => window.resetsAt && window.resetsAt * 1000 <= now),
  )
}

const quotaTone = (value: number) => (value <= 10 ? 'critical' : value <= 30 ? 'low' : 'healthy')

function railReading(account: Account, now: number) {
  const limits = windows(primaryRate(account.usage))
  const window = limits.slice().sort((a, b) => b.usedPercent - a.usedPercent)[0]
  const value = window ? remaining(window) : null
  const stale = isStale(account, now, limits)
  return {
    window,
    value,
    stale,
    tone: stale || value === null ? 'cached' : quotaTone(value),
  }
}

function ReadingStatus({ account, stale }: { account: Account; stale: boolean }) {
  if (account.usage?.error)
    return <AlertCircle className="reading-status" size={12} aria-label={t('Refresh failed', '刷新失败')} />
  if (stale)
    return <Clock3 className="reading-status" size={12} aria-label={t('Previous reading', '上次读取')} />
  return null
}

export function AccountRail({
  accounts,
  disabled,
  selected,
  now,
  enter,
  leave,
  hover,
  unhover,
  select,
  add,
  settings,
  settingsOpen,
}: {
  accounts: Account[]
  disabled: boolean
  selected?: string | null
  now: number
  enter: () => void
  leave: () => void
  hover: (id: string) => void
  unhover: (id: string) => void
  select: (id: string) => void
  add: () => void
  settings: () => void
  settingsOpen: boolean
}) {
  return (
    <aside
      className="account-rail"
      onPointerEnter={enter}
      onPointerLeave={leave}
      aria-label={t('Accounts', '账号条')}
    >
      <nav
        className="rail-list"
        aria-label={t('View account usage', '查看账号用量')}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) leave()
        }}
      >
        {accounts.map((account) => {
          const { window, value, stale, tone } = railReading(account, now)
          const label = account.active
            ? t(`${account.alias}, active`, `${account.alias}，当前登录`)
            : account.alias
          const description =
            value === null
              ? t('No reading', '暂无读数')
              : `${periodLabel(window!)} · ${value}%${stale ? t(' · Cached', ' · 缓存') : ''}`
          return (
            <button
              type="button"
              key={account.id}
              className={`rail-account ${tone}`}
              disabled={disabled}
              aria-label={label}
              aria-description={description}
              aria-pressed={selected === account.id}
              onPointerEnter={(event) => {
                if (event.pointerType === 'mouse' || event.pointerType === 'pen') hover(account.id)
              }}
              onPointerLeave={() => unhover(account.id)}
              onFocus={(event) => {
                if (event.currentTarget.matches(':focus-visible')) hover(account.id)
              }}
              onClick={() => select(account.id)}
            >
              <span
                className="rail-avatar"
                style={{ '--quota-angle': `${(value ?? 0) * 3.6}deg` } as CSSProperties}
              >
                <span>{Array.from(account.alias)[0]?.toLocaleUpperCase() || '?'}</span>
                {account.active && <Check className="rail-active" size={10} aria-hidden />}
              </span>
              <strong className="rail-caption">{account.alias}</strong>
              <ReadingStatus account={account} stale={stale && value !== null} />
            </button>
          )
        })}
      </nav>
      <div className="rail-actions">
        <button
          type="button"
          title={t('Add account', '添加账号')}
          aria-label={t('Add account', '添加账号')}
          disabled={disabled}
          onClick={add}
        >
          <Plus size={14} />
        </button>
        <button
          type="button"
          title={t('Settings', '设置')}
          aria-label={t('Settings', '设置')}
          aria-expanded={settingsOpen}
          disabled={disabled}
          onClick={settings}
        >
          <Settings size={13} />
        </button>
      </div>
    </aside>
  )
}

export function QuotaPreview({ account, now }: { account: Account; now: number }) {
  const limits = windows(primaryRate(account.usage))
  const stale = isStale(account, now, limits)
  return (
    <section
      className="quota-preview"
      aria-label={t(`${account.alias} quota preview`, `${account.alias}额度预览`)}
    >
      <header>
        <strong>{account.alias}</strong>
        {account.active && <Check size={13} aria-label={t('Active', '当前登录')} />}
        <ReadingStatus account={account} stale={stale && limits.length > 0} />
      </header>
      {limits.map((window, index) => {
        const value = remaining(window)
        const period = periodLabel(window)
        return (
          <div className="preview-reading" key={index}>
            <span>{period}</span>
            <div
              className={`preview-meter ${stale ? 'cached' : quotaTone(value)}`}
              title={`${value}%`}
              role="meter"
              aria-label={period}
              aria-valuenow={value}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <span style={{ width: `${value}%` }} />
            </div>
            <time title={window.resetsAt ? absolute(window.resetsAt) : undefined}>
              {window.resetsAt
                ? window.resetsAt * 1000 > now
                  ? countdown(window.resetsAt, now)
                  : t('Due', '待更新')
                : '—'}
            </time>
          </div>
        )
      })}
      {limits.length === 0 && <div className="usage-empty">{t('No quota data', '暂无额度')}</div>}
    </section>
  )
}
