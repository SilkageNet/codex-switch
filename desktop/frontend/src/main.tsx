import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  Check,
  Download,
  KeyRound,
  LoaderCircle,
  RefreshCw,
  Search,
  Settings2,
  X,
  Zap,
} from 'lucide-react'
import { Events } from '@wailsio/runtime'
import { DesktopService, type TrayOpening } from '../bindings/github.com/SilkageNet/codex-switch/desktop'
import { age, setLanguage, t } from './format'
import { nextAccount, parseDate, quotaIsFresh, weeklyUsage, type Board, type ResetReminder, type UsageTools } from './usage'
import { UsageHUD, type TokenRange } from './UsageHUD'
import { Overview } from './Overview'
import { AccountRail } from './AccountRail'
import { AccountForm } from './AccountForm'
import { PreferencesPanel } from './PreferencesPanel'
import { UpdatePreferences, type UpdateBackend } from './UpdatePreferences'
import { AccountFinder } from './AccountFinder'
import { AccountHandoff } from './AccountHandoff'
import { renderWeeklyCard, WeeklyReport } from './WeeklyReport'
import { readPreferences, resolveLanguage, savePreferences, type Preferences } from './preferences'
import { accountForPage, activeAccountFirst, type Page } from './navigation'
import './style.css'

type Sheet = {
  kind: 'add' | 'import' | 'setup' | 'switch' | 'reconnect' | 'wake'
  id?: string
  needsExit?: boolean
}
type SwitchReply = { status: string; message?: string }
type Backend = UpdateBackend & {
  Dashboard(): Promise<Board>
  Refresh(id: string): Promise<Board>
  Wake(id: string): Promise<Board>
  AutoWakeEnabled(): Promise<boolean>
  SetAutoWake(enabled: boolean): Promise<void>
  RefreshMinutes(): Promise<number>
  SetRefreshMinutes(minutes: number): Promise<void>
  UsageTools(): Promise<UsageTools>
  SetUsageAlerts(enabled: boolean): Promise<void>
  SetResetReminder(scope: ResetReminder): Promise<void>
  SetUsageExcluded(id: string, excluded: boolean): Promise<void>
  SetQuickSwitch(enabled: boolean): Promise<void>
  SaveWeeklyCard(encoded: string): Promise<boolean>
  Switch(id: string, quit: boolean): Promise<SwitchReply>
  Login(alias: string, id: string): Promise<void> & { cancel?: () => void }
  Import(alias: string): Promise<void>
  EnableSwitching(): Promise<void>
}

const nativeBackend: Backend = {
  ...DesktopService,
  UsageTools: async () => {
    const tools = await DesktopService.UsageTools()
    const resetReminder = tools.resetReminder === 'current' || tools.resetReminder === 'all' ? tools.resetReminder : 'off'
    return { ...tools, resetReminder, excluded: tools.excluded ?? [], pace: tools.pace ?? {} }
  },
  Dashboard: async () => {
    const view = await DesktopService.Dashboard()
    return { ...view, accounts: view.accounts ?? [] }
  },
  Refresh: async (id) => {
    const view = await DesktopService.Refresh(id)
    return { ...view, accounts: view.accounts ?? [] }
  },
  Wake: async (id) => {
    const view = await DesktopService.Wake(id)
    return { ...view, accounts: view.accounts ?? [] }
  },
}
const isPreview = import.meta.env.DEV && new URLSearchParams(location.search).has('preview')
const backend: Backend = isPreview ? (await import('./preview')).preview : nativeBackend
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))
const initialPreferences = readPreferences()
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
  focusPrimary,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  locked: boolean
  focusPrimary?: boolean
}) {
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    const primary = focusPrimary ? panel.current?.querySelector<HTMLButtonElement>('button.primary:not(:disabled)') : null
    const target = primary ?? panel.current
    target?.focus({ preventScroll: true })
  }, [focusPrimary])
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

