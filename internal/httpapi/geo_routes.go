package httpapi

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/geo"
)

func registerGeo(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{OperationID: "chapter-stats", Method: http.MethodGet, Path: "/reports/chapters",
		Summary: "Per-chapter membership, giving, and volunteer rollups", Tags: []string{"reports"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []geo.ChapterStat }, error) {
			if _, err := requirePermission(ctx, "contacts.read"); err != nil {
				return nil, err
			}
			c, err := d.Geo.Chapters(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []geo.ChapterStat }{Body: c}, nil
		})
}
