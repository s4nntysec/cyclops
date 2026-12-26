// Package simlab is a local, in-memory simulator of the two integrations
// CyclOps talks to: OpenAEV (ThreatOps) and FortiSIEM.
//
// It is a development/testing lab, not a real execution platform:
//
//   - OpenAEV side: injector contracts, canary endpoints, atomic testings
//     (create/launch/status), collector registration and expectations.
//   - FortiSIEM side: the asynchronous XML event-query flow
//     (eventQuery -> progress -> events), authenticated with basic auth.
//
// When an inject is launched the simulator "completes" it after a short delay
// and emits synthetic SIEM events according to a fixed per-inject detection
// profile (detected/partial/miss). Nothing is executed on any host and no real
// detection rule is evaluated; the goal is to exercise the full CyclOps flow
// (orchestration, detector correlation, gaps, Sigma drafts, retest) end to end.
package simlab

import (
	"encoding/json"
	"encoding/xml"
	"fmt"
	"html"
	"io"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/soow-sigma/cyclops/internal/openaev"
)

// Default credentials accepted by the simulated services.
const (
	DefaultOpenAEVToken = "lab-openaev-token"
	DefaultSIEMUser     = "lab"
	DefaultSIEMPassword = "lab"
	// DefaultCommandContractID is the parametrized command contract used by
	// autonomous missions (inject_content: interpreter/command/timeout/cleanup).
	DefaultCommandContractID = "a0000000-0000-4000-8000-000000000012"
)

// Host is a simulated canary endpoint known to OpenAEV.
type Host struct {
	AssetID  string `json:"asset_id"`
	Hostname string `json:"hostname"`
	Platform string `json:"platform"` // windows|linux
}

// Inject is a simulated injector contract and its SIEM detection profile.
// EmitEventIDs is the subset of ExpectedEventIDs that the simulated SIEM will
// report as observed (empty -> miss; all -> detected; some -> partial).
type Inject struct {
	ID               string   `json:"inject_id"`
	ContractID       string   `json:"injector_contract_id"`
	Label            string   `json:"label"`
	Platform         string   `json:"platform"`
	ExpectedEventIDs []string `json:"expected_event_ids"`
	EmitEventIDs     []string `json:"emit_event_ids"`
	// Fail makes the atomic testing end in ERROR (CyclOps verdict inconclusive).
	Fail bool `json:"fail,omitempty"`
	// CommandContract marks a parametrized command contract: its atomic
	// testings carry inject_content and synthesize events from the command.
	CommandContract bool `json:"command_contract,omitempty"`
}

// Outcome returns the expected CyclOps verdict for this inject profile.
func (in Inject) Outcome() string {
	if in.Fail {
		return "error"
	}
	if len(in.EmitEventIDs) == 0 {
		return "miss"
	}
	if len(in.EmitEventIDs) < len(in.ExpectedEventIDs) {
		return "partial"
	}
	return "detected"
}

// Config configures a Lab instance. Zero values fall back to defaults.
type Config struct {
	OpenAEVToken     string
	SIEMUser         string
	SIEMPassword     string
	Hosts            []Host
	Injects          []Inject
	CompletionDelay  time.Duration // launch -> terminal status (default 750ms)
	Now              func() time.Time
	SeedAmbientNoise bool
	// CommandContractID exposes a parametrized command contract that accepts
	// inject_content (interpreter, command, timeout_seconds, cleanup_command).
	CommandContractID string
}

// CommandContent is the inject_content accepted by the simulated command contract.
type CommandContent struct {
	Interpreter    string `json:"interpreter"`
	Command        string `json:"command"`
	TimeoutSeconds int    `json:"timeout_seconds,omitempty"`
	CleanupCommand string `json:"cleanup_command,omitempty"`
}

// DefaultConfig returns the standard lab profile matching lab/injects.yaml.
func DefaultConfig() Config {
	return Config{
		OpenAEVToken:    DefaultOpenAEVToken,
		SIEMUser:        DefaultSIEMUser,
		SIEMPassword:    DefaultSIEMPassword,
		Hosts:           DefaultHosts(),
		Injects:         DefaultInjects(),
		CompletionDelay: 750 * time.Millisecond,
		// Pre-existing noise (before any campaign) proves the correlator only
		// counts events inside [T0, T0+window].
		SeedAmbientNoise:  true,
		CommandContractID: DefaultCommandContractID,
	}
}

// DefaultHosts are the canary assets used by the lab catalog.
func DefaultHosts() []Host {
	return []Host{
		{AssetID: "b0000000-0000-4000-8000-000000000001", Hostname: "canary-01", Platform: "windows"},
		{AssetID: "b0000000-0000-4000-8000-000000000002", Hostname: "canary-02", Platform: "windows"},
		{AssetID: "b0000000-0000-4000-8000-000000000003", Hostname: "canary-linux-01", Platform: "linux"},
	}
}