function RefreshButton({ label, updated, failure, disabled, spinning, onClick, account = false }: {
  label: string
  updated?: string
  failure?: string
  disabled: boolean
  spinning: boolean
  onClick: () => void
  account?: boolean
}) {
  const tooltip = useId()
  return (
    <div className={account ? 'refresh-control account-refresh' : 'refresh-control'}>
      <button
        type="button"
        className="icon-button"
        data-refresh-failed={!!failure}
        title={failure ? undefined : [label, updated].filter(Boolean).join(' · ')}
        aria-label={label}
        aria-describedby={failure ? tooltip : undefined}
        disabled={disabled}
        onClick={onClick}
      >
        <RefreshCw size={14} className={spinning ? 'spin' : ''} aria-hidden />
      </button>
      {failure && (
        <div className="refresh-tooltip" id={tooltip} role="tooltip">
          {failure}
          {updated && <span>{updated}</span>}
        </div>
      )}
    </div>
  )
}

function App() {
  const [board, setBoard] = useState<Board>()
  const [now, setNow] = useState(Date.now)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [page, setPage] = useState<Page>({ kind: 'current' })
  const [openings, setOpenings] = useState(0)
  const [resetNotice, setResetNotice] = useState<{ id: string; windows: number[]; cycle?: number }>(() =>
    isPreview && new URLSearchParams(location.search).has('reset')
      ? { id: 'personal', windows: [10080], cycle: Math.floor(Date.now() / 1000) - 60 }
      : { id: '', windows: [] },
  )
  const [trayAnchor, setTrayAnchor] = useState(isPreview ? 117 : 0)
  const [tokenDays, setTokenDays] = useState<TokenRange['days']>(14)
  const tokenRange: TokenRange = { days: tokenDays, setDays: setTokenDays }
  const [hovered, setHovered] = useState<string>()
  const panel = useRef<HTMLDivElement>(null)
  const hoverTimer = useRef<number | undefined>(undefined)
  const [preferences, setPreferences] = useState(initialPreferences)
  const [autoWake, setAutoWake] = useState<boolean>()
  const [autoWakeSaving, setAutoWakeSaving] = useState(false)
  const [refreshMinutes, setRefreshMinutes] = useState<number>()
  const [refreshSaving, setRefreshSaving] = useState(false)
  const [scheduleError, setScheduleError] = useState('')
  const [usageTools, setUsageTools] = useState<UsageTools>()
  const [toolsSaving, setToolsSaving] = useState(false)
  const toolsRead = useRef(0)
  const [weeklySaved, setWeeklySaved] = useState(false)
  const [language, updateLanguage] = useState(initialLanguage)
  const preferenceSequence = useRef(0)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [alias, setAlias] = useState('')
  const op = useRef('')
  const login = useRef<{ cancel?: () => void }>(null)
  const read = useRef(0)
  const returnFocus = useRef<HTMLElement>(null)
  const deferredReset = useRef<TrayOpening | null>(null)
  const sheetOpen = sheet !== null
  const showAccountForm = sheet?.kind === 'add' || sheet?.kind === 'import'
  const showSettings = page.kind === 'settings' && !showAccountForm
  const showFind = page.kind === 'find' && !showAccountForm
  const showWeekly = page.kind === 'weekly' && !showAccountForm
  const showOverview = !showAccountForm && !hovered &&
    (page.kind === 'overview' || (page.kind === 'current' && !board?.accounts.some((account) => account.active)))
  const showAccountDetails = !showSettings && !showFind && !showWeekly && !showAccountForm && !showOverview
  const sheetLocked = sheetOpen && (busy === 'switch' || busy === 'login' || busy === 'setup' || busy === 'wake')

  useLayoutEffect(() => {
    if (!showFind) panel.current?.focus({ preventScroll: true })
  }, [openings, showFind])

  useEffect(() => {
    if (sheetOpen) return
    returnFocus.current?.focus({ preventScroll: true })
    returnFocus.current = null
  }, [sheetOpen])

  useEffect(() => {
    void backend.AutoWakeEnabled().then(setAutoWake).catch((error) => setScheduleError(errorText(error)))
    void backend.RefreshMinutes().then(setRefreshMinutes).catch((error) => setScheduleError(errorText(error)))
  }, [])

  async function changeAutoWake(value: boolean) {
    setAutoWakeSaving(true)
    setScheduleError('')
    try {
      await backend.SetAutoWake(value)
      setAutoWake(value)
    } catch (error) {
      setScheduleError(errorText(error))
    } finally {
      setAutoWakeSaving(false)
    }
  }

  async function changeRefreshMinutes(minutes: number) {
    setRefreshSaving(true)
    setScheduleError('')
    try {
      await backend.SetRefreshMinutes(minutes)
      setRefreshMinutes(minutes)
      if (!op.current) await load()
    } catch (error) {
      setScheduleError(errorText(error))
    } finally {
      setRefreshSaving(false)
    }
  }

  async function loadUsageTools() {
    const request = ++toolsRead.current
    const result = await backend.UsageTools()
    if (request === toolsRead.current) setUsageTools(result)
  }

  async function changeUsageTools(change: () => Promise<void>) {
    setToolsSaving(true)
    setScheduleError('')
    try {
      await change()
      await loadUsageTools()
    } catch (error) {
      setScheduleError(errorText(error))
    } finally {
      setToolsSaving(false)
    }
  }

  function changePreferences(next: Preferences) {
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
      void DesktopService.ApplyPreferences(language, ++preferenceSequence.current)
  }, [language])

  function commit(data: Board) {
    setBoard(data)
    setNow(Date.now())
    void loadUsageTools().catch(() => {})
  }
  async function load(report = false) {
    const request = ++read.current
    try {
      const result = await backend.Dashboard()
      if (request === read.current) commit(result)
    } catch (error) {
      if (report && request === read.current) {
        setMessage(errorText(error))
      }
    }
  }
  function cancelHover() {
    window.clearTimeout(hoverTimer.current)
    hoverTimer.current = undefined
  }

  function clearHover() {
    cancelHover()
    setHovered(undefined)
  }

  function navigate(next: Page) {
    closeSheet(false)
    clearHover()
    if (next.kind !== 'weekly') setWeeklySaved(false)
    setPage(next)
  }

  function previewAccount(id: string) {
    if (op.current || sheetOpen || showSettings || showFind || showWeekly || hovered === id || hoverTimer.current !== undefined) return
    hoverTimer.current = window.setTimeout(() => {
      hoverTimer.current = undefined
      setHovered(id)
    }, 240)
  }

  function open(next: Sheet) {
    if (!sheet && document.activeElement instanceof HTMLElement) returnFocus.current = document.activeElement
    clearHover()
    if (next.id) setPage({ kind: 'account', id: next.id })
    setAlias('')
    setActionError('')
    setSheet(next)
  }

  function closeSheet(restoreFocus = true) {
    if (!restoreFocus) returnFocus.current = null
    setSheet(null)
  }

  function dismissPanel() {
    if (showFind || showWeekly) navigate({ kind: 'overview' })
    else if (showSettings) navigate({ kind: 'current' })
    else if (!isPreview) void DesktopService.HideHUD()
    else navigate({ kind: 'current' })
  }

  useEffect(() => {
    if (!resetNotice.id) return
    const until = window.setTimeout(() => setResetNotice({ id: '', windows: [] }), 4800)
    return () => window.clearTimeout(until)
  }, [resetNotice])

  const resetOnOpen = useEffectEvent((opening: TrayOpening) => {
    const { anchor, accountId, find, resetWindows, resetAt } = opening
    setTrayAnchor(anchor)
    if (sheetLocked && accountId && resetAt) {
      deferredReset.current = opening
      return
    }
    if (!sheetLocked) {
      deferredReset.current = null
      navigate(find ? { kind: 'find' } : accountId ? { kind: 'account', id: accountId } : { kind: 'current' })
      setOpenings((count) => count + 1)
      const timely = resetAt && Date.now() - resetAt * 1000 < 2 * 3600 * 1000
      setResetNotice(timely
        ? { id: accountId ?? '', windows: resetWindows ?? [], cycle: resetAt }
        : { id: '', windows: [] })
    }
    if (!op.current) void load(true)
  })

  useEffect(() => {
    if (!sheetOpen && deferredReset.current) resetOnOpen(deferredReset.current)
  }, [sheetOpen])

  useEffect(() => {
    let awaitingAnchor = !isPreview
    const disposeOpened = Events.On('tray-opened', (event) => {
      awaitingAnchor = false
      resetOnOpen(event.data)
    })
    if (!isPreview) {
      void DesktopService.CurrentTrayOpening().then((opening) => {
        if (!awaitingAnchor) return
        if (opening.accountId || opening.find) resetOnOpen(opening)
        else setTrayAnchor(opening.anchor)
      }).catch(() => {})
    }
    const disposeBackground = Events.On('usage-updated', () => {
      if (!op.current) void load()
    })
    return () => {
      awaitingAnchor = false
      disposeOpened()
      disposeBackground()
      window.clearTimeout(hoverTimer.current)
    }
  }, [])

  const handleEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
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

  const accounts = activeAccountFirst(board?.accounts ?? [])
  const selected = accountForPage(accounts, page)
  const viewed = showAccountDetails
    ? (accounts.find((account) => account.id === hovered) ?? selected)
    : undefined
  const target = board?.accounts.find((account) => account.id === sheet?.id)
  const unmanaged = board?.liveState === 'unmanaged'
  const ambiguous = board?.liveState === 'ambiguous'
  const snapshot = parseDate(viewed?.usage?.fetchedAt)
  const updated = snapshot ? t(`Updated ${age(snapshot, now)}`, `更新于${age(snapshot, now)}`) : undefined
  const usageError = viewed?.usage?.error
  const failedCount = showOverview ? accounts.filter((account) => account.usage?.error).length : 0
  const cadence = refreshMinutes ?? 15
  const handoff = viewed?.active && !sheet && board?.canSwitch && !ambiguous && !unmanaged && usageTools
  const next = handoff ? nextAccount(accounts, handoff.excluded, now, cadence) : undefined
  const previous = handoff && handoff.switchedTo === viewed?.id
    ? accounts.find((account) => account.id === handoff.previousId && !account.active)
    : undefined
  const report = useMemo(() => showWeekly ? weeklyUsage(board?.accounts ?? [], now) : undefined, [showWeekly, board, now])
  const weeklyImage = useMemo(() => report && renderWeeklyCard(report, language), [report, language])

  function chooseAccount(id: string) {
    if (op.current) return
    if (ambiguous || accounts.find((account) => account.id === id)?.active) navigate({ kind: 'account', id })
    else open({ kind: 'switch', id })
  }

  async function saveWeeklyCard() {
    if (!weeklyImage) return
    await action('weekly-export', async () => {
      if (await backend.SaveWeeklyCard(weeklyImage.split(',')[1])) setWeeklySaved(true)
    })
  }

  async function submitWake() {
    if (!target || target.wakeNotNeeded || target.wakePending) return
    await action('wake', async () => {
      commit(await backend.Wake(target.id))
      closeSheet()
    }, true)
  }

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
          navigate({ kind: 'current' })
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
        if (kind === 'import') navigate({ kind: 'current' })
        else closeSheet()
      },
      true,
    )
  }

  return (
    <div className="tray-popover" data-anchored={trayAnchor > 0}
      style={{ '--tray-anchor': `${trayAnchor}px` } as CSSProperties}>
      {trayAnchor > 0 && (
        <span className="tray-pointer" data-over-rail={trayAnchor < 54} aria-hidden />
      )}
      <div className="hud-shell" ref={panel} tabIndex={-1} onPointerLeave={clearHover}>
        <AccountRail
          accounts={accounts}
          disabled={sheetLocked}
          selected={viewed?.id}
          scrollTo={selected?.id}
          openings={openings}
          hover={previewAccount}
          unhover={cancelHover}
          resetHover={clearHover}
          select={(id) => navigate({ kind: 'account', id })}
          overview={() => navigate({ kind: 'overview' })}
          showOverview={showOverview}
          add={() => showAccountForm ? closeSheet() : open({ kind: 'add' })}
          addOpen={showAccountForm}
          settingsOpen={showSettings}
          settings={() => navigate({ kind: showSettings ? 'current' : 'settings' })}
        />
        <div className="detail-panel">
          <header className="detail-heading">
            <h1 title={viewed && [viewed.alias, updated].filter(Boolean).join(' · ')}>
              {showAccountForm
                ? t('Add account', '添加账号')
                : showSettings
                  ? t('Settings', '设置')
                  : showFind
                    ? t('Accounts', '账号')
                    : showWeekly
                      ? t('Weekly report', '用量周报')
                      : (viewed?.alias ?? t('Overview', '总览'))}
            </h1>
            {showAccountDetails && viewed?.usage?.planType && (
              <span className="plan">{viewed.usage.planType}</span>
            )}
            <div className="detail-actions" data-account={showAccountDetails && !!viewed}>
              {showOverview && accounts.length > 0 && (
                <button type="button" className="icon-button" title={t('Find account', '查找账号')}
                  aria-label={t('Find account', '查找账号')} disabled={!!busy}
                  onClick={() => navigate({ kind: 'find' })}>
                  <Search size={15} aria-hidden />
                </button>
              )}
              {(showFind || showWeekly) && (
                <button type="button" className="icon-button" title={t('Back to overview', '返回总览')}
                  aria-label={t('Back to overview', '返回总览')} disabled={!!busy}
                  onClick={() => navigate({ kind: 'overview' })}>
                  <ArrowLeft size={15} aria-hidden />
                </button>
              )}
              {showWeekly && weeklyImage && (
                <button type="button" className="icon-button"
                  title={weeklySaved ? t('PNG saved', 'PNG 已保存') : t('Save PNG', '保存 PNG')}
                  aria-label={weeklySaved ? t('PNG saved', 'PNG 已保存') : t('Save PNG', '保存 PNG')}
                  disabled={!!busy} onClick={() => void saveWeeklyCard()}>
                  {weeklySaved ? <Check size={15} aria-hidden /> : <Download size={15} aria-hidden />}
                </button>
              )}
              {showOverview && accounts.length > 0 && (
                <RefreshButton
                  label={t('Refresh all accounts', '刷新所有账号')}
                  failure={failedCount ? t(
                    `Refresh failed for ${failedCount} of ${accounts.length} accounts. Open an account for details.`,
                    `${failedCount}/${accounts.length} 个账号刷新失败。打开账号可查看原因。`,
                  ) : undefined}
                  disabled={!!busy}
                  spinning={busy === 'refresh'}
                  onClick={() => void refresh()}
                />
              )}
              {showAccountDetails && viewed && !viewed.wakeNotNeeded && board?.codexBinary && (
                <button type="button" className="icon-button account-wake"
                  title={viewed.wakePending ? t('Checking quota window…', '正在确认额度窗口…') : t('Wake account', '唤醒账号')}
                  aria-label={viewed.wakePending ? t('Checking quota window…', '正在确认额度窗口…') : t('Wake account', '唤醒账号')}
                  aria-expanded={sheet?.kind === 'wake'} disabled={!!busy || viewed.wakePending}
                  onClick={() => sheet?.kind === 'wake' ? closeSheet() : open({ kind: 'wake', id: viewed.id })}>
                  <Zap size={15} aria-hidden />
                </button>
              )}
              {showAccountDetails && viewed && !viewed.active && (
                <button
                  className="icon-button account-switch"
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
              {showAccountDetails && viewed && (
                <RefreshButton
                  account
                  label={t(`Refresh ${viewed.alias}`, `刷新 ${viewed.alias}`)}
                  updated={updated}
                  failure={usageError ? t(`Last refresh failed. ${usageError}`, `上次刷新失败。${usageError}`) : undefined}
                  disabled={!!busy}
                  spinning={busy === viewed.id || busy === 'refresh'}
                  onClick={() => {
                    navigate({ kind: 'account', id: viewed.id })
                    void refresh(viewed.id)
                  }}
                />
              )}
              {showAccountDetails && viewed && (
                <button
                  className="icon-button account-reconnect"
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
            </div>
          </header>
          {sheet && !showAccountForm && (
            <InlineAction
              key={sheet.kind}
              locked={sheetLocked}
              focusPrimary={sheet.kind === 'switch'}
              onClose={() => closeSheet()}
              title={
                sheet.kind === 'switch' && target
                  ? t(`Switch to ${target.alias}?`, `切换到 ${target.alias}？`)
                  : sheet.kind === 'reconnect'
                    ? t('Reconnect account', '重新授权')
                    : sheet.kind === 'wake'
                      ? t('Wake account', '唤醒账号')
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
              {sheet.kind === 'wake' && (
                <>
                  <p>{target?.wakeNotNeeded
                    ? t('The quota windows are already running.', '额度窗口已经开始计时。')
                    : t('Start an idle window with one request. Uses a small amount of quota.', '发送一次请求以启动空闲窗口，会消耗少量额度。')}</p>
                  <div className="action-buttons">
                    <button className="button primary" disabled={!!busy || !target || target.wakeNotNeeded || target.wakePending}
                      onClick={() => void submitWake()}>
                      {busy === 'wake' ? <LoaderCircle size={14} className="spin" /> : <Zap size={14} />}
                      {busy === 'wake' ? t('Waking…', '正在唤醒…') : t('Wake', '唤醒')}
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
              change={changePreferences}
              autoWake={autoWake}
              autoWakeSaving={autoWakeSaving}
              changeAutoWake={(value) => void changeAutoWake(value)}
              refreshMinutes={refreshMinutes}
              refreshSaving={refreshSaving}
              changeRefreshMinutes={(value) => void changeRefreshMinutes(value)}
              scheduleError={scheduleError}
              busy={!!busy}
              updates={<UpdatePreferences backend={backend} busy={!!busy} preview={isPreview} />}
              accounts={accounts}
              tools={usageTools}
              toolsSaving={toolsSaving}
              setAlerts={(value) => void changeUsageTools(() => backend.SetUsageAlerts(value))}
              setResetReminder={(value) => void changeUsageTools(() => backend.SetResetReminder(value))}
              setShortcut={(value) => void changeUsageTools(() => backend.SetQuickSwitch(value))}
              setExcluded={(id, excluded) => void changeUsageTools(() => backend.SetUsageExcluded(id, excluded))}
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
                  {!showFind && !showWeekly && (unmanaged || ambiguous || !board.canSwitch || board.cacheError) && (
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
                  {showFind ? (
                    <AccountFinder key={openings} accounts={accounts} select={(account) => chooseAccount(account.id)} />
                  ) : showWeekly ? (
                    <WeeklyReport image={weeklyImage} total={report?.total ?? 0} covered={report?.covered ?? 0} />
                  ) : viewed ? (
                    <UsageHUD key={viewed.id} account={viewed} now={now} range={tokenRange}
                      fresh={quotaIsFresh(viewed.usage, now, cadence)} pace={usageTools?.pace[viewed.id]}
                      resetWindows={resetNotice.id === viewed.id &&
                        resetNotice.cycle != null && snapshot && snapshot.getTime() >= resetNotice.cycle * 1000
                        ? resetNotice.windows : undefined}
                      handoff={(next || previous) && (
                        <AccountHandoff next={next} previous={previous} select={chooseAccount} disabled={!!busy} />
                      )} />
                  ) : (
                    <Overview accounts={accounts} now={now} range={tokenRange}
                      select={(id) => navigate({ kind: 'account', id })}
                      weekly={() => navigate({ kind: 'weekly' })} />
                  )}
                  {!showFind && !showWeekly && board.executableError && <p className="footer-note">{board.executableError}</p>}
                </>
              )}
            </main>
          )}
        </div>
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
