package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/SilkageNet/codex-switch/desktop/internal/appupdate"
	"github.com/SilkageNet/codex-switch/internal/atomicfile"
	"github.com/wailsapp/wails/v3/pkg/updater"
)

const updateCheckInterval = 12 * time.Hour
const automaticRetryDelay = 24 * time.Hour

type AppUpdateStatus struct {
	Version   string `json:"version"`
	Latest    string `json:"latest,omitempty"`
	Phase     string `json:"phase"`
	Automatic bool   `json:"automatic"`
	Supported bool   `json:"supported"`
	Error     string `json:"error,omitempty"`
}

type appUpdater interface {
	Check(context.Context) (*updater.Release, error)
	DownloadAndInstall(context.Context) error
	Restart(context.Context) error
}

type updateSettings struct {
	Automatic   bool      `json:"automatic"`
	Attempt     string    `json:"attempt,omitempty"`
	AttemptedAt time.Time `json:"attemptedAt,omitempty"`
}

type appUpdates struct {
	mu        sync.Mutex
	op        sync.Mutex
	status    AppUpdateStatus
	settings  updateSettings
	path      string
	engine    appUpdater
	preflight func() error
	notify    func()
}

func newAppUpdates(engine *updater.Updater, path string, notify func()) *appUpdates {
	u := &appUpdates{
		path: path, status: AppUpdateStatus{Version: version, Phase: "idle"}, notify: notify,
	}
	if !appupdate.Supported(version, runtime.GOOS, runtime.GOARCH) {
		return u
	}
	if err := engine.Init(updater.Config{
		CurrentVersion: version,
		Providers:      []updater.Provider{appupdate.NewGitHub()},
		Window:         updater.WindowNone,
	}); err != nil {
		log.Printf("initialize app updates: %v", err)
		return u
	}
	raw, err := atomicfile.ReadLimited(path, 4096)
	if err == nil {
		err = json.Unmarshal(raw, &u.settings)
	}
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		log.Printf("load app update setting: %v", err)
		u.settings = updateSettings{}
	}
	u.status.Automatic = u.settings.Automatic
	u.status.Supported = true
	u.engine = engine
	u.preflight = func() error {
		exe, err := os.Executable()
		if err != nil {
			return err
		}
		return checkUpdateTarget(exe, runtime.GOOS)
	}
	return u
}

func (service *DesktopService) AppUpdateStatus() AppUpdateStatus {
	return service.updates.snapshot()
}

func (service *DesktopService) SetAutomaticUpdates(enabled bool) error {
	u := service.updates
	if u.engine == nil {
		return errors.New("desktop updates are unavailable")
	}
	u.mu.Lock()
	next := u.settings
	next.Automatic = enabled
	err := u.saveSettings(next)
	if err == nil {
		u.status.Automatic = enabled
	}
	u.mu.Unlock()
	if err == nil {
		u.notify()
	}
	return err
}

func (service *DesktopService) CheckAppUpdate(ctx context.Context) {
	service.updates.check(ctx)
}

func (service *DesktopService) InstallAppUpdate(ctx context.Context) {
	service.installAppUpdate(ctx, false)
}

func (u *appUpdates) snapshot() AppUpdateStatus {
	u.mu.Lock()
	defer u.mu.Unlock()
	return u.status
}

func (u *appUpdates) set(phase, latest string, err error) {
	u.mu.Lock()
	u.status.Phase, u.status.Latest, u.status.Error = phase, latest, ""
	if err != nil {
		u.status.Error = err.Error()
	}
	u.mu.Unlock()
	u.notify()
}

func (u *appUpdates) check(ctx context.Context) {
	if u.engine == nil || !u.op.TryLock() {
		return
	}
	defer u.op.Unlock()
	if phase := u.snapshot().Phase; phase == "ready" || phase == "restarting" {
		return
	}
	u.set("checking", "", nil)
	release, err := u.engine.Check(ctx)
	switch {
	case err != nil:
		u.set("error", "", err)
	case release == nil:
		u.set("current", "", nil)
	case u.recentAttempt(time.Now(), release.Version):
		u.set("error", release.Version, errors.New("the previous update did not complete"))
	default:
		u.set("available", release.Version, nil)
	}
}

// The caller holds mu so an update attempt cannot overwrite a preference change.
func (u *appUpdates) saveSettings(settings updateSettings) error {
	data, err := json.Marshal(settings)
	if err != nil {
		return err
	}
	if err := atomicfile.Write(u.path, data, 0o600); err != nil {
		return err
	}
	u.settings = settings
	return nil
}

