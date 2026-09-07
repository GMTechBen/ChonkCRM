//go:build integration

package geo

import (
	"context"
	"testing"

	"gitlab.com/gmtech1/opencrm/internal/testutil"
)

// TestChapterStatsAndDetail: the rollup lists chapters, and Detail returns one
// chapter's stat plus its (possibly empty) activity sub-lists — never nil slices.
func TestChapterStatsAndDetail(t *testing.T) {
	pool := testutil.Pool(t)
	ctx := context.Background()
	s := New(pool)

	stats, err := s.Chapters(ctx)
	if err != nil {
		t.Fatalf("Chapters: %v", err)
	}
	if len(stats) == 0 {
		t.Skip("no chapters seeded")
	}
	chID := stats[0].ChapterID

	d, err := s.Detail(ctx, chID)
	if err != nil {
		t.Fatalf("Detail: %v", err)
	}
	if d.Stat.ChapterID != chID {
		t.Errorf("detail stat id=%s, want %s", d.Stat.ChapterID, chID)
	}
	// Sub-lists must be non-nil (JSON arrays, not null) so the UI renders cleanly.
	if d.RecentGifts == nil || d.UpcomingEvents == nil || d.TopVolunteers == nil || d.NewMemberList == nil {
		t.Errorf("detail sub-lists must be non-nil: %+v", d)
	}

	// Unknown chapter → ErrNotFound.
	if _, err := s.Detail(ctx, "00000000-0000-0000-0000-000000000000"); err != ErrNotFound {
		t.Errorf("Detail(unknown)=%v, want ErrNotFound", err)
	}
}
