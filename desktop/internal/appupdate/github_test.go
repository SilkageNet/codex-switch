package appupdate

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/updater"
)

type testTransport func(*http.Request) (*http.Response, error)

func (f testTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

type silentHost struct{}

func (silentHost) Emit(string, ...any) bool                              { return false }
func (silentHost) OnEvent(string, func(any)) func()                      { return func() {} }
func (silentHost) OpenWindow(updater.WindowOptions) updater.WindowHandle { return nil }
func (silentHost) Quit()                                                 {}

func TestStableUpdateStaging(t *testing.T) {
	const file = "Codex Switch.exe"
	var archive bytes.Buffer
	zw := zip.NewWriter(&archive)
	entry, err := zw.Create(file)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := io.WriteString(entry, "synthetic application"); err != nil {
		t.Fatal(err)
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}

	for _, tc := range []struct {
		name, current, tag, asset, digest string
		wantCheckError, wantStageError    bool
	}{
		{"stages the correct package", "1.0.0", "v1.0.1", "codex-switch-update_1.0.1_windows_amd64.zip", fmt.Sprintf("sha256:%x", sha256.Sum256(archive.Bytes())), false, false},
		{"rejects checksum mismatch", "1.0.0", "v1.0.1", "codex-switch-update_1.0.1_windows_amd64.zip", "sha256:" + strings.Repeat("0", 64), false, true},
		{"requires a checksum", "1.0.0", "v1.0.1", "codex-switch-update_1.0.1_windows_amd64.zip", "", true, false},
		{"ignores CLI archives", "1.0.0", "v1.0.1", "codex-switch_1.0.1_windows_amd64.zip", "", true, false},
		{"skips older releases", "1.10.0", "v1.9.0", "", "", false, false},
		{"rejects prerelease tags", "1.0.0", "v1.1.0-rc.1", "", "", true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := &GitHub{client: &http.Client{Transport: testTransport(func(r *http.Request) (*http.Response, error) {
				var body []byte
				switch r.URL.String() {
				case "https://api.github.com/repos/" + repository + "/releases/latest":
					body = []byte(fmt.Sprintf(`{"tag_name":%q,"assets":[{"name":%q,"state":"uploaded","size":%d,"digest":%q}]}`,
						tc.tag, tc.asset, archive.Len(), tc.digest))
				case "https://github.com/" + repository + "/releases/download/" + tc.tag + "/" + tc.asset:
					body = archive.Bytes()
				default:
					t.Fatalf("unexpected URL %s", r.URL)
				}
				return &http.Response{StatusCode: http.StatusOK, ContentLength: int64(len(body)), Body: io.NopCloser(bytes.NewReader(body))}, nil
			})}}
			u := updater.New(silentHost{})
			if err := u.Init(updater.Config{
				CurrentVersion: tc.current, Platform: "windows", Arch: "amd64",
				Providers: []updater.Provider{p}, Window: updater.WindowNone,
			}); err != nil {
				t.Fatal(err)
			}
			release, err := u.Check(t.Context())
			if (err != nil) != tc.wantCheckError {
				t.Fatalf("Check returned %v", err)
			}
			if tc.wantCheckError || tc.asset == "" {
				if release != nil {
					t.Fatalf("unexpected release %s", release.Version)
				}
				return
			}
			if release == nil {
				t.Fatal("expected a release")
			}
			err = u.DownloadAndInstall(context.Background())
			if (err != nil) != tc.wantStageError {
				t.Fatalf("DownloadAndInstall returned %v", err)
			}
			if !tc.wantStageError {
				staged := u.DownloadedPath()
				t.Cleanup(func() { _ = os.RemoveAll(filepath.Dir(staged)) })
				data, err := os.ReadFile(staged)
				if err != nil || filepath.Base(staged) != file || string(data) != "synthetic application" {
					t.Fatalf("unexpected staged payload %q: %v", staged, err)
				}
			}
		})
	}
}