// DefaultInjects mirrors lab/injects.yaml, including the fixed contract UUIDs.
// Profile: 5 detected, 3 partial, 3 miss (enough gaps to draft Sigma rules).
func DefaultInjects() []Inject {
	return []Inject{
		{ID: "psh-encodedcmd", ContractID: "a0000000-0000-4000-8000-000000000001",
			Label: "PowerShell EncodedCommand (lab)", Platform: "windows",
			ExpectedEventIDs: []string{"4104", "4688"}, EmitEventIDs: []string{"4104", "4688"}},
		{ID: "proc-inject-remote", ContractID: "a0000000-0000-4000-8000-000000000002",
			Label: "Remote Process Injection (lab)", Platform: "windows",
			ExpectedEventIDs: []string{"10", "7"}, EmitEventIDs: []string{"10"}},
		{ID: "win-whoami", ContractID: "a0000000-0000-4000-8000-000000000003",
			Label: "Whoami Discovery (lab)", Platform: "windows",
			ExpectedEventIDs: []string{"4688", "1"}, EmitEventIDs: []string{"4688", "1"}},
		{ID: "win-local-accounts", ContractID: "a0000000-0000-4000-8000-000000000004",
			Label: "Local Account Discovery (lab)", Platform: "windows",
			ExpectedEventIDs: []string{"4688", "1"}, EmitEventIDs: []string{}},
		{ID: "win-system-info", ContractID: "a0000000-0000-4000-8000-000000000005",
			Label: "System Information Discovery (lab)", Platform: "windows",
			ExpectedEventIDs: []string{"4688", "1"}, EmitEventIDs: []string{"4688", "1"}},
		{ID: "win-process-list", ContractID: "a0000000-0000-4000-8000-000000000006",
			Label: "Process Discovery (lab)", Platform: "windows",
			ExpectedEventIDs: []string{"4688", "1"}, EmitEventIDs: []string{"4688"}},
		{ID: "linux-local-accounts", ContractID: "a0000000-0000-4000-8000-000000000007",
			Label: "Linux Local Account Discovery (lab)", Platform: "linux",
			ExpectedEventIDs: []string{"execve", "open"}, EmitEventIDs: []string{"execve", "open"}},
		{ID: "win-schtask-create", ContractID: "a0000000-0000-4000-8000-000000000008",
			Label: "Scheduled Task Creation (lab)", Platform: "windows",
			ExpectedEventIDs: []string{"4698", "4688"}, EmitEventIDs: []string{}},
		{ID: "win-runkey", ContractID: "a0000000-0000-4000-8000-000000000009",
			Label: "Registry Run Key (lab)", Platform: "windows",
			ExpectedEventIDs: []string{"4657", "13"}, EmitEventIDs: []string{"4657"}},
		{ID: "linux-bash-history", ContractID: "a0000000-0000-4000-8000-000000000010",
			Label: "Bash History Read (lab)", Platform: "linux",
			ExpectedEventIDs: []string{"execve", "open"}, EmitEventIDs: []string{}},
		{ID: "linux-shadow-read", ContractID: "a0000000-0000-4000-8000-000000000011",
			Label: "Shadow File Read (lab)", Platform: "linux",
			ExpectedEventIDs: []string{"execve", "open"}, EmitEventIDs: []string{"execve", "open"}},
	}
}

// Atomic is one simulated atomic testing.
type Atomic struct {
	ID           string
	InjectID     string
	ContractID   string
	AssetID      string
	Host         string
	CreatedAt    time.Time
	LaunchedAt   *time.Time
	CompletedAt  *time.Time
	Status       string // DRAFT, QUEUING, EXECUTING, EXECUTED, ERROR
	Finalized    bool
	Expectation  string
	CampaignHint string
	// Generated is true for the parametrized command contract.
	Generated bool
	Content   CommandContent
}

// Expectation is a simulated OpenAEV expectation for a collector.
type Expectation struct {
	ID         string
	Type       string
	InjectID   string
	AssetID    string
	Answered   bool
	Success    bool
	Metadata   map[string]string
	AnsweredAt *time.Time
	Collector  string
}

// Event is one synthetic SIEM event.
type Event struct {
	EventID   string    `json:"event_id"`
	EventType string    `json:"event_type"`
	Host      string    `json:"host"`
	User      string    `json:"user"`
	Timestamp time.Time `json:"timestamp"`
	Raw       string    `json:"raw"`
}

// Lab holds the in-memory state of both simulated services.
type Lab struct {
	cfg Config
	now func() time.Time

	mu           sync.Mutex
	hosts        map[string]Host // by asset id
	hostOrder    []string
	injects      map[string]Inject // by contract id
	injectByID   map[string]Inject // by inject id
	injectOrder  []string
	atomics      map[string]*Atomic
	atomicOrder  []string
	exps         map[string]*Expectation
	expOrder     []string
	collectors   map[string]string // collector id -> name
	events       []Event
	queries      map[string][]Event
	queryOrder   []string
	atomicSeq    int
	expSeq       int
	querySeq     int
	completionDl time.Duration
}

