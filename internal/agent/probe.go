package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"
)

// ProbeResult is the outcome of a one-shot LLM connectivity test. Err is a
// redacted, client-safe message; the API key never appears in it.
type ProbeResult struct {
	OK         bool
	Model      string
	Latency    time.Duration
	TokensIn   int
	TokensOut  int
	HTTPStatus int
	Err        string
}

// ProbeLLM sends a minimal chat completion to an OpenAI-compatible endpoint to
// check that the base URL, model and API key work before the configuration is
// saved. It spends at most a handful of tokens and never sends mission data.
func ProbeLLM(ctx context.Context, p LLMProfile) ProbeResult {
	res := ProbeResult{Model: strings.TrimSpace(p.Model)}
	a, err := NewOpenAICompatibleProfile(p)
	if err != nil {
		res.Err = err.Error()
		return res
	}
	res.Model = a.model

	body := map[string]any{
		"model":      a.model,
		"max_tokens": 16,
		"messages": []map[string]any{
			{"role": "user", "content": "Connectivity test. Reply with the single word: ok"},
		},
	}
	start := time.Now()
	resp, err := a.http.R().SetContext(ctx).SetBody(body).Post(a.endpoint)
	res.Latency = time.Since(start)
	if err != nil {
		res.Err = "request failed: " + truncate(redactSecret(err.Error(), a.secret), 160)
		return res
	}
	res.HTTPStatus = resp.StatusCode()
	if resp.StatusCode() != http.StatusOK {
		res.Err = fmt.Sprintf("HTTP %d: %s", resp.StatusCode(),
			truncate(redactSecret(strings.TrimSpace(string(resp.Body())), a.secret), 160))
		return res
	}
	var out struct {
		Usage struct {
			PromptTokens     int `json:"prompt_tokens"`
			CompletionTokens int `json:"completion_tokens"`
		} `json:"usage"`
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
		Error *struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.Unmarshal(resp.Body(), &out); err != nil {
		res.Err = "invalid response body"
		return res
	}
	if out.Error != nil && strings.TrimSpace(out.Error.Message) != "" {
		res.Err = truncate(redactSecret(out.Error.Message, a.secret), 160)
		return res
	}
	if len(out.Choices) == 0 {
		res.Err = "no choices in response"
		return res
	}
	res.TokensIn, res.TokensOut = max(out.Usage.PromptTokens, 0), max(out.Usage.CompletionTokens, 0)
	res.OK = true
	return res
}
