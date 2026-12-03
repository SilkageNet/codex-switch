package appupdate

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/wailsapp/wails/v3/pkg/updater"
	"golang.org/x/mod/semver"
)

const repository = "SilkageNet/codex-switch"
const maxArchiveSize = 128 << 20

type GitHub struct {
	client *http.Client
}

func NewGitHub() *GitHub {
	return &GitHub{client: &http.Client{
		Timeout: 3 * time.Minute,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 5 || !allowedUpdateURL(req) {
				return errors.New("unexpected update download redirect")
			}
			return nil
		},
	}}
}

func allowedUpdateURL(req *http.Request) bool {
	if req.URL.Scheme != "https" || req.URL.User != nil {
		return false
	}
	switch req.URL.Host {
	case "api.github.com", "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com":
		return true
	default:
		return false
	}
}

func Supported(version, platform, arch string) bool {
	return stableTag("v"+version) && archiveSuffix(platform, arch) != ""
}

func stableTag(tag string) bool {
	return semver.IsValid(tag) && semver.Canonical(tag) == tag
}

func archiveSuffix(platform, arch string) string {
	switch {
	case platform == "darwin" && (arch == "amd64" || arch == "arm64"):
		return platform + "_" + arch + ".zip"
	case platform == "windows" && arch == "amd64":
		return platform + "_" + arch + ".zip"
	default:
		return ""
	}
}

type githubRelease struct {
	Tag        string `json:"tag_name"`
	Draft      bool   `json:"draft"`
	Prerelease bool   `json:"prerelease"`
	Assets     []struct {
		Name   string `json:"name"`
		Digest string `json:"digest"`
		Size   int64  `json:"size"`
		State  string `json:"state"`
	} `json:"assets"`
}

func (*GitHub) Name() string { return "GitHub" }

func (p *GitHub) Check(ctx context.Context, req updater.CheckRequest) (*updater.Release, error) {
	if !Supported(req.CurrentVersion, req.Platform, req.Arch) {
		return nil, errors.New("updates require a stable macOS or Windows build")
	}

	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	resp, err := p.get(ctx, "https://api.github.com/repos/"+repository+"/releases/latest", "application/vnd.github+json")
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	var release githubRelease
	if err := json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(&release); err != nil {
		return nil, fmt.Errorf("read release metadata: %w", err)
	}
	if release.Draft || release.Prerelease || !stableTag(release.Tag) {
		return nil, errors.New("invalid stable release metadata")
	}
	if semver.Compare(release.Tag, "v"+req.CurrentVersion) <= 0 {
		return nil, nil
	}

	version := strings.TrimPrefix(release.Tag, "v")
	name := archiveName(version, req.Platform, req.Arch)
	for _, asset := range release.Assets {
		if asset.Name != name || asset.State != "uploaded" {
			continue
		}
		value, ok := strings.CutPrefix(asset.Digest, "sha256:")
		digest, err := hex.DecodeString(value)
		if !ok || err != nil || len(digest) != sha256.Size || asset.Size <= 0 || asset.Size > maxArchiveSize {
			return nil, errors.New("invalid update package size or SHA-256")
		}
		return &updater.Release{
			Version: version,
			Artifact: updater.Artifact{
				Filename: name, Filetype: "zip", Size: asset.Size, Platform: req.Platform, Arch: req.Arch,
			},
			Verification: &updater.Verification{DigestAlgo: "sha256", Digest: digest},
		}, nil
	}
	return nil, fmt.Errorf("update package for %s/%s is not available for %s", req.Platform, req.Arch, release.Tag)
}

func archiveName(version, platform, arch string) string {
	return "codex-switch-update_" + version + "_" + archiveSuffix(platform, arch)
}

func (p *GitHub) Download(ctx context.Context, release *updater.Release, dst io.Writer, progress func(int64, int64)) error {
	a := release.Artifact
	if !Supported(release.Version, a.Platform, a.Arch) || a.Filename != archiveName(release.Version, a.Platform, a.Arch) ||
		a.Size <= 0 || a.Size > maxArchiveSize {
		return errors.New("invalid update package metadata")
	}
	url := "https://github.com/" + repository + "/releases/download/v" + release.Version + "/" + a.Filename
	resp, err := p.get(ctx, url, "application/octet-stream")
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.ContentLength >= 0 && resp.ContentLength != a.Size {
		return errors.New("update package size does not match release metadata")
	}
	written, err := io.Copy(dst, io.LimitReader(resp.Body, a.Size+1))
	if err != nil {
		return fmt.Errorf("read update package: %w", err)
	}
	if written != a.Size {
		return errors.New("update package size does not match release metadata")
	}
	progress(written, a.Size)
	return nil
}

func (p *GitHub) get(ctx context.Context, url, accept string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", accept)
	resp, err := p.client.Do(req)
	if err != nil {
		return nil, errors.New("could not reach GitHub Releases")
	}
	if resp.StatusCode != http.StatusOK {
		resp.Body.Close()
		return nil, fmt.Errorf("GitHub Releases returned HTTP %d", resp.StatusCode)
	}
	return resp, nil
}