// New builds a Lab with the given configuration.
func New(cfg Config) *Lab {
	if cfg.OpenAEVToken == "" {
		cfg.OpenAEVToken = DefaultOpenAEVToken
	}
	if cfg.SIEMUser == "" {
		cfg.SIEMUser = DefaultSIEMUser
	}
	if cfg.SIEMPassword == "" {
		cfg.SIEMPassword = DefaultSIEMPassword
	}
	if len(cfg.Hosts) == 0 {
		cfg.Hosts = DefaultHosts()
	}
	if len(cfg.Injects) == 0 {
		cfg.Injects = DefaultInjects()
	}
	if cfg.CompletionDelay <= 0 {
		cfg.CompletionDelay = 750 * time.Millisecond
	}
	if cfg.CommandContractID == "" {
		cfg.CommandContractID = DefaultCommandContractID
	}
	now := cfg.Now
	if now == nil {
		now = func() time.Time { return time.Now().UTC() }
	}
	l := &Lab{
		cfg: cfg, now: now, completionDl: cfg.CompletionDelay,
		hosts: map[string]Host{}, injects: map[string]Inject{}, injectByID: map[string]Inject{},
		atomics: map[string]*Atomic{}, exps: map[string]*Expectation{}, collectors: map[string]string{},
		queries: map[string][]Event{},
	}
	for _, h := range cfg.Hosts {
		l.hosts[h.AssetID] = h
		l.hostOrder = append(l.hostOrder, h.AssetID)
	}
	for _, in := range cfg.Injects {
		l.injects[in.ContractID] = in
		l.injectByID[in.ID] = in
		l.injectOrder = append(l.injectOrder, in.ContractID)
	}
	if cfg.SeedAmbientNoise {
		// Ambient events before any campaign: valid hosts and event IDs, but
		// far outside every campaign window, so they must never count.
		for _, h := range cfg.Hosts {
			ts := now().Add(-10 * time.Minute)
			l.events = append(l.events,
				Event{EventID: "4688", EventType: "Win-Security-4688", Host: h.Hostname,
					User: "ambient", Timestamp: ts, Raw: "ambient process creation before campaign"},
				Event{EventID: "1", EventType: "Win-Sysmon-1-ProcessCreate", Host: h.Hostname,
					User: "ambient", Timestamp: ts.Add(time.Second), Raw: "ambient sysmon process creation before campaign"})
		}
	}
	return l
}

// OpenAEVHandler returns the simulated OpenAEV HTTP API (including /__lab/ control endpoints).
func (l *Lab) OpenAEVHandler() http.Handler {
	api := http.NewServeMux()
	api.HandleFunc("GET /api/injector_contracts", l.handleListContracts)
	api.HandleFunc("GET /api/injector_contracts/{id}", l.handleGetContract)
	api.HandleFunc("GET /api/endpoints", l.handleListEndpoints)
	api.HandleFunc("POST /api/atomic-testings", l.handleCreateAtomic)
	api.HandleFunc("POST /api/atomic-testings/{id}/launch", l.handleLaunchAtomic)
	api.HandleFunc("GET /api/atomic-testings/{id}", l.handleGetAtomic)
	api.HandleFunc("POST /api/atomic-testings/{id}/cancel", l.handleCancelAtomic)
	api.HandleFunc("POST /api/collectors", l.handleRegisterCollector)
	api.HandleFunc("GET /api/injects/expectations/{source}", l.handlePendingExpectations)
	api.HandleFunc("PUT /api/injects/expectations/{id}", l.handleAnswerExpectation)

	root := http.NewServeMux()
	root.HandleFunc("GET /__lab/state", l.handleLabState)
	root.HandleFunc("POST /__lab/reset", l.handleLabReset)
	root.HandleFunc("GET /__lab/events", l.handleLabEvents)
	root.HandleFunc("POST /__lab/events", l.handleLabAddEvent)
	root.Handle("/", l.requireOpenAEV(api))
	return root
}

// SIEMHandler returns the simulated FortiSIEM query HTTP API.
func (l *Lab) SIEMHandler() http.Handler {
	api := http.NewServeMux()
	api.HandleFunc("POST /phoenix/rest/query/eventQuery", l.handleSIEMSubmit)
	api.HandleFunc("GET /phoenix/rest/query/progress/{qid}", l.handleSIEMProgress)
	api.HandleFunc("GET /phoenix/rest/query/events/{qid}/{offset}/{count}", l.handleSIEMEvents)
	return l.requireSIEM(api)
}

