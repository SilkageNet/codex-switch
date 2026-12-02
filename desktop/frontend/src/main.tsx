import {
  useEffect,
  useEffectEvent,
  useRef,
  useReducer,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  AlertCircle,
  ArrowLeftRight,
  Clock3,
  KeyRound,
  LoaderCircle,
  RefreshCw,
  Settings2,
  X,
} from 'lucide-react'
import { Events } from '@wailsio/runtime'
import { DesktopService } from '../bindings/github.com/SilkageNet/codex-switch/desktop'
import { age, setLanguage, t } from './format'
import { parseDate, type Board } from './usage'
import { UsageHUD } from './UsageHUD'
import { AccountRail } from './AccountRail'
import { AccountForm } from './AccountForm'
import { PreferencesPanel } from './PreferencesPanel'
import { readPreferences, resolveLanguage, savePreferences, type Preferences } from './preferences'
import { collapsed, closingDuration, hoverDelay, hudMode, leaveDelay, updateHUD } from './hudState'
import { useWindowDrag } from './windowDrag'
import './style.css'

type Sheet = {
  kind: 'add' | 'import' | 'setup' | 'switch' | 'reconnect'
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
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))
const initialPreferences = readPreferences()
if (!isPreview) initialPreferences.trayMode = await DesktopService.TrayMode().catch(() => false)
const colorScheme = window.matchMedia('(prefers-color-scheme: dark)')

function applyTheme(theme: Preferences['theme']) {
  document.documentElement.dataset.theme =
    theme === 'system' ? (colorScheme.matches ? 'dark' : 'light') : theme
}

function applyLanguage(preference: Preferences['language']) {
  const language = resolveLanguage(preference)
  setLanguage(language)
  document.documentElement.lang = language
  return language
}

const initialLanguage = applyLanguage(initialPreferences.language)
applyTheme(initialPreferences.theme)

function InlineAction({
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
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    panel.current?.focus({ preventScroll: true })
  }, [])
  return (
    <section className="inline-action" ref={panel} tabIndex={-1} aria-label={title}>
      <div className="action-body">{children}</div>
      <button
        className="icon-button"
        disabled={locked}
        aria-label={t('Close action', '关闭操作')}
        onClick={onClose}
      >
        <X size={14} />
      </button>
    </section>
  )
}

