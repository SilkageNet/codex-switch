package app

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/SilkageNet/codex-switch/internal/authschema"
	"github.com/SilkageNet/codex-switch/internal/codexhome"
	"github.com/SilkageNet/codex-switch/internal/codexlogin"
	"github.com/SilkageNet/codex-switch/internal/codexusage"
	"github.com/SilkageNet/codex-switch/internal/filelock"
	"github.com/SilkageNet/codex-switch/internal/launcher"
	"github.com/SilkageNet/codex-switch/internal/process"
	"github.com/SilkageNet/codex-switch/internal/switcher"
	"github.com/SilkageNet/codex-switch/internal/vault"
)

// Dashboard exposes only display metadata. Raw credentials stay in the Go core.
type Dashboard struct {
	Accounts        []accountView `json:"accounts"`
	LiveEmail       string        `json:"liveEmail,omitempty"`
	LiveState       string        `json:"liveState,omitempty"`
	CanSwitch       bool          `json:"canSwitch"`
	CanOpenCodex    bool          `json:"canOpenCodex"`
	CanRequestQuit  bool          `json:"canRequestQuit"`
	CodexBinary     string        `json:"codexBinary,omitempty"`
	ExecutableError string        `json:"executableError,omitempty"`
	CacheError      string        `json:"cacheError,omitempty"`
}

type DesktopSwitch struct {
	Status  string `json:"status"`
	Message string `json:"message,omitempty"`
}

const DesktopRefreshInterval = 15 * time.Minute

type DesktopTrayStatus struct {
	Label     string
	Tooltip   string
	Remaining int
	Available bool
}

func (view Dashboard) TrayStatus(chinese bool, now time.Time, interval time.Duration) DesktopTrayStatus {
	status := DesktopTrayStatus{Tooltip: "Codex Switch"}
	for _, account := range view.Accounts {
		if !account.Active {
			continue
		}
		status.Tooltip += " · " + DesktopTraySummary(account, chinese)
		if account.Usage == nil || account.Usage.Status == "unavailable" {
			break
		}
		limit := mainRateLimit(account.Usage.RateLimits)
		if limit == nil {
			break
		}
		var tightest *codexusage.RateLimitWindow
		for _, window := range []*codexusage.RateLimitWindow{limit.Primary, limit.Secondary} {
			if window != nil && (tightest == nil || window.UsedPercent > tightest.UsedPercent) {
				tightest = window
			}
		}
		if tightest == nil {
			break
		}
		status.Available = true
		status.Remaining = min(100, max(0, 100-tightest.UsedPercent))
		status.Label = trayWindowLabel(tightest, status.Remaining, chinese)
		if account.Usage.Error != "" || now.Sub(account.Usage.FetchedAt) > interval+2*time.Minute ||
			(tightest.ResetsAt != nil && *tightest.ResetsAt <= now.Unix()) {
			if chinese {
				status.Tooltip += " · 上次读取"
			} else {
				status.Tooltip += " · Previous reading"
			}
		}
		break
	}
	return status
}

func DesktopTraySummary(account accountView, chinese bool) string {
	if account.Usage == nil || account.Usage.Status == "unavailable" {
		return account.Alias + "  ·  —"
	}
	limit := mainRateLimit(account.Usage.RateLimits)
	if limit == nil {
		return account.Alias + "  ·  —"
	}
	label := account.Alias
	for _, window := range []*codexusage.RateLimitWindow{limit.Primary, limit.Secondary} {
		if window == nil {
			continue
		}
		label += "  ·  " + trayWindowLabel(window, min(100, max(0, 100-window.UsedPercent)), chinese)
	}
	return label
}

func trayWindowLabel(window *codexusage.RateLimitWindow, remaining int, chinese bool) string {
	percent := fmt.Sprintf("%d%%", remaining)
	if window.WindowDurationMins == nil || *window.WindowDurationMins <= 0 {
		return percent
	}
	period := compactMinutes(*window.WindowDurationMins)
	if chinese {
		period = strings.NewReplacer("d", "天", "h", "小时", "m", "分钟").Replace(period)
	}
	return period + " " + percent
}

