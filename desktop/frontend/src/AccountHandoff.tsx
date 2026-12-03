import { ArrowLeftRight, RotateCcw } from 'lucide-react'
import { Avatar } from './AccountRail'
import { t } from './format'
import { quotaWindowLabel } from './UsageHUD'
import { remaining, type Account, type Window } from './usage'

export function AccountHandoff({ next, previous, select, disabled }: {
  next?: { account: Account; quota: Window }; previous?: Account; select: (id: string) => void; disabled: boolean
}) {
  const account = next?.account ?? previous
  if (!account) return null
  const backLabel = (alias: string) => t(`Switch back to ${alias}`, `切回 ${alias}`)
  const label = next
    ? t(`Switch to ${account.alias} · ${quotaWindowLabel(next.quota)} ${remaining(next.quota)}% remaining`,
      `切换到 ${account.alias} · ${quotaWindowLabel(next.quota)}剩余 ${remaining(next.quota)}%`)
    : backLabel(account.alias)
  return (
    <div className="handoff">
      <button className="handoff-account" type="button" onClick={() => select(account.id)}
        aria-label={label} title={label} disabled={disabled}>
        <span className="handoff-label">{next ? t('Next', '接力') : t('Back', '切回')}</span>
        <Avatar account={account} />
        <strong>{account.alias}</strong>
        {next && <span className="handoff-quota">{remaining(next.quota)}%</span>}
        {next ? <ArrowLeftRight size={14} aria-hidden /> : <RotateCcw size={14} aria-hidden />}
      </button>
      {next && previous && previous.id !== account.id && (
        <button type="button" className="icon-button handoff-back" aria-label={backLabel(previous.alias)}
          title={backLabel(previous.alias)} disabled={disabled} onClick={() => select(previous.id)}>
          <RotateCcw size={14} aria-hidden />
        </button>
      )}
    </div>
  )
}
