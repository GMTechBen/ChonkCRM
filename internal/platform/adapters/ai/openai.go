// Package ai provides an OpenAI-compatible LLM adapter. It speaks only the
// standard REST shapes — POST {base}/chat/completions and POST {base}/embeddings
// — so it works unchanged against OpenAI, Azure OpenAI, Together, Groq, GMTech,
// or a self-hosted model (Ollama/llama.cpp/vLLM). Which one you get is purely a
// matter of base URL + model names + auth scheme.
//
// Two things vary across "OpenAI-compatible" providers in practice, and both are
// configurable here:
//   - Auth scheme. Most use "Bearer <key>"; some (e.g. GMTech) use "Api-Key <key>".
//   - Embeddings. Not every chat endpoint serves /embeddings. Embeddings are a
//     SEPARATE, independently-configured endpoint — leave it empty and the adapter
//     reports CanEmbed()=false, and the AI layer falls back to keyword search.
package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// Config holds the endpoint settings for chat and (optionally) embeddings.
type Config struct {
	// Chat
	BaseURL    string
	APIKey     string
	AuthScheme string // "Bearer" (default) | "Api-Key"
	ChatModel  string

	// Embeddings — a separate endpoint. When EmbedBaseURL is empty, embeddings
	// are disabled and CanEmbed() is false.
	EmbedBaseURL    string
	EmbedAPIKey     string
	EmbedAuthScheme string
	EmbedModel      string
}

// OpenAICompatible implements ports.LLM against any OpenAI-shaped endpoint.
type OpenAICompatible struct {
	cfg  Config
	http *http.Client
}

// New builds the adapter from config. BaseURL should include the version prefix,
// e.g. "https://api.openai.com/v1". When BaseURL is empty the adapter is disabled
// (Enabled() returns false).
func New(cfg Config) *OpenAICompatible {
	cfg.BaseURL = strings.TrimRight(cfg.BaseURL, "/")
	cfg.EmbedBaseURL = strings.TrimRight(cfg.EmbedBaseURL, "/")
	if cfg.AuthScheme == "" {
		cfg.AuthScheme = "Bearer"
	}
	if cfg.EmbedAuthScheme == "" {
		cfg.EmbedAuthScheme = cfg.AuthScheme
	}
	if cfg.EmbedAPIKey == "" {
		cfg.EmbedAPIKey = cfg.APIKey
	}
	return &OpenAICompatible{cfg: cfg, http: &http.Client{Timeout: 90 * time.Second}}
}

// Enabled reports whether a chat endpoint is configured.
func (o *OpenAICompatible) Enabled() bool { return o.cfg.BaseURL != "" }

// CanEmbed reports whether an embeddings endpoint is configured.
func (o *OpenAICompatible) CanEmbed() bool { return o.cfg.EmbedBaseURL != "" }

type chatReq struct {
	Model    string       `json:"model"`
	Messages []chatReqMsg `json:"messages"`
	Stream   bool         `json:"stream"`
}

type chatReqMsg struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type chatResp struct {
	Choices []struct {
		Message struct {
			Content string `json:"content"`
		} `json:"message"`
	} `json:"choices"`
	Error *apiError `json:"error"`
}

type apiError struct {
	Message string `json:"message"`
	Type    string `json:"type"`
}

// Chat runs a chat completion and returns the assistant's text.
func (o *OpenAICompatible) Chat(ctx context.Context, msgs []ports.ChatMessage) (string, error) {
	if !o.Enabled() {
		return "", fmt.Errorf("ai: no endpoint configured")
	}
	body := chatReq{Model: o.cfg.ChatModel, Stream: false}
	for _, m := range msgs {
		body.Messages = append(body.Messages, chatReqMsg{Role: m.Role, Content: m.Content})
	}
	var out chatResp
	if err := o.post(ctx, o.cfg.BaseURL, o.cfg.APIKey, o.cfg.AuthScheme, "/chat/completions", body, &out); err != nil {
		return "", err
	}
	if out.Error != nil {
		return "", fmt.Errorf("ai chat: %s", out.Error.Message)
	}
	if len(out.Choices) == 0 {
		return "", fmt.Errorf("ai chat: empty response")
	}
	return strings.TrimSpace(out.Choices[0].Message.Content), nil
}

type embedReq struct {
	Model string   `json:"model"`
	Input []string `json:"input"`
}

type embedResp struct {
	Data []struct {
		Embedding []float32 `json:"embedding"`
	} `json:"data"`
	Error *apiError `json:"error"`
}

// Embed returns one embedding vector per input string.
func (o *OpenAICompatible) Embed(ctx context.Context, texts []string) ([][]float32, error) {
	if !o.CanEmbed() {
		return nil, fmt.Errorf("ai: no embeddings endpoint configured")
	}
	if len(texts) == 0 {
		return nil, nil
	}
	var out embedResp
	if err := o.post(ctx, o.cfg.EmbedBaseURL, o.cfg.EmbedAPIKey, o.cfg.EmbedAuthScheme, "/embeddings", embedReq{Model: o.cfg.EmbedModel, Input: texts}, &out); err != nil {
		return nil, err
	}
	if out.Error != nil {
		return nil, fmt.Errorf("ai embed: %s", out.Error.Message)
	}
	if len(out.Data) != len(texts) {
		return nil, fmt.Errorf("ai embed: expected %d vectors, got %d", len(texts), len(out.Data))
	}
	vecs := make([][]float32, len(out.Data))
	for i, d := range out.Data {
		vecs[i] = d.Embedding
	}
	return vecs, nil
}

func (o *OpenAICompatible) post(ctx context.Context, baseURL, apiKey, scheme, path string, in, out any) error {
	buf, err := json.Marshal(in)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, baseURL+path, bytes.NewReader(buf))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	if apiKey != "" {
		req.Header.Set("Authorization", scheme+" "+apiKey)
	}
	resp, err := o.http.Do(req)
	if err != nil {
		return fmt.Errorf("ai request: %w", err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return err
	}
	if resp.StatusCode >= 400 {
		// Surface the endpoint's error body — it's the most useful diagnostic.
		return fmt.Errorf("ai endpoint %s: %s", resp.Status, strings.TrimSpace(string(data)))
	}
	if err := json.Unmarshal(data, out); err != nil {
		return fmt.Errorf("ai decode: %w", err)
	}
	return nil
}
