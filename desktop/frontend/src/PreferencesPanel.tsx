import { t } from './format'
import type { Preferences } from './preferences'

export function PreferencesPanel({
  value,
  change,
}: {
  value: Preferences
  change: (value: Preferences) => void
}) {
  return (
    <div className="preferences-panel">
      <label className="preference-row">
        <span>{t('Language', '语言')}</span>
        <select
          value={value.language}
          onChange={(event) => change({ ...value, language: event.target.value as Preferences['language'] })}
        >
          <option value="system">{t('System', '跟随系统')}</option>
          <option value="zh-CN">简体中文</option>
          <option value="en">English</option>
        </select>
      </label>
      <label className="preference-row">
        <span>{t('Appearance', '外观')}</span>
        <select
          value={value.theme}
          onChange={(event) => change({ ...value, theme: event.target.value as Preferences['theme'] })}
        >
          <option value="system">{t('System', '跟随系统')}</option>
          <option value="light">{t('Light', '浅色')}</option>
          <option value="dark">{t('Dark', '深色')}</option>
        </select>
      </label>
      <label className="preference-row">
        <span>{t('Keep window on top', '窗口置顶')}</span>
        <input
          type="checkbox"
          role="switch"
          checked={value.alwaysOnTop}
          onChange={(event) => change({ ...value, alwaysOnTop: event.target.checked })}
        />
      </label>
    </div>
  )
}
