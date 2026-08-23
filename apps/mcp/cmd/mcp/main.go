// Command mcp is the OpenCRM MCP (Model Context Protocol) server. It exposes a
// handful of CRM tools to AI agents (Claude, etc.) over stdio. Every tool calls
// the OpenCRM REST API using an API key (X-API-Key), so all permission checks and
// audit logging happen server-side — the agent only ever has the scope of its key.
//
// Run: OPENCRM_API_URL=... OPENCRM_API_KEY=ocrm_... mcp
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"time"

	"github.com/mark3labs/mcp-go/mcp"
	"github.com/mark3labs/mcp-go/server"
)

func main() {
	apiURL := getenv("OPENCRM_API_URL", "http://localhost:8080")
	apiKey := os.Getenv("OPENCRM_API_KEY")
	c := &client{base: apiURL, key: apiKey, http: &http.Client{Timeout: 20 * time.Second}}

	s := server.NewMCPServer("OpenCRM", "0.1.0", server.WithToolCapabilities(true))

	s.AddTool(
		mcp.NewTool("search_contacts",
			mcp.WithDescription("Search CRM contacts by name or email. Returns matches with ids."),
			mcp.WithString("q", mcp.Required(), mcp.Description("Search query (name or email)")),
		),
		func(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
			q := req.GetString("q", "")
			body, err := c.get(ctx, "/contacts?q="+url.QueryEscape(q)+"&limit=20")
			return result(body, err)
		},
	)

	s.AddTool(
		mcp.NewTool("get_contact",
			mcp.WithDescription("Fetch a single contact (with emails, phones, custom fields) by id."),
			mcp.WithString("id", mcp.Required(), mcp.Description("Contact UUID")),
		),
		func(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
			id := req.GetString("id", "")
			body, err := c.get(ctx, "/contacts/"+url.PathEscape(id))
			return result(body, err)
		},
	)

	s.AddTool(
		mcp.NewTool("giving_summary",
			mcp.WithDescription("Get the giving summary (totals by fund and campaign) for the last 12 months."),
		),
		func(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
			body, err := c.get(ctx, "/reports/giving-summary")
			return result(body, err)
		},
	)

	s.AddTool(
		mcp.NewTool("record_donation",
			mcp.WithDescription("Record an offline donation for a contact. amount_cents is integer cents."),
			mcp.WithString("contact_id", mcp.Required(), mcp.Description("Contact UUID")),
			mcp.WithNumber("amount_cents", mcp.Required(), mcp.Description("Amount in cents")),
		),
		func(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
			payload := map[string]any{
				"contact_id":   req.GetString("contact_id", ""),
				"amount_cents": int64(req.GetFloat("amount_cents", 0)),
				"method":       "cash",
			}
			body, err := c.post(ctx, "/donations", payload)
			return result(body, err)
		},
	)

	if err := server.ServeStdio(s); err != nil {
		fmt.Fprintln(os.Stderr, "mcp server error:", err)
		os.Exit(1)
	}
}

type client struct {
	base string
	key  string
	http *http.Client
}

func (c *client) get(ctx context.Context, path string) (string, error) {
	return c.do(ctx, http.MethodGet, path, nil)
}
func (c *client) post(ctx context.Context, path string, body any) (string, error) {
	b, _ := json.Marshal(body)
	return c.do(ctx, http.MethodPost, path, b)
}
func (c *client) do(ctx context.Context, method, path string, body []byte) (string, error) {
	var r io.Reader
	if body != nil {
		r = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.base+path, r)
	if err != nil {
		return "", err
	}
	req.Header.Set("X-API-Key", c.key)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	out, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 400 {
		return "", fmt.Errorf("api %d: %s", resp.StatusCode, string(out))
	}
	return string(out), nil
}

func result(body string, err error) (*mcp.CallToolResult, error) {
	if err != nil {
		return mcp.NewToolResultError(err.Error()), nil
	}
	return mcp.NewToolResultText(body), nil
}

func getenv(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}
