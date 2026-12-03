import { useEffect, useState } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { Events } from '@wailsio/runtime'
import type { AppUpdateStatus } from '../bindings/github.com/SilkageNet/codex-switch/desktop'
import { t } from './format'
import { TogglePreference } from './PreferencesPanel'

export type UpdateBackend = {
  AppUpdateStatus(): Promise<AppUpdateStatus>
  CheckAppUpdate(): Promise<void>
  InstallAppUpdate(): Promise<void>
  SetAutomaticUpdates(enabled: boolean): Promise<void>
}

export function UpdatePreferences({ backend, busy, preview }: {
  backend: UpdateBackend
  busy: boolean
  preview: boolean
}) {
  const [status, setStatus] = useState<AppUpdateStatus>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    let sequence = 0
    function read() {
      const id = ++sequence
      void backend.AppUpdateStatus().then((value) => {
        if (active && sequence === id) setStatus(value)
      }).catch((error: unknown) => {
        if (active && sequence === id) setError(String(error))
      })
    }
    const off = preview ? undefined : Events.On('app-update-changed', read)
    read()
    return () => {
      active = false
      off?.()
    }
  }, [backend, preview])

  async function run(action: () => Promise<void>) {
    setPending(true)
    setError('')
    try {
      await action()
      setStatus(await backend.AppUpdateStatus())
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    } finally {
      setPending(false)
    }
  }

  const phase = status?.phase
  const working = phase === 'checking' || phase === 'downloading' || phase === 'restarting'
  const install = Boolean(status?.latest)
  const message = {
    idle: '',
    checking: t('Checking…', '正在检查…'),
    current: t('Up to date', '已是最新版'),
    available: t(`v${status?.latest} available`, `v${status?.latest} 可更新`),
    downloading: t('Downloading…', '正在下载…'),
    ready: t('Ready to restart', '等待重启'),
    restarting: t('Restarting…', '正在重启…'),
    error: t('Update failed', '更新失败'),
  }[phase ?? 'idle']
  const detail = error || status?.error

  return (
    <>
      <div className="preference-row update-preference">
        <span className="update-version">
          Codex Switch {status?.version && <span className="version-number">{status.version}</span>}
          <small title={detail} data-error={!!detail} role="status">
            {error ? t('Update failed', '更新失败') : message}
            {detail && <span className="sr-only"> {detail}</span>}
          </small>
        </span>
        {status?.supported && (
          <div className="update-actions">
            <button type="button" className="button quiet" disabled={working || pending || (install && busy)}
              title={detail} onClick={() => void run(install ? backend.InstallAppUpdate : backend.CheckAppUpdate)}>
              {install ? <Download size={13} aria-hidden /> : (
                <RefreshCw size={13} className={phase === 'checking' ? 'spin' : undefined} aria-hidden />
              )}
              {install ? t('Update & restart', '更新并重启') : t('Check for update', '检查更新')}
            </button>
          </div>
        )}
      </div>
      {status?.supported && (
        <TogglePreference title={t('Automatic updates', '自动更新')}
          description={t('Install when the tray is idle', '托盘空闲时安装')}
          enabled={status.automatic} disabled={pending || phase === 'restarting'}
          change={(value) => void run(() => backend.SetAutomaticUpdates(value))} />
      )}
    </>
  )
}
