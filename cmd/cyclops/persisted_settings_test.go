package main

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/soow-sigma/cyclops/internal/config"
	"github.com/soow-sigma/cyclops/internal/storage"
)

func validStartupConfig() *config.Config {
	return &config.Config{
		DB:      config.DBConfig{URL: "postgres://localhost/cyclops", PoolSize: 5},
		OpenAEV: config.OpenAEVConfig{BaseURL: "https://old-openaev.example", APIKey: "old-key"},
		SIEM:    config.SIEMConfig{BaseURL: "https://old-siem.example", Username: "old-user", Password: "old-password"},
		Scope:   config.ScopeConfig{CanaryHosts: []string{"old-host"}, MaxEventsPerCampaign: 1000},
		Server:  config.ServerConfig{Port: 8080, JWTSecret: strings.Repeat("s", 32)},
		Autonomous: config.AutonomousConfig{
			MaxGeneratedInjects: 5, MaxScriptBytes: 16384, MaxTimeoutSeconds: 120,
		},
		Secrets: config.SecretBackendEnv,
	}
}

func TestApplyPersistedAppSettingsOverridesDeploymentConfig(t *testing.T) {
	cfg := validStartupConfig()
	openaev, err := json.Marshal(config.OpenAEVConfig{
		BaseURL: "https://new-openaev.example", APIKey: "new-key", TimeoutSeconds: 45,
	})
	if err != nil {
		t.Fatal(err)
	}
	siem, err := json.Marshal(config.SIEMConfig{
		BaseURL: "https://new-siem.example", Username: "new-user", Password: "new-password",
	})
	if err != nil {
		t.Fatal(err)
	}
	scope, err := json.Marshal(config.ScopeConfig{
		CanaryHosts: []string{"new-host"}, MaxEventsPerCampaign: 500,
	})
	if err != nil {
		t.Fatal(err)
	}

	if err := applyPersistedAppSettings(cfg, &storage.AppSettings{
		OpenAEVConfig: openaev, SIEMConfig: siem, ScopeConfig: scope,
	}); err != nil {
		t.Fatal(err)
	}
	if cfg.OpenAEV.BaseURL != "https://new-openaev.example" || cfg.OpenAEV.APIKey != "new-key" ||
		cfg.SIEM.Username != "new-user" || cfg.SIEM.Password != "new-password" ||
		len(cfg.Scope.CanaryHosts) != 1 || cfg.Scope.CanaryHosts[0] != "new-host" {
		t.Fatalf("persisted settings not applied: %+v", cfg)
	}
}

func TestApplyPersistedAppSettingsRejectsInvalidEffectiveConfig(t *testing.T) {
	cfg := validStartupConfig()
	if err := applyPersistedAppSettings(cfg, &storage.AppSettings{
		ScopeConfig: json.RawMessage(`{"canary_hosts":[]}`),
	}); err == nil {
		t.Fatal("empty persisted scope was accepted")
	}
	if err := applyPersistedAppSettings(validStartupConfig(), &storage.AppSettings{
		ScopeConfig: json.RawMessage(`null`),
	}); err == nil {
		t.Fatal("non-object persisted settings were accepted")
	}
}
