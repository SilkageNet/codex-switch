package app

import (
	"context"
	"fmt"
	"path/filepath"
	"time"

	"github.com/SilkageNet/codex-switch/internal/filelock"
	"github.com/SilkageNet/codex-switch/internal/launcher"
	"github.com/SilkageNet/codex-switch/internal/process"
	"github.com/SilkageNet/codex-switch/internal/projectstate"
	"github.com/SilkageNet/codex-switch/internal/switcher"
)

type switchOutcome struct {
	switcher.Result
	ProjectMigration *projectstate.Result `json:"projectMigration,omitempty"`
	Warning          string               `json:"warning,omitempty"`
}

func (runtime runtimeState) switchAccount(ctx context.Context, version, target string, allowRunning, launch bool) (switchOutcome, error) {
	lock, err := filelock.Acquire(filepath.Join(runtime.home.Path, ".codex-switch-workflow.lock"))
	if err != nil {
		return switchOutcome{}, err
	}
	defer func() { _ = lock.Close() }()
	result, err := runtime.switcher().Use(target, allowRunning)
	outcome := switchOutcome{Result: result}
	if err != nil {
		return outcome, err
	}
	projects := runtime.projectService(version)
	inspection, inspectErr := projects.Inspect()
	switch {
	case inspectErr != nil:
		if launch && !allowRunning {
			return outcome, fmt.Errorf("account %s is active, but project state could not be inspected: %w", result.Alias, inspectErr)
		}
		outcome.Warning = "Project migration status could not be inspected: " + inspectErr.Error()
	case inspection.Available || inspection.Projects > 0:
		running, detectErr := process.DetectCodex()
		if detectErr != nil || len(running) > 0 {
			if inspection.NeedsRepair {
				outcome.Warning = "Shared project state needs repair; close Codex and retry."
				if launch && !allowRunning {
					return outcome, fmt.Errorf("account %s is active, but project recovery is pending; close Codex and retry", result.Alias)
				}
			}
		} else {
			repairCtx, cancel := context.WithTimeout(ctx, 3*time.Minute)
			defer cancel()
			repaired, repairErr := projects.Repair(repairCtx, false, false)
			if repairErr != nil {
				return outcome, fmt.Errorf("account %s is active, but project recovery failed: %w", result.Alias, repairErr)
			}
			outcome.ProjectMigration = &repaired
		}
	}
	if launch {
		if err := launcher.Codex(); err != nil {
			return outcome, fmt.Errorf("account %s is active, but Codex could not be launched: %w", result.Alias, err)
		}
	}
	return outcome, nil
}
