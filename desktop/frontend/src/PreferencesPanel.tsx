import { useId } from 'react'
import { Power } from 'lucide-react'
import { t } from './format'
import type { Preferences } from './preferences'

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

export function PreferencesPanel({
  value, change, autoWake, autoWakeSaving, changeAutoWake, refreshMinutes, refreshSaving,
  changeRefreshMinutes, scheduleError, busy, quit,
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
}) {
  const system = t('System', '跟随系统')
  const wakeDescription = useId()
  return (
    <div className="preferences-panel">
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
        <label className="preference-row auto-wake-row">
          <span>
            {t('Auto Wake', '自动唤醒')}
            <small id={wakeDescription}>
              {t('Uses a little quota once after a detected reset.', '检测到重置后唤醒一次，消耗少量额度。')}
            </small>
          </span>
          <input className="sr-only" type="checkbox" role="switch" checked={autoWake === true}
            aria-label={t('Auto Wake', '自动唤醒')} aria-describedby={wakeDescription}
            disabled={autoWakeSaving || autoWake === undefined}
            onChange={(event) => changeAutoWake(event.target.checked)} />
          <span className="preference-toggle" aria-hidden />
        </label>
        {scheduleError && <p className="inline-error" role="alert">{scheduleError}</p>}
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
