package codexlogin

import (
	"context"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/SilkageNet/codex-switch/internal/atomicfile"
	"github.com/SilkageNet/codex-switch/internal/authschema"
)

type Runner struct {
	Binary string
	Stdin  io.Reader
	Stdout io.Writer
	Stderr io.Writer
}

func FindBinary(override string) (string, error) {
	if override != "" {
		return validateBinary(override)
	}
	if configured := os.Getenv("CODEX_BINARY"); configured != "" {
		return validateBinary(configured)
	}
	if path, err := exec.LookPath("codex"); err == nil {
		if isWindowsDesktopBundle(path) {
			if standalone := findStandaloneBinaryOnPath(); standalone != "" {
				return standalone, nil
			}
		}
		return validateBinary(path)
	}
	if runtime.GOOS == "darwin" {
		if path := findMacOSBundledBinary(macOSApplicationDirectories()); path != "" {
			return path, nil
		}
	}
	return "", fmt.Errorf("codex executable not found on PATH or in a supported app bundle; install Codex CLI or set CODEX_BINARY")
}

func macOSApplicationDirectories() []string {
	directories := []string{"/Applications"}
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		directories = append(directories, filepath.Join(home, "Applications"))
	}
	return directories
}

func findMacOSBundledBinary(applicationDirectories []string) string {
	relativePaths := []string{
		filepath.Join("Codex.app", "Contents", "Resources", "codex"),
		filepath.Join("Codex.app", "Contents", "Resources", "codex-cli", "CodexCLI.app", "Contents", "MacOS", "codex"),
		filepath.Join("ChatGPT.app", "Contents", "Resources", "codex-cli", "CodexCLI.app", "Contents", "MacOS", "codex"),
		filepath.Join("ChatGPT.app", "Contents", "Resources", "codex"),
	}
	for _, directory := range applicationDirectories {
		for _, relative := range relativePaths {
			path := filepath.Join(directory, relative)
			if executableFileExists(path) {
				return path
			}
		}
	}
	return ""
}

func executableFileExists(path string) bool {
	info, err := os.Stat(path)
	if err != nil || info.IsDir() || info.Mode()&0o111 == 0 {
		return false
	}
	return true
}

func validateBinary(path string) (string, error) {
	if isWindowsDesktopBundle(path) {
		return "", fmt.Errorf("the Codex desktop bundled executable at %s cannot be launched externally on Windows; install the standalone Codex CLI or pass --codex-binary", path)
	}
	return path, nil
}

func findStandaloneBinaryOnPath() string {
	for _, directory := range filepath.SplitList(os.Getenv("PATH")) {
		directory = strings.Trim(strings.TrimSpace(directory), `"`)
		if directory == "" {
			continue
		}
		path, err := exec.LookPath(filepath.Join(directory, "codex"))
		if err == nil && !isWindowsDesktopBundle(path) {
			return path
		}
	}
	return ""
}

func isWindowsDesktopBundle(path string) bool {
	if runtime.GOOS != "windows" {
		return false
	}
	normalized := strings.ToLower(strings.ReplaceAll(filepath.Clean(path), "/", `\`))
	return strings.Contains(normalized, `\windowsapps\openai.codex_`) &&
		strings.HasSuffix(normalized, `\app\resources\codex.exe`)
}

func (runner Runner) Login(deviceAuth bool) (authschema.Document, error) {
	return runner.LoginContext(context.Background(), deviceAuth)
}

func (runner Runner) LoginContext(ctx context.Context, deviceAuth bool) (authschema.Document, error) {
	temporaryHome, err := os.MkdirTemp("", "codex-switch-login-*")
	if err != nil {
		return authschema.Document{}, fmt.Errorf("create temporary CODEX_HOME: %w", err)
	}
	defer func() { _ = os.RemoveAll(temporaryHome) }()

	config := []byte("cli_auth_credentials_store = \"file\"\n")
	if err := atomicfile.Write(filepath.Join(temporaryHome, "config.toml"), config, 0o600); err != nil {
		return authschema.Document{}, err
	}
	args := []string{"login"}
	if deviceAuth {
		args = append(args, "--device-auth")
	}
	command := exec.CommandContext(ctx, runner.Binary, args...)
	command.Env = withEnvironment(os.Environ(), "CODEX_HOME", temporaryHome)
	command.Stdin = runner.Stdin
	command.Stdout = runner.Stdout
	command.Stderr = runner.Stderr
	if err := command.Run(); err != nil {
		if ctx.Err() != nil {
			return authschema.Document{}, ctx.Err()
		}
		return authschema.Document{}, fmt.Errorf("official codex login failed: %w", err)
	}
	data, err := atomicfile.ReadLimited(filepath.Join(temporaryHome, "auth.json"), 2<<20)
	if err != nil {
		return authschema.Document{}, fmt.Errorf("read login result: %w", err)
	}
	document, err := authschema.Parse(data)
	if err != nil {
		return authschema.Document{}, fmt.Errorf("validate login result: %w", err)
	}
	return document, nil
}

func (runner Runner) Version() (string, error) {
	output, err := exec.Command(runner.Binary, "--version").CombinedOutput()
	if err != nil {
		return "", fmt.Errorf("run codex --version: %w", err)
	}
	return strings.TrimSpace(string(output)), nil
}

func withEnvironment(environment []string, key, value string) []string {
	prefix := key + "="
	result := make([]string, 0, len(environment)+1)
	for _, entry := range environment {
		if !strings.HasPrefix(entry, prefix) {
			result = append(result, entry)
		}
	}
	return append(result, prefix+value)
}
