package appupdate

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestNativeUpdateRoundTrip(t *testing.T) {
	if os.Getenv("CODEX_SWITCH_UPDATE_SMOKE") != "1" || (runtime.GOOS != "darwin" && runtime.GOOS != "windows") {
		t.Skip("requires a macOS or Windows smoke-test host")
	}
	t.Run("update", func(t *testing.T) { runNativeUpdate(t, false) })
	if runtime.GOOS == "darwin" {
		t.Run("roll back damaged bundle", func(t *testing.T) { runNativeUpdate(t, true) })
	}
}

func runNativeUpdate(t *testing.T, damage bool) {
	t.Helper()
	root := t.TempDir()
	old := buildUpdateProbe(t, filepath.Join(root, "installed"), "1.0.0")
	next := filepath.Join(root, "new")
	buildUpdateProbe(t, next, "1.0.1")

	want := "1.0.1"
	archive := filepath.Join(root, "update.zip")
	if runtime.GOOS == "darwin" {
		bundle := filepath.Join(next, "Update Probe.app")
		if damage {
			want = "1.0.0"
			path := filepath.Join(bundle, "Contents", "Info.plist")
			data, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, []byte(strings.Replace(string(data), "1.0.1", "1.0.2", 1)), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		runProbeCommand(t, "ditto", "-c", "-k", "--keepParent", "--norsrc", bundle, archive)
	} else {
		runProbeCommand(t, "tar.exe", "-a", "-cf", archive, "-C", next, "Update Probe.exe")
	}

	result := filepath.Join(root, "relaunch.txt")
	t.Setenv("CODEX_SWITCH_SMOKE_RESULT", result)
	runProbeCommand(t, old, archive)
	for deadline := time.Now().Add(25 * time.Second); time.Now().Before(deadline); {
		if data, err := os.ReadFile(result); err == nil && len(data) > 0 {
			if string(data) != want {
				t.Fatalf("relaunched version %q, expected %s", data, want)
			}
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal("updated process did not relaunch with the test environment")
}

func buildUpdateProbe(t *testing.T, dir, version string) string {
	t.Helper()
	exe := filepath.Join(dir, "Update Probe.exe")
	if runtime.GOOS == "darwin" {
		bundle := filepath.Join(dir, "Update Probe.app")
		exe = filepath.Join(bundle, "Contents", "MacOS", "Update Probe")
		if err := os.MkdirAll(filepath.Dir(exe), 0o755); err != nil {
			t.Fatal(err)
		}
		plist := `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>net.silkage.codex-switch.update-probe</string>
<key>CFBundleExecutable</key><string>Update Probe</string>
<key>CFBundleVersion</key><string>` + version + `</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
</dict></plist>`
		if err := os.WriteFile(filepath.Join(bundle, "Contents", "Info.plist"), []byte(plist), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	runProbeCommand(t, "go", "build", "-ldflags", "-X main.version="+version, "-o", exe, "testdata/update_probe.go")
	if runtime.GOOS == "darwin" {
		runProbeCommand(t, "codesign", "--sign", "-", filepath.Dir(filepath.Dir(filepath.Dir(exe))))
	}
	return exe
}

func runProbeCommand(t *testing.T, name string, args ...string) {
	t.Helper()
	if output, err := exec.CommandContext(t.Context(), name, args...).CombinedOutput(); err != nil {
		t.Fatalf("%s: %v\n%s", name, err, output)
	}
}
