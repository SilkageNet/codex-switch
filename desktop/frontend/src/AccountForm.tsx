import type { FormEvent } from 'react'
import { AlertCircle, Download, Globe, LoaderCircle } from 'lucide-react'
import { t } from './format'

export function AccountForm({
  importing,
  alias,
  busy,
  submitting,
  error,
  signInBlocked,
  choose,
  changeAlias,
  submit,
  cancelLogin,
}: {
  importing: boolean
  alias: string
  busy: boolean
  submitting: boolean
  error?: string
  signInBlocked: boolean
  choose: (importing: boolean) => void
  changeAlias: (alias: string) => void
  submit: (event: FormEvent) => void
  cancelLogin: () => void
}) {
  const waitingForBrowser = submitting && !importing
  return (
    <main className="account-form-panel">
      <div className="account-form-method" role="group" aria-label={t('Add method', '添加方式')}>
        <button type="button" aria-pressed={!importing} disabled={busy} onClick={() => choose(false)}>
          <Globe size={13} aria-hidden />
          {t('Browser sign-in', '浏览器登录')}
        </button>
        <button type="button" aria-pressed={importing} disabled={busy} onClick={() => choose(true)}>
          <Download size={13} aria-hidden />
          {t('Import current', '导入当前登录')}
        </button>
      </div>
      <form onSubmit={submit}>
        <label className="form-field">
          {t('Account name', '账号别名')}
          <input
            value={alias}
            onChange={(event) => changeAlias(event.target.value)}
            placeholder={t('e.g. Personal', '例如：个人')}
            autoFocus
            maxLength={64}
            required
            disabled={busy}
          />
        </label>
        {error && (
          <p className="account-form-error" role="alert">
            <AlertCircle size={13} aria-hidden />
            {error}
          </p>
        )}
        {waitingForBrowser && (
          <p className="account-form-status" role="status">
            {t('Finish signing in in your browser.', '请在浏览器完成授权。')}
          </p>
        )}
        <div className="account-form-actions">
          {waitingForBrowser && (
            <button type="button" className="button quiet" onClick={cancelLogin}>
              {t('Cancel sign-in', '取消登录')}
            </button>
          )}
          <button type="submit" className="button primary" disabled={busy || !alias.trim() || signInBlocked}>
            {submitting && <LoaderCircle size={14} className="spin" aria-hidden />}
            {importing ? t('Import', '导入') : t('Continue in browser', '在浏览器继续')}
          </button>
        </div>
      </form>
    </main>
  )
}
