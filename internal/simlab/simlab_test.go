package simlab_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/soow-sigma/cyclops/internal/catalog"
	"github.com/soow-sigma/cyclops/internal/config"
	"github.com/soow-sigma/cyclops/internal/openaev"
	"github.com/soow-sigma/cyclops/internal/siem"
	"github.com/soow-sigma/cyclops/internal/simlab"
)

var labScope = config.ScopeConfig{CanaryHosts: []string{"canary-01", "canary-02", "canary-linux-01"}, CanaryUsers: []string{"synthetic-01"}}

func newLab(t *testing.T, cfg simlab.Config) (*simlab.Lab, string, string) {
	t.Helper()
	lab := simlab.New(cfg)
	oaev := httptest.NewServer(lab.OpenAEVHandler())
	t.Cleanup(oaev.Close)
	siemSrv := httptest.NewServer(lab.SIEMHandler())
	t.Cleanup(siemSrv.Close)
	t.Cleanup(func() { _ = lab.Close() })
	return lab, oaev.URL, siemSrv.URL
}

func openaevClient(base, token string) *openaev.Client {
	return openaev.New(
		config.OpenAEVConfig{BaseURL: base, APIKey: token, TimeoutSeconds: 5, MaxRetries: 0},
		labScope,
		openaev.WithRetryWait(time.Millisecond),
		openaev.WithContractResolver(func(id string) (string, bool) {
			for _, in := range simlab.DefaultInjects() {
				if in.ID == id {
					return in.ContractID, true
				}
			}
			return "", false
		}),
	)
}

func siemClient(base string) *siem.Client {
	return siem.New(
		config.SIEMConfig{BaseURL: base, Username: simlab.DefaultSIEMUser, Password: simlab.DefaultSIEMPassword, TimeoutSeconds: 5},
		siem.WithRetries(0),
		siem.WithPolling(time.Millisecond, time.Second),
	)
}

func testCfg() simlab.Config {
	cfg := simlab.DefaultConfig()
	cfg.CompletionDelay = 15 * time.Millisecond
	cfg.SeedAmbientNoise = false
	return cfg
}

