import type { Language } from './format'

export type Preferences = {
  language: 'system' | Language
  theme: 'system' | 'light' | 'dark'
}

const storageKey = 'codex-switch.preferences'
const defaults: Preferences = { language: 'system', theme: 'system' }

export function readPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    return {
      language: saved?.language === 'en' || saved?.language === 'zh-CN' ? saved.language : defaults.language,
      theme: saved?.theme === 'light' || saved?.theme === 'dark' ? saved.theme : defaults.theme,
    }
  } catch {
    return defaults
  }
}

export function savePreferences(preferences: Preferences) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(preferences))
  } catch {
    // A storage restriction should still allow changes for the running window.
  }
}

export function resolveLanguage(preference: Preferences['language']): Language {
  return preference === 'system'
    ? navigator.language.toLowerCase().startsWith('zh')
      ? 'zh-CN'
      : 'en'
    : preference
}
