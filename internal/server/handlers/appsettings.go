package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"net/url"
	"strings"

	"github.com/google/uuid"

	"github.com/soow-sigma/cyclops/internal/config"
	"github.com/soow-sigma/cyclops/internal/server"
	"github.com/soow-sigma/cyclops/internal/storage"
)

type appSettingsRequest struct {
	OpenAEV *struct {
		BaseURL           string `json:"base_url"`
		APIKey            string `json:"api_key"`
		TimeoutSeconds    int    `json:"timeout_seconds"`
		MaxRetries        int    `json:"max_retries"`
		CommandContractID string `json:"command_contract_id"`
	} `json:"openaev"`
	SIEM *struct {
		BaseURL        string  `json:"base_url"`
		Username       string  `json:"username"`
		Password       string  `json:"password"`
		TimeoutSeconds int     `json:"timeout_seconds"`
		RateLimitRPS   float64 `json:"rate_limit_rps"`
	} `json:"siem"`
	Scope *struct {
		CanaryHosts          []string `json:"canary_hosts"`
		CanaryUsers          []string `json:"canary_users"`
		MaxEventsPerCampaign int      `json:"max_events_per_campaign"`
	} `json:"scope"`
}

func (a *api) appSettingsConfig(ctx context.Context) (config.OpenAEVConfig, config.SIEMConfig, config.ScopeConfig, *storage.AppSettings, error) {
	openaev, siem, scope := a.Config.OpenAEV, a.Config.SIEM, a.Config.Scope
	scope.CanaryHosts = append([]string(nil), scope.CanaryHosts...)
	scope.CanaryUsers = append([]string(nil), scope.CanaryUsers...)
	if a.AppSettings == nil {
		return openaev, siem, scope, nil, nil
	}
	saved, err := a.AppSettings.GetAppSettings(ctx)
	if err != nil || saved == nil {
		return openaev, siem, scope, saved, err
	}
	for _, entry := range []struct {
		name string
		raw  json.RawMessage
		dst  any
	}{
		{name: "OpenAEV", raw: saved.OpenAEVConfig, dst: &openaev},
		{name: "SIEM", raw: saved.SIEMConfig, dst: &siem},
		{name: "scope", raw: saved.ScopeConfig, dst: &scope},
	} {
		if len(entry.raw) == 0 {
			continue
		}
		if !json.Valid(entry.raw) || !strings.HasPrefix(strings.TrimSpace(string(entry.raw)), "{") {
			return openaev, siem, scope, nil, errors.New("stored settings are invalid")
		}
		if err := json.Unmarshal(entry.raw, entry.dst); err != nil {
			return openaev, siem, scope, nil, err
		}
	}
	return openaev, siem, scope, saved, nil
}

func (a *api) appSettingsView(ctx context.Context) (map[string]any, error) {
	openaev, siem, scope, saved, err := a.appSettingsConfig(ctx)
	if err != nil {
		return nil, err
	}
	out := map[string]any{
		"scope": map[string]any{
			"canary_hosts": nonNil(scope.CanaryHosts), "canary_users": nonNil(scope.CanaryUsers),
			"max_events_per_campaign": scope.MaxEventsPerCampaign,
		},
		"openaev": map[string]any{
			"base_url": openaev.BaseURL, "timeout_seconds": openaev.TimeoutSeconds,
			"max_retries": openaev.MaxRetries, "api_key_configured": openaev.APIKey != "",
			"command_contract_id":         openaev.CommandContractID,
			"command_contract_configured": openaev.CommandContractID != "",
		},
		"autonomous": map[string]any{
			"enabled": a.Config.Autonomous.Enabled, "auto_approve": a.Config.Autonomous.AutoApprove,
			"max_generated_injects":       a.Config.Autonomous.MaxGeneratedInjects,
			"max_script_bytes":            a.Config.Autonomous.MaxScriptBytes,
			"max_timeout_seconds":         a.Config.Autonomous.MaxTimeoutSeconds,
			"command_contract_configured": openaev.CommandContractID != "",
		},
		"siem": map[string]any{
			"base_url": siem.BaseURL, "username": siem.Username,
			"timeout_seconds": siem.TimeoutSeconds, "rate_limit_rps": siem.RateLimitRPS,
			"password_configured": siem.Password != "",
		},
		"server":    map[string]any{"port": a.Config.Server.Port, "session_ttl_hours": a.Config.Server.SessionTTLHours},
		"read_only": a.AppSettings == nil,
	}
	if saved != nil {
		out["updated_at"] = saved.UpdatedAt
		out["updated_by"] = saved.UpdatedBy
	}
	if a.PlannerSwap != nil {
		source := a.llmSource(nil)
		if a.LLMSettings != nil {
			if llm, err := a.LLMSettings.GetLLMSettings(ctx); err == nil && llm != nil {
				source = "database"
			}
		}
		out["llm"] = map[string]any{"planner": a.PlannerSwap.Current().Name(), "source": source}
	}
	return out, nil
}

