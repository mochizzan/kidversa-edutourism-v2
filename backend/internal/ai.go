package internal

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const (
	geminiTimeout          = 15 * time.Second // 05 §5 Gemini statement budget
	geminiStreamTimeout    = 60 * time.Second // streaming may take longer than one statement
	geminiDiscoveryTimeout = 30 * time.Second // model-list lookup budget
	geminiModelCacheTTL    = 10 * time.Minute // refresh the model list periodically
	geminiMaxAttempts      = 12               // bound worst-case latency on a bad day
)

// GeminiBaseURL is the Gemini endpoint prefix. It is a package var (not a
// const) as the integration suite's test seam: those tests point it at a
// local stub server to exercise AI_FAILED without network egress.
var GeminiBaseURL = "https://generativelanguage.googleapis.com/v1beta/models"

// Model discovery is cached per (base URL, key) so a burst of generations
// does not re-fetch the list on every click. The sequence counter makes the
// candidate order rotate between requests: one overloaded/rate-limited model
// cannot keep failing every user, and the next request starts elsewhere.
type geminiModelCacheEntry struct {
	at     time.Time
	models []string
}

var (
	geminiCacheMu    sync.Mutex
	geminiModelCache = map[string]geminiModelCacheEntry{}
	geminiModelSeq   atomic.Uint64
)

// geminiStaticFallbackModels is the catalogue verified live with the current
// key (3.x text models first, then the 4 series). It is used ONLY when the
// /models lookup fails, so a slow or blocked discovery still round-robins
// across healthy models instead of hammering one overloaded flagship.
var geminiStaticFallbackModels = []string{
	"gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3.5-flash",
	"gemini-3.6-flash", "gemini-3.7-flash", "gemini-3.8-flash",
	"gemini-4-argon", "gemini-4-carbon", "gemini-4-hydrogen", "gemini-4-neon",
}

// geminiClient is a client WITHOUT the shared s.http global 15 s Timeout. That
// timeout exists for OpenWA, but it also applies to Gemini streaming and fires
// while a thinking model (gemini-3.5-flash) is still working before the first
// response headers — "Client.Timeout exceeded while awaiting headers" — long
// before the per-call context deadline can help. Reuse the shared Transport
// (the test suites swap it for stubs) and let context.WithTimeout be the only
// deadline: 15 s for generateContent, 60 s for streamGenerateContent.
func (s *Server) geminiClient() *http.Client {
	return &http.Client{Transport: s.http.Transport}
}

