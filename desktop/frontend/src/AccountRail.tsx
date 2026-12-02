import { useLayoutEffect, useRef, useState } from 'react'
import { Check, Plus, Settings } from 'lucide-react'
import { t } from './format'
import type { Account } from './usage'

export function Avatar({ account, check = false }: { account: Account; check?: boolean }) {
  const [failed, setFailed] = useState<string>()
  const name = account.alias.trim() || account.email?.split('@')[0] || '?'
  const words = name.split(/[\s_.-]+/u).filter(Boolean)
  const initials = words.length > 1 ? [words[0], words.at(-1)!] : [words[0] || name]
  const image = account.avatarUrl
  return (
    <span className="avatar" aria-hidden>
      <span className="avatar-face">
        {image && image !== failed ? (
          <img src={image} alt="" referrerPolicy="no-referrer" onError={() => setFailed(image)} />
        ) : (
          initials.map((word) => Array.from(word)[0]).join('').toLocaleUpperCase()
        )}
      </span>
      {check && account.active && <Check className="avatar-active" size={11} strokeWidth={2.8} />}
    </span>
  )
}

export function AccountRail({
  accounts, disabled, selected, scrollTo, openings, hover, unhover, resetHover, select, overview, showOverview, add, addOpen,
  settings, settingsOpen,
}: {
  accounts: Account[]
  disabled: boolean
  selected?: string
  scrollTo?: string
  openings: number
  hover: (id: string) => void
  unhover: () => void
  resetHover: () => void
  select: (id: string) => void
  overview: () => void
  showOverview: boolean
  add: () => void
  addOpen: boolean
  settings: () => void
  settingsOpen: boolean
}) {
  const list = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const viewport = list.current
    const item = Array.from(viewport?.children ?? []).find(
      (element): element is HTMLButtonElement => element instanceof HTMLButtonElement && element.dataset.account === scrollTo,
    )
    if (!viewport || !item) return
    const top = item.offsetTop
    const bottom = top + item.offsetHeight
    if (top < viewport.scrollTop) viewport.scrollTop = top
    if (bottom > viewport.scrollTop + viewport.clientHeight) viewport.scrollTop = bottom - viewport.clientHeight
  }, [scrollTo, accounts[0]?.id, accounts.length, openings])
  return (
    <aside className="account-rail" aria-label={t('Navigation', '导航')}>
      <button
        className="rail-button rail-home" type="button"
        title={t('Overview', '总览')} aria-label={t('Overview', '总览')}
        aria-pressed={showOverview} disabled={disabled} onClick={overview}
        onPointerEnter={resetHover}
      >
        <span className="brand-mark" aria-hidden />
      </button>
      <nav className="rail-list" ref={list} aria-label={t('Accounts', '账号')}>
        {accounts.map((account) => {
          const label = account.active
            ? t(`${account.alias}, active`, `${account.alias}，当前登录`)
            : account.alias
          return (
            <button
              type="button" key={account.id} data-account={account.id}
              className="rail-button rail-account" disabled={disabled}
              aria-label={label} title={label} aria-pressed={selected === account.id}
              onPointerMove={(event) => {
                if (event.pointerType === 'mouse' || event.pointerType === 'pen') hover(account.id)
              }}
              onPointerLeave={unhover}
              onClick={() => select(account.id)}
            >
              <Avatar account={account} check />
            </button>
          )
        })}
      </nav>
      <div className="rail-actions" onPointerEnter={resetHover}>
        <button className="rail-button" type="button" title={t('Add account', '添加账号')}
          aria-label={t('Add account', '添加账号')} aria-pressed={addOpen} disabled={disabled} onClick={add}>
          <span className="rail-add"><Plus size={15} strokeWidth={1.7} /></span>
        </button>
        <button className="rail-button" type="button" title={t('Settings', '设置')}
          aria-label={t('Settings', '设置')} aria-pressed={settingsOpen} disabled={disabled} onClick={settings}>
          <Settings size={17} strokeWidth={1.7} />
        </button>
      </div>
    </aside>
  )
}