func (options Options) DesktopDashboard() (Dashboard, error) {
	runtime, err := options.loadRuntime(false)
	if err != nil {
		return Dashboard{}, err
	}
	mode, err := runtime.home.CredentialStore()
	if err != nil {
		return Dashboard{}, err
	}
	view := Dashboard{
		Accounts: make([]accountView, 0), CanSwitch: mode == codexhome.StoreFile,
		CanRequestQuit: launcher.RequestQuit != nil, CodexBinary: runtime.bin,
	}
	standardHome, err := os.UserHomeDir()
	if err == nil {
		standard, resolveErr := codexhome.Resolve(filepath.Join(standardHome, ".codex"))
		view.CanOpenCodex = resolveErr == nil && standard.Path == runtime.home.Path
	}
	if runtime.binErr != nil {
		view.ExecutableError = runtime.binErr.Error()
	}
	data, err := runtime.manager.Load()
	if errors.Is(err, os.ErrNotExist) {
		if raw, err := runtime.home.ReadAuth(); err == nil && len(raw) > 0 {
			view.LiveState = string(switcher.AccountStateUnmanaged)
		}
		return view, nil
	}
	if err != nil {
		return Dashboard{}, err
	}
	observation, err := runtime.switcher().Observe()
	if err != nil {
		return Dashboard{}, err
	}
	view.LiveEmail, view.LiveState = observation.Email, string(observation.State)
	cache, err := runtime.usageService(options.Version).Cached()
	if err != nil {
		view.CacheError = err.Error()
	}
	for _, profile := range data.Profiles {
		account := toView(profile, profile.ID == observation.ProfileID)
		if identity, err := authschema.Parse(profile.Auth); err == nil {
			account.AvatarURL = identity.PictureURL
		}
		account.Usage = usageFromCache(cache, profile.ID, "", time.Now())
		view.Accounts = append(view.Accounts, account)
	}
	return view, nil
}

func (options Options) DesktopRefresh(ctx context.Context, id string) (Dashboard, error) {
	return options.desktopRefresh(ctx, id, false)
}

func (options Options) DesktopRefreshInBackground(ctx context.Context, id string) (Dashboard, error) {
	return options.desktopRefresh(ctx, id, true)
}

func (options Options) desktopRefresh(ctx context.Context, id string, background bool) (Dashboard, error) {
	runtime, err := options.loadRuntime(false)
	if err != nil {
		return Dashboard{}, err
	}
	data, err := runtime.manager.Load()
	if errors.Is(err, os.ErrNotExist) {
		return options.DesktopDashboard()
	}
	if err != nil {
		return Dashboard{}, err
	}
	ids := make([]string, 0, len(data.Profiles))
	for _, profile := range data.Profiles {
		if id == "" || profile.ID == id {
			ids = append(ids, profile.ID)
		}
	}
	if len(ids) > 0 {
		usage := runtime.usageService(options.Version)
		if background {
			usage.QueryAttempts = 1
			usage.QueryTimeout = 8 * time.Second
		}
		if _, err := usage.Refresh(ctx, ids); err != nil {
			return Dashboard{}, err
		}
	}
	return options.DesktopDashboard()
}

// DesktopWake sends the same isolated request as the CLI wake command.
func (options Options) DesktopWake(ctx context.Context, id string) (Dashboard, error) {
	runtime, err := options.loadRuntime(false)
	if err != nil {
		return Dashboard{}, err
	}
	if err := runtime.wakeAccount(ctx, options.Version, id); err != nil {
		return Dashboard{}, err
	}
	return options.DesktopDashboard()
}

func (options Options) DesktopImport(alias string) error {
	alias = strings.TrimSpace(alias)
	if err := vault.ValidateAlias(alias); err != nil {
		return err
	}
	runtime, err := options.loadRuntime(true)
	if err != nil {
		return err
	}
	_, err = runtime.switcher().Sync(switcher.SyncOptions{Alias: alias})
	return err
}

