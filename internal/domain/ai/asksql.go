package ai

import (
	"context"
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// Text-to-SQL: translate a staffer's question into ONE read-only SELECT, execute
// it inside a read-only transaction with a statement timeout + row cap, and feed
// the result back to the model. This lets "Ask your CRM" answer arbitrary
// aggregate questions instead of only the metrics baked into crmSnapshot.
//
// Safety model (defense in depth):
//   - The planner only sees the allowlisted analytical tables (no auth/secrets).
//   - validateSQL rejects anything but a single SELECT/WITH, plus DML/DDL
//     keywords, statement separators, comments, and restricted table names.
//   - Execution runs in a READ ONLY tx with statement_timeout and a 200-row cap.

// sqlAllowTables is the curated set of analytical tables the planner may read.
// Auth, secrets, jobs, and audit tables are deliberately omitted.
var sqlAllowTables = []string{
	"contacts", "chapters", "addresses", "phones", "emails", "tags", "taggables",
	"contact_relationships", "relationship_types", "notes", "tasks", "activities",
	"payments", "orders", "order_items", "refunds", "receipts", "soft_credits",
	"matching_gifts", "pledges", "pledge_installments", "recurring_plans",
	"funds", "campaigns", "donation_pages", "opportunities", "opportunity_activities",
	"memberships", "membership_types", "tier_ladders", "tier_levels",
	"events", "event_occurrences", "event_prices", "registrations",
	"products", "product_variants", "inventory", "carts", "cart_items",
	"promo_codes", "fulfillments", "shipments",
	"volunteer_opportunities", "volunteer_shifts", "volunteer_signups",
	"volunteer_assignments", "volunteer_roles", "hours_log",
	"cases", "case_types", "grants", "surveys", "survey_responses",
	"badges", "contact_badges", "lists", "list_members", "engagement_scores",
}

var (
	schemaMu    sync.Mutex
	schemaCache string
)

// schemaPrompt lazily builds a compact "table(col type, ...)" description of the
// allowlisted tables from the live catalog, so generated SQL references real
// columns. Cached after the first successful build.
func (s *Service) schemaPrompt(ctx context.Context) string {
	schemaMu.Lock()
	defer schemaMu.Unlock()
	if schemaCache != "" {
		return schemaCache
	}
	rows, err := s.db.Query(ctx,
		`SELECT table_name, column_name, data_type
		 FROM information_schema.columns
		 WHERE table_schema = 'public' AND table_name = ANY($1)
		 ORDER BY table_name, ordinal_position`, sqlAllowTables)
	if err != nil {
		return ""
	}
	defer rows.Close()
	cols := map[string][]string{}
	order := []string{}
	for rows.Next() {
		var t, c, d string
		if rows.Scan(&t, &c, &d) != nil {
			continue
		}
		if _, ok := cols[t]; !ok {
			order = append(order, t)
		}
		cols[t] = append(cols[t], c+" "+shortType(d))
	}
	if rows.Err() != nil || len(order) == 0 {
		return ""
	}
	sort.Strings(order)
	var b strings.Builder
	for _, t := range order {
		fmt.Fprintf(&b, "%s(%s)\n", t, strings.Join(cols[t], ", "))
	}
	schemaCache = b.String()
	return schemaCache
}

func shortType(d string) string {
	switch d {
	case "integer":
		return "int"
	case "bigint":
		return "int8"
	case "smallint":
		return "int2"
	case "character varying", "character", "text":
		return "text"
	case "timestamp with time zone":
		return "timestamptz"
	case "timestamp without time zone":
		return "timestamp"
	case "boolean":
		return "bool"
	case "double precision", "real":
		return "float"
	case "numeric":
		return "numeric"
	default:
		return d
	}
}

var fenceRe = regexp.MustCompile("(?s)```(?:sql)?\\s*(.*?)```")

// planSQL asks the model to translate the question into a read-only SELECT.
// When contactID is set, the planner is told to scope queries to that contact.
// Returns "" when the model declines (NONE) or the schema is unavailable.
func (s *Service) planSQL(ctx context.Context, question, contactID string) string {
	schema := s.schemaPrompt(ctx)
	if schema == "" {
		return ""
	}
	sys := "You translate a nonprofit CRM staffer's question into ONE read-only PostgreSQL query.\n" +
		"Rules:\n" +
		"- Emit a single SELECT (or WITH ... SELECT) statement. Never write or modify data.\n" +
		"- Use ONLY the tables and columns in the schema below.\n" +
		"- Money is stored as integer cents in *_cents columns; divide by 100.0 for dollars.\n" +
		"- Completed gifts are rows in `payments` with status='completed'; use received_at as the gift date and contact_id as the donor.\n" +
		"- Join to `contacts` for donor/person names (contacts.display_name).\n" +
		"- Always add a LIMIT of at most 200.\n" +
		"- If the question cannot be answered from this schema, output exactly: NONE\n" +
		"- Output ONLY the SQL — no markdown fences, no explanation.\n\n" +
		"Schema:\n" + schema
	if contactID != "" {
		sys += "\n\nThe staffer is viewing the contact with id '" + contactID +
			"'. If the question refers to 'this' contact/donor/person (them/their/they), filter to that contact_id."
	}
	out, err := s.llm.Chat(ctx, []ports.ChatMessage{
		{Role: "system", Content: sys},
		{Role: "user", Content: question},
	})
	if err != nil {
		return ""
	}
	out = strings.TrimSpace(out)
	if m := fenceRe.FindStringSubmatch(out); m != nil {
		out = strings.TrimSpace(m[1])
	}
	if out == "" || strings.EqualFold(out, "NONE") {
		return ""
	}
	return out
}

var (
	identRe      = regexp.MustCompile(`[a-zA-Z_][a-zA-Z0-9_]*`)
	sensitiveRe  = regexp.MustCompile(`(?i)\b(users?|api_keys?|identities|constituent_identities|refresh_tokens?|constituent_refresh_tokens|sessions?|permissions?|roles?|role_assignments?|role_permissions?|teams?|team_members?|team_roles?|passwords?|secrets?|tokens?|org_settings|webhooks?|webhook_deliveries|connectors?|connector_runs|audit_log|access_grants|pg_[a-z_]+|information_schema)\b`)
	forbiddenKW  = map[string]bool{
		"insert": true, "update": true, "delete": true, "drop": true, "alter": true,
		"create": true, "truncate": true, "grant": true, "revoke": true, "copy": true,
		"into": true, "call": true, "merge": true, "vacuum": true, "analyze": true,
		"nextval": true, "setval": true, "pg_sleep": true, "dblink": true,
		"lo_import": true, "lo_export": true,
	}
)

// validateSQL enforces the read-only, single-SELECT contract. Returns the
// cleaned query or an error explaining the rejection.
func validateSQL(q string) (string, error) {
	q = strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(q), ";"))
	if q == "" {
		return "", fmt.Errorf("empty query")
	}
	if strings.Contains(q, ";") {
		return "", fmt.Errorf("multiple statements not allowed")
	}
	if strings.Contains(q, "--") || strings.Contains(q, "/*") {
		return "", fmt.Errorf("comments not allowed")
	}
	low := strings.ToLower(q)
	if !strings.HasPrefix(low, "select") && !strings.HasPrefix(low, "with") {
		return "", fmt.Errorf("only SELECT queries are allowed")
	}
	for _, tok := range identRe.FindAllString(low, -1) {
		if forbiddenKW[tok] {
			return "", fmt.Errorf("forbidden keyword: %s", tok)
		}
	}
	if sensitiveRe.MatchString(low) {
		return "", fmt.Errorf("query references a restricted table")
	}
	return q, nil
}

