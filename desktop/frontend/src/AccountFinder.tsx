import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { Avatar } from './AccountRail'
import { t } from './format'
import { lowQuotaThreshold, remaining, tightestQuota, type Account } from './usage'

export function AccountFinder({ accounts, select }: { accounts: Account[]; select: (account: Account) => void }) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const resultsId = useId()
  const input = useRef<HTMLInputElement>(null)
  const selectedRow = useRef<HTMLDivElement>(null)
  const search = query.trim().toLocaleLowerCase()
  const results = accounts.filter((account) =>
    account.alias.toLocaleLowerCase().includes(search) || account.email?.toLocaleLowerCase().includes(search),
  )
  const chosenIndex = Math.min(index, results.length - 1)
  const chosen = results[chosenIndex]
  useLayoutEffect(() => { input.current?.focus() }, [])
  useLayoutEffect(() => { selectedRow.current?.scrollIntoView({ block: 'nearest' }) }, [chosenIndex])

  return (
    <section className="finder">
      <div className="finder-input">
        <Search size={15} aria-hidden />
        <input
          ref={input}
          role="combobox"
          aria-label={t('Find account', '查找账号')}
          aria-controls={resultsId}
          aria-expanded={true}
          aria-autocomplete="list"
          aria-activedescendant={chosen ? `${resultsId}-${chosenIndex}` : undefined}
          placeholder={t('Find account', '查找账号')}
          value={query}
          onChange={(event) => { setQuery(event.target.value); setIndex(0) }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || !chosen) return
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              const delta = event.key === 'ArrowDown' ? 1 : -1
              setIndex((chosenIndex + delta + results.length) % results.length)
            } else if (event.key === 'Enter') {
              event.preventDefault()
              select(chosen)
            }
          }}
        />
      </div>
      <div className="finder-list" id={resultsId} role="listbox" aria-label={t('Accounts', '账号')}>
        {results.map((account, i) => {
          const quota = tightestQuota(account.usage)
          const percent = quota ? remaining(quota) : null
          return (
            <div
              key={account.id} ref={i === chosenIndex ? selectedRow : undefined}
              id={`${resultsId}-${i}`} className="overview-row finder-row" role="option"
              aria-selected={i === chosenIndex} onPointerDown={(event) => event.preventDefault()}
              onPointerMove={() => setIndex(i)} onClick={() => select(account)}
            >
              <Avatar account={account} />
              <strong className="overview-name">{account.alias}</strong>
              <span className="quota-meter" data-low={percent != null && percent <= lowQuotaThreshold} aria-hidden>
                <span style={{ width: `${percent ?? 0}%` }} />
              </span>
              <span className="overview-percent">{percent == null ? '—' : `${percent}%`}</span>
            </div>
          )
        })}
      </div>
      {!results.length && <p className="usage-empty">{t('No matching accounts', '没有匹配的账号')}</p>}
    </section>
  )
}
