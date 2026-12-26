package handlers

import (
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"

	"github.com/soow-sigma/cyclops/internal/agent"
	"github.com/soow-sigma/cyclops/internal/planner"
	"github.com/soow-sigma/cyclops/internal/server"
	"github.com/soow-sigma/cyclops/internal/storage"
)

// ---- scoreboard ----

func (a *api) scoreboardRouter() http.Handler {
	r := chi.NewRouter()
	r.Get("/", func(w http.ResponseWriter, r *http.Request) {
		days, ok := intParam(w, r, "days", 30, 3650)
		if !ok {
			return
		}
		s, err := a.Board.Summary(r.Context(), days)
		if err != nil {
			fail(w, r, err)
			return
		}
		server.WriteJSON(w, http.StatusOK, toSummary(s))
	})
	r.Get("/tactics", func(w http.ResponseWriter, r *http.Request) {
		days, ok := intParam(w, r, "days", 30, 3650)
		if !ok {
			return
		}
		ts, err := a.Board.Tactics(r.Context(), days)
		if err != nil {
			fail(w, r, err)
			return
		}
		items := make([]tacticView, 0, len(ts))
		for _, t := range ts {
			items = append(items, tacticView(t))
		}
		server.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
	})
	r.Get("/trend", func(w http.ResponseWriter, r *http.Request) {
		days, ok := intParam(w, r, "days", 90, 3650)
		if !ok {
			return
		}
		q := r.URL.Query()
		pts, err := a.Board.Trend(r.Context(), q.Get("metric"), days, q.Get("granularity"))
		if err != nil {
			fail(w, r, err)
			return
		}
		items := make([]trendView, 0, len(pts))
		for _, p := range pts {
			items = append(items, trendView(p))
		}
		server.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
	})
	return r
}

// ---- catalog ----

func (a *api) catalogRouter() http.Handler {
	r := chi.NewRouter()
	r.Get("/", func(w http.ResponseWriter, r *http.Request) {
		all := a.Catalog.All()
		missionFilter := strings.TrimSpace(r.URL.Query().Get("mission_id"))
		items := make([]injectView, 0, len(all))
		for _, s := range all {
			if missionFilter != "" && s.MissionID != missionFilter {
				continue
			}
			items = append(items, toInject(s))
		}
		server.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
	})
	if a.Contracts != nil {
		r.Get("/contracts", a.listContracts)
	}
	r.Get("/{id}", func(w http.ResponseWriter, r *http.Request) {
		s, err := a.Catalog.Get(chi.URLParam(r, "id"))
		if err != nil {
			server.WriteError(w, http.StatusNotFound, "not found")
			return
		}
		server.WriteJSON(w, http.StatusOK, toInject(*s))
	})
	if a.CatalogStore != nil {
		r.With(server.RoleMiddleware(server.RoleOperator, server.RoleAdmin)).Post("/", a.createInject)
		r.With(server.RoleMiddleware(server.RoleReviewer, server.RoleAdmin)).Post("/{id}/approve", a.approveInject(true))
		r.With(server.RoleMiddleware(server.RoleReviewer, server.RoleAdmin)).Post("/{id}/revoke", a.approveInject(false))
		r.With(server.RoleMiddleware(server.RoleAdmin)).Delete("/{id}", a.deleteInject)
	}
	return r
}

// ---- audit ----

func (a *api) auditRouter() http.Handler {
	r := chi.NewRouter()
	r.Get("/", func(w http.ResponseWriter, r *http.Request) {
		limit, ok := intParam(w, r, "limit", 100, 1000)
		if !ok {
			return
		}
		if limit == 0 {
			limit = 100
		}
		q := r.URL.Query()
		es, err := a.Store.ListAuditEntries(r.Context(), q.Get("entity_type"), q.Get("entity_id"), limit)
		if err != nil {
			fail(w, r, err)
			return
		}
		items := make([]auditView, 0, len(es))
		for _, e := range es {
			items = append(items, toAudit(e))
		}
		server.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
	})
	r.With(server.RoleMiddleware(server.RoleReviewer)).Post("/verify", func(w http.ResponseWriter, r *http.Request) {
		last, err := a.Store.GetLastAuditEntry(r.Context())
		if err != nil {
			fail(w, r, err)
			return
		}
		var to int64
		if last != nil {
			to = last.Seq
		}
		res, err := a.Audit.Verify(r.Context(), 1, to)
		if err != nil {
			fail(w, r, err)
			return
		}
		server.WriteJSON(w, http.StatusOK, map[string]any{"valid": res.Valid, "broken_at_seq": res.BrokenAtSeq, "entries_checked": res.EntriesChecked})
	})
	return r
}