// discoverGeminiModels reads the live /v1beta/models catalogue and keeps the
// text-generation-capable Gemini 3.x/4.x models. Non-text families (image,
// live, TTS, embedding, …) and previews are skipped: they cannot write a
// narrative or are deliberately unstable. Candidates are ordered flash-lite
// → flash → pro, oldest version first, so the cheap reliable models are tried
// before the overloaded flagships and the 4 series.
func (s *Server) discoverGeminiModels() ([]string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), geminiDiscoveryTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet,
		GeminiBaseURL+"?pageSize=100", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("x-goog-api-key", s.cfg.GeminiAPIKey)
	resp, err := s.geminiClient().Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<12))
		return nil, fmt.Errorf("gemini models http %d: %.160s", resp.StatusCode, body)
	}
	var list struct {
		Models []struct {
			Name                       string   `json:"name"`
			SupportedGenerationMethods []string `json:"supportedGenerationMethods"`
		} `json:"models"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&list); err != nil {
		return nil, err
	}
	excluded := []string{"image", "tts", "transcribe", "live", "embedding",
		"robotics", "computer-use", "preview", "customtools", "aqa",
		"antigravity", "genie", "lyria", "decision", "deep-research"}
	var models []string
	for _, m := range list.Models {
		name := strings.TrimPrefix(m.Name, "models/")
		if !strings.HasPrefix(name, "gemini-3") && !strings.HasPrefix(name, "gemini-4") {
			continue
		}
		textCapable := false
		for _, method := range m.SupportedGenerationMethods {
			if method == "generateContent" {
				textCapable = true
				break
			}
		}
		if !textCapable {
			continue
		}
		skip := false
		for _, word := range excluded {
			if strings.Contains(name, word) {
				skip = true
				break
			}
		}
		if !skip {
			models = append(models, name)
		}
	}
	sort.Slice(models, func(i, j int) bool {
		ri, vi := geminiModelRank(models[i])
		rj, vj := geminiModelRank(models[j])
		if ri != rj {
			return ri < rj
		}
		if vi != vj {
			return vi < vj
		}
		return models[i] < models[j]
	})
	return models, nil
}

var geminiVersionRE = regexp.MustCompile(`gemini-(\d+)(?:\.(\d+))?`)

// geminiModelRank gives the sort key: family (flash-lite, flash, pro, other)
// then numeric version, so 3.1-flash-lite comes before 3.5-flash which comes
// before the 4 series.
func geminiModelRank(name string) (int, int) {
	family := 3
	switch {
	case strings.Contains(name, "flash-lite"):
		family = 0
	case strings.Contains(name, "flash"):
		family = 1
	case strings.Contains(name, "pro"):
		family = 2
	}
	version := 0
	if m := geminiVersionRE.FindStringSubmatch(name); m != nil {
		major, _ := strconv.Atoi(m[1])
		minor := 0
		if m[2] != "" {
			minor, _ = strconv.Atoi(m[2])
		}
		version = major*100 + minor
	}
	return family, version
}

// geminiFallbackModels keeps a real configured 3.x/4.x model as the primary
// candidate and appends the verified catalogue. A custom model name (e.g. a
// unit-test stub) is respected verbatim, with no implicit alternatives.
func (s *Server) geminiFallbackModels() []string {
	cfg := s.cfg.GeminiModel
	if !strings.HasPrefix(cfg, "gemini-3") && !strings.HasPrefix(cfg, "gemini-4") {
		return []string{cfg}
	}
	out := []string{cfg}
	for _, m := range geminiStaticFallbackModels {
		if m != cfg {
			out = append(out, m)
		}
	}
	return out
}

// geminiModels returns the candidate list rotated by a monotonically growing
// counter. A failed discovery degrades to the configured model + the verified
// static catalogue, so a busy flagship never blocks generation entirely.
func (s *Server) geminiModels() []string {
	key := GeminiBaseURL + "\x00" + s.cfg.GeminiAPIKey
	geminiCacheMu.Lock()
	entry, ok := geminiModelCache[key]
	geminiCacheMu.Unlock()

	models := entry.models
	if !ok || time.Since(entry.at) >= geminiModelCacheTTL || len(models) == 0 {
		discovered, err := s.discoverGeminiModels()
		if err != nil || len(discovered) == 0 {
			slog.Warn("gemini model discovery failed; using configured + fallback models",
				"err", err, "model", s.cfg.GeminiModel)
			models = s.geminiFallbackModels()
		} else {
			models = discovered
			geminiCacheMu.Lock()
			geminiModelCache[key] = geminiModelCacheEntry{at: time.Now(), models: models}
			geminiCacheMu.Unlock()
		}
	}

	start := int((geminiModelSeq.Add(1) - 1) % uint64(len(models)))
	rotated := make([]string, 0, len(models))
	rotated = append(rotated, models[start:]...)
	rotated = append(rotated, models[:start]...)
	return rotated
}

// generateNarrative renders prompts/narrative/system.md + user.md and makes ONE
// successful generateContent call (15 s per attempt). It tries the round-robin
// candidates until one works, then returns the text and the model that wrote
// it (persisted in the narratives row).
func (s *Server) generateNarrative(childName string, childAge int, sessionName, topicName, sessionDate, assessments string) (string, error) {
	text, _, err := s.generateNarrativeWithModel(childName, childAge, sessionName, topicName, sessionDate, assessments)
	return text, err
}

func (s *Server) generateNarrativeWithModel(childName string, childAge int, sessionName, topicName, sessionDate, assessments string) (string, string, error) {
	return s.generateText(s.narrativePrompt(childName, childAge, sessionName, topicName, sessionDate, assessments))
}

// generateText is the SINGLE non-streaming Gemini path: one payload, the
// round-robin candidate list, the 12-attempt cap and the 15 s per-attempt
// budget. Narrative and mission selection differ ONLY in their prompt text, so
// keeping the call mechanics here guarantees identical retry/failure behavior.
func (s *Server) generateText(prompt string) (string, string, error) {
	payload, err := json.Marshal(map[string]any{
		"contents": []map[string]any{
			{"parts": []map[string]string{{"text": prompt}}},
		},
	})
	if err != nil {
		return "", "", err
	}
	models := s.geminiModels()
	attempts := len(models)
	if attempts > geminiMaxAttempts {
		attempts = geminiMaxAttempts
	}
	var lastErr error
	for i := 0; i < attempts; i++ {
		model := models[i]
		text, err := s.generateOnce(prompt, payload, model)
		if err == nil {
			return text, model, nil
		}
		lastErr = err
		slog.Warn("gemini generate attempt failed", "model", model, "err", err)
	}
	return "", "", lastErr
}

// generateOnce is a single generateContent call with no retry.
func (s *Server) generateOnce(prompt string, payload []byte, model string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), geminiTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		GeminiBaseURL+"/"+model+":generateContent", bytes.NewReader(payload))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-goog-api-key", s.cfg.GeminiAPIKey)

	resp, err := s.geminiClient().Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return "", err
	}
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("gemini http %d: %.200s", resp.StatusCode, body)
	}
	var out struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text string `json:"text"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return "", err
	}
	if len(out.Candidates) == 0 || len(out.Candidates[0].Content.Parts) == 0 {
		return "", fmt.Errorf("gemini returned no candidates")
	}
	// Gemini 3.x are thinking models: a part may carry only a
	// thoughtSignature with empty text. Concatenate every non-empty text part
	// instead of assuming the first one holds the answer (same as the stream
	// path), otherwise a thought-only first part maps to a spurious AI_FAILED.
	var parts []string
	for _, part := range out.Candidates[0].Content.Parts {
		if part.Text != "" {
			parts = append(parts, part.Text)
		}
	}
	text := strings.TrimSpace(strings.Join(parts, ""))
	if text == "" {
		return "", fmt.Errorf("gemini returned empty text")
	}
	return text, nil
}

