package internal

import (
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

// aiModelRT is a deterministic transport for model discovery/fallback tests.
type aiModelRT func(*http.Request) (*http.Response, error)

func (f aiModelRT) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func aiModelResp(status int, body string) *http.Response {
	return &http.Response{
		StatusCode: status,
		Header:     make(http.Header),
		Body:       io.NopCloser(strings.NewReader(body)),
	}
}

func aiModelTestServer(rt http.RoundTripper) *Server {
	return &Server{
		cfg:                 Config{GeminiAPIKey: "ai-models-test-key", GeminiModel: "gemini-3.5-flash"},
		http:                &http.Client{Transport: rt},
		narrativeSysPrompt:  "Kamu adalah penulis narasi.",
		narrativeUserPrompt: "Anak: {{ChildName}}; data: {{Assessments}}",
	}
}

const aiModelListJSON = `{"models":[
 {"name":"models/gemini-3.5-flash","supportedGenerationMethods":["generateContent"]},
 {"name":"models/gemini-3.1-flash-lite","supportedGenerationMethods":["generateContent"]},
 {"name":"models/gemini-4-argon","supportedGenerationMethods":["generateContent"]},
 {"name":"models/gemini-3.5-flash-image","supportedGenerationMethods":["generateContent"]},
 {"name":"models/gemini-2.5-flash","supportedGenerationMethods":["generateContent"]},
 {"name":"models/gemini-3.8-live","supportedGenerationMethods":["bidiGenerateContent"]}
]}`

func TestGeminiDiscoveryFiltersAndSorts(t *testing.T) {
	s := aiModelTestServer(aiModelRT(func(r *http.Request) (*http.Response, error) {
		require.Equal(t, http.MethodGet, r.Method)
		return aiModelResp(200, aiModelListJSON), nil
	}))
	models, err := s.discoverGeminiModels()
	require.NoError(t, err)
	require.Equal(t, []string{"gemini-3.1-flash-lite", "gemini-3.5-flash", "gemini-4-argon"}, models)
}

func TestGeminiRoundRobinFallsBackToHealthyModel(t *testing.T) {
	geminiModelSeq.Store(0) // deterministic starting position
	var posts []string
	s := aiModelTestServer(aiModelRT(func(r *http.Request) (*http.Response, error) {
		if r.Method == http.MethodGet {
			return aiModelResp(200, `{"models":[
			 {"name":"models/gemini-3.1-flash-lite","supportedGenerationMethods":["generateContent"]},
			 {"name":"models/gemini-3.5-flash-lite","supportedGenerationMethods":["generateContent"]}
			]}`), nil
		}
		posts = append(posts, r.URL.Path)
		if strings.Contains(r.URL.Path, "3.1-flash-lite") {
			return aiModelResp(503, `{"error":{"code":503,"message":"high demand"}}`), nil
		}
		return aiModelResp(200, `{"candidates":[{"content":{"parts":[{"text":"Narasi dari model cadangan."}]}}]}`), nil
	}))

	// First request starts at model #0 (busy) and falls through to #1.
	text, model, err := s.generateNarrativeWithModel("Ani", 5, "Sesi", "Topik", "2026-01-02", "1 Mandiri - rajin")
	require.NoError(t, err)
	require.Equal(t, "Narasi dari model cadangan.", text)
	require.Equal(t, "gemini-3.5-flash-lite", model)
	require.Len(t, posts, 2)

	// Second request rotates to model #1 first: no wasted attempt.
	text, model, err = s.generateNarrativeWithModel("Ani", 5, "Sesi", "Topik", "2026-01-02", "1 Mandiri - rajin")
	require.NoError(t, err)
	require.Equal(t, "Narasi dari model cadangan.", text)
	require.Equal(t, "gemini-3.5-flash-lite", model)
	require.Len(t, posts, 3)
}