// ---- planner ----

func (a *api) planRouter() http.Handler {
	r := chi.NewRouter()
	r.Get("/", func(w http.ResponseWriter, r *http.Request) {
		limit, ok := intParam(w, r, "limit", 10, 100)
		if !ok {
			return
		}
		sug, err := a.Planner.Plan(r.Context(), limit)
		if err != nil {
			fail(w, r, err)
			return
		}
		type view struct {
			InjectID    string `json:"inject_id"`
			TechniqueID string `json:"technique_id"`
			Tactic      string `json:"tactic"`
			BlastRadius string `json:"blast_radius"`
			Source      string `json:"source"`
			Score       int    `json:"score"`
			Reason      string `json:"reason"`
			QueueItemID string `json:"queue_item_id,omitempty"`
		}
		items := make([]view, 0, len(sug))
		for _, s := range sug {
			items = append(items, view(s))
		}
		server.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
	})
	r.Get("/gaps", func(w http.ResponseWriter, r *http.Request) {
		gs, err := a.Planner.Gaps(r.Context())
		if err != nil {
			fail(w, r, err)
			return
		}
		type view struct {
			TechniqueID   string     `json:"technique_id"`
			TechniqueName string     `json:"technique_name"`
			Tactic        string     `json:"tactic"`
			Reason        string     `json:"reason"`
			LastTested    *time.Time `json:"last_tested"`
		}
		items := make([]view, 0, len(gs))
		for _, g := range gs {
			items = append(items, view(g))
		}
		server.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
	})
	r.Post("/enqueue", func(w http.ResponseWriter, r *http.Request) {
		var b struct {
			InjectID string `json:"inject_id"`
			Priority int    `json:"priority"`
			Reason   string `json:"reason"`
		}
		if !server.DecodeJSON(w, r, &b) {
			return
		}
		if b.Priority < 0 || b.Priority > 10 || strings.TrimSpace(b.Reason) == "" || utf8.RuneCountInString(b.Reason) > 1000 || len(b.InjectID) > 128 {
			server.WriteError(w, http.StatusBadRequest, "priority must be 1..10 and reason (max 1000 characters) is required")
			return
		}
		item, err := a.Planner.Enqueue(r.Context(), planner.EnqueueRequest{InjectID: b.InjectID, Priority: b.Priority,
			Reason: b.Reason, RequestedBy: principal(r).Username})
		if err != nil {
			if item == nil {
				fail(w, r, err)
				return
			}
			// item stored but its audit entry failed: surface it, do not hide.
			fail(w, r, err)
			return
		}
		server.WriteJSON(w, http.StatusCreated, map[string]any{"id": item.ID, "inject_id": item.InjectID, "priority": item.Priority, "status": item.Status})
	})
	return r
}

// ---- scope (any authenticated user) ----

