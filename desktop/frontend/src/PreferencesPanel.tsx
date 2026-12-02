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
  value, change, busy, quit,
}: {
  value: Preferences
  change: (value: Preferences) => void
  busy: boolean
  quit: () => void
}) {
  const system = t('System', '跟随系统')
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
      <footer className="preferences-footer">
        <button type="button" className="button quiet" disabled={busy} onClick={quit}>
          <Power size={14} aria-hidden />
          {t('Quit Codex Switch', '退出 Codex Switch')}
        </button>
      </footer>
    </div>
  )
}
