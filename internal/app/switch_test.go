package app

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/SilkageNet/codex-switch/internal/codexhome"
	"github.com/SilkageNet/codex-switch/internal/config"
	"github.com/SilkageNet/codex-switch/internal/process"
	"github.com/SilkageNet/codex-switch/internal/secretstore"
	"github.com/SilkageNet/codex-switch/internal/vault"
)

func TestSwitchWorkflowKeepsProjectsAcrossRoundTrip(t *testing.T) {
	home, err := codexhome.Resolve(filepath.Join(t.TempDir(), "codex"))
	if err != nil {
		t.Fatal(err)
	}
	if err := home.Ensure(); err != nil {
		t.Fatal(err)
	}
	paths, err := config.ResolvePaths(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	manager := vault.New(paths.Vault, secretstore.NewMemoryStore())
	data, err := manager.Init()
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"one", "two"} {
		value, err := json.Marshal(map[string]any{
			"auth_mode": "chatgpt",
			"tokens":    map[string]string{"id_token": "synthetic-id", "access_token": "synthetic-access", "refresh_token": "synthetic-refresh", "account_id": id},
		})
		if err != nil {
			t.Fatal(err)
		}
		if err := data.Add(vault.NewProfile(id, "test", value, id, "", "", time.Time{}), false); err != nil {
			t.Fatal(err)
		}
		if id == "one" {
			if err := home.WriteAuth(value); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := manager.Save(data); err != nil {
		t.Fatal(err)
	}
	runtime := runtimeState{home: home, paths: paths, manager: manager}
	statePath := filepath.Join(home.Path, ".codex-global-state.json")
	migration := map[string]any{"local:" + home.Path: map[string]any{"version": 1, "projectsMigrated": true, "threadAssignmentsMigrated": true}}
	writeState := func(state map[string]any) {
		t.Helper()
		encoded, err := json.Marshal(state)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(statePath, encoded, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	writeState(map[string]any{
		"local-projects":                        map[string]any{"project-1": map[string]string{"id": "project-1", "name": "Demo"}},
		"project-order":                         []string{"project-1"},
		"thread-project-assignments":            map[string]any{"thread-1": map[string]string{"projectKind": "local", "projectId": "project-1"}},
		"app-server-projects-migration-by-host": migration,
	})
	if _, err := runtime.projectService("test").Repair(t.Context(), true, false); err != nil {
		t.Fatal(err)
	}
	if running, err := process.DetectCodex(); err != nil {
		t.Fatal(err)
	} else if len(running) > 0 {
		t.Skip("the switch guard sees a running Codex process; CI exercises the full round trip")
	}
	previous, err := data.Find("one")
	if err != nil {
		t.Fatal(err)
	}
	previousID := previous.ID
	for _, target := range []string{"two", "one"} {
		writeState(map[string]any{"app-server-projects-migration-by-host": migration, "unrelated": "preserved"})
		result, err := runtime.switchAccount(t.Context(), "test", target, false, false)
		if err != nil {
			t.Fatal(err)
		}
		if !result.Changed || result.ProjectMigration == nil || !result.ProjectMigration.ProjectionRestored {
			t.Fatalf("switch did not restore project projection: %#v", result)
		}
		if result.PreviousProfileID != previousID {
			t.Fatalf("previous account = %q, want %q", result.PreviousProfileID, previousID)
		}
		previousID = result.ProfileID
		observation, err := runtime.switcher().Observe()
		if err != nil || observation.Alias != target {
			t.Fatalf("expected %s to be active: %#v, %v", target, observation, err)
		}
		inspection, err := runtime.projectService("test").Inspect()
		if err != nil || inspection.DesktopProjects != 1 || inspection.DesktopAssignments != 1 {
			t.Fatalf("local project not intact after switching: %#v, %v", inspection, err)
		}
	}
}

func TestSwitchWorkflowAcceptsAHomeWithoutDesktopState(t *testing.T) {
	home, err := codexhome.Resolve(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	paths, err := config.ResolvePaths(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	manager := vault.New(paths.Vault, secretstore.NewMemoryStore())
	data, err := manager.Init()
	if err != nil {
		t.Fatal(err)
	}
	value := []byte(`{"auth_mode":"chatgpt","tokens":{"id_token":"synthetic-id","access_token":"synthetic-access","refresh_token":"synthetic-refresh","account_id":"sample"}}`)
	if err := data.Add(vault.NewProfile("sample", "test", value, "sample", "", "", time.Time{}), false); err != nil {
		t.Fatal(err)
	}
	if err := manager.Save(data); err != nil {
		t.Fatal(err)
	}
	runtime := runtimeState{home: home, paths: paths, manager: manager}
	result, err := runtime.switchAccount(context.Background(), "test", "sample", true, false)
	if err != nil || !result.Changed || result.ProjectMigration != nil {
		t.Fatalf("switch in a CLI-only home: %#v, %v", result, err)
	}
}
