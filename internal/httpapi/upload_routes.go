package httpapi

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"path/filepath"
	"strings"
)

// maxUploadBytes caps a single upload (auction item / display images).
const maxUploadBytes = 10 << 20 // 10 MB

// uploadHandler accepts a multipart image upload from staff, stores it in the blob
// store, and returns a public URL the display/bidding pages can render. Mounted raw
// (Huma is JSON-only). Requires an authenticated staff principal.
func uploadHandler(d Deps) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if p := PrincipalFrom(r.Context()); p == nil {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, maxUploadBytes)
		if err := r.ParseMultipartForm(maxUploadBytes); err != nil {
			http.Error(w, "file too large or invalid", http.StatusBadRequest)
			return
		}
		file, header, err := r.FormFile("file")
		if err != nil {
			http.Error(w, "missing file", http.StatusBadRequest)
			return
		}
		defer file.Close()

		ext := strings.ToLower(filepath.Ext(header.Filename))
		ct := header.Header.Get("Content-Type")
		if ct == "" {
			ct = mime.TypeByExtension(ext)
		}
		// Only allow images.
		if !strings.HasPrefix(ct, "image/") {
			http.Error(w, "only image uploads are allowed", http.StatusUnsupportedMediaType)
			return
		}
		key := fmt.Sprintf("uploads/%s%s", randHex(16), ext)
		if err := d.Blob.Put(r.Context(), key, ct, file); err != nil {
			d.Log.Warn("upload put", "err", err)
			http.Error(w, "upload failed", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"key": key, "url": "/public/blobs/" + key})
	}
}

// serveBlobHandler streams a stored blob publicly (display/bidding images must be
// loadable by anonymous browsers). Read-only.
func serveBlobHandler(d Deps) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		key := r.PathValue("key")
		if key == "" || strings.Contains(key, "..") {
			http.Error(w, "bad key", http.StatusBadRequest)
			return
		}
		rc, err := d.Blob.Get(r.Context(), key)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer rc.Close()
		if ct := mime.TypeByExtension(filepath.Ext(key)); ct != "" {
			w.Header().Set("Content-Type", ct)
		}
		w.Header().Set("Cache-Control", "public, max-age=86400")
		_, _ = io.Copy(w, rc)
	}
}

func randHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}