// runReadOnlySQL executes the query in a READ ONLY transaction with a statement
// timeout, returning column names, up to 200 rows (as strings), and whether the
// result was truncated.
func (s *Service) runReadOnlySQL(ctx context.Context, q string) (cols []string, data [][]string, truncated bool, err error) {
	conn, err := s.db.Acquire(ctx)
	if err != nil {
		return nil, nil, false, err
	}
	defer conn.Release()

	tx, err := conn.BeginTx(ctx, pgx.TxOptions{AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, nil, false, err
	}
	defer tx.Rollback(ctx)

	if _, err = tx.Exec(ctx, "SET LOCAL statement_timeout = 5000"); err != nil {
		return nil, nil, false, err
	}
	rows, err := tx.Query(ctx, q)
	if err != nil {
		return nil, nil, false, err
	}
	defer rows.Close()

	for _, fd := range rows.FieldDescriptions() {
		cols = append(cols, string(fd.Name))
	}
	for rows.Next() {
		if len(data) >= 200 {
			truncated = true
			break
		}
		vals, verr := rows.Values()
		if verr != nil {
			return nil, nil, false, verr
		}
		rec := make([]string, len(vals))
		for i, v := range vals {
			rec[i] = formatValue(v)
		}
		data = append(data, rec)
	}
	if err = rows.Err(); err != nil {
		return nil, nil, false, err
	}
	return cols, data, truncated, nil
}

// formatValue renders a decoded pgx value as a readable string. Numerics (from
// money math like amount_cents/100.0), timestamps, and UUIDs need special
// handling — %v alone dumps their internal structs.
func formatValue(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case []byte:
		return string(x)
	case time.Time:
		return x.Format("2006-01-02")
	case [16]byte:
		return fmt.Sprintf("%x-%x-%x-%x-%x", x[0:4], x[4:6], x[6:8], x[8:10], x[10:16])
	case pgtype.Numeric:
		if f, err := x.Float64Value(); err == nil && f.Valid {
			return strconv.FormatFloat(f.Float64, 'f', -1, 64)
		}
		return ""
	default:
		return fmt.Sprintf("%v", x)
	}
}

// formatResultTable renders columns + rows as a compact pipe-delimited table for
// the synthesis prompt, showing at most 50 rows.
func formatResultTable(cols []string, data [][]string, truncated bool) string {
	var b strings.Builder
	b.WriteString(strings.Join(cols, " | "))
	b.WriteByte('\n')
	shown := len(data)
	if shown > 50 {
		shown = 50
	}
	for i := 0; i < shown; i++ {
		b.WriteString(strings.Join(data[i], " | "))
		b.WriteByte('\n')
	}
	if truncated {
		b.WriteString("… (more rows omitted; result capped at 200)\n")
	} else if len(data) > shown {
		fmt.Fprintf(&b, "… (%d more rows)\n", len(data)-shown)
	}
	return b.String()
}