func (a *api) getAppSettings(w http.ResponseWriter, r *http.Request) {
	view, err := a.appSettingsView(r.Context())
	if err != nil {
		fail(w, r, err)
		return
	}
	server.WriteJSON(w, http.StatusOK, view)
}

func (a *api) putAppSettings(w http.ResponseWriter, r *http.Request) {
	if a.AppSettings == nil {
		server.WriteError(w, http.StatusNotImplemented, "settings storage is unavailable")
		return
	}
	var input appSettingsRequest
	if !server.DecodeJSON(w, r, &input) {
		return
	}
	if input.OpenAEV == nil || input.SIEM == nil || input.Scope == nil {
		server.WriteError(w, http.StatusBadRequest, "openaev, siem and scope are required")
		return
	}

	candidate := *a.Config
	candidate.Scope.CanaryHosts = append([]string(nil), candidate.Scope.CanaryHosts...)
	candidate.Scope.CanaryUsers = append([]string(nil), candidate.Scope.CanaryUsers...)
	saved, err := a.AppSettings.GetAppSettings(r.Context())
	if err != nil {
		fail(w, r, err)
		return
	}
	if saved != nil {
		for _, entry := range []struct {
			name string
			raw  json.RawMessage
			dst  any
		}{
			{name: "OpenAEV", raw: saved.OpenAEVConfig, dst: &candidate.OpenAEV},
			{name: "SIEM", raw: saved.SIEMConfig, dst: &candidate.SIEM},
			{name: "scope", raw: saved.ScopeConfig, dst: &candidate.Scope},
		} {
			if len(entry.raw) == 0 {
				continue
			}
			if !json.Valid(entry.raw) || !strings.HasPrefix(strings.TrimSpace(string(entry.raw)), "{") {
				server.WriteError(w, http.StatusInternalServerError, "stored settings are invalid")
				return
			}
			if err := json.Unmarshal(entry.raw, entry.dst); err != nil {
				fail(w, r, err)
				return
			}
		}
	}

	openaevURL := strings.TrimSpace(input.OpenAEV.BaseURL)
	siemURL := strings.TrimSpace(input.SIEM.BaseURL)
	if !validSettingsURL(openaevURL) || !validSettingsURL(siemURL) {
		server.WriteError(w, http.StatusBadRequest, "OpenAEV and SIEM base URLs must use http or https")
		return
	}
	if input.OpenAEV.TimeoutSeconds < 1 || input.OpenAEV.TimeoutSeconds > 300 ||
		input.OpenAEV.MaxRetries < 0 || input.OpenAEV.MaxRetries > 10 ||
		input.SIEM.TimeoutSeconds < 1 || input.SIEM.TimeoutSeconds > 300 ||
		math.IsNaN(input.SIEM.RateLimitRPS) || math.IsInf(input.SIEM.RateLimitRPS, 0) ||
		input.SIEM.RateLimitRPS < 0 || input.SIEM.RateLimitRPS > 1000 ||
		input.Scope.MaxEventsPerCampaign < 1 || input.Scope.MaxEventsPerCampaign > 100000 {
		server.WriteError(w, http.StatusBadRequest, "one or more numeric settings are out of range")
		return
	}

	candidate.OpenAEV.BaseURL = openaevURL
	candidate.OpenAEV.TimeoutSeconds = input.OpenAEV.TimeoutSeconds
	candidate.OpenAEV.MaxRetries = input.OpenAEV.MaxRetries
	candidate.OpenAEV.CommandContractID = strings.TrimSpace(input.OpenAEV.CommandContractID)
	if key := strings.TrimSpace(input.OpenAEV.APIKey); key != "" {
		candidate.OpenAEV.APIKey = key
	}
	candidate.SIEM.BaseURL = siemURL
	candidate.SIEM.Username = strings.TrimSpace(input.SIEM.Username)
	candidate.SIEM.TimeoutSeconds = input.SIEM.TimeoutSeconds
	candidate.SIEM.RateLimitRPS = input.SIEM.RateLimitRPS
	if password := strings.TrimSpace(input.SIEM.Password); password != "" {
		candidate.SIEM.Password = password
	}
	candidate.Scope.CanaryHosts = normalizedSettingsList(input.Scope.CanaryHosts)
	candidate.Scope.CanaryUsers = normalizedSettingsList(input.Scope.CanaryUsers)
	candidate.Scope.MaxEventsPerCampaign = input.Scope.MaxEventsPerCampaign
	if len(candidate.Scope.CanaryHosts) == 0 {
		server.WriteError(w, http.StatusBadRequest, "at least one canary host is required")
		return
	}
	for _, host := range candidate.Scope.CanaryHosts {
		if strings.ContainsAny(host, "*?") {
			server.WriteError(w, http.StatusBadRequest, "canary hosts must be explicit names")
			return
		}
	}
	if id := candidate.OpenAEV.CommandContractID; id != "" {
		if _, err := uuid.Parse(id); err != nil {
			server.WriteError(w, http.StatusBadRequest, "command contract ID must be a UUID")
			return
		}
	}
	if len(candidate.OpenAEV.BaseURL) > 2048 || len(candidate.SIEM.BaseURL) > 2048 ||
		len(candidate.OpenAEV.APIKey) > 4096 || len(candidate.SIEM.Password) > 4096 ||
		len(candidate.SIEM.Username) > 256 || len(candidate.Scope.CanaryHosts) > 1000 ||
		len(candidate.Scope.CanaryUsers) > 1000 {
		server.WriteError(w, http.StatusBadRequest, "settings are too long")
		return
	}

	openaevJSON, err := json.Marshal(candidate.OpenAEV)
	if err != nil {
		fail(w, r, err)
		return
	}
	siemJSON, err := json.Marshal(candidate.SIEM)
	if err != nil {
		fail(w, r, err)
		return
	}
	scopeJSON, err := json.Marshal(candidate.Scope)
	if err != nil {
		fail(w, r, err)
		return
	}
	actor := principal(r).Username
	if err := a.AppSettings.SaveAppSettings(r.Context(), &storage.AppSettings{
		OpenAEVConfig: openaevJSON, SIEMConfig: siemJSON, ScopeConfig: scopeJSON, UpdatedBy: actor,
	}); err != nil {
		fail(w, r, err)
		return
	}
	if a.Audit != nil {
		if _, err := a.Audit.Log(r.Context(), "settings", "app", "update", actor,
			map[string]any{"sections": []string{"openaev", "siem", "scope"}}); err != nil {
			fail(w, r, err)
			return
		}
	}
	view, err := a.appSettingsView(r.Context())
	if err != nil {
		fail(w, r, err)
		return
	}
	server.WriteJSON(w, http.StatusOK, view)
}

func validSettingsURL(raw string) bool {
	u, err := url.ParseRequestURI(raw)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Host != "" && u.User == nil
}

func normalizedSettingsList(values []string) []string {
	result := make([]string, 0, len(values))
	seen := make(map[string]struct{}, len(values))
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value == "" {
			continue
		}
		if _, ok := seen[value]; ok {
			continue
		}
		seen[value] = struct{}{}
		result = append(result, value)
	}
	return result
}
