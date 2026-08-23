// Package local provides zero-dependency adapter implementations used for local
// development and self-hosting. They satisfy the interfaces in
// internal/platform/ports.
package local

import (
	"context"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"time"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// BlobStore stores objects on the local filesystem under a base directory.
type BlobStore struct {
	baseDir string
}

// NewBlobStore returns a filesystem-backed BlobStore rooted at baseDir.
func NewBlobStore(baseDir string) (*BlobStore, error) {
	if err := os.MkdirAll(baseDir, 0o755); err != nil {
		return nil, fmt.Errorf("create blob dir: %w", err)
	}
	return &BlobStore{baseDir: baseDir}, nil
}

func (b *BlobStore) path(key string) string {
	return filepath.Join(b.baseDir, filepath.FromSlash(key))
}

func (b *BlobStore) Put(_ context.Context, key, _ string, r io.Reader) error {
	p := b.path(key)
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return err
	}
	f, err := os.Create(p)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = io.Copy(f, r)
	return err
}

func (b *BlobStore) Get(_ context.Context, key string) (io.ReadCloser, error) {
	return os.Open(b.path(key))
}

func (b *BlobStore) Delete(_ context.Context, key string) error {
	err := os.Remove(b.path(key))
	if os.IsNotExist(err) {
		return nil
	}
	return err
}

// SignedURL returns a file:// URL in dev. Cloud adapters return real presigned
// URLs; ttl is accepted for interface parity.
func (b *BlobStore) SignedURL(_ context.Context, key string, _ time.Duration) (string, error) {
	abs, err := filepath.Abs(b.path(key))
	if err != nil {
		return "", err
	}
	return (&url.URL{Scheme: "file", Path: abs}).String(), nil
}

var _ ports.BlobStore = (*BlobStore)(nil)
