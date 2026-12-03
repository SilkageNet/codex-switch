package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/wailsapp/wails/v3/pkg/updater"
)

type testAppUpdater struct {
	downloads int
	restarts  int
	stageErr  error
	checked   *updater.Release
}

func (u *testAppUpdater) Check(context.Context) (*updater.Release, error) { return u.checked, nil }
func (u *testAppUpdater) DownloadAndInstall(context.Context) error {
	u.downloads++
	return u.stageErr
}
func (u *testAppUpdater) Restart(context.Context) error {
	u.restarts++
	return nil
}

func TestAppUpdateWaitsForIdleAndPersistsAttempt(t *testing.T) {
	engine := &testAppUpdater{checked: &updater.Release{Version: "1.0.1"}}
	path := filepath.Join(t.TempDir(), "updates.json")
	u := &appUpdates{engine: engine, path: path, notify: func() {}}
	service := &DesktopService{updates: u}
	u.check(t.Context())

	service.installAppUpdate(t.Context(), true)
	if engine.downloads != 0 {
		t.Fatal("automatic install ran before opt-in")
	}
	if err := service.SetAutomaticUpdates(true); err != nil {
		t.Fatal(err)
	}

	service.markTrayOpening(&TrayOpening{})
	service.installAppUpdate(t.Context(), true)
	if engine.downloads != 0 {
		t.Fatal("automatic install ran with the tray open")
	}
	service.trayOpening.Store(nil)

	service.mutating.Lock()
	service.installAppUpdate(t.Context(), true)
	service.mutating.Unlock()
	if engine.downloads != 1 || engine.restarts != 0 || u.snapshot().Phase != "ready" {
		t.Fatalf("expected a staged update while an account operation is in progress: %+v", u.snapshot())
	}
	if err := service.SetAutomaticUpdates(false); err != nil {
		t.Fatal(err)
	}
	service.installAppUpdate(t.Context(), true)
	if engine.restarts != 0 {
		t.Fatal("automatic restart ran after opt-out")
	}

	service.InstallAppUpdate(t.Context())
	if engine.downloads != 1 || engine.restarts != 1 || u.snapshot().Phase != "restarting" {
		t.Fatalf("expected restart with existing download: %+v", u.snapshot())
	}
	if service.markTrayOpening(&TrayOpening{}) {
		t.Fatal("tray must stay closed once the restart is committed")
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var saved updateSettings
	if err := json.Unmarshal(raw, &saved); err != nil {
		t.Fatal(err)
	}
	if saved.Automatic || saved.Attempt != "1.0.1" || saved.AttemptedAt.IsZero() {
		t.Fatalf("unexpected persisted settings: %+v", saved)
	}
	relaunched := &appUpdates{settings: saved, engine: engine, notify: func() {}}
	relaunched.check(t.Context())
	if state := relaunched.snapshot(); state.Phase != "error" || state.Latest != "1.0.1" {
		t.Fatalf("failed restart should remain visible and retryable: %+v", state)
	}
	relaunched.settings.Automatic = true
	if relaunched.canInstallAutomatically(saved.AttemptedAt.Add(time.Minute), "1.0.1") ||
		!relaunched.canInstallAutomatically(saved.AttemptedAt.Add(automaticRetryDelay), "1.0.1") ||
		!relaunched.canInstallAutomatically(saved.AttemptedAt, "1.0.2") {
		t.Fatal("failed updates should back off only for the attempted version")
	}
}

func TestAppUpdateRetriesAfterDownloadFailure(t *testing.T) {
	engine := &testAppUpdater{checked: &updater.Release{Version: "1.0.1"}, stageErr: errors.New("download failed")}
	u := &appUpdates{engine: engine, path: filepath.Join(t.TempDir(), "updates.json"), notify: func() {}}
	service := &DesktopService{updates: u}
	u.check(t.Context())
	service.InstallAppUpdate(t.Context())
	if engine.restarts != 0 || u.snapshot().Error != "download failed" {
		t.Fatal("download failure should be visible and never restart the app")
	}
	engine.stageErr = nil
	service.InstallAppUpdate(t.Context())
	if engine.downloads != 2 || engine.restarts != 1 {
		t.Fatal("manual retry should download and restart")
	}
}

func TestUpdateTargetPreservesExistingBackup(t *testing.T) {
	dir := t.TempDir()
	exe := filepath.Join(dir, "Codex Switch.exe")
	if err := checkUpdateTarget(exe, "windows"); err != nil {
		t.Fatal(err)
	}
	backup := exe + ".bak"
	if err := os.WriteFile(backup, []byte("backup"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := checkUpdateTarget(exe, "windows"); err == nil {
		t.Fatal("existing backup must prevent replacement")
	}
	if data, err := os.ReadFile(backup); err != nil || string(data) != "backup" {
		t.Fatalf("existing backup changed: %q, %v", data, err)
	}
}
