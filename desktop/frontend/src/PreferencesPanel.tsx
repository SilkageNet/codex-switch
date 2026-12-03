import { useId, type ReactNode } from 'react'
import { Power } from 'lucide-react'
import { t } from './format'
import type { Preferences } from './preferences'
import type { Account, ResetReminder, UsageTools } from './usage'

function PreferenceRow<T extends string | number>({
  title, value, options, change, disabled,
}: {
  title: string
  value: T
  options: readonly (readonly [T, string])[]
  change: (value: T) => void
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="preference-row">
      <span id={id}>{title}</span>
      <div className="preference-options" data-count={options.length} role="radiogroup" aria-labelledby={id}>
        {options.map(([option, label]) => (
          <label key={option}>
            <input
              className="sr-only"
              type="radio"
              name={id}
              checked={value === option}
              disabled={disabled}
              onChange={() => change(option)}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </div>
  )
}

export function TogglePreference({ title, description, enabled, disabled, change }: {
  title: string; description?: string; enabled?: boolean; disabled: boolean; change: (value: boolean) => void
}) {
  const descriptionId = useId()
  return (
    <label className="preference-row preference-switch">
      <span>{title}{description && <small id={descriptionId}>{description}</small>}</span>
      <input className="sr-only" type="checkbox" role="switch" checked={enabled === true}
        aria-label={title} aria-describedby={description ? descriptionId : undefined}
        disabled={disabled || enabled === undefined} onChange={(event) => change(event.target.checked)} />
      <span className="preference-toggle" aria-hidden />
    </label>
  )
}

export function PreferencesPanel({
  value, change, autoWake, autoWakeSaving, changeAutoWake, refreshMinutes, refreshSaving,
  changeRefreshMinutes, scheduleError, busy, quit, accounts, tools, toolsSaving,
  setAlerts, setResetReminder, setShortcut, setExcluded, updates,
}: {
  value: Preferences
  change: (value: Preferences) => void
  autoWake?: boolean
  autoWakeSaving: boolean
  changeAutoWake: (value: boolean) => void
  refreshMinutes?: number
  refreshSaving: boolean
  changeRefreshMinutes: (minutes: number) => void
  scheduleError: string
  busy: boolean
  quit: () => void
  accounts: Account[]
  tools?: UsageTools
  toolsSaving: boolean
  setAlerts: (enabled: boolean) => void
  setResetReminder: (scope: ResetReminder) => void
  setShortcut: (enabled: boolean) => void
  setExcluded: (id: string, excluded: boolean) => void
  updates: ReactNode
}) {
  const system = t('System', '跟随系统')
  const shortcut = /Mac/i.test(navigator.platform) ? '⌥⌘K' : 'Ctrl+Alt+K'
  return (
    <div className="preferences-panel">
      {scheduleError && <p className="inline-error preferences-error" role="alert">{scheduleError}</p>}
      <div className="preferences-body">
        <PreferenceRow
          title={t('Language', '语言')}
          value={value.language}
          options={[['system', system], ['zh-CN', '简体中文'], ['en', 'English']]}
          change={(language) => change({ ...value, language })}
        />
        <PreferenceRow
          title={t('Appearance', '外观')}
          value={value.theme}
          options={[['system', system], ['light', t('Light', '浅色')], ['dark', t('Dark', '深色')]]}
          change={(theme) => change({ ...value, theme })}
        />
        <PreferenceRow
          title={t('Refresh interval', '刷新间隔')}
          value={refreshMinutes ?? 15}
          options={[5, 15, 30, 60].map((minutes) => [minutes, t(`${minutes}m`, `${minutes}分`)] as const)}
          disabled={refreshMinutes === undefined || refreshSaving}
          change={changeRefreshMinutes}
        />
        <TogglePreference title={t('Quota alerts', '额度提醒')}
          description={t('Low quota, recovery and expiring reset credits', '低额度、额度恢复和重置券到期')}
          enabled={tools?.alerts} disabled={toolsSaving} change={setAlerts} />
        <PreferenceRow<ResetReminder>
          title={t('Reset reminders', '重置提醒')}
          value={tools?.resetReminder ?? 'off'}
          options={[
            ['off', t('Off', '关闭')],
            ['current', t('Current', '当前账号')],
            ['all', t('All', '全部账号')],
          ]}
          disabled={!tools || toolsSaving}
          change={setResetReminder}
        />
        <TogglePreference title={t('Quick switch', '键盘速切')} description={shortcut}
          enabled={tools?.shortcut} disabled={toolsSaving} change={setShortcut} />
        {accounts.length > 1 && tools && (
          <details className="handoff-preferences">
            <summary>{t('Handoff accounts', '接力候选')}</summary>
            {accounts.map((account) => (
              <label key={account.id}>
                <span>{account.alias}</span>
                <input type="checkbox" checked={!tools.excluded.includes(account.id)} disabled={toolsSaving}
                  onChange={(event) => setExcluded(account.id, !event.target.checked)} />
              </label>
            ))}
          </details>
        )}
        <TogglePreference title={t('Auto Wake', '自动唤醒')}
          description={t('Uses a little quota once after a detected reset.', '检测到重置后唤醒一次，消耗少量额度。')}
          enabled={autoWake} disabled={autoWakeSaving} change={changeAutoWake} />
        {updates}
      </div>
      <footer className="preferences-footer">
        <button type="button" className="button quiet" disabled={busy} onClick={quit}>
          <Power size={14} aria-hidden />
          {t('Quit Codex Switch', '退出 Codex Switch')}
        </button>
      </footer>
    </div>
  )
}
