import { t } from './format'
import type { Preferences } from './preferences'
import { Power } from 'lucide-react'

export function PreferencesPanel({
  value,
  change,
  changingMode,
  modeError,
  busy,
  quit,
}: {
  value: Preferences
  change: (value: Preferences) => void
  changingMode: boolean
  modeError: string | null
  busy: boolean
  quit: () => void
}) {
  return (
    <div className="preferences-panel">
      <label className="preference-row">
        <span>{t('Language', '语言')}</span>
        <select
          disabled={changingMode}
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
          disabled={changingMode}
          value={value.theme}
          onChange={(event) => change({ ...value, theme: event.target.value as Preferences['theme'] })}
        >
          <option value="system">{t('System', '跟随系统')}</option>
          <option value="light">{t('Light', '浅色')}</option>
          <option value="dark">{t('Dark', '深色')}</option>
        </select>
      </label>
      <label className="preference-row">
        <span>{t('Display mode', '显示模式')}</span>
        <select
          disabled={changingMode}
          value={value.trayMode ? 'tray' : 'window'}
          onChange={(event) => change({ ...value, trayMode: event.target.value === 'tray' })}
        >
          <option value="window">{t('Floating window', '独立窗口')}</option>
          <option value="tray">{t('Tray only', '仅托盘')}</option>
        </select>
      </label>
      {value.trayMode ? (
        <div className="preference-row">
          <button
            type="button"
            className="button quiet preference-quit"
            disabled={busy || changingMode}
            onClick={quit}
          >
            <Power size={14} aria-hidden />
            {t('Quit Codex Switch', '退出 Codex Switch')}
          </button>
        </div>
      ) : (
        <label className="preference-row">
          <span>{t('Keep window on top', '窗口置顶')}</span>
          <input
            type="checkbox"
            role="switch"
            disabled={changingMode}
            checked={value.alwaysOnTop}
            onChange={(event) => change({ ...value, alwaysOnTop: event.target.checked })}
          />
        </label>
      )}
      {modeError && (
        <p className="inline-error" role="alert">
          {modeError}
        </p>
      )}
    </div>
  )
}
