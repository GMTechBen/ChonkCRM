// Command migrate is the OpenCRM data tool. Today it provides `seed` (sample
// data for local dev). The CiviCRM ETL importer (`import`) lands in Phase 1+.
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"

	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/config"
	"gitlab.com/gmtech1/opencrm/internal/importer"
	"gitlab.com/gmtech1/opencrm/internal/observability"
)

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: migrate <seed|import>")
		os.Exit(2)
	}
	if err := run(os.Args[1]); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

func run(cmd string) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	switch cmd {
	case "seed":
		return seed(ctx, pool)
	case "import":
		return runImport(ctx, cfg, pool)
	default:
		return fmt.Errorf("unknown command %q", cmd)
	}
}

func runImport(ctx context.Context, cfg config.Config, pool *pgxpool.Pool) error {
	dsn := os.Getenv("CIVI_MYSQL_DSN")
	if dsn == "" {
		return fmt.Errorf("CIVI_MYSQL_DSN is required (e.g. user:pass@tcp(host:3306)/civicrm)")
	}
	log := observability.NewLogger(cfg.LogLevel)
	imp, err := importer.New(ctx, dsn, pool, log)
	if err != nil {
		return err
	}
	defer imp.Close()

	report, err := imp.Run(ctx)
	if err != nil {
		return err
	}
	out, _ := json.MarshalIndent(report, "", "  ")
	fmt.Println("=== CiviCRM import parity report ===")
	fmt.Println(string(out))
	return nil
}
