import type { CSSProperties } from 'react'
import { AlertCircle, Check, Plus, Terminal } from 'lucide-react'
import { absolute, countdown, t } from './format'
import { parseDate, primaryRate, remaining, windows, type Account, type Window } from './usage'

export function periodLabel(window: Window) {
  const minutes = window.windowDurationMins
  if (!minutes) return t('Limit', '额度')
  if (minutes % 1440 === 0) return `${minutes / 1440}${t('d', ' 天')}`
  if (minutes % 60 === 0) return `${minutes / 60}${t('h', ' 小时')}`
  return `${minutes}${t('m', ' 分钟')}`
}

function isStale(account: Account, window: Window | undefined, now: number) {
  const snapshot = parseDate(account.usage?.fetchedAt)
  return Boolean(
    account.usage?.error ||
    !snapshot ||
    now - snapshot.valueOf() > 300000 ||
    (window?.resetsAt && window.resetsAt * 1000 <= now),
  )
}

function railReading(account: Account, now: number) {
  const window = windows(primaryRate(account.usage)).sort((a, b) => b.usedPercent - a.usedPercent)[0]
  const value = window ? remaining(window) : null
  const stale = isStale(account, window, now)
  return {
    window,
    value,
    stale,
    tone: stale || value === null ? 'cached' : value <= 10 ? 'critical' : value <= 30 ? 'low' : 'healthy',
  }
}

export function AccountRail({
  accounts,
  selected,
  now,
  enter,
  leave,
  hover,
  unhover,
  select,
  add,
  open,
}: {
  accounts: Account[]
  selected?: string | null
  now: number
  enter: () => void
  leave: () => void
  hover: (id: string) => void
  unhover: (id: string) => void
  select: (id: string) => void
  add: () => void
  open: () => void
}) {
  return (
    <aside
      className="account-rail"
      onPointerEnter={enter}
      onPointerLeave={leave}
      aria-label={t('Accounts', '账号条')}
    >
      <div className="rail-header">
        <button
          type="button"
          className="icon-button rail-brand"
          title="Codex Switch"
          aria-label={t('Open Codex Switch', '打开 Codex Switch')}
          onClick={open}
        >
          <Terminal size={15} />
        </button>
        <button
          type="button"
          className="icon-button"
          title={t('Add account', '添加账号')}
          aria-label={t('Add account', '添加账号')}
          onClick={add}
        >
          <Plus size={15} />
        </button>
      </div>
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
              aria-label={label}
              title={`${label} · ${description}`}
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
              <span className="rail-caption">
                <strong>{account.alias}</strong>
                <small>{description}</small>
              </span>
            </button>
          )
        })}
      </nav>
    </aside>
  )
}

export function QuotaPreview({ account, now }: { account: Account; now: number }) {
  const limits = windows(primaryRate(account.usage))
  return (
    <section
      className="quota-preview"
      aria-label={t(`${account.alias} quota preview`, `${account.alias}额度预览`)}
    >
      <header>
        <strong>{account.alias}</strong>
        {account.active && <Check size={13} aria-label={t('Active', '当前登录')} />}
        {isStale(account, undefined, now) && limits.length > 0 && <small>{t('Cached', '缓存')}</small>}
      </header>
      {account.usage?.error && (
        <AlertCircle className="preview-warning" size={13} aria-label={t('Refresh failed', '刷新失败')}>
          <title>{account.usage.error}</title>
        </AlertCircle>
      )}
      {limits.map((window, index) => (
        <div className="preview-reading" key={index}>
          <span>{periodLabel(window)}</span>
          <strong>{remaining(window)}%</strong>
          <time title={window.resetsAt ? absolute(window.resetsAt) : undefined}>
            {window.resetsAt
              ? window.resetsAt * 1000 > now
                ? countdown(window.resetsAt, now)
                : t('Due', '待刷新')
              : '—'}
          </time>
        </div>
      ))}
      {limits.length === 0 && <div className="usage-empty">{t('No quota data', '暂无额度')}</div>}
    </section>
  )
}