function App() {
  const [board, setBoard] = useState<Board>()
  const [now, setNow] = useState(Date.now)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [hud, dispatchHUD] = useReducer(
    updateHUD,
    initialPreferences.trayMode ? { phase: 'pinned', id: null } : collapsed,
  )
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [preferences, setPreferences] = useState(initialPreferences)
  const [changingMode, setChangingMode] = useState(false)
  const [modeError, setModeError] = useState<string | null>(null)
  const [language, updateLanguage] = useState(initialLanguage)
  const mode = hudMode(hud)
  const trayMode = preferences.trayMode
  const dragEvents = useWindowDrag(!isPreview && !trayMode, () => {
    if (mode === 'preview' && 'id' in hud) dispatchHUD({ type: 'select', id: hud.id })
  })
  const showSettings = mode === 'pinned' && settingsOpen
  const frameSequence = useRef(0)
  const [placement, setPlacement] = useState({ onLeft: false, railOffset: 0 })
  const preferenceSequence = useRef(0)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [alias, setAlias] = useState('')
  const op = useRef('')
  const login = useRef<{ cancel?: () => void }>(null)
  const read = useRef(0)
  const boardRef = useRef<Board>(null)
  const returnFocus = useRef<HTMLElement>(null)
  const formReturn = useRef<'rail' | 'settings' | null>(null)
  const sheetOpen = sheet !== null
  const showAccountForm = sheet?.kind === 'add' || sheet?.kind === 'import'
  const showAccountDetails = !showSettings && !showAccountForm
  const sheetLocked = sheetOpen && (busy === 'switch' || busy === 'login' || busy === 'setup')

  useEffect(() => {
    if (sheetOpen) return
    returnFocus.current?.focus({ preventScroll: true })
    returnFocus.current = null
  }, [sheetOpen])

  useEffect(() => {
    if (mode === 'collapsed' && showAccountForm && formReturn.current === 'rail') {
      formReturn.current = null
      setSheet(null)
    }
  }, [mode, showAccountForm])

  async function changePreferences(next: Preferences) {
    if (changingMode) return
    if (next.trayMode !== trayMode) {
      setChangingMode(true)
      setModeError(null)
      try {
        if (!isPreview) await DesktopService.SetTrayMode(next.trayMode)
      } catch (error) {
        setModeError(errorText(error))
        return
      } finally {
        setChangingMode(false)
      }
    }
    savePreferences(next)
    updateLanguage(applyLanguage(next.language))
    applyTheme(next.theme)
    setPreferences(next)
  }

  useEffect(() => {
    const languageChanged = () => updateLanguage(applyLanguage(preferences.language))
    const themeChanged = () => applyTheme(preferences.theme)
    window.addEventListener('languagechange', languageChanged)
    colorScheme.addEventListener('change', themeChanged)
    return () => {
      window.removeEventListener('languagechange', languageChanged)
      colorScheme.removeEventListener('change', themeChanged)
    }
  }, [preferences.language, preferences.theme])

  useEffect(() => {
    if (!isPreview)
      void DesktopService.ApplyPreferences(language, preferences.alwaysOnTop, ++preferenceSequence.current)
  }, [language, preferences.alwaysOnTop])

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
      if (report && request === read.current) {
        setMessage(errorText(error))
        if (!boardRef.current) dispatchHUD({ type: 'select', id: null })
      }
    }
  }
  function open(next: Sheet) {
    if (!sheet && document.activeElement instanceof HTMLElement) returnFocus.current = document.activeElement
    if (!showAccountForm && (next.kind === 'add' || next.kind === 'import')) {
      formReturn.current = showSettings ? 'settings' : hud.phase === 'pinned' ? null : 'rail'
    }
    if (hud.phase !== 'pinned') dispatchHUD({ type: 'select', id: 'id' in hud ? hud.id : null })
    setSettingsOpen(false)
    setAlias('')
    setActionError('')
    setSheet(next)
  }
  function closeSheet(restoreFocus = true) {
    if (!restoreFocus) returnFocus.current = null
    if (restoreFocus && showAccountForm && formReturn.current === 'rail') {
      dispatchHUD({ type: 'collapse' })
      return
    }
    if (restoreFocus && showAccountForm && formReturn.current === 'settings') setSettingsOpen(true)
    formReturn.current = null
    setSheet(null)
  }
  function dismissPanel() {
    if (!trayMode) dispatchHUD({ type: 'collapse' })
    else if (showSettings) setSettingsOpen(false)
    else if (!isPreview) void DesktopService.HideHUD()
  }
  const showManagementFromTray = useEffectEvent((entry: string) => {
    if (op.current) return
    if (entry === 'add') open({ kind: 'add' })
    if (entry === 'settings') {
      closeSheet(false)
      setSettingsOpen(true)
      dispatchHUD({ type: 'select', id: null })
    }
  })
  const refreshFromTray = useEffectEvent(() => {
    if (op.current) return
    closeSheet(false)
    setSettingsOpen(false)
    if (mode !== 'pinned') dispatchHUD({ type: 'select', id: null })
    void refresh()
  })
  useEffect(() => {
    const disposeSelection = Events.On('account-selected', (event) => {
      const account = boardRef.current?.accounts.find((item) => item.id === event.data)
      if (account && !op.current) {
        closeSheet(false)
        setSettingsOpen(false)
        dispatchHUD({ type: 'select', id: account.id })
      }
    })
    const disposeRefresh = Events.On('refresh-all-requested', () => refreshFromTray())
    const disposeManagement = Events.On('management-requested', (event) => showManagementFromTray(event.data))
    const disposeBackground = Events.On('usage-updated', () => {
      if (!op.current) void load()
    })
    return () => {
      disposeSelection()
      disposeRefresh()
      disposeManagement()
      disposeBackground()
    }
  }, [])
  useEffect(() => {
    const delay =
      hud.phase === 'opening'
        ? hoverDelay
        : hud.phase === 'leaving'
          ? leaveDelay
          : hud.phase === 'closing'
            ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
              ? 0
              : closingDuration
            : null
    if (delay === null) return
    const timer = window.setTimeout(() => dispatchHUD({ type: 'timer', expected: hud }), delay)
    return () => window.clearTimeout(timer)
  }, [hud])
  const accountCount = board?.accounts.length ?? 0
  const frameMode = trayMode
    ? 'tray'
    : mode === 'collapsed'
      ? mode
      : showAccountForm
        ? 'account-form'
        : showSettings
          ? 'settings'
          : 'detail'
  useEffect(() => {
    if (isPreview) return
    const sequence = ++frameSequence.current
    void DesktopService.SetHUDFrame(frameMode, accountCount, sequence).then((next) => {
      if (sequence === frameSequence.current) setPlacement(next)
    })
  }, [frameMode, accountCount])
  const handleEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    if (sheet) {
      if (!sheetLocked) closeSheet()
    } else dismissPanel()
  })
  useEffect(() => {
    void load(true)
    const timer = window.setInterval(() => {
      setNow(Date.now())
      if (document.visibilityState === 'visible' && !op.current) void load()
    }, 30000)
    const focus = () => {
      if (!op.current) void load()
    }
    const keydown = (event: KeyboardEvent) => handleEscape(event)
    window.addEventListener('focus', focus)
    window.addEventListener('keydown', keydown)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', focus)
      window.removeEventListener('keydown', keydown)
    }
  }, [])

  async function action(key: string, fn: () => Promise<void>, inSheet = false) {
    if (op.current) return
    op.current = key
    ++read.current
    setBusy(key)
    setMessage(null)
    setActionError('')
    try {
      await fn()
    } catch (error) {
      if (inSheet) setActionError(errorText(error))
      else setMessage(errorText(error))
    } finally {
      op.current = ''
      setBusy('')
    }
  }

  async function refresh(id = '') {
    await action(id || 'refresh', async () => {
      const fresh = await backend.Refresh(id)
      commit(fresh)
    })
  }

  const accounts = board?.accounts ?? []
  const selected = 'id' in hud ? hud.id : null
  const viewed =
    accounts.find((account) => account.id === selected) ??
    accounts.find((account) => account.active) ??
    accounts[0]
  const target = board?.accounts.find((account) => account.id === sheet?.id)
  const unmanaged = board?.liveState === 'unmanaged'
  const ambiguous = board?.liveState === 'ambiguous'
  const snapshot = parseDate(viewed?.usage?.fetchedAt)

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
          if (result.message) setActionError(result.message)
        } else if (result.status === 'partial') {
          setActionError(result.message || t('Switch needs another step.', '切换尚未完成。'))
        } else {
          closeSheet()
          if (result.message) setMessage(result.message)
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
        closeSheet()
      },
      true,
    )
  }

  return (
    <div
      {...dragEvents}
      className="hud-shell"
      data-presentation={trayMode ? 'tray' : 'window'}
      data-mode={mode}
      data-side={mode !== 'collapsed' && placement.onLeft ? 'left' : 'right'}
      data-raised={mode !== 'collapsed' && placement.railOffset > 0}
      style={{ '--rail-offset': `${mode === 'collapsed' ? 0 : placement.railOffset}px` } as CSSProperties}
    >
      <AccountRail
        accounts={accounts}
        disabled={sheetLocked}
        selected={mode === 'collapsed' || !showAccountDetails ? null : viewed?.id}
        now={now}
        enter={() => dispatchHUD({ type: 'enter' })}
        leave={() => dispatchHUD({ type: 'leave' })}
        hover={(id) => dispatchHUD({ type: 'hover', id })}
        unhover={(id) => dispatchHUD({ type: 'unhover', id })}
        select={(id) => {
          closeSheet(false)
          setSettingsOpen(false)
          dispatchHUD({ type: 'select', id, toggle: !trayMode && !showSettings && !sheetOpen })
        }}
        add={() => open({ kind: 'add' })}
        refreshAll={trayMode ? () => void refresh() : undefined}
        refreshDisabled={!!busy}
        refreshing={busy === 'refresh'}
        settingsOpen={settingsOpen && mode === 'pinned'}
        settings={() => {
          closeSheet(false)
          if (showSettings) dismissPanel()
          else {
            setSettingsOpen(true)
            dispatchHUD({ type: 'select', id: null })
          }
        }}
      />
      {mode !== 'collapsed' && (mode === 'pinned' || viewed) && (
        <div
          className={`hud-panel detail-panel${showAccountDetails ? '' : ' compact-panel'}${hud.phase === 'closing' ? ' panel-closing' : ''}`}
          onPointerEnter={() => dispatchHUD({ type: 'enter' })}
          onPointerLeave={() => dispatchHUD({ type: 'leave' })}
          onFocusCapture={() => dispatchHUD({ type: 'enter' })}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) dispatchHUD({ type: 'leave' })
          }}
        >
          <header className="detail-heading" data-window-drag>
            <h1 title={showAccountDetails ? viewed?.alias : undefined}>
              {showAccountForm
                ? t('Add account', '添加账号')
                : showSettings
                  ? t('Settings', '设置')
                  : (viewed?.alias ?? t('Accounts', '账号'))}
            </h1>
            {showAccountDetails && viewed?.usage?.planType && (
              <span className="plan">{viewed.usage.planType}</span>
            )}
            <div className="detail-actions">
              {showAccountDetails && snapshot && (
                <time
                  className="snapshot-time"
                  title={t(`Updated ${age(snapshot, now)}`, `更新于${age(snapshot, now)}`)}
                  dateTime={snapshot.toISOString()}
                  aria-label={t(`Updated ${age(snapshot, now)}`, `更新于${age(snapshot, now)}`)}
                >
                  <Clock3 size={12} aria-hidden />
                </time>
              )}
              {showAccountDetails && viewed && (
                <button
                  className="icon-button"
                  title={t('Refresh account', '刷新此账号')}
                  aria-label={t(`Refresh ${viewed.alias}`, `刷新 ${viewed.alias}`)}
                  disabled={!!busy}
                  onClick={() => void refresh(viewed.id)}
                >
                  <RefreshCw size={14} className={busy === viewed.id || busy === 'refresh' ? 'spin' : ''} />
                </button>
              )}
              {showAccountDetails && viewed && (
                <button
                  className="icon-button"
                  title={t('Reconnect', '重新授权')}
                  aria-label={t('Reconnect', '重新授权')}
                  aria-expanded={sheet?.kind === 'reconnect'}
                  disabled={!board?.codexBinary || !!busy}
                  onClick={() =>
                    sheet?.kind === 'reconnect' ? closeSheet() : open({ kind: 'reconnect', id: viewed.id })
                  }
                >
                  <KeyRound size={15} />
                </button>
              )}
              {showAccountDetails && viewed && !viewed.active && (
                <button
                  className="icon-button"
                  title={t('Switch account', '切换账号')}
                  aria-label={t(`Switch to ${viewed.alias}`, `切换到 ${viewed.alias}`)}
                  aria-expanded={sheet?.kind === 'switch'}
                  disabled={!!busy || ambiguous}
                  onClick={() =>
                    sheet?.kind === 'switch' ? closeSheet() : open({ kind: 'switch', id: viewed.id })
                  }
                >
                  <ArrowLeftRight size={15} />
                </button>
              )}
              <button
                className="icon-button"
                title={showAccountForm ? t('Close', '关闭') : t('Collapse', '收起详情')}
                aria-label={showAccountForm ? t('Close', '关闭') : t('Collapse', '收起详情')}
                disabled={sheetLocked}
                onClick={() => {
                  if (showAccountForm) closeSheet()
                  else {
                    closeSheet(false)
                    dismissPanel()
                  }
                }}
              >
                <X size={16} />
              </button>
            </div>
          </header>
          {sheet && !showAccountForm && (
            <InlineAction
              key={sheet.kind}
              locked={sheetLocked}
              onClose={() => closeSheet()}
              title={
                sheet.kind === 'switch' && target
                  ? t(`Switch to ${target.alias}?`, `切换到 ${target.alias}？`)
                  : sheet.kind === 'reconnect'
                    ? t('Reconnect account', '重新授权')
                    : t('Enable account switching', '启用账号切换')
              }
            >
              {actionError && (
                <div className="notification warning" role="alert">
                  <AlertCircle size={17} />
                  <span>{actionError}</span>
                </div>
              )}
              {sheet.kind === 'switch' && target && (
                <>
                  {(sheet.needsExit || board?.canOpenCodex) && (
                    <p>
                      {sheet.needsExit
                        ? t('Save your work and quit Codex.', '请保存工作并退出 Codex。')
                        : t('Codex may reopen.', 'Codex 可能会重启。')}
                    </p>
                  )}
                  <div className="action-buttons">
                    <button className="button quiet" disabled={!!busy} onClick={() => closeSheet()}>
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
                  <div className="action-buttons">
                    <button
                      className="button primary"
                      disabled={!!busy}
                      onClick={() =>
                        void action(
                          'setup',
                          async () => {
                            await backend.EnableSwitching()
                            await load(true)
                            closeSheet()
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
              {sheet.kind === 'reconnect' && (
                <form onSubmit={submitAccount}>
                  <p>
                    {t(
                      `Sign in to ${target?.email || target?.alias || 'this account'} in your browser.`,
                      `请在浏览器登录 ${target?.email || target?.alias || '该账号'}。`,
                    )}
                  </p>
                  {busy === 'login' && (
                    <p role="status">
                      {t('Waiting for you to finish in your browser…', '等待你在浏览器完成授权…')}
                    </p>
                  )}
                  {board?.executableError && <p className="detail-error">{board.executableError}</p>}
                  <div className="action-buttons">
                    {busy === 'login' && (
                      <button
                        type="button"
                        className="button quiet"
                        onClick={() => login.current?.cancel?.()}
                      >
                        {t('Cancel login', '取消登录')}
                      </button>
                    )}
                    <button
                      className="button primary"
                      disabled={!!busy || !!board?.executableError}
                      type="submit"
                    >
                      {busy && <RefreshCw size={16} className="spin" />}
                      {t('Continue in browser', '在浏览器继续')}
                    </button>
                  </div>
                </form>
              )}
            </InlineAction>
          )}
          {showAccountForm ? (
            <AccountForm
              importing={sheet.kind === 'import'}
              alias={alias}
              busy={!!busy}
              submitting={busy === 'login'}
              error={actionError || (sheet.kind === 'add' ? board?.executableError : undefined)}
              signInBlocked={sheet.kind === 'add' && !!board?.executableError}
              choose={(importing) => {
                if (importing === (sheet.kind === 'import')) return
                setSheet({ kind: importing ? 'import' : 'add' })
                setActionError('')
              }}
              changeAlias={setAlias}
              submit={submitAccount}
              cancelLogin={() => login.current?.cancel?.()}
            />
          ) : showSettings ? (
            <PreferencesPanel
              value={preferences}
              change={(next) => void changePreferences(next)}
              changingMode={changingMode}
              modeError={modeError}
              busy={!!busy}
              quit={() => {
                if (!isPreview) void DesktopService.QuitApp()
              }}
            />
          ) : (
            <main>
              {message && (
                <div className="notification warning" role="alert">
                  <AlertCircle size={16} />
                  <span>{message}</span>
                  <button
                    className="icon-button"
                    aria-label={t('Dismiss', '关闭提示')}
                    onClick={() => setMessage(null)}
                  >
                    <X size={15} />
                  </button>
                </div>
              )}
              {!board && (
                <div className="empty">
                  {message ? (
                    <button
                      className="button"
                      onClick={() => {
                        setMessage(null)
                        void load(true)
                      }}
                    >
                      {t('Retry', '重试')}
                    </button>
                  ) : (
                    <LoaderCircle
                      className="spin"
                      size={18}
                      role="status"
                      aria-label={t('Loading', '正在读取')}
                    />
                  )}
                </div>
              )}
              {board && (
                <>
                  {(unmanaged || ambiguous || !board.canSwitch || board.cacheError) && (
                    <div className="notification warning" role="status">
                      <AlertCircle size={16} />
                      <span>
                        {board.cacheError ||
                          (unmanaged
                            ? board.liveEmail || t('Unsaved Codex login', '当前登录未保存')
                            : ambiguous
                              ? t('Current login matches multiple accounts.', '当前登录匹配多个账号。')
                              : t('Switching needs setup.', '切换需初始化。'))}
                      </span>
                      {unmanaged && (
                        <button
                          className="text-button"
                          disabled={!!busy}
                          onClick={() => open({ kind: 'import' })}
                        >
                          {t('Import', '导入')}
                        </button>
                      )}
                      {!unmanaged && !board.canSwitch && (
                        <button
                          className="text-button"
                          disabled={!!busy}
                          onClick={() => open({ kind: 'setup' })}
                        >
                          {t('Set up', '设置')}
                        </button>
                      )}
                    </div>
                  )}
                  {viewed ? (
                    <UsageHUD key={viewed.id} account={viewed} now={now} />
                  ) : (
                    <div className="empty">{t('No accounts', '暂无账号')}</div>
                  )}
                  {board.executableError && <p className="footer-note">{board.executableError}</p>}
                </>
              )}
            </main>
          )}
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