func (l *Lab) requireOpenAEV(next http.Handler) http.Handler {
	want := "Bearer " + l.cfg.OpenAEVToken
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != want {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"message": "invalid or missing API token"})
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (l *Lab) requireSIEM(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, p, ok := r.BasicAuth()
		if !ok || u != l.cfg.SIEMUser || p != l.cfg.SIEMPassword {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = io.WriteString(w, "unauthorized")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

// ---- OpenAEV API ----

func (l *Lab) handleListContracts(w http.ResponseWriter, _ *http.Request) {
	l.mu.Lock()
	defer l.mu.Unlock()
	out := make([]map[string]any, 0, len(l.injectOrder)+1)
	for _, cid := range l.injectOrder {
		in := l.injects[cid]
		out = append(out, map[string]any{
			"injector_contract_id":          in.ContractID,
			"injector_contract_external_id": in.ID,
		})
	}
	if l.cfg.CommandContractID != "" {
		out = append(out, map[string]any{
			"injector_contract_id":          l.cfg.CommandContractID,
			"injector_contract_external_id": "cyclops-autonomous-command",
		})
	}
	writeJSON(w, http.StatusOK, out)
}

func (l *Lab) handleGetContract(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if id == l.cfg.CommandContractID {
		writeJSON(w, http.StatusOK, map[string]any{
			"injector_contract_id":            l.cfg.CommandContractID,
			"injector_contract_external_id":   "cyclops-autonomous-command",
			"injector_contract_labels":        map[string]string{"en": "CyclOps Autonomous Command (lab)"},
			"injector_contract_platforms":     []string{"windows", "linux", "macos"},
			"injector_contract_injector_type": "openaev_implant",
			"injector_contract_payload":       map[string]any{"contract": "cyclops-autonomous-command"},
		})
		return
	}
	l.mu.Lock()
	in, ok := l.injects[id]
	l.mu.Unlock()
	if !ok {
		writeJSON(w, http.StatusNotFound, map[string]any{"message": "contract not found"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"injector_contract_id":            in.ContractID,
		"injector_contract_external_id":   in.ID,
		"injector_contract_labels":        map[string]string{"en": in.Label},
		"injector_contract_platforms":     []string{in.Platform},
		"injector_contract_injector_type": "openaev_implant",
		"injector_contract_payload":       map[string]any{"contract": in.ID},
	})
}

func (l *Lab) handleListEndpoints(w http.ResponseWriter, _ *http.Request) {
	l.mu.Lock()
	defer l.mu.Unlock()
	out := make([]map[string]any, 0, len(l.hostOrder))
	for _, aid := range l.hostOrder {
		h := l.hosts[aid]
		out = append(out, map[string]any{
			"asset_id":            h.AssetID,
			"asset_name":          h.Hostname,
			"endpoint_hostname":   h.Hostname,
			"endpoint_platform":   h.Platform,
			"endpoint_is_primary": true,
		})
	}
	writeJSON(w, http.StatusOK, out)
}

func (l *Lab) handleCreateAtomic(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Title    string          `json:"inject_title"`
		Contract json.RawMessage `json:"inject_injector_contract"`
		Content  json.RawMessage `json:"inject_content"`
		Assets   []string        `json:"inject_assets"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"message": "invalid JSON body"})
		return
	}
	contractID := contractIDFromRaw(req.Contract)
	if contractID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"message": "missing inject_injector_contract"})
		return
	}
	if len(req.Assets) != 1 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"message": "expected exactly one inject asset"})
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	h, ok := l.hosts[req.Assets[0]]
	if !ok {
		writeJSON(w, http.StatusBadRequest, map[string]any{"message": "unknown asset"})
		return
	}
	var in Inject
	generated := contractID == l.cfg.CommandContractID
	var content CommandContent
	if generated {
		if len(req.Content) == 0 {
			writeJSON(w, http.StatusBadRequest, map[string]any{"message": "command contract requires inject_content"})
			return
		}
		if err := json.Unmarshal(req.Content, &content); err != nil || strings.TrimSpace(content.Command) == "" || strings.TrimSpace(content.Interpreter) == "" {
			writeJSON(w, http.StatusBadRequest, map[string]any{"message": "inject_content requires interpreter and command"})
			return
		}
		if content.TimeoutSeconds <= 0 {
			content.TimeoutSeconds = 30
		}
		in = Inject{ID: "autonomous-" + content.Interpreter, ContractID: contractID, Label: "CyclOps Autonomous Command",
			Platform: h.Platform}
	} else {
		in, ok = l.injects[contractID]
		if !ok {
			writeJSON(w, http.StatusBadRequest, map[string]any{"message": "unknown injector contract"})
			return
		}
	}
	l.atomicSeq++
	id := fmt.Sprintf("lab-at-%08d", l.atomicSeq)
	now := l.now()
	a := &Atomic{ID: id, InjectID: in.ID, ContractID: contractID, AssetID: h.AssetID,
		Host: h.Hostname, CreatedAt: now, Status: "QUEUING", Generated: generated, Content: content}
	if generated {
		a.InjectID = id // generated inject identity is per execution in the lab
	}
	l.atomics[id] = a
	l.atomicOrder = append(l.atomicOrder, id)
	// One LOGGING expectation per inject, answered later by the collector.
	l.expSeq++
	eid := fmt.Sprintf("lab-exp-%08d", l.expSeq)
	l.exps[eid] = &Expectation{ID: eid, Type: openaev.ExpectationLogging, InjectID: id, AssetID: h.AssetID}
	l.expOrder = append(l.expOrder, eid)
	a.Expectation = eid
	writeJSON(w, http.StatusOK, map[string]any{"inject_id": id, "inject_title": req.Title})
}

func contractIDFromRaw(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		return s
	}
	var obj struct {
		ID string `json:"injector_contract_id"`
	}
	if err := json.Unmarshal(raw, &obj); err == nil {
		return obj.ID
	}
	return ""
}

func (l *Lab) handleLaunchAtomic(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	l.mu.Lock()
	a, ok := l.atomics[id]
	if !ok {
		l.mu.Unlock()
		writeJSON(w, http.StatusNotFound, map[string]any{"message": "atomic testing not found"})
		return
	}
	if a.LaunchedAt == nil {
		now := l.now()
		a.LaunchedAt = &now
		a.Status = "EXECUTING"
	}
	l.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"inject_id": id, "status": "launched"})
}

func (l *Lab) handleCancelAtomic(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	l.mu.Lock()
	defer l.mu.Unlock()
	a, ok := l.atomics[id]
	if !ok {
		writeJSON(w, http.StatusNotFound, map[string]any{"message": "atomic testing not found"})
		return
	}
	if !a.Finalized {
		now := l.now()
		a.Finalized, a.CompletedAt, a.Status = true, &now, "ERROR"
	}
	writeJSON(w, http.StatusOK, map[string]any{"inject_id": id, "status": "cancelled"})
}

func (l *Lab) handleGetAtomic(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	l.mu.Lock()
	defer l.mu.Unlock()
	a, ok := l.atomics[id]
	if !ok {
		writeJSON(w, http.StatusNotFound, map[string]any{"message": "atomic testing not found"})
		return
	}
	l.finalizeLocked(a)
	doc := map[string]any{"inject_id": a.ID, "inject_injector_contract": a.ContractID}
	if a.LaunchedAt != nil {
		st := map[string]any{
			"status_name":        a.Status,
			"tracking_sent_date": a.LaunchedAt.Format(time.RFC3339),
		}
		if a.CompletedAt != nil {
			st["tracking_end_date"] = a.CompletedAt.Format(time.RFC3339)
		}
		doc["inject_status"] = st
	}
	writeJSON(w, http.StatusOK, doc)
}

// finalizeLocked transitions a launched atomic testing to its terminal status
// once CompletionDelay has elapsed and emits its synthetic SIEM events.
func (l *Lab) finalizeLocked(a *Atomic) {
	if a.Finalized || a.LaunchedAt == nil {
		return
	}
	now := l.now()
	finish := a.LaunchedAt.Add(l.completionDl)
	if now.Before(finish) {
		return
	}
	a.Finalized = true
	a.CompletedAt = &finish
	if a.Generated {
		l.finalizeGeneratedLocked(a, finish)
		return
	}
	in := l.injectByID[a.InjectID]
	if in.Fail {
		a.Status = "ERROR"
		return
	}
	a.Status = "EXECUTED"
	marker, _ := openaev.ImplantMarker(a.ID)
	for _, evID := range in.EmitEventIDs {
		ev := makeEvent(a.Host, in.ID, evID, marker, finish)
		l.events = append(l.events, ev)
	}
}

// finalizeGeneratedLocked synthesizes SIEM telemetry for a generated command.
// It is deterministic for the lab: a comment containing "simlab:miss" emits
// nothing, "simlab:partial" emits only the first event, "simlab:fail" ends in
// ERROR; otherwise the events match the interpreter/platform family.
func (l *Lab) finalizeGeneratedLocked(a *Atomic, finish time.Time) {
	cmd := a.Content.Command
	if strings.Contains(cmd, "simlab:fail") {
		a.Status = "ERROR"
		return
	}
	a.Status = "EXECUTED"
	var emit []string
	if !strings.Contains(cmd, "simlab:miss") {
		switch strings.ToLower(strings.TrimSpace(a.Content.Interpreter)) {
		case "powershell":
			emit = []string{"4104", "4688", "1"}
		case "cmd":
			emit = []string{"4688", "1"}
		case "python3":
			if h, ok := l.hosts[a.AssetID]; ok && h.Platform == "windows" {
				emit = []string{"4688", "1"}
			} else {
				emit = []string{"execve", "open"}
			}
		case "bash", "sh":
			emit = []string{"execve", "open"}
		}
		if strings.Contains(cmd, "simlab:partial") && len(emit) > 1 {
			emit = emit[:1]
		}
	}
	marker, _ := openaev.ImplantMarker(a.ID)
	for _, evID := range emit {
		l.events = append(l.events, makeEvent(a.Host, a.InjectID, evID, marker, finish))
	}
}

func makeEvent(host, injectID, eventID, marker string, ts time.Time) Event {
	eventType, _ := eventTypeFor(eventID)
	raw := fmt.Sprintf("simlab simulated %s on %s (event %s)", injectID, host, eventID)
	if marker != "" {
		raw = marker + " " + raw
	}
	return Event{EventID: eventID, EventType: eventType, Host: host, User: "synthetic-01",
		Timestamp: ts.UTC(), Raw: raw}
}

func eventTypeFor(eventID string) (eventType, winEventID string) {
	switch eventID {
	case "4104":
		return "Win-PowerShell-4104", "4104"
	case "4688":
		return "Win-Security-4688", "4688"
	case "4698":
		return "Win-Security-4698", "4698"
	case "4657":
		return "Win-Security-4657", "4657"
	case "1":
		return "Win-Sysmon-1-ProcessCreate", "1"
	case "7":
		return "Win-Sysmon-7-ImageLoad", "7"
	case "10":
		return "Win-Sysmon-10-ProcessAccess", "10"
	case "13":
		return "Win-Sysmon-13-RegistryEvent", "13"
	}
	if _, err := strconv.Atoi(eventID); err == nil {
		return "Win-Event-" + eventID, eventID
	}
	// Non-numeric (Linux/auditd) event ids: the correlator matches the token
	// inside eventType (case-sensitive).
	return "Linux-" + eventID, ""
}

func (l *Lab) handleRegisterCollector(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"message": "multipart form required"})
		return
	}
	raw := r.FormValue("input")
	if raw == "" {
		if f, _, err := r.FormFile("input"); err == nil {
			b, _ := io.ReadAll(io.LimitReader(f, 1<<20))
			_ = f.Close()
			raw = string(b)
		}
	}
	var in struct {
		ID   string `json:"collector_id"`
		Name string `json:"collector_name"`
	}
	if err := json.Unmarshal([]byte(raw), &in); err != nil || in.ID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"message": "invalid collector input"})
		return
	}
	l.mu.Lock()
	l.collectors[in.ID] = in.Name
	l.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"collector_id": in.ID, "collector_name": in.Name})
}

func (l *Lab) handlePendingExpectations(w http.ResponseWriter, r *http.Request) {
	l.mu.Lock()
	defer l.mu.Unlock()
	out := make([]map[string]any, 0)
	for _, eid := range l.expOrder {
		e := l.exps[eid]
		if e.Answered {
			continue
		}
		out = append(out, map[string]any{
			"inject_expectation_id":     e.ID,
			"inject_expectation_type":   e.Type,
			"inject_expectation_inject": e.InjectID,
			"inject_expectation_asset":  e.AssetID,
			"inject_expectation_agent":  "",
		})
	}
	writeJSON(w, http.StatusOK, out)
}

func (l *Lab) handleAnswerExpectation(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		CollectorID string            `json:"collector_id"`
		IsSuccess   bool              `json:"is_success"`
		Metadata    map[string]string `json:"metadata"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"message": "invalid JSON body"})
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	e, ok := l.exps[id]
	if !ok {
		writeJSON(w, http.StatusNotFound, map[string]any{"message": "expectation not found"})
		return
	}
	if e.Answered {
		writeJSON(w, http.StatusConflict, map[string]any{"message": "expectation already answered"})
		return
	}
	now := l.now()
	e.Answered, e.Success, e.Metadata, e.Collector, e.AnsweredAt = true, body.IsSuccess, body.Metadata, body.CollectorID, &now
	writeJSON(w, http.StatusOK, map[string]any{
		"inject_expectation_id":     e.ID,
		"inject_expectation_status": map[bool]string{true: "SUCCESS", false: "FAILED"}[body.IsSuccess],
	})
}

// ---- FortiSIEM API ----

var (
	reLow       = regexp.MustCompile(`<Low>(\d+)</Low>`)
	reHigh      = regexp.MustCompile(`<High>(\d+)</High>`)
	reConstr    = regexp.MustCompile(`(?s)<SingleEvtConstr>(.*?)</SingleEvtConstr>`)
	reQueryHost = regexp.MustCompile(`hostName\s*=\s*"([^"]+)"`)
	reQueryID   = regexp.MustCompile(`(?:eventType CONTAIN|winEventId\s*=\s*)"([^"]+)"`)
)

func (l *Lab) handleSIEMSubmit(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	q := string(body)
	lowM, highM := reLow.FindStringSubmatch(q), reHigh.FindStringSubmatch(q)
	constrM := reConstr.FindStringSubmatch(q)
	if lowM == nil || highM == nil || constrM == nil {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = io.WriteString(w, "invalid query XML")
		return
	}
	low, _ := strconv.ParseInt(lowM[1], 10, 64)
	high, _ := strconv.ParseInt(highM[1], 10, 64)
	constr := html.UnescapeString(constrM[1])
	wantHost := ""
	if m := reQueryHost.FindStringSubmatch(constr); m != nil {
		wantHost = strings.TrimSpace(m[1])
	}
	wantIDs := map[string]bool{}
	for _, m := range reQueryID.FindAllStringSubmatch(constr, -1) {
		wantIDs[m[1]] = true
	}

	l.mu.Lock()
	defer l.mu.Unlock()
	l.querySeq++
	reqID := strconv.Itoa(l.querySeq)
	expire := l.now().Add(time.Hour).UnixMilli()
	qid := reqID + "," + strconv.FormatInt(expire, 10)
	var matched []Event
	for _, e := range l.events {
		if wantHost != "" && !strings.EqualFold(e.Host, wantHost) {
			continue
		}
		if !wantIDs[e.EventID] {
			continue
		}
		ts := e.Timestamp.Unix()
		if ts < low || ts > high {
			continue
		}
		matched = append(matched, e)
	}
	sort.SliceStable(matched, func(i, j int) bool { return matched[i].Timestamp.Before(matched[j].Timestamp) })
	l.queries[qid] = matched
	l.queryOrder = append(l.queryOrder, qid)
	if len(l.queryOrder) > 500 { // keep memory bounded in long sessions
		old := l.queryOrder[0]
		l.queryOrder = l.queryOrder[1:]
		delete(l.queries, old)
	}
	w.Header().Set("Content-Type", "text/xml")
	fmt.Fprintf(w, `<response requestId="%s" timestamp="%d"><result><error code="0"/><expireTime>%d</expireTime></result></response>`,
		reqID, l.now().UnixMilli(), expire)
}

func (l *Lab) handleSIEMProgress(w http.ResponseWriter, r *http.Request) {
	qid := r.PathValue("qid")
	l.mu.Lock()
	_, ok := l.queries[qid]
	l.mu.Unlock()
	if !ok {
		w.WriteHeader(http.StatusNotFound)
		_, _ = io.WriteString(w, "unknown query")
		return
	}
	w.Header().Set("Content-Type", "text/xml")
	_, _ = io.WriteString(w, `<response requestId="0"><result><error code="0"/><progress>100</progress></result></response>`)
}

func (l *Lab) handleSIEMEvents(w http.ResponseWriter, r *http.Request) {
	qid := r.PathValue("qid")
	off, _ := strconv.Atoi(r.PathValue("offset"))
	count, _ := strconv.Atoi(r.PathValue("count"))
	if off < 0 {
		off = 0
	}
	if count < 0 {
		count = 0
	}
	l.mu.Lock()
	all, ok := l.queries[qid]
	l.mu.Unlock()
	if !ok {
		w.WriteHeader(http.StatusNotFound)
		_, _ = io.WriteString(w, "unknown query")
		return
	}
	start := off
	if start > len(all) {
		start = len(all)
	}
	end := start + count
	if end > len(all) {
		end = len(all)
	}
	page := all[start:end]
	var b strings.Builder
	fmt.Fprintf(&b, `<response requestId="0"><result><error code="0"/><queryResult queryId="%s" start="%d" totalCount="%d"><events>`,
		xmlEscape(qid), off, len(all))
	for _, e := range page {
		b.WriteString("<event><attributes>")
		attrs := [][2]string{
			{"phRecvTime", e.Timestamp.Format(time.RFC3339Nano)},
			{"eventTime", e.Timestamp.Format(time.RFC3339Nano)},
			{"eventType", e.EventType},
			{"hostName", e.Host},
			{"reptDevName", e.Host},
			{"user", e.User},
			{"winEventId", ""},
			{"rawEventMsg", e.Raw},
		}
		if _, wid := eventTypeFor(e.EventID); wid != "" {
			attrs[6][1] = wid
		}
		for _, a := range attrs {
			if a[1] == "" {
				continue
			}
			fmt.Fprintf(&b, `<attribute name="%s">%s</attribute>`, xmlEscape(a[0]), xmlEscape(a[1]))
		}
		b.WriteString("</attributes></event>")
	}
	b.WriteString("</events></queryResult></result></response>")
	w.Header().Set("Content-Type", "text/xml")
	_, _ = io.WriteString(w, b.String())
}

func xmlEscape(s string) string {
	var b strings.Builder
	_ = xml.EscapeText(&b, []byte(s))
	return b.String()
}

// ---- Lab control/inspection API ----

func (l *Lab) handleLabState(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, l.snapshot())
}

