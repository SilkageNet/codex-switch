import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeftRight,
  ArrowRight,
  AlertCircle,
  Check,
  ChevronDown,
  CircleHelp,
  Plus,
  RefreshCw,
  Settings2,
  X,
} from 'lucide-react'
import { Events } from '@wailsio/runtime'
import { DesktopService } from '../bindings/github.com/SilkageNet/codex-switch/desktop'
import { absolute, compact, full, t } from './format'
import { primaryRate, windows, type Account, type Board } from './usage'
import { Avatar, Freshness, Meter, Statistics, UsageBadges } from './widgets'
import './style.css'

type Sheet = {
  kind: 'add' | 'import' | 'setup' | 'details' | 'switch' | 'reconnect'
  id?: string
  needsExit?: boolean
}
type SwitchReply = { status: string; message?: string }
type Backend = {
  Dashboard(): Promise<Board>
  Refresh(id: string): Promise<Board>
  Switch(id: string, quit: boolean): Promise<SwitchReply>
  Login(alias: string, id: string): Promise<void> & { cancel?: () => void }
  Import(alias: string): Promise<void>
  EnableSwitching(): Promise<void>
}

const nativeBackend: Backend = {
  ...DesktopService,
  Dashboard: async () => {
    const view = await DesktopService.Dashboard()
    return { ...view, accounts: view.accounts ?? [] }
  },
  Refresh: async (id) => {
    const view = await DesktopService.Refresh(id)
    return { ...view, accounts: view.accounts ?? [] }
  },
}
const isPreview = import.meta.env.DEV && new URLSearchParams(location.search).has('preview')
const backend: Backend = isPreview ? (await import('./preview')).preview : nativeBackend
const appName = 'Codex Switch'
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))
const detailsTitle = (account: Account) => `${account.alias} · ${t('Usage', '用量')}`

function resetLabel(credit: { resetType: string; title?: string | null }) {
  if (credit.resetType === 'full' || credit.resetType === 'codexRateLimits')
    return t(credit.title || 'Codex quota reset', 'Codex 额度重置')
  return credit.title || t('Quota reset', '额度重置')
}

function balance(account: Account) {
  const rate = primaryRate(account.usage)
  const data = rate?.credits ?? account.usage?.rateLimits?.rateLimits.credits
  if (data?.unlimited) return '∞'
  if (data?.balance != null && data.balance.trim() !== '')
    return Number.isFinite(Number(data.balance)) ? full(Number(data.balance)) : data.balance
  return undefined
}

function Modal({
  title,
  children,
  onClose,
  locked,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  locked: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault()
        if (!locked) onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !locked) onClose()
      }}
      aria-labelledby="dialog-title"
    >
      <div className="modal-inner">
        <header className="modal-heading">
          <h2 id="dialog-title">{title}</h2>
          <button className="icon-button" disabled={locked} aria-label={t('Close', '关闭')} onClick={onClose}>
            <X size={19} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

