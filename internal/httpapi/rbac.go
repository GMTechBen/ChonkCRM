package httpapi

import (
	"context"
	"strings"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// requirePrincipal returns the authenticated principal or a 401.
func requirePrincipal(ctx context.Context) (*ports.Principal, error) {
	p := PrincipalFrom(ctx)
	if p == nil {
		return nil, huma.Error401Unauthorized("authentication required")
	}
	return p, nil
}

// requirePermission enforces that the caller holds the given permission.
// Supports exact matches, module wildcards ("contacts.*"), and superuser ("*").
func requirePermission(ctx context.Context, perm string) (*ports.Principal, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if hasPermission(p, perm) {
		return p, nil
	}
	return nil, huma.Error403Forbidden("missing permission: " + perm)
}

// requireConstituent enforces that the caller is a logged-in constituent
// (portal user), not a staff user.
func requireConstituent(ctx context.Context) (*ports.Principal, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if p.Kind != "constituent" {
		return nil, huma.Error403Forbidden("constituent account required")
	}
	return p, nil
}

func hasPermission(p *ports.Principal, perm string) bool {
	module := perm
	if i := strings.IndexByte(perm, '.'); i >= 0 {
		module = perm[:i]
	}
	for _, g := range p.Permissions {
		if g == "*" || g == perm || g == module+".*" {
			return true
		}
	}
	return false
}

// chapterAllowed reports whether the principal may act within the given chapter.
// An empty ChapterScopes means global (all chapters).
func chapterAllowed(p *ports.Principal, chapterID string) bool {
	if len(p.ChapterScopes) == 0 {
		return true
	}
	for _, c := range p.ChapterScopes {
		if c == chapterID {
			return true
		}
	}
	return false
}