func (l *Lab) handleLabReset(w http.ResponseWriter, _ *http.Request) {
	l.mu.Lock()
	l.atomics = map[string]*Atomic{}
	l.atomicOrder = nil
	l.exps = map[string]*Expectation{}
	l.expOrder = nil
	l.collectors = map[string]string{}
	l.queries = map[string][]Event{}
	l.queryOrder = nil
	l.events = nil
	l.atomicSeq, l.expSeq, l.querySeq = 0, 0, 0
	l.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (l *Lab) handleLabEvents(w http.ResponseWriter, _ *http.Request) {
	l.mu.Lock()
	evs := append([]Event(nil), l.events...)
	l.mu.Unlock()
	sort.SliceStable(evs, func(i, j int) bool { return evs[i].Timestamp.Before(evs[j].Timestamp) })
	writeJSON(w, http.StatusOK, map[string]any{"items": evs, "total": len(evs)})
}

func (l *Lab) handleLabAddEvent(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Host      string `json:"host"`
		EventID   string `json:"event_id"`
		EventType string `json:"event_type"`
		User      string `json:"user"`
		Raw       string `json:"raw"`
		Timestamp string `json:"timestamp"` // RFC3339 or unix seconds (default now)
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"message": "invalid JSON body"})
		return
	}
	req.Host, req.EventID = strings.TrimSpace(req.Host), strings.TrimSpace(req.EventID)
	if req.Host == "" || req.EventID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"message": "host and event_id are required"})
		return
	}
	ts := l.now()
	if s := strings.TrimSpace(req.Timestamp); s != "" {
		if n, err := strconv.ParseInt(s, 10, 64); err == nil {
			ts = time.Unix(n, 0).UTC()
		} else if t, err := time.Parse(time.RFC3339, s); err == nil {
			ts = t.UTC()
		} else {
			writeJSON(w, http.StatusBadRequest, map[string]any{"message": "timestamp must be RFC3339 or unix seconds"})
			return
		}
	}
	et, _ := eventTypeFor(req.EventID)
	if req.EventType != "" {
		et = req.EventType
	}
	if req.User == "" {
		req.User = "synthetic-01"
	}
	if req.Raw == "" {
		req.Raw = fmt.Sprintf("simlab manual event %s on %s", req.EventID, req.Host)
	}
	ev := Event{EventID: req.EventID, EventType: et, Host: req.Host, User: req.User, Timestamp: ts, Raw: req.Raw}
	l.mu.Lock()
	l.events = append(l.events, ev)
	l.mu.Unlock()
	writeJSON(w, http.StatusCreated, ev)
}

