import { useId } from 'react'
import { Power } from 'lucide-react'
import { t } from './format'
import type { Preferences } from './preferences'

function PreferenceRow<T extends string>({
  title, value, options, change,
}: {
  title: string
  value: T
  options: readonly (readonly [T, string])[]
  change: (value: T) => void
}) {
  const id = useId()
  return (
    <div className="preference-row">
      <span id={id}>{title}</span>
      <div className="preference-options" role="radiogroup" aria-labelledby={id}>
        {options.map(([option, label]) => (
          <label key={option}>
            <input
              className="sr-only"
              type="radio"
              name={id}
              checked={value === option}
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
  value, change, autoWake, autoWakeSaving, autoWakeError, changeAutoWake, busy, quit,
}: {
  value: Preferences
  change: (value: Preferences) => void
  autoWake?: boolean
  autoWakeSaving: boolean
  autoWakeError: string
  changeAutoWake: (value: boolean) => void
  busy: boolean
  quit: () => void
}) {
  const system = t('System', '跟随系统')
  const wakeDescription = useId()
  return (
    <div className="preferences-panel">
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
      {autoWakeError && <p className="inline-error" role="alert">{autoWakeError}</p>}
      <footer className="preferences-footer">
        <button type="button" className="button quiet" disabled={busy} onClick={quit}>
          <Power size={14} aria-hidden />
          {t('Quit Codex Switch', '退出 Codex Switch')}
        </button>
      </footer>
    </div>
  )
}