func (options Options) DesktopLogin(ctx context.Context, alias, id string) error {
	alias = strings.TrimSpace(alias)
	if id == "" {
		if err := vault.ValidateAlias(alias); err != nil {
			return err
		}
	}
	runtime, err := options.loadRuntime(true)
	if err != nil {
		return err
	}
	if runtime.binErr != nil {
		return runtime.binErr
	}
	data, err := runtime.manager.Load()
	if err != nil {
		return err
	}
	if id == "" {
		if _, err := data.Find(alias); err == nil {
			return fmt.Errorf("account alias %q already exists", alias)
		}
	} else if _, err := data.Find(id); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	document, err := (codexlogin.Runner{Binary: runtime.bin}).LoginContext(ctx, false)
	if err != nil {
		return err
	}
	lock, err := filelock.Acquire(filepath.Join(runtime.home.Path, ".codex-switch.lock"))
	if err != nil {
		return err
	}
	defer func() { _ = lock.Close() }()
	data, err = runtime.manager.Load()
	if err != nil {
		return err
	}
	if id == "" {
		if len(data.FindByAccount(document.Tokens.AccountID, document.WorkspaceID)) != 0 {
			return errors.New("this account is already saved; use Reconnect on its account card")
		}
		_, err = addDocument(runtime.manager, alias, "codex-login", document, false)
		return err
	}
	profile, err := data.Find(id)
	if err != nil {
		return err
	}
	if profile.AccountID != document.Tokens.AccountID || (profile.WorkspaceID != "" && profile.WorkspaceID != document.WorkspaceID) {
		return errors.New("the browser signed in to a different account or workspace")
	}
	updatedAt, _ := document.GenerationTime()
	updated := vault.NewProfile(profile.Alias, "reauth", document.Raw, document.Tokens.AccountID, document.WorkspaceID, document.Email, updatedAt)
	updated.LastUsedAt = profile.LastUsedAt
	if err := data.Add(updated, true); err != nil {
		return err
	}
	return runtime.manager.Save(data)
}

func (options Options) DesktopEnableSwitching() error {
	runtime, err := options.loadRuntime(true)
	if err != nil {
		return err
	}
	running, err := process.DetectCodex()
	if err != nil {
		return err
	}
	if len(running) != 0 {
		return errors.New("quit Codex before enabling switching, then try again")
	}
	lock, err := filelock.Acquire(filepath.Join(runtime.home.Path, ".codex-switch.lock"))
	if err != nil {
		return err
	}
	defer func() { _ = lock.Close() }()
	mode, err := runtime.home.CredentialStore()
	if err != nil || mode == codexhome.StoreFile {
		return err
	}
	_, err = runtime.home.EnableFileStore()
	return err
}

func (options Options) DesktopSwitchAccount(ctx context.Context, id string, requestQuit bool) (DesktopSwitch, error) {
	runtime, err := options.loadRuntime(false)
	if err != nil {
		return DesktopSwitch{}, err
	}
	mode, err := runtime.home.CredentialStore()
	if err != nil {
		return DesktopSwitch{}, err
	}
	if mode != codexhome.StoreFile {
		return DesktopSwitch{}, errors.New("enable account switching first")
	}
	standardHome, err := os.UserHomeDir()
	if err != nil {
		return DesktopSwitch{}, err
	}
	standard, err := codexhome.Resolve(filepath.Join(standardHome, ".codex"))
	if err != nil {
		return DesktopSwitch{}, err
	}
	launch := standard.Path == runtime.home.Path
	result, err := runtime.switchAccount(ctx, options.Version, id, false, launch)
	if errors.Is(err, switcher.ErrCodexRunning) && requestQuit && launch && launcher.RequestQuit != nil {
		if quitErr := quitAndWait(ctx, launcher.RequestQuit); quitErr != nil {
			return DesktopSwitch{Status: "needs-exit", Message: quitErr.Error()}, nil
		}
		result, err = runtime.switchAccount(ctx, options.Version, id, false, launch)
	}
	if errors.Is(err, switcher.ErrCodexRunning) {
		return DesktopSwitch{Status: "needs-exit"}, nil
	}
	if err != nil && result.ProfileID != "" {
		return DesktopSwitch{Status: "partial", Message: err.Error()}, nil
	}
	if err != nil {
		return DesktopSwitch{}, err
	}
	return DesktopSwitch{Status: "done", Message: result.Warning}, nil
}

func quitAndWait(ctx context.Context, requestQuit func(context.Context) error) error {
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	if err := requestQuit(ctx); err != nil {
		return errors.New("could not close Codex automatically; quit it and try again")
	}
	ticker := time.NewTicker(300 * time.Millisecond)
	defer ticker.Stop()
	for {
		running, err := process.DetectCodex()
		if err != nil {
			return err
		}
		if len(running) == 0 {
			return nil
		}
		select {
		case <-ctx.Done():
			return errors.New("a Codex window or CLI process is still open; close it and try again")
		case <-ticker.C:
		}
	}
}
