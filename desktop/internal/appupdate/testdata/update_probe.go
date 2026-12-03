// This executable exercises the same Wails swap helper as the tray app.
package main

import (
	"context"
	"crypto/sha256"
	"io"
	"log"
	"os"

	"github.com/wailsapp/wails/v3/pkg/updater"
)

var version string

type host struct{}

func (host) Emit(string, ...any) bool                              { return false }
func (host) OnEvent(string, func(any)) func()                      { return func() {} }
func (host) OpenWindow(updater.WindowOptions) updater.WindowHandle { return nil }
func (host) Quit()                                                 {}

type source struct {
	path string
}

func (source) Name() string { return "test" }

func (s source) Check(context.Context, updater.CheckRequest) (*updater.Release, error) {
	data, err := os.ReadFile(s.path)
	if err != nil {
		return nil, err
	}
	digest := sha256.Sum256(data)
	return &updater.Release{
		Version:      "1.0.1",
		Artifact:     updater.Artifact{Filename: "update.zip", Size: int64(len(data))},
		Verification: &updater.Verification{DigestAlgo: "sha256", Digest: digest[:]},
	}, nil
}

func (s source) Download(_ context.Context, _ *updater.Release, dst io.Writer, _ func(int64, int64)) error {
	file, err := os.Open(s.path)
	if err != nil {
		return err
	}
	defer file.Close()
	_, err = io.Copy(dst, file)
	return err
}

func main() {
	updater.HandleHelperMode()
	if len(os.Args) == 1 {
		marker := os.Getenv("CODEX_SWITCH_SMOKE_RESULT")
		if marker == "" {
			log.Fatal("test result path is missing after relaunch")
		}
		if err := os.WriteFile(marker, []byte(version), 0o600); err != nil {
			log.Fatal(err)
		}
		return
	}
	ctx := context.Background()
	u := updater.New(host{})
	if err := u.Init(updater.Config{CurrentVersion: version, Providers: []updater.Provider{source{os.Args[1]}}}); err != nil {
		log.Fatal(err)
	}
	if _, err := u.Check(ctx); err != nil {
		log.Fatal(err)
	}
	if err := u.DownloadAndInstall(ctx); err != nil {
		log.Fatal(err)
	}
	if err := u.Restart(ctx); err != nil {
		log.Fatal(err)
	}
}