// scopeRouter exposes the canary allow-list (read-only) so the UI can offer
// only valid targets. The server still enforces scope on every submit.
func (a *api) scopeRouter() http.Handler {
	r := chi.NewRouter()
	r.Get("/", func(w http.ResponseWriter, r *http.Request) {
		server.WriteJSON(w, http.StatusOK, map[string]any{
			"canary_hosts": nonNil(a.Config.Scope.CanaryHosts), "canary_users": nonNil(a.Config.Scope.CanaryUsers)})
	})
	return r
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

// ---- settings (admin) ----

func (a *api) settingsRouter() http.Handler {
	r := chi.NewRouter()
	r.Get("/", func(w http.ResponseWriter, r *http.Request) {
		c := a.Config
		out := map[string]any{
			"scope":   map[string]any{"canary_hosts": c.Scope.CanaryHosts, "canary_users": c.Scope.CanaryUsers, "max_events_per_campaign": c.Scope.MaxEventsPerCampaign},
			"openaev": map[string]any{"base_url": c.OpenAEV.BaseURL, "timeout_seconds": c.OpenAEV.TimeoutSeconds, "max_retries": c.OpenAEV.MaxRetries, "api_key_configured": c.OpenAEV.APIKey != "", "command_contract_configured": c.OpenAEV.CommandContractID != ""},
			"autonomous": map[string]any{"enabled": c.Autonomous.Enabled, "auto_approve": c.Autonomous.AutoApprove,
				"max_generated_injects": c.Autonomous.MaxGeneratedInjects, "max_script_bytes": c.Autonomous.MaxScriptBytes,
				"max_timeout_seconds": c.Autonomous.MaxTimeoutSeconds, "command_contract_configured": c.OpenAEV.CommandContractID != ""},
			"siem":      map[string]any{"base_url": c.SIEM.BaseURL, "username": c.SIEM.Username, "timeout_seconds": c.SIEM.TimeoutSeconds, "rate_limit_rps": c.SIEM.RateLimitRPS, "password_configured": c.SIEM.Password != ""},
			"server":    map[string]any{"port": c.Server.Port, "session_ttl_hours": c.Server.SessionTTLHours},
			"read_only": true,
		}
		if a.PlannerSwap != nil {
			source := a.llmSource(nil)
			if a.LLMSettings != nil {
				if saved, err := a.LLMSettings.GetLLMSettings(r.Context()); err == nil && saved != nil {
					source = "database"
				}
			}
			out["llm"] = map[string]any{"planner": a.PlannerSwap.Current().Name(), "source": source}
		}
		server.WriteJSON(w, http.StatusOK, out)
	})
	// Scope, secrets and approval policy are the safety barriers; changing them
	// from the web UI would let a stolen session widen what CyclOps may touch.
	// They are changed in the deployment configuration and need a restart.
	r.Put("/", func(w http.ResponseWriter, r *http.Request) {
		server.WriteError(w, http.StatusNotImplemented, "settings are read-only; change the deployment configuration and restart")
	})
	r.Get("/healthcheck", func(w http.ResponseWriter, r *http.Request) {
		type res struct {
			OK    bool   `json:"ok"`
			Error string `json:"error,omitempty"`
		}
		out := map[string]res{}
		var mu sync.Mutex
		var wg sync.WaitGroup
		for name, chk := range a.Health {
			wg.Add(1)
			go func() {
				defer wg.Done()
				ctx, cancel := contextTimeout(r, 10*time.Second)
				defer cancel()
				err := chk(ctx)
				v := res{OK: err == nil}
				if err != nil {
					v.Error = "check failed" // detail goes to logs, never to the client
					logHealth(name, err)
				}
				mu.Lock()
				out[name] = v
				mu.Unlock()
			}()
		}
		wg.Wait()
		server.WriteJSON(w, http.StatusOK, out)
	})
	if a.LLMSettings != nil && a.PlannerSwap != nil {
		r.Route("/llm", func(r chi.Router) {
			r.Get("/", a.getLLMSettings)
			r.Put("/", a.putLLMSettings)
			r.Post("/test", a.testLLMSettings)
		})
	}
	return r
}

// llmSource reports where the active LLM configuration comes from: a database
// override (settings page), the deployment configuration, or nowhere
// (heuristic planner). saved, when not nil, wins.
func (a *api) llmSource(saved *storage.LLMSettings) string {
	if saved != nil {
		return "database"
	}
	if a.Config != nil && len(a.Config.LLM.Profiles) > 0 {
		return "deployment"
	}
	return "none"
}

// deploymentLLM returns the first deployment-configured profile (never the
// key), used to prefill the settings form.
func (a *api) deploymentLLM() (baseURL, model string, timeout int) {
	if a.Config != nil && len(a.Config.LLM.Profiles) > 0 {
		p := a.Config.LLM.Profiles[0]
		if p.TimeoutSeconds > 0 {
			timeout = p.TimeoutSeconds
		}
		return p.BaseURL, p.Model, timeout
	}
	return "", "", 0
}

func (a *api) llmSettingsView(saved *storage.LLMSettings) map[string]any {
	view := map[string]any{
		"api_key_configured": false,
		"source":             a.llmSource(saved),
		"planner":            "heuristic",
		"timeout_seconds":    30,
	}
	if a.PlannerSwap != nil {
		view["planner"] = a.PlannerSwap.Current().Name()
	}
	if saved != nil {
		view["base_url"] = saved.BaseURL
		view["model"] = saved.Model
		view["timeout_seconds"] = saved.TimeoutSeconds
		view["api_key_configured"] = saved.APIKey != ""
		view["updated_at"] = saved.UpdatedAt
		view["updated_by"] = saved.UpdatedBy
		return view
	}
	if b, m, to := a.deploymentLLM(); b != "" || m != "" {
		if b != "" {
			view["base_url"] = b
		}
		if m != "" {
			view["model"] = m
		}
		if to > 0 {
			view["timeout_seconds"] = to
		}
		view["api_key_configured"] = true // a deployment profile always carries a key
	}
	return view
}

func (a *api) getLLMSettings(w http.ResponseWriter, r *http.Request) {
	saved, err := a.LLMSettings.GetLLMSettings(r.Context())
	if err != nil {
		fail(w, r, err)
		return
	}
	server.WriteJSON(w, http.StatusOK, a.llmSettingsView(saved))
}

func (a *api) putLLMSettings(w http.ResponseWriter, r *http.Request) {
	var b struct {
		BaseURL        string `json:"base_url"`
		Model          string `json:"model"`
		APIKey         string `json:"api_key"`
		TimeoutSeconds int    `json:"timeout_seconds"`
	}
	if !server.DecodeJSON(w, r, &b) {
		return
	}
	actor := principal(r).Username
	baseURL := strings.TrimSpace(b.BaseURL)
	model := strings.TrimSpace(b.Model)
	apiKey := strings.TrimSpace(b.APIKey)

	// Blank base URL clears the override: the planner goes back to the
	// deployment configuration (or the heuristic planner).
	if baseURL == "" {
		if err := a.LLMSettings.DeleteLLMSettings(r.Context()); err != nil {
			fail(w, r, err)
			return
		}
		a.PlannerSwap.Reset()
		if a.Audit != nil {
			if _, err := a.Audit.Log(r.Context(), "settings", "llm", "reset", actor, nil); err != nil {
				fail(w, r, err)
				return
			}
		}
		server.WriteJSON(w, http.StatusOK, a.llmSettingsView(nil))
		return
	}

	if len(baseURL) > 512 || len(model) > 200 || len(apiKey) > 512 {
		server.WriteError(w, http.StatusBadRequest, "base_url, model and api_key are too long")
		return
	}
	timeout := b.TimeoutSeconds
	if timeout == 0 {
		timeout = 30
	}
	if timeout < 1 || timeout > 300 {
		server.WriteError(w, http.StatusBadRequest, "timeout_seconds must be between 1 and 300")
		return
	}
	if model == "" {
		model = agent.DefaultLLMModel
	}
	// An empty key keeps the previously saved one; it is required the first time.
	if apiKey == "" {
		saved, err := a.LLMSettings.GetLLMSettings(r.Context())
		if err != nil {
			fail(w, r, err)
			return
		}
		if saved == nil || saved.APIKey == "" {
			server.WriteError(w, http.StatusBadRequest, "api_key is required")
			return
		}
		apiKey = saved.APIKey
	}

	// Validate and build the pool before saving anything.
	pool, err := agent.NewLLMPool([]agent.LLMProfile{{
		Name: "ui", APIKey: apiKey, Model: model, BaseURL: baseURL,
		Timeout: time.Duration(timeout) * time.Second,
	}})
	if err != nil {
		server.WriteError(w, http.StatusBadRequest, err.Error())
		return
	}
	saved := &storage.LLMSettings{BaseURL: baseURL, APIKey: apiKey, Model: model, TimeoutSeconds: timeout, UpdatedBy: actor}
	if err := a.LLMSettings.SaveLLMSettings(r.Context(), saved); err != nil {
		fail(w, r, err)
		return
	}
	a.PlannerSwap.Swap(pool)
	if a.Audit != nil {
		if _, err := a.Audit.Log(r.Context(), "settings", "llm", "update", actor,
			map[string]any{"base_url": baseURL, "model": model, "timeout_seconds": timeout, "api_key_set": apiKey != ""}); err != nil {
			fail(w, r, err)
			return
		}
	}
	refreshed, err := a.LLMSettings.GetLLMSettings(r.Context())
	if err != nil {
		fail(w, r, err)
		return
	}
	server.WriteJSON(w, http.StatusOK, a.llmSettingsView(refreshed))
}

// testLLMSettings probes an OpenAI-compatible endpoint with a tiny chat
// completion. Empty fields fall back to the saved configuration, then to the
// deployment configuration. The key is never echoed back.
func (a *api) testLLMSettings(w http.ResponseWriter, r *http.Request) {
	var b struct {
		BaseURL        string `json:"base_url"`
		Model          string `json:"model"`
		APIKey         string `json:"api_key"`
		TimeoutSeconds int    `json:"timeout_seconds"`
	}
	if !server.DecodeJSON(w, r, &b) {
		return
	}
	saved, err := a.LLMSettings.GetLLMSettings(r.Context())
	if err != nil {
		fail(w, r, err)
		return
	}
	baseURL, model, apiKey := strings.TrimSpace(b.BaseURL), strings.TrimSpace(b.Model), strings.TrimSpace(b.APIKey)
	timeout := b.TimeoutSeconds
	if baseURL == "" || model == "" || apiKey == "" || timeout == 0 {
		if saved != nil {
			if baseURL == "" {
				baseURL = saved.BaseURL
			}
			if model == "" {
				model = saved.Model
			}
			if apiKey == "" {
				apiKey = saved.APIKey
			}
			if timeout == 0 {
				timeout = saved.TimeoutSeconds
			}
		}
		if baseURL == "" || model == "" || apiKey == "" || timeout == 0 {
			dbURL, dbModel, dbTimeout := a.deploymentLLM()
			if baseURL == "" {
				baseURL = dbURL
			}
			if model == "" {
				model = dbModel
			}
			if timeout == 0 {
				timeout = dbTimeout
			}
			// The deployment key never leaves the process; ProbeLLM uses it
			// directly through the profile below without exposing it.
			if apiKey == "" && a.Config != nil && len(a.Config.LLM.Profiles) > 0 {
				apiKey = a.Config.LLM.Profiles[0].APIKey
			}
		}
	}
	if baseURL == "" {
		baseURL = agent.DefaultLLMBaseURL
	}
	if model == "" {
		model = agent.DefaultLLMModel
	}
	if timeout == 0 {
		timeout = 30
	}
	if apiKey == "" {
		server.WriteError(w, http.StatusBadRequest, "no api key configured")
		return
	}
	probeTimeout := time.Duration(timeout) * time.Second
	if probeTimeout > 20*time.Second {
		probeTimeout = 20 * time.Second
	}
	ctx, cancel := contextTimeout(r, probeTimeout)
	defer cancel()
	res := agent.ProbeLLM(ctx, agent.LLMProfile{
		Name: "ui-test", APIKey: apiKey, Model: model, BaseURL: baseURL,
		Timeout: probeTimeout,
	})
	out := map[string]any{
		"ok":          res.OK,
		"model":       res.Model,
		"latency_ms":  res.Latency.Milliseconds(),
		"http_status": res.HTTPStatus,
		"tokens_in":   res.TokensIn,
		"tokens_out":  res.TokensOut,
	}
	if res.Err != "" {
		out["error"] = res.Err
	}
	if !res.OK {
		logHealth("llm-test", errors.New(res.Err))
	}
	server.WriteJSON(w, http.StatusOK, out)
}