// narrativePrompt is the SINGLE prompt builder behind both Gemini paths.
// Anything added to the prompt context must be added here so the streaming
// and non-streaming endpoints send byte-identical instructions.
func (s *Server) narrativePrompt(childName string, childAge int, sessionName, topicName, sessionDate, assessments string) string {
	user := renderVars(s.narrativeUserPrompt, map[string]string{
		"ChildName":   childName,
		"ChildAge":    strconv.Itoa(childAge),
		"SessionName": sessionName,
		"TopicName":   topicName,
		"SessionDate": sessionDate,
		"Assessments": assessments,
	})
	return strings.TrimSpace(s.narrativeSysPrompt + "\n\n" + user)
}

// geminiPart is the minimal shape of one streamed candidate. Gemini 3.x are
// thinking models: some parts carry only a thoughtSignature with an empty
// text — those are ignored. A non-empty finishReason other than STOP is a
// terminal condition (safety/recitation/blocklist), never narrative text.
type geminiStreamPart struct {
	Text string `json:"text"`
}

type geminiStreamChunk struct {
	Candidates []struct {
		Content struct {
			Parts []geminiStreamPart `json:"parts"`
		} `json:"content"`
		FinishReason string `json:"finishReason"`
	} `json:"candidates"`
	PromptFeedback struct {
		BlockReason string `json:"blockReason"`
	} `json:"promptFeedback"`
}

