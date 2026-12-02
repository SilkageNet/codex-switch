import { Power } from 'lucide-react'
import { t } from './format'
import type { Preferences } from './preferences'

export function PreferencesPanel({
  value, change, busy, quit,
}: {
  value: Preferences
  change: (value: Preferences) => void
  busy: boolean
  quit: () => void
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
      <div className="preference-row">
        <button type="button" className="button quiet preference-quit" disabled={busy} onClick={quit}>
          <Power size={14} aria-hidden />
          {t('Quit Codex Switch', '退出 Codex Switch')}
        </button>
      </div>
    </div>
  )
}
