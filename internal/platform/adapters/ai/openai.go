// Package ai provides an OpenAI-compatible LLM adapter. It speaks only the
// standard REST shapes — POST {base}/chat/completions and POST {base}/embeddings
// with a Bearer key — so it works unchanged against OpenAI, Azure OpenAI,
// Together, Groq, Fireworks, or a self-hosted model (Ollama/llama.cpp/vLLM).
// Which one you get is purely a matter of AI_BASE_URL + model names.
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

// OpenAICompatible implements ports.LLM against any OpenAI-shaped endpoint.
type OpenAICompatible struct {
	baseURL    string
	apiKey     string
	chatModel  string
	embedModel string
	http       *http.Client
}

// New builds the adapter. baseURL should include the version prefix, e.g.
// "https://api.openai.com/v1". When baseURL is empty the adapter is disabled and
// Enabled() returns false.
func New(baseURL, apiKey, chatModel, embedModel string) *OpenAICompatible {
	return &OpenAICompatible{
		baseURL:    strings.TrimRight(baseURL, "/"),
		apiKey:     apiKey,
		chatModel:  chatModel,
		embedModel: embedModel,
		http:       &http.Client{Timeout: 60 * time.Second},
	}
}

// Enabled reports whether an endpoint is configured.
func (o *OpenAICompatible) Enabled() bool { return o.baseURL != "" }

type chatReq struct {
	Model    string          `json:"model"`
	Messages []chatReqMsg    `json:"messages"`
	Stream   bool            `json:"stream"`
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
	body := chatReq{Model: o.chatModel, Stream: false}
	for _, m := range msgs {
		body.Messages = append(body.Messages, chatReqMsg{Role: m.Role, Content: m.Content})
	}
	var out chatResp
	if err := o.post(ctx, "/chat/completions", body, &out); err != nil {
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
	if !o.Enabled() {
		return nil, fmt.Errorf("ai: no endpoint configured")
	}
	if len(texts) == 0 {
		return nil, nil
	}
	var out embedResp
	if err := o.post(ctx, "/embeddings", embedReq{Model: o.embedModel, Input: texts}, &out); err != nil {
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

func (o *OpenAICompatible) post(ctx context.Context, path string, in, out any) error {
	buf, err := json.Marshal(in)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, o.baseURL+path, bytes.NewReader(buf))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	if o.apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+o.apiKey)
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