function App() {
  const [board, setBoard] = useState<Board>()
  const [now, setNow] = useState(Date.now)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)
  const [dialogError, setDialogError] = useState('')
  const [alias, setAlias] = useState('')
  const op = useRef('')
  const login = useRef<{ cancel?: () => void }>(null)
  const read = useRef(0)
  const boardRef = useRef<Board>(null)

  function commit(data: Board) {
    boardRef.current = data
    setBoard(data)
    setNow(Date.now())
  }
  async function load(report = false) {
    const request = ++read.current
    try {
      const result = await backend.Dashboard()
      if (request === read.current) commit(result)
    } catch (error) {
      if (report && request === read.current) setMessage({ text: errorText(error), error: true })
    }
  }
  function open(next: Sheet) {
    setAlias('')
    setDialogError('')
    setSheet(next)
  }
  useEffect(() => {
    if (isPreview) return
    return Events.On('account-selected', (event) => {
      const account = boardRef.current?.accounts.find((item) => item.id === event.data)
      if (account && !op.current) open({ kind: account.active ? 'details' : 'switch', id: account.id })
    })
  }, [])
  useEffect(() => {
    void load(true)
    const timer = window.setInterval(() => {
      setNow(Date.now())
      if (document.visibilityState === 'visible' && !op.current) void load()
    }, 30000)
    const focus = () => {
      if (!op.current) void load()
    }
    window.addEventListener('focus', focus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', focus)
    }
  }, [])

  async function action(key: string, fn: () => Promise<void>, modal = false) {
    if (op.current) return
    op.current = key
    ++read.current
    setBusy(key)
    setMessage(null)
    setDialogError('')
    try {
      await fn()
    } catch (error) {
      if (modal) setDialogError(errorText(error))
      else setMessage({ text: errorText(error), error: true })
    } finally {
      op.current = ''
      setBusy('')
    }
  }

  async function refresh(id = '') {
    await action(id || 'refresh', async () => {
      const fresh = await backend.Refresh(id)
      commit(fresh)
      const selected = fresh.accounts.filter((account) => !id || account.id === id)
      const failures = selected.filter((account) => account.usage?.error)
      if (failures.length === 1 && selected.length === 1) {
        setMessage({ text: failures[0].usage!.error!, error: true })
      } else if (failures.length > 0) {
        setMessage({
          text: t(`${failures.length} accounts could not refresh`, `${failures.length} 个账号刷新失败`),
          error: true,
        })
      }
    })
  }

  const active = board?.accounts.find((account) => account.active)
  const target = board?.accounts.find((account) => account.id === sheet?.id)
  const activeWindows = windows(primaryRate(active?.usage))
  const unmanaged = board?.liveState === 'unmanaged'
  const ambiguous = board?.liveState === 'ambiguous'
  const refreshing = busy === 'refresh'

  async function submitSwitch(requestQuit: boolean) {
    if (!target) return
    if (!board?.canSwitch) {
      open({ kind: 'setup' })
      return
    }
    if (unmanaged) {
      open({ kind: 'import' })
      return
    }
    await action(
      'switch',
      async () => {
        const result = await backend.Switch(target.id, requestQuit)
        await load(true)
        if (result.status === 'needs-exit') {
          setSheet({ kind: 'switch', id: target.id, needsExit: true })
          if (result.message) setDialogError(result.message)
        } else if (result.status === 'partial') {
          setDialogError(result.message || t('Switch needs another step.', '切换尚未完成。'))
        } else {
          setSheet(null)
          setMessage({
            text: result.message || t(`${target.alias} is active`, `已启用 ${target.alias}`),
            error: !!result.message,
          })
        }
      },
      true,
    )
  }

  function submitAccount(event: FormEvent) {
    event.preventDefault()
    const kind = sheet?.kind
    void action(
      'login',
      async () => {
        if (kind === 'import') await backend.Import(alias)
        else {
          const request = backend.Login(alias, kind === 'reconnect' ? (target?.id ?? '') : '')
          login.current = request
          try {
            await request
          } finally {
            login.current = null
          }
        }
        await load(true)
        setSheet(null)
      },
      true,
    )
  }

  return (
    <>
      <header className="app-header">
        <div className="shell header-row">
          <div className="brand">
            <span className="brand-mark">
              <ArrowLeftRight size={20} strokeWidth={2.3} />
            </span>
            <span>{appName}</span>
          </div>
          <div className="actions">
            <button
              className="button quiet"
              disabled={!!busy || !board?.accounts.length}
              onClick={() => void refresh()}
            >
              <RefreshCw size={16} className={refreshing ? 'spin' : ''} />
              <span>{t('Refresh all', '全部刷新')}</span>
            </button>
            <button className="button primary" disabled={!!busy} onClick={() => open({ kind: 'add' })}>
              <Plus size={17} />
              {t('Add account', '添加账号')}
            </button>
          </div>
        </div>
      </header>
      <main className="shell main-content">
        {!board && !message ? (
          <div className="empty">
            <RefreshCw className="spin" size={22} />
            {t('Loading accounts…', '正在读取账号…')}
          </div>
        ) : null}
        {message && (
          <div
            className={`notification${message.error ? ' warning' : ''}`}
            role={message.error ? 'alert' : 'status'}
          >
            {message.error ? <AlertCircle size={17} /> : <Check size={17} />}
            <span>{message.text}</span>
            <button
              className="icon-button"
              aria-label={t('Dismiss', '关闭提示')}
              onClick={() => setMessage(null)}
            >
              <X size={16} />
            </button>
          </div>
        )}
        {!board && message && (
          <div className="empty">
            <button
              className="button"
              onClick={() => {
                setMessage(null)
                void load(true)
              }}
            >
              <RefreshCw size={15} />
              {t('Retry', '重试')}
            </button>
          </div>
        )}
        {board && (
          <>
            <div className="page-heading">
              <h1>{t('Accounts & usage', '账号与用量')}</h1>
              <div className="heading-meta">
                <span className="count-pill">
                  {t(`${board.accounts.length} accounts`, `${board.accounts.length} 个账号`)}
                </span>
              </div>
            </div>
            {(!board.canSwitch || unmanaged || ambiguous || board.cacheError) && (
              <div className="notification warning" role="status">
                <AlertCircle size={17} />
                <span>
                  {board.cacheError ||
                    (ambiguous
                      ? t('Multiple saved profiles match the active login.', '多个已保存账号匹配当前登录。')
                      : unmanaged
                        ? t('The current Codex login has not been saved.', '当前 Codex 登录尚未保存。')
                        : t('Account switching needs setup.', '切换账号需要初始化。'))}
                </span>
                {unmanaged && (
                  <button className="text-button" disabled={!!busy} onClick={() => open({ kind: 'import' })}>
                    {t('Import', '导入')}
                  </button>
                )}
                {!unmanaged && !board.canSwitch && (
                  <button className="text-button" disabled={!!busy} onClick={() => open({ kind: 'setup' })}>
                    {t('Set up', '设置')}
                  </button>
                )}
              </div>
            )}
            <section className="hero" aria-label={t('Current account quota', '当前账号额度')}>
              <div className="active-panel">
                <div className="hero-top">
                  <span className="live-label">
                    <span className={`status-dot${active ? '' : ' muted'}`} />
                    {t('Current account', '当前账号')}
                  </span>
                  <Freshness usage={active?.usage} now={now} />
                </div>
                {active ? (
                  <>
                    <div className="active-identity">
                      <Avatar account={active} large />
                      <div className="identity">
                        <div>
                          <h2>{active.alias}</h2>
                          {active.usage?.planType && <span className="plan">{active.usage.planType}</span>}
                        </div>
                        <span>{active.email}</span>
                      </div>
                    </div>
                    <div className="quota-title">{t('Remaining quota', '剩余额度')}</div>
                    {activeWindows.length ? (
                      <div className="quota-grid">
                        {activeWindows.map((item, index) => (
                          <Meter key={index} window={item} now={now} />
                        ))}
                      </div>
                    ) : (
                      <button
                        className="quota-empty"
                        disabled={!!busy}
                        onClick={() => void refresh(active.id)}
                      >
                        <RefreshCw size={15} className={busy === active.id ? 'spin' : ''} />
                        {t('Fetch account usage', '查询账号用量')}
                      </button>
                    )}
                    <UsageBadges usage={active.usage} now={now} balance={balance(active)} />
                  </>
                ) : (
                  <div className="hero-empty">
                    <div className="avatar avatar-large missing-avatar">
                      <ArrowLeftRight size={21} />
                    </div>
                    <h2>{board.liveEmail || t('No active saved account', '当前没有已保存账号')}</h2>
                    <button
                      className="text-button"
                      disabled={!!busy}
                      onClick={() => open({ kind: unmanaged ? 'import' : 'add' })}
                    >
                      {unmanaged ? t('Import current login', '导入当前登录') : t('Add account', '添加账号')}
                      <ArrowRight size={15} />
                    </button>
                  </div>
                )}
              </div>
              <Statistics usage={active?.usage} now={now} />
            </section>
            <section className="accounts" aria-labelledby="accounts-title">
              <div className="section-heading">
                <h2 id="accounts-title">{t('All accounts', '全部账号')}</h2>
                <span>{t('Percentages show what’s left', '百分比代表剩余额度')}</span>
              </div>
              {board.accounts.length === 0 ? (
                <div className="empty card">
                  <button className="button" onClick={() => open({ kind: unmanaged ? 'import' : 'add' })}>
                    <Plus size={16} />
                    {t('Save an account', '保存账号')}
                  </button>
                </div>
              ) : (
                <div className="account-list">
                  <div className="table-header" aria-hidden>
                    <span>{t('Account', '账号')}</span>
                    <span>{t('Quota', '剩余额度')}</span>
                    <span>{t('Lifetime tokens', '累计 Token')}</span>
                    <span />
                  </div>
                  {[...board.accounts]
                    .sort((a, b) => Number(b.active) - Number(a.active))
                    .map((account) => {
                      const limits = windows(primaryRate(account.usage))
                      return (
                        <div className={`account-row${account.active ? ' selected' : ''}`} key={account.id}>
                          <button
                            className="account-identity"
                            aria-label={detailsTitle(account)}
                            onClick={() => open({ kind: 'details', id: account.id })}
                          >
                            <Avatar account={account} />
                            <div>
                              <div className="row-name">
                                <strong>{account.alias}</strong>
                                {account.active && <span className="active-tag">{t('Active', '当前')}</span>}
                              </div>
                              <span className="email">{account.email || account.usage?.planType || '—'}</span>
                            </div>
                          </button>
                          <div className="row-limits">
                            {limits.length > 0 ? (
                              limits.map((item, index) => (
                                <Meter compact key={index} window={item} now={now} />
                              ))
                            ) : (
                              <Freshness usage={account.usage} now={now} />
                            )}
                          </div>
                          <div className="row-usage">
                            <strong title={full(account.usage?.tokenUsage?.summary.lifetimeTokens)}>
                              {compact(account.usage?.tokenUsage?.summary.lifetimeTokens)}
                            </strong>
                            <Freshness usage={account.usage} now={now} />
                          </div>
                          <div className="row-actions">
                            <button
                              className="icon-button"
                              disabled={!!busy}
                              onClick={() => void refresh(account.id)}
                              title={t('Refresh usage', '刷新用量')}
                              aria-label={t(`Refresh ${account.alias}`, `刷新 ${account.alias}`)}
                            >
                              <RefreshCw
                                size={16}
                                className={busy === account.id || refreshing ? 'spin' : ''}
                              />
                            </button>
                            {account.active ? (
                              <button
                                className="icon-button"
                                aria-label={t('Account details', '账号详情')}
                                onClick={() => open({ kind: 'details', id: account.id })}
                              >
                                <ChevronDown size={17} />
                              </button>
                            ) : (
                              <button
                                className="button switch-button"
                                disabled={!!busy || ambiguous}
                                onClick={() => open({ kind: 'switch', id: account.id })}
                              >
                                <ArrowLeftRight size={15} />
                                {t('Switch', '切换')}
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    })}
                </div>
              )}
              {board.executableError && (
                <div className="footer-note">
                  <CircleHelp size={14} />
                  {board.executableError}
                </div>
              )}
            </section>
          </>
        )}
      </main>
      {sheet && (
        <Modal
          locked={busy === 'switch' || busy === 'login' || busy === 'setup'}
          onClose={() => setSheet(null)}
          title={
            sheet.kind === 'details' && target
              ? detailsTitle(target)
              : sheet.kind === 'switch' && target
                ? t(`Switch to ${target.alias}?`, `切换到 ${target.alias}？`)
                : sheet.kind === 'reconnect'
                  ? t('Reconnect account', '重新授权')
                  : sheet.kind === 'import'
                    ? t('Import current login', '导入当前登录')
                    : sheet.kind === 'setup'
                      ? t('Enable account switching', '启用账号切换')
                      : t('Add account', '添加账号')
          }
        >
          {dialogError && (
            <div className="notification warning" role="alert">
              <AlertCircle size={17} />
              <span>{dialogError}</span>
            </div>
          )}
          {sheet.kind === 'details' && target && (
            <>
              <div className="details-identity">
                <Avatar account={target} />
                <span>{target.email || target.alias}</span>
                <Freshness usage={target.usage} now={now} />
              </div>
              {[
                ['Codex', primaryRate(target.usage)] as const,
                ...Object.entries(target.usage?.rateLimits?.rateLimitsByLimitId ?? {}).filter(
                  ([id, rate]) => id !== 'codex' && rate && rate !== primaryRate(target.usage),
                ),
              ].map(
                ([id, rate]) =>
                  windows(rate).length > 0 && (
                    <section className="model-quota" key={id}>
                      <h3>{rate?.limitName || id}</h3>
                      <div className="quota-grid">
                        {windows(rate).map((item, index) => (
                          <Meter key={index} window={item} now={now} />
                        ))}
                      </div>
                    </section>
                  ),
              )}
              <UsageBadges usage={target.usage} now={now} balance={balance(target)} />
              {target.usage?.rateLimits?.rateLimitResetCredits?.credits
                ?.filter((credit) => credit.status.toLowerCase() === 'available')
                .map((credit, index) => (
                  <div className="detail-line" key={index}>
                    <span>{resetLabel(credit)}</span>
                    <span>
                      {credit.expiresAt
                        ? t(`Expires ${absolute(credit.expiresAt)}`, `${absolute(credit.expiresAt)}到期`)
                        : '—'}
                    </span>
                  </div>
                ))}
              <Statistics usage={target.usage} now={now} />
              {target.usage?.error || target.usage?.partial?.length ? (
                <p className="detail-error">
                  {target.usage.error ||
                    t(
                      `Unavailable: ${target.usage.partial?.join(', ')}`,
                      `暂不可用：${target.usage.partial?.join('、')}`,
                    )}
                </p>
              ) : null}
              <div className="modal-actions">
                <button
                  className="button quiet"
                  disabled={!!busy || !board?.codexBinary}
                  onClick={() => open({ kind: 'reconnect', id: target.id })}
                >
                  {t('Reconnect', '重新授权')}
                </button>
                <button className="button" disabled={!!busy} onClick={() => void refresh(target.id)}>
                  <RefreshCw size={15} className={busy ? 'spin' : ''} />
                  {t('Refresh', '刷新')}
                </button>
              </div>
            </>
          )}
          {sheet.kind === 'switch' && target && (
            <>
              <div className="switch-visual" aria-hidden>
                {active && (
                  <>
                    <Avatar account={active} large />
                    <ArrowRight size={23} />
                  </>
                )}
                <Avatar account={target} large />
              </div>
              <p>
                {sheet.needsExit
                  ? t(
                      'Quit Codex to continue. Save any work in progress first.',
                      '请先保存进行中的工作，然后退出 Codex。',
                    )
                  : board?.canOpenCodex
                    ? t(
                        'Codex may need to close and reopen. Local projects stay in the same workspace.',
                        'Codex 可能需要退出并重开。本地项目仍使用同一工作区。',
                      )
                    : t('Switch the selected local Codex profile.', '切换此本地 Codex 环境的账号。')}
              </p>
              <div className="modal-actions">
                <button className="button quiet" disabled={!!busy} onClick={() => setSheet(null)}>
                  {t('Cancel', '取消')}
                </button>
                {sheet.needsExit && board?.canRequestQuit && board.canOpenCodex && (
                  <button className="button" disabled={!!busy} onClick={() => void submitSwitch(false)}>
                    {t('I’ve quit Codex', '我已退出 Codex')}
                  </button>
                )}
                <button
                  className="button primary"
                  disabled={!!busy}
                  onClick={() => void submitSwitch(!!board?.canRequestQuit && !!board?.canOpenCodex)}
                >
                  {busy ? <RefreshCw size={16} className="spin" /> : <ArrowLeftRight size={16} />}
                  {busy
                    ? t('Switching…', '正在切换…')
                    : sheet.needsExit && board?.canRequestQuit && board.canOpenCodex
                      ? t('Quit & switch', '退出并切换')
                      : sheet.needsExit
                        ? t('Retry switch', '重试切换')
                        : t('Confirm switch', '确认切换')}
                </button>
              </div>
            </>
          )}
          {sheet.kind === 'setup' && (
            <>
              <p>
                {t(
                  'Use file-based Codex sign-in for account switching. Quit Codex first.',
                  '切换账号需启用文件凭据存储。请先退出 Codex。',
                )}
              </p>
              <div className="modal-actions">
                <button
                  className="button primary"
                  disabled={!!busy}
                  onClick={() =>
                    void action(
                      'setup',
                      async () => {
                        await backend.EnableSwitching()
                        await load(true)
                        setSheet(null)
                      },
                      true,
                    )
                  }
                >
                  <Settings2 size={16} />
                  {t('Enable switching', '启用切换')}
                </button>
              </div>
            </>
          )}
          {['add', 'import', 'reconnect'].includes(sheet.kind) && (
            <form onSubmit={submitAccount}>
              {sheet.kind === 'reconnect' ? (
                <p>
                  {t(
                    `Sign in to ${target?.email || target?.alias || 'this account'} in your browser.`,
                    `请在浏览器登录 ${target?.email || target?.alias || '该账号'}。`,
                  )}
                </p>
              ) : (
                <label className="form-field">
                  {t('Account name', '账号别名')}
                  <input
                    value={alias}
                    onChange={(event) => setAlias(event.target.value)}
                    placeholder={t('e.g. Personal', '例如：个人')}
                    autoFocus
                    maxLength={64}
                    required
                    disabled={!!busy}
                  />
                </label>
              )}
              {busy === 'login' && sheet.kind !== 'import' && (
                <p role="status">
                  {t('Waiting for you to finish in your browser…', '等待你在浏览器完成授权…')}
                </p>
              )}
              {sheet.kind !== 'import' && board?.executableError && (
                <p className="detail-error">{board.executableError}</p>
              )}
              <div className="modal-actions">
                {sheet.kind === 'add' && !busy && (
                  <button type="button" className="button quiet" onClick={() => open({ kind: 'import' })}>
                    {t('Import current', '导入当前账号')}
                  </button>
                )}
                {busy === 'login' && sheet.kind !== 'import' && (
                  <button type="button" className="button quiet" onClick={() => login.current?.cancel?.()}>
                    {t('Cancel login', '取消登录')}
                  </button>
                )}
                <button
                  className="button primary"
                  disabled={!!busy || (sheet.kind !== 'import' && !!board?.executableError)}
                  type="submit"
                >
                  {busy && <RefreshCw size={16} className="spin" />}
                  {sheet.kind === 'import' ? t('Import', '导入') : t('Continue in browser', '在浏览器继续')}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </>
  )
}

document.documentElement.lang = t('en', 'zh-CN')
createRoot(document.getElementById('root')!).render(<App />)