func (s updateSettings) recentAttempt(now time.Time, version string) bool {
	return s.Attempt == version && now.Before(s.AttemptedAt.Add(automaticRetryDelay))
}

func (u *appUpdates) recentAttempt(now time.Time, version string) bool {
	u.mu.Lock()
	defer u.mu.Unlock()
	return u.settings.recentAttempt(now, version)
}

func (u *appUpdates) canInstallAutomatically(now time.Time, version string) bool {
	u.mu.Lock()
	defer u.mu.Unlock()
	return u.settings.Automatic && !u.settings.recentAttempt(now, version)
}

func (service *DesktopService) beginUpdateRestart(version string, automatic bool) (bool, error) {
	u := service.updates
	u.mu.Lock()
	defer u.mu.Unlock()
	if automatic && (!u.settings.Automatic || service.trayOpening.Load() != nil) {
		return false, nil
	}
	next := u.settings
	next.Attempt, next.AttemptedAt = version, time.Now()
	if err := u.saveSettings(next); err != nil {
		return false, err
	}
	u.status.Phase, u.status.Error = "restarting", ""
	return true, nil
}

func (service *DesktopService) markTrayOpening(opening *TrayOpening) bool {
	u := service.updates
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.status.Phase == "restarting" {
		return false
	}
	service.trayOpening.Store(opening)
	return true
}

func checkUpdateTarget(exe, platform string) error {
	target := exe
	if platform == "darwin" {
		for dir := filepath.Dir(exe); dir != filepath.Dir(dir); dir = filepath.Dir(dir) {
			if strings.HasSuffix(dir, ".app") {
				target = dir
			}
		}
		if filepath.Dir(exe) != filepath.Join(target, "Contents", "MacOS") {
			return errors.New("install Codex Switch as a macOS app bundle before updating")
		}
	}
	if _, err := os.Lstat(target + ".bak"); err == nil {
		return errors.New("an update backup already exists beside the app; move it before updating")
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("check for existing update backup: %w", err)
	}
	probe, err := os.CreateTemp(filepath.Dir(target), ".codex-switch-update-*")
	if err != nil {
		return fmt.Errorf("application folder is not writable: %w", err)
	}
	closeErr := probe.Close()
	return errors.Join(closeErr, os.Remove(probe.Name()))
}

func (service *DesktopService) installAppUpdate(ctx context.Context, automatic bool) {
	u := service.updates
	if u.engine == nil || !u.op.TryLock() {
		return
	}
	defer u.op.Unlock()
	status := u.snapshot()
	if status.Latest == "" || status.Phase == "restarting" || (automatic &&
		(status.Phase == "error" || service.trayOpening.Load() != nil ||
			!u.canInstallAutomatically(time.Now(), status.Latest))) {
		return
	}

	if status.Phase != "ready" {
		u.set("downloading", status.Latest, nil)
		if err := u.engine.DownloadAndInstall(ctx); err != nil {
			u.set("error", status.Latest, err)
			return
		}
		u.set("ready", status.Latest, nil)
	}

	if !service.foreground.TryLock() {
		return
	}
	defer service.foreground.Unlock()
	if !service.mutating.TryLock() {
		return
	}
	defer service.mutating.Unlock()
	if ctx.Err() != nil || service.nativePrompt.Load() || (automatic &&
		service.trayOpening.Load() != nil) {
		return
	}
	if u.preflight != nil {
		if err := u.preflight(); err != nil {
			u.set("error", status.Latest, err)
			return
		}
	}
	proceed, err := service.beginUpdateRestart(status.Latest, automatic)
	if err != nil {
		u.set("error", status.Latest, err)
		return
	}
	if !proceed {
		return
	}
	u.notify()
	if err := u.engine.Restart(ctx); err != nil {
		u.set("error", status.Latest, err)
	}
}

func (service *DesktopService) runAppUpdates(ctx context.Context) {
	if service.updates.engine == nil {
		return
	}
	check := time.NewTicker(updateCheckInterval)
	defer check.Stop()
	retry := time.NewTicker(time.Minute)
	defer retry.Stop()
	first := time.NewTimer(30 * time.Second)
	defer first.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-first.C:
			service.updates.check(ctx)
		case <-check.C:
			service.updates.check(ctx)
		case <-retry.C:
		}
		service.installAppUpdate(ctx, true)
	}
}