// streamNarrative is the compatibility wrapper for callers that do not need
// the winning model name.
func (s *Server) streamNarrative(childName string, childAge int, sessionName, topicName, sessionDate, assessments string, onDelta func(string) error) (string, error) {
	text, _, err := s.streamNarrativeWithModel(childName, childAge, sessionName, topicName, sessionDate, assessments, onDelta)
	return text, err
}

// streamNarrativeWithModel streams the SAME prompt as generateNarrative and
// tries candidates in round-robin order. A retry is only safe BEFORE the first
// delta reaches the client (otherwise the textarea would receive duplicate
// text), so a mid-stream failure stays terminal. It returns the full trimmed
// text and the model that produced it.
func (s *Server) streamNarrativeWithModel(childName string, childAge int, sessionName, topicName, sessionDate, assessments string, onDelta func(string) error) (string, string, error) {
	prompt := s.narrativePrompt(childName, childAge, sessionName, topicName, sessionDate, assessments)
	payload, err := json.Marshal(map[string]any{
		"contents": []map[string]any{
			{"parts": []map[string]string{{"text": prompt}}},
		},
	})
	if err != nil {
		return "", "", err
	}
	var lastErr error
	for _, model := range s.geminiModels() {
		emitted := false
		text, err := s.streamOnce(prompt, payload, model, func(chunk string) error {
			emitted = true
			if onDelta != nil {
				return onDelta(chunk)
			}
			return nil
		})
		if err == nil {
			return text, model, nil
		}
		lastErr = err
		slog.Warn("gemini stream attempt failed", "model", model, "err", err)
		if emitted {
			break // the client already saw text; restarting would duplicate it
		}
	}
	return "", "", lastErr
}

// streamOnce is a single streamGenerateContent call with no retry. The
// callback's error is propagated (the caller uses it to stop consumption),
// but a disconnected SSE client must NOT be reported through it: the caller
// keeps the DB write authoritative and simply skips further client writes.
func (s *Server) streamOnce(prompt string, payload []byte, model string, onDelta func(string) error) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), geminiStreamTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		GeminiBaseURL+"/"+model+":streamGenerateContent?alt=sse",
		bytes.NewReader(payload))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-goog-api-key", s.cfg.GeminiAPIKey)

	resp, err := s.geminiClient().Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<16))
		return "", fmt.Errorf("gemini stream http %d: %.200s", resp.StatusCode, body)
	}

	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 0, 64*1024), 1<<20)
	var full strings.Builder
	for scanner.Scan() {
		line := strings.TrimSuffix(scanner.Text(), "\r")
		if line == "" || strings.HasPrefix(line, ":") || !strings.HasPrefix(line, "data:") {
			continue // comment, blank line, or non-data SSE field
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "" || data == "[DONE]" {
			continue
		}
		var chunk geminiStreamChunk
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			return "", fmt.Errorf("gemini stream: invalid JSON: %w", err)
		}
		if reason := chunk.PromptFeedback.BlockReason; reason != "" {
			return "", fmt.Errorf("gemini stream blocked: %s", reason)
		}
		for _, cand := range chunk.Candidates {
			if reason := cand.FinishReason; reason != "" && reason != "STOP" && reason != "MAX_TOKENS" {
				return "", fmt.Errorf("gemini stream finish reason: %s", reason)
			}
			for _, part := range cand.Content.Parts {
				if part.Text == "" {
					continue // thoughtSignature / non-text parts
				}
				full.WriteString(part.Text)
				if err := onDelta(part.Text); err != nil {
					return "", err
				}
			}
		}
	}
	if err := scanner.Err(); err != nil {
		return "", err
	}
	text := strings.TrimSpace(full.String())
	if text == "" {
		return "", fmt.Errorf("gemini stream returned empty text")
	}
	return text, nil
}

// renderVars replaces every {{Var}} occurrence (05 §4).
func renderVars(tpl string, vars map[string]string) string {
	for k, v := range vars {
		tpl = strings.ReplaceAll(tpl, "{{"+k+"}}", v)
	}
	return tpl
}
