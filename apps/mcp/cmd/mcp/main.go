// Command mcp is the OpenCRM MCP (Model Context Protocol) server. It exposes the
// CRM to AI agents (Claude, etc.) over stdio. Every tool calls the OpenCRM REST
// API using an API key (X-API-Key), so all permission checks and audit logging
// happen server-side — the agent only ever has the scope of its key.
//
// Run: OPENCRM_API_URL=... OPENCRM_API_KEY=ocrm_... mcp
//
// Tools are grouped by module across tools_*.go; each register* function is
// called from main below.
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
	"strconv"
	"strings"
	"time"

	"github.com/mark3labs/mcp-go/mcp"
	"github.com/mark3labs/mcp-go/server"
)

func main() {
	apiURL := getenv("OPENCRM_API_URL", "http://localhost:8080")
	apiKey := os.Getenv("OPENCRM_API_KEY")
	c := &client{base: apiURL, key: apiKey, http: &http.Client{Timeout: 30 * time.Second}}

	s := server.NewMCPServer("OpenCRM", "0.2.0", server.WithToolCapabilities(true))

	registerContacts(s, c)
	registerFundraising(s, c)
	registerMemberships(s, c)
	registerEvents(s, c)
	registerCommerce(s, c)
	registerVolunteer(s, c)
	registerComms(s, c)
	registerOps(s, c)
	registerExtra(s, c)
	registerAI(s, c)

	if err := server.ServeStdio(s); err != nil {
		fmt.Fprintln(os.Stderr, "mcp server error:", err)
		os.Exit(1)
	}
}

// ---- Tool registration helpers ----
// H aliases the request type so handlers read cleanly; toolOpt is a param option.
type H = mcp.CallToolRequest
type toolOpt = mcp.ToolOption

// idGet registers a GET tool taking a single required `id` argument, substituted
// into pathFmt (a single %s).
func idGet(s *server.MCPServer, c *client, name, desc, pathFmt string) {
	getT(s, c, name, desc, []toolOpt{reqStr("id", "Record UUID")}, func(r H) string {
		return fmt.Sprintf(pathFmt, pth(str(r, "id")))
	})
}

func itoa(n int64) string  { return strconv.FormatInt(n, 10) }
func trim(s string) string { return strings.TrimSpace(s) }
func boolStr(b bool) string {
	if b {
		return "true"
	}
	return "false"
}

// getT registers a read tool. path(req) builds the API path (incl query string).
func getT(s *server.MCPServer, c *client, name, desc string, params []mcp.ToolOption, path func(H) string) {
	s.AddTool(mcp.NewTool(name, append([]mcp.ToolOption{mcp.WithDescription(desc)}, params...)...),
		func(ctx context.Context, req H) (*mcp.CallToolResult, error) { return result(c.get(ctx, path(req))) })
}

// postT registers a create/action tool.
func postT(s *server.MCPServer, c *client, name, desc string, params []mcp.ToolOption, path func(H) string, body func(H) any) {
	s.AddTool(mcp.NewTool(name, append([]mcp.ToolOption{mcp.WithDescription(desc)}, params...)...),
		func(ctx context.Context, req H) (*mcp.CallToolResult, error) { return result(c.post(ctx, path(req), body(req))) })
}

// patchT registers an update tool.
func patchT(s *server.MCPServer, c *client, name, desc string, params []mcp.ToolOption, path func(H) string, body func(H) any) {
	s.AddTool(mcp.NewTool(name, append([]mcp.ToolOption{mcp.WithDescription(desc)}, params...)...),
		func(ctx context.Context, req H) (*mcp.CallToolResult, error) { return result(c.patch(ctx, path(req), body(req))) })
}

// delT registers a delete tool.
func delT(s *server.MCPServer, c *client, name, desc string, params []mcp.ToolOption, path func(H) string) {
	s.AddTool(mcp.NewTool(name, append([]mcp.ToolOption{mcp.WithDescription(desc)}, params...)...),
		func(ctx context.Context, req H) (*mcp.CallToolResult, error) {
			body, err := c.del(ctx, path(req))
			if err != nil {
				return result("", err)
			}
			if body == "" {
				body = `{"status":"deleted"}`
			}
			return result(body, nil)
		})
}

// ---- small arg helpers ----
func str(r H, k string) string  { return r.GetString(k, "") }
func num(r H, k string) int64   { return int64(r.GetFloat(k, 0)) }
func boolean(r H, k string) bool { return r.GetBool(k, false) }
func esc(s string) string       { return url.QueryEscape(s) }
func pth(s string) string       { return url.PathEscape(s) }

// reqStr / optStr build the common tool param options.
func reqStr(name, desc string) mcp.ToolOption { return mcp.WithString(name, mcp.Required(), mcp.Description(desc)) }
func optStr(name, desc string) mcp.ToolOption { return mcp.WithString(name, mcp.Description(desc)) }
func reqNum(name, desc string) mcp.ToolOption { return mcp.WithNumber(name, mcp.Required(), mcp.Description(desc)) }
func optNum(name, desc string) mcp.ToolOption { return mcp.WithNumber(name, mcp.Description(desc)) }
func optBool(name, desc string) mcp.ToolOption { return mcp.WithBoolean(name, mcp.Description(desc)) }

// nonEmpty copies only the set (non-empty) string fields into a body map, so
// PATCH-style tools don't overwrite fields the agent didn't mention.
func nonEmpty(m map[string]any) map[string]any {
	out := map[string]any{}
	for k, v := range m {
		switch t := v.(type) {
		case string:
			if t != "" {
				out[k] = t
			}
		case int64:
			if t != 0 {
				out[k] = t
			}
		default:
			if v != nil {
				out[k] = v
			}
		}
	}
	return out
}

// ---- HTTP client ----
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
func (c *client) patch(ctx context.Context, path string, body any) (string, error) {
	b, _ := json.Marshal(body)
	return c.do(ctx, http.MethodPatch, path, b)
}
func (c *client) del(ctx context.Context, path string) (string, error) {
	return c.do(ctx, http.MethodDelete, path, nil)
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