func TestLabCatalogMatchesSimulator(t *testing.T) {
	cat, err := catalog.Load(filepath.Join("..", "..", "lab", "injects.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	if problems := cat.Validate(); len(problems) > 0 {
		t.Fatalf("lab catalog invalid: %v", problems)
	}
	injects := simlab.DefaultInjects()
	if len(cat.All()) != len(injects) {
		t.Fatalf("catalog has %d injects, simulator has %d", len(cat.All()), len(injects))
	}
	byID := map[string]simlab.Inject{}
	for _, in := range injects {
		byID[in.ID] = in
	}
	for _, spec := range cat.All() {
		in, ok := byID[spec.ID]
		if !ok {
			t.Errorf("catalog inject %q missing from simulator", spec.ID)
			continue
		}
		if spec.InjectorContractID != in.ContractID {
			t.Errorf("%s: contract %q != simulator %q", spec.ID, spec.InjectorContractID, in.ContractID)
		}
		if spec.Platform != in.Platform {
			t.Errorf("%s: platform %q != simulator %q", spec.ID, spec.Platform, in.Platform)
		}
		if strings.Join(spec.ExpectedEventIDs, ",") != strings.Join(in.ExpectedEventIDs, ",") {
			t.Errorf("%s: expected events %v != simulator %v", spec.ID, spec.ExpectedEventIDs, in.ExpectedEventIDs)
		}
		delete(byID, spec.ID)
	}
	for id := range byID {
		t.Errorf("simulator inject %q missing from lab catalog", id)
	}
}

func TestOpenAEVFlowWithProductionClient(t *testing.T) {
	_, oaevURL, _ := newLab(t, testCfg())
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	c := openaevClient(oaevURL, simlab.DefaultOpenAEVToken)
	contracts, err := c.ListInjects(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(contracts) != len(simlab.DefaultInjects())+1 {
		t.Fatalf("got %d contracts, want %d", len(contracts), len(simlab.DefaultInjects())+1)
	}
	if ok, err := c.ContractExists(ctx, "a0000000-0000-4000-8000-000000000001"); err != nil || !ok {
		t.Fatalf("known contract: ok=%v err=%v", ok, err)
	}
	if ok, err := c.ContractExists(ctx, "11111111-1111-1111-1111-111111111111"); err != nil || ok {
		t.Fatalf("unknown contract: ok=%v err=%v", ok, err)
	}
	list, err := c.ListContracts(ctx)
	if err != nil || len(list) != len(simlab.DefaultInjects())+1 {
		t.Fatalf("ListContracts: %d err=%v", len(list), err)
	}
	for _, ct := range list {
		if !ct.Executable || ct.Label == "" {
			t.Errorf("contract %+v not executable/labelled", ct)
		}
	}
	if platform, err := c.HostPlatform(ctx, "canary-01"); err != nil || platform != "windows" {
		t.Fatalf("HostPlatform canary-01 = %q, %v", platform, err)
	}
	if platform, err := c.HostPlatform(ctx, "canary-linux-01"); err != nil || platform != "linux" {
		t.Fatalf("HostPlatform canary-linux-01 = %q, %v", platform, err)
	}

	fired, err := c.FireInject(ctx, "psh-encodedcmd", "canary-01", nil, "camp-1", false, nil)
	if err != nil {
		t.Fatal(err)
	}
	atomicID, _ := fired.Raw["atomic_testing_id"].(string)
	if atomicID == "" {
		t.Fatalf("no atomic_testing_id in %v", fired.Raw)
	}
	res, err := c.WaitForCompletion(ctx, "camp-1", time.Second, time.Millisecond)
	if err != nil || res.Status != openaev.StatusCompleted {
		t.Fatalf("WaitForCompletion: %+v err=%v", res, err)
	}
	if res.StartedAt == nil || res.CompletedAt == nil {
		t.Errorf("missing timestamps: %+v", res)
	}

	spec := openaev.CollectorSpec{ID: "c0000000-0000-4000-8000-000000000001", Name: "CyclOps",
		Type: "cyclops-fortisiem", Platform: "SIEM", Answers: []string{openaev.ExpectationLogging}}
	if err := c.RegisterCollector(ctx, spec); err != nil {
		t.Fatal(err)
	}
	pending, err := c.PendingExpectations(ctx, spec, atomicID)
	if err != nil {
		t.Fatal(err)
	}
	if len(pending) != 1 || pending[0].Type != openaev.ExpectationLogging {
		t.Fatalf("pending expectations = %+v", pending)
	}
	if err := c.AnswerExpectation(ctx, spec, pending[0].ID, true, map[string]string{"cyclops_verdict": "detected"}); err != nil {
		t.Fatal(err)
	}
	if again, err := c.PendingExpectations(ctx, spec, atomicID); err != nil || len(again) != 0 {
		t.Fatalf("pending after answer = %+v, %v", again, err)
	}
	if err := c.AnswerExpectation(ctx, spec, pending[0].ID, true, nil); err == nil {
		t.Error("answering the same expectation twice must fail")
	}

	// Wrong token must be rejected by the simulated OpenAEV.
	bad := openaevClient(oaevURL, "wrong-token")
	if _, err := bad.ListInjects(ctx); err == nil {
		t.Error("expected unauthorized error with wrong token")
	}
}

func TestSIEMFlowAndDetectionProfilesWithProductionClient(t *testing.T) {
	_, oaevURL, siemURL := newLab(t, testCfg())
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	oaev := openaevClient(oaevURL, simlab.DefaultOpenAEVToken)
	si := siemClient(siemURL)

	before := time.Now().UTC().Add(-time.Second)

	// Detected profile: psh-encodedcmd emits both expected events plus the implant marker.
	if _, err := oaev.FireInject(ctx, "psh-encodedcmd", "canary-01", nil, "camp-detected", false, nil); err != nil {
		t.Fatal(err)
	}
	res, err := oaev.WaitForCompletion(ctx, "camp-detected", time.Second, time.Millisecond)
	if err != nil || res.Status != openaev.StatusCompleted {
		t.Fatalf("wait: %+v %v", res, err)
	}
	atomicID, _ := res.Raw["atomic_testing_id"].(string)
	marker, _ := openaev.ImplantMarker(atomicID)
	q, err := si.QueryEvents(ctx, "canary-01", []string{"4104", "4688"}, before, time.Now().UTC().Add(time.Second), 100)
	if err != nil {
		t.Fatal(err)
	}
	if len(q.Events) != 2 {
		t.Fatalf("detected query got %d events: %+v", len(q.Events), q.Events)
	}
	got := map[string]bool{}
	for _, ev := range q.Events {
		got[ev.EventID] = true
		if !strings.Contains(ev.Raw["rawEventMsg"].(string), marker) {
			t.Errorf("event %s lacks marker %q: %v", ev.EventID, marker, ev.Raw)
		}
		if ev.Host != "canary-01" {
			t.Errorf("event host = %q", ev.Host)
		}
	}
	if !got["4104"] || !got["4688"] {
		t.Errorf("found ids = %v", got)
	}

	// Miss profile: win-local-accounts emits nothing -> zero events.
	if _, err := oaev.FireInject(ctx, "win-local-accounts", "canary-02", nil, "camp-miss", false, nil); err != nil {
		t.Fatal(err)
	}
	t0 := time.Now().UTC().Add(-time.Second)
	if res, err := oaev.WaitForCompletion(ctx, "camp-miss", time.Second, time.Millisecond); err != nil || res.Status != openaev.StatusCompleted {
		t.Fatalf("wait miss: %+v %v", res, err)
	}
	q, err = si.QueryEvents(ctx, "canary-02", []string{"4688", "1"}, t0, time.Now().UTC().Add(time.Second), 100)
	if err != nil {
		t.Fatal(err)
	}
	if len(q.Events) != 0 {
		t.Fatalf("miss profile returned events: %+v", q.Events)
	}

	// Partial profile: proc-inject-remote emits only "10".
	if _, err := oaev.FireInject(ctx, "proc-inject-remote", "canary-01", nil, "camp-partial", false, nil); err != nil {
		t.Fatal(err)
	}
	t0 = time.Now().UTC().Add(-time.Second)
	if _, err := oaev.WaitForCompletion(ctx, "camp-partial", time.Second, time.Millisecond); err != nil {
		t.Fatal(err)
	}
	q, err = si.QueryEvents(ctx, "canary-01", []string{"10", "7"}, t0, time.Now().UTC().Add(time.Second), 100)
	if err != nil {
		t.Fatal(err)
	}
	if len(q.Events) != 1 || q.Events[0].EventID != "10" {
		t.Fatalf("partial profile events = %+v", q.Events)
	}

	// Wrong SIEM credentials map to ErrAuth.
	bad := siem.New(config.SIEMConfig{BaseURL: siemURL, Username: "lab", Password: "wrong", TimeoutSeconds: 5},
		siem.WithRetries(0), siem.WithPolling(time.Millisecond, 100*time.Millisecond))
	if _, err := bad.QueryEvents(ctx, "canary-01", []string{"4688"}, before, time.Now().UTC(), 10); !errors.Is(err, siem.ErrAuth) {
		t.Errorf("wrong SIEM password err = %v (want ErrAuth)", err)
	}
}

func TestAmbientNoiseIsOutsideCampaignWindow(t *testing.T) {
	cfg := simlab.DefaultConfig()
	cfg.SeedAmbientNoise = true
	_, oaevURL, siemURL := newLab(t, cfg)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	si := siemClient(siemURL)
	now := time.Now().UTC()
	recent, err := si.QueryEvents(ctx, "canary-01", []string{"4688", "1"}, now.Add(-time.Minute), now.Add(time.Minute), 100)
	if err != nil {
		t.Fatal(err)
	}
	if len(recent.Events) != 0 {
		t.Fatalf("ambient noise leaked into recent window: %+v", recent.Events)
	}
	wide, err := si.QueryEvents(ctx, "canary-01", []string{"4688", "1"}, now.Add(-time.Hour), now.Add(time.Minute), 100)
	if err != nil {
		t.Fatal(err)
	}
	if len(wide.Events) < 2 {
		t.Fatalf("ambient noise not visible in wide window: %+v", wide.Events)
	}
	// Control endpoints expose state.
	stateResp, err := http.Get(oaevURL + "/__lab/state")
	if err != nil {
		t.Fatal(err)
	}
	defer stateResp.Body.Close()
	var state map[string]any
	if err := json.NewDecoder(stateResp.Body).Decode(&state); err != nil {
		t.Fatal(err)
	}
	if state["service"] != "simlab" || state["profiles"] == nil {
		t.Errorf("unexpected state: %v", state)
	}
}

func TestManualEventEndpoint(t *testing.T) {
	cfg := testCfg()
	_, oaevURL, _ := newLab(t, cfg)
	body := `{"host":"canary-01","event_id":"4688","timestamp":"2026-01-02T03:04:05Z","raw":"manual event"}`
	resp, err := http.Post(oaevURL+"/__lab/events", "application/json", bytes.NewBufferString(body))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("status = %d", resp.StatusCode)
	}
	bad, err := http.Post(oaevURL+"/__lab/events", "application/json", bytes.NewBufferString(`{}`))
	if err != nil {
		t.Fatal(err)
	}
	defer bad.Body.Close()
	if bad.StatusCode != http.StatusBadRequest {
		t.Errorf("empty manual event status = %d", bad.StatusCode)
	}
}
