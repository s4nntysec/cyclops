package storage

import (
	"context"
	"encoding/json"
	"reflect"
	"testing"
)

func TestAppSettingsLifecycle(t *testing.T) {
	s, ctx := newStore(t), context.Background()

	got, err := s.GetAppSettings(ctx)
	if err != nil || got != nil {
		t.Fatalf("GetAppSettings before save = %v, %v; want nil, nil", got, err)
	}

	settings := &AppSettings{
		SIEMConfig:    json.RawMessage(`{"base_url":"https://siem.example","timeout_seconds":15}`),
		OpenAEVConfig: json.RawMessage(`{"base_url":"https://openaev.example"}`),
		ScopeConfig:   json.RawMessage(`{"canary_hosts":["canary-01"]}`),
		UpdatedBy:     "admin",
	}
	if err := s.SaveAppSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}

	got, err = s.GetAppSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if got == nil || got.UpdatedBy != "admin" || got.UpdatedAt.IsZero() {
		t.Fatalf("GetAppSettings = %+v; want saved settings metadata", got)
	}
	for name, pair := range map[string][2]json.RawMessage{
		"SIEM":    {settings.SIEMConfig, got.SIEMConfig},
		"OpenAEV": {settings.OpenAEVConfig, got.OpenAEVConfig},
		"scope":   {settings.ScopeConfig, got.ScopeConfig},
	} {
		var want, actual any
		if err := json.Unmarshal(pair[0], &want); err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(pair[1], &actual); err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(actual, want) {
			t.Errorf("%s config = %s; want %s", name, pair[1], pair[0])
		}
	}

	if err := s.SaveAppSettings(ctx, &AppSettings{UpdatedBy: "operator"}); err != nil {
		t.Fatal(err)
	}
	got, err = s.GetAppSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if string(got.SIEMConfig) != `{}` || string(got.OpenAEVConfig) != `{}` || string(got.ScopeConfig) != `{}` {
		t.Errorf("empty config fields = %s, %s, %s; want {}", got.SIEMConfig, got.OpenAEVConfig, got.ScopeConfig)
	}
	if got.UpdatedBy != "operator" {
		t.Errorf("UpdatedBy = %q; want operator", got.UpdatedBy)
	}
}