func (l *Lab) snapshot() map[string]any {
	l.mu.Lock()
	defer l.mu.Unlock()
	contracts := make([]map[string]any, 0, len(l.injectOrder))
	profiles := map[string]string{}
	for _, cid := range l.injectOrder {
		in := l.injects[cid]
		profiles[in.ID] = in.Outcome()
		contracts = append(contracts, map[string]any{
			"inject_id": in.ID, "injector_contract_id": in.ContractID, "platform": in.Platform,
			"expected_event_ids": in.ExpectedEventIDs, "emit_event_ids": in.EmitEventIDs,
			"outcome": in.Outcome(),
		})
	}
	hosts := make([]Host, 0, len(l.hostOrder))
	for _, aid := range l.hostOrder {
		hosts = append(hosts, l.hosts[aid])
	}
	atomics := make([]map[string]any, 0, len(l.atomicOrder))
	for _, id := range l.atomicOrder {
		a := l.atomics[id]
		row := map[string]any{
			"id": a.ID, "inject_id": a.InjectID, "host": a.Host, "status": a.Status,
			"created_at": a.CreatedAt.Format(time.RFC3339Nano), "expectation_id": a.Expectation,
		}
		if a.LaunchedAt != nil {
			row["launched_at"] = a.LaunchedAt.Format(time.RFC3339Nano)
		}
		if a.CompletedAt != nil {
			row["completed_at"] = a.CompletedAt.Format(time.RFC3339Nano)
		}
		if a.Generated {
			row["generated"] = true
			row["inject_content"] = a.Content
		}
		atomics = append(atomics, row)
	}
	exps := make([]map[string]any, 0, len(l.expOrder))
	for _, id := range l.expOrder {
		e := l.exps[id]
		row := map[string]any{
			"id": e.ID, "type": e.Type, "inject": e.InjectID, "asset": e.AssetID,
			"answered": e.Answered, "success": e.Success,
		}
		if e.AnsweredAt != nil {
			row["answered_at"] = e.AnsweredAt.Format(time.RFC3339Nano)
		}
		if e.Metadata != nil {
			row["metadata"] = e.Metadata
		}
		if e.Collector != "" {
			row["collector_id"] = e.Collector
		}
		exps = append(exps, row)
	}
	collectors := map[string]string{}
	for id, name := range l.collectors {
		collectors[id] = name
	}
	evs := make([]Event, len(l.events))
	copy(evs, l.events)
	sort.SliceStable(evs, func(i, j int) bool { return evs[i].Timestamp.Before(evs[j].Timestamp) })
	return map[string]any{
		"service":      "simlab",
		"contracts":    contracts,
		"hosts":        hosts,
		"profiles":     profiles,
		"atomics":      atomics,
		"expectations": exps,
		"collectors":   collectors,
		"event_count":  len(l.events),
		"events":       evs,
	}
}

// Close satisfies a common lifecycle shape; the in-memory lab has nothing to release.
func (l *Lab) Close() error { return nil }
