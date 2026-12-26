package agent

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/soow-sigma/cyclops/internal/auditlog"
	"github.com/soow-sigma/cyclops/internal/catalog"
	"github.com/soow-sigma/cyclops/internal/config"
	"github.com/soow-sigma/cyclops/internal/orchestrator"
	"github.com/soow-sigma/cyclops/internal/storage"
)

type fakeAgentCat struct {
	mu     sync.Mutex
	items  []catalog.InjectSpec
	events []string
}

func (c *fakeAgentCat) ListApproved() []catalog.InjectSpec {
	c.mu.Lock()
	defer c.mu.Unlock()
	var out []catalog.InjectSpec
	for _, in := range c.items {
		if in.Approved {
			out = append(out, in)
		}
	}
	return out
}
func (c *fakeAgentCat) Get(id string) (*catalog.InjectSpec, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for i := range c.items {
		if c.items[i].ID == id {
			cp := c.items[i]
			return &cp, nil
		}
	}
	return nil, catalog.ErrNotFound
}
func (c *fakeAgentCat) AddAgent(in catalog.InjectSpec, createdBy, missionID string, autoApproved bool) (*catalog.InjectSpec, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for i := range c.items {
		if c.items[i].ID == in.ID {
			return nil, catalog.ErrDuplicate
		}
	}
	in.Source, in.CreatedBy, in.MissionID = catalog.SourceAgent, createdBy, missionID
	in.AutoApproved = autoApproved
	in.Approved = autoApproved
	in.ApprovedBy = ""
	if autoApproved {
		in.ApprovedBy = catalog.AgentInterpreterAutoApproved
	}
	c.items = append(c.items, in)
	c.events = append(c.events, "add:"+in.ID)
	cp := in
	return &cp, nil
}
func (c *fakeAgentCat) RevokeMissionInjects(missionID string) []string {
	c.mu.Lock()
	defer c.mu.Unlock()
	var ids []string
	for i := range c.items {
		if c.items[i].Source == catalog.SourceAgent && c.items[i].MissionID == missionID && c.items[i].Approved {
			c.items[i].Approved = false
			c.items[i].ApprovedBy = ""
			c.items[i].Revoked = true
			ids = append(ids, c.items[i].ID)
		}
	}
	if len(ids) > 0 {
		c.events = append(c.events, "revoke:"+missionID)
	}
	return ids
}
func (c *fakeAgentCat) RemoveAgent(id string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	for i := range c.items {
		if c.items[i].ID == id {
			if c.items[i].Source != catalog.SourceAgent {
				return catalog.ErrNotCustom
			}
			c.items = append(c.items[:i], c.items[i+1:]...)
			return nil
		}
	}
	return catalog.ErrNotFound
}
func (c *fakeAgentCat) all() []catalog.InjectSpec {
	c.mu.Lock()
	defer c.mu.Unlock()
	out := make([]catalog.InjectSpec, len(c.items))
	copy(out, c.items)
	return out
}

const contractID = "a0000000-0000-4000-8000-000000000012"

func autoOptions() Options {
	return Options{
		HostPlatform: func(_ context.Context, host string) (string, error) {
			if strings.EqualFold(host, "canary-02") {
				return "windows", nil
			}
			return "linux", nil
		},
		Autonomous:        config.AutonomousConfig{Enabled: true, AutoApprove: true, MaxGeneratedInjects: 5, MaxScriptBytes: 16384, MaxTimeoutSeconds: 120},
		CommandContractID: contractID,
	}
}

func newAutoRig(pl *scripted, cat *fakeAgentCat, opt Options) *rig {
	st := newStore()
	r := &rig{st: st, run: &fakeRunner{st: st, verdicts: map[string]string{}, gapFor: map[string]string{}}, pl: pl, au: &fakeAudit{}}
	opt.Scope = config.ScopeConfig{CanaryHosts: []string{"canary-01", "canary-02"}}
	if opt.PollInterval == 0 {
		opt.PollInterval = time.Millisecond
	}
	r.m = New(st, r.run, cat, pl, r.au, opt)
	return r
}

func autoReq(mut func(*StartRequest)) StartRequest {
	r := StartRequest{Goal: "prove a command-execution chain on a canary", Mode: "execute", Autonomous: true,
		Actor: orchestrator.Actor{Username: "alice", Role: "operator"}}
	if mut != nil {
		mut(&r)
	}
	return r
}

func draftDraft(id string) *InjectDraft {
	return &InjectDraft{
		ID: id, TechniqueID: "T1059.001", TechniqueName: "Command and Scripting Interpreter",
		Tactic: "execution", Description: "run a harmless marker command",
		Platform: "linux", Interpreter: "bash", Command: "echo cyclops-canary-marker",
		CleanupCommand: "true", ExpectedEventIDs: []string{"execve"},
		DetectionWindowSeconds: 10, BlastRadius: "low", TimeoutSeconds: 10, TargetHost: "canary-01",
	}
}

func TestAutonomousCreatesAutoApprovesRunsAndRevokes(t *testing.T) {
	cat := &fakeAgentCat{items: []catalog.InjectSpec{spec("whoami", "T1033", "discovery", "low")}}
	pl := &scripted{decisions: []Decision{
		{Action: ActionCreateInject, TargetHost: "canary-01", Inject: draftDraft("gen-marker"), Rationale: "no inject proves it"},
		{Action: ActionRun, InjectID: "gen-marker", TargetHost: "canary-01", Rationale: "rerun generated"},
		{Action: ActionStop, Rationale: "done"},
	}}
	r := newAutoRig(pl, cat, autoOptions())
	r.run.verdicts["gen-marker"] = "detected"
	mis, err := r.m.Start(context.Background(), autoReq(func(s *StartRequest) { s.Budget.MaxRepeats = 2 }))
	if err != nil {
		t.Fatal(err)
	}
	// Before the mission ends the generated inject is approved and runnable.
	m := final(t, r, mis.ID)
	if m.Status != StatusCompleted || !m.Autonomous {
		t.Fatalf("status=%s autonomous=%v stop=%v", m.Status, m.Autonomous, m.StopReason)
	}
	if len(pl.seen) < 2 || !pl.seen[0].Autonomous || len(pl.seen[0].AllowedHosts) != 2 || pl.seen[0].GeneratedLeft != 5 {
		t.Errorf("state = %+v", pl.seen[0])
	}
	if len(r.run.submits) != 2 || r.run.submits[0].InjectID != "gen-marker" || r.run.submits[0].TargetHost != "canary-01" {
		t.Fatalf("submits = %+v", r.run.submits)
	}
	steps, _ := r.st.ListMissionSteps(context.Background(), mis.ID)
	if len(steps) != 3 || steps[0].Action != StepActionCreateInject || steps[1].Action != StepActionCreateInject || steps[2].Action != ActionStop {
		t.Fatalf("steps = %+v", steps)
	}
	if m.Usage["generated_injects"] != float64(1) && m.Usage["generated_injects"] != 1 {
		t.Errorf("usage = %+v", m.Usage)
	}
	got, _ := cat.Get("gen-marker")
	if got == nil || got.Source != catalog.SourceAgent || !got.Revoked || got.Approved {
		t.Fatalf("after mission = %+v", got)
	}
	if got.Command != "echo cyclops-canary-marker" || got.Interpreter != "bash" || got.MissionID != mis.ID.String() {
		t.Errorf("persisted fields = %+v", got)
	}
	stored := r.st.catalogInjects["gen-marker"]
	if stored == nil || stored.Source != catalog.SourceAgent || stored.Approved || stored.Command != got.Command {
		t.Errorf("store = %+v", stored)
	}
	joined := strings.Join(r.au.actions, ",")
	for _, want := range []string{"inject_generated", "inject_auto_approved", "mission_injects_revoked", "mission_completed"} {
		if !strings.Contains(joined, want) {
			t.Errorf("audit missing %q: %s", want, joined)
		}
	}
}

func TestAutonomousDryRunDoesNotPersistGenerate(t *testing.T) {
	cat := &fakeAgentCat{}
	pl := &scripted{decisions: []Decision{
		{Action: ActionCreateInject, TargetHost: "canary-01", Inject: draftDraft("gen-dry"), Rationale: "test"},
		{Action: ActionStop, Rationale: "done"},
	}}
	r := newAutoRig(pl, cat, autoOptions())
	mis, err := r.m.Start(context.Background(), autoReq(func(s *StartRequest) { s.DryRun = true }))
	if err != nil {
		t.Fatal(err)
	}
	m := final(t, r, mis.ID)
	if len(cat.all()) != 0 || len(r.run.submits) != 0 || len(r.st.catalogInjects) != 0 {
		t.Fatalf("dry run persisted or submitted: cat=%+v submits=%+v", cat.all(), r.run.submits)
	}
	steps, _ := r.st.ListMissionSteps(context.Background(), mis.ID)
	if len(steps) < 2 || steps[0].Action != StepActionCreateInject || *steps[0].Outcome != "dry_run" {
		t.Fatalf("steps = %+v (status=%s)", steps, m.Status)
	}
	if !strings.Contains(strings.Join(r.au.actions, ","), "inject_generated") {
		t.Errorf("audit = %v", r.au.actions)
	}
}

func TestAutonomousDisabledAndNoAutoApprove(t *testing.T) {
	cat := &fakeAgentCat{}
	pl := &scripted{decisions: []Decision{{Action: ActionStop, Rationale: "done"}}}
	disabled := autoOptions()
	disabled.Autonomous.Enabled = false
	r := newAutoRig(pl, cat, disabled)
	if _, err := r.m.Start(context.Background(), autoReq(nil)); !errors.Is(err, ErrInvalid) {
		t.Fatalf("disabled start err = %v", err)
	}

	// Enabled without auto-approval refuses to create/run, but still stops cleanly.
	noApprove := autoOptions()
	noApprove.Autonomous.AutoApprove = false
	pl2 := &scripted{decisions: []Decision{
		{Action: ActionCreateInject, TargetHost: "canary-01", Inject: draftDraft("gen-noapprove"), Rationale: "x"},
		{Action: ActionStop, Rationale: "done"},
	}}
	r2 := newAutoRig(pl2, cat, noApprove)
	mis, err := r2.m.Start(context.Background(), autoReq(nil))
	if err != nil {
		t.Fatal(err)
	}
	final(t, r2, mis.ID)
	if len(cat.all()) != 0 || len(r2.run.submits) != 0 {
		t.Fatalf("created or submitted without auto-approval: %+v", cat.all())
	}
	if !strings.Contains(strings.Join(r2.au.actions, ","), "mission_decision_rejected") {
		t.Errorf("audit = %v", r2.au.actions)
	}
}

func TestAutonomousRejectsHostOutsideAllowListAndBadPlatform(t *testing.T) {
	cat := &fakeAgentCat{}
	badHost := draftDraft("gen-badhost")
	badHost.TargetHost = "prod-db-01"
	badPlatform := draftDraft("gen-badplat")
	badPlatform.Platform = "windows" // canary-01 is linux
	tooLong := draftDraft("gen-long")
	tooLong.Command = strings.Repeat("x", 20000)
	pl := &scripted{decisions: []Decision{
		{Action: ActionCreateInject, TargetHost: "prod-db-01", Inject: badHost, Rationale: "x"},
		{Action: ActionCreateInject, TargetHost: "canary-01", Inject: badPlatform, Rationale: "x"},
		{Action: ActionCreateInject, TargetHost: "canary-01", Inject: tooLong, Rationale: "x"},
		{Action: ActionRunInject, InjectID: "whoami", TargetHost: "prod-db-01", Rationale: "x"},
		{Action: ActionStop, Rationale: "done"},
	}}
	opt := autoOptions()
	opt.Autonomous.MaxGeneratedInjects = 5
	cat.items = []catalog.InjectSpec{spec("whoami", "T1033", "discovery", "low")}
	r := newAutoRig(pl, cat, opt)
	mis, err := r.m.Start(context.Background(), autoReq(func(s *StartRequest) { s.Budget.MaxFailures = 5 }))
	if err != nil {
		t.Fatal(err)
	}
	m := final(t, r, mis.ID)
	if len(r.run.submits) != 0 || len(cat.all()) != 1 {
		t.Fatalf("bad decisions ran: submits=%+v cat=%+v", r.run.submits, cat.all())
	}
	if m.Usage["rejected_decisions"] != float64(4) && m.Usage["rejected_decisions"] != 4 {
		t.Errorf("rejected = %v", m.Usage["rejected_decisions"])
	}
}

func TestAutonomousGeneratedBudgetIsCapped(t *testing.T) {
	cat := &fakeAgentCat{}
	pl := &scripted{decisions: []Decision{
		{Action: ActionCreateInject, TargetHost: "canary-01", Inject: draftDraft("gen-one"), Rationale: "1"},
		{Action: ActionCreateInject, TargetHost: "canary-01", Inject: draftDraft("gen-two"), Rationale: "2"},
		{Action: ActionStop, Rationale: "done"},
	}}
	r := newAutoRig(pl, cat, autoOptions())
	mis, err := r.m.Start(context.Background(), autoReq(func(s *StartRequest) { s.Budget.MaxGeneratedInjects = 1; s.Budget.MaxFailures = 5 }))
	if err != nil {
		t.Fatal(err)
	}
	final(t, r, mis.ID)
	if len(cat.all()) != 1 || len(r.run.submits) != 1 || r.run.submits[0].InjectID != "gen-one" {
		// The generated inject auto-runs once via create; no second generated.
		t.Fatalf("cat=%+v submits=%+v", cat.all(), r.run.submits)
	}
	if cat.all()[0].ID != "gen-one" || !cat.all()[0].Revoked {
		t.Errorf("generated = %+v", cat.all()[0])
	}
}

func TestAutonomousWithoutContractConfigIsRejected(t *testing.T) {
	cat := &fakeAgentCat{}
	pl := &scripted{decisions: []Decision{
		{Action: ActionCreateInject, TargetHost: "canary-01", Inject: draftDraft("gen-nocontract"), Rationale: "x"},
		{Action: ActionStop, Rationale: "done"},
	}}
	opt := autoOptions()
	opt.CommandContractID = ""
	r := newAutoRig(pl, cat, opt)
	mis, err := r.m.Start(context.Background(), autoReq(nil))
	if err != nil {
		t.Fatal(err)
	}
	final(t, r, mis.ID)
	if len(cat.all()) != 0 || len(r.run.submits) != 0 {
		t.Fatalf("created without command contract: %+v", cat.all())
	}
}

func TestAutonomousAbortIsKillSwitchAndRevokes(t *testing.T) {
	cat := &fakeAgentCat{}
	pl := &scripted{decisions: []Decision{
		{Action: ActionCreateInject, TargetHost: "canary-01", Inject: draftDraft("gen-kill"), Rationale: "x"},
		{Action: ActionStop, Rationale: "should not run"},
	}}
	r := newAutoRig(pl, cat, autoOptions())
	r.run.entered = make(chan struct{}, 1)
	r.run.release = make(chan struct{})
	mis, err := r.m.Start(context.Background(), autoReq(nil))
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-r.run.entered:
	case <-time.After(3 * time.Second):
		t.Fatal("campaign never started")
	}
	if err := r.m.Abort(context.Background(), mis.ID, orchestrator.Actor{Username: "bob", Role: "operator"}); err != nil {
		t.Fatal(err)
	}
	// Kill switch revokes immediately, before the in-flight campaign ends.
	got, _ := cat.Get("gen-kill")
	if got == nil || got.Approved || !got.Revoked {
		t.Fatalf("not revoked by kill switch: %+v", got)
	}
	close(r.run.release)
	m := final(t, r, mis.ID)
	if m.Status != StatusAborted {
		t.Fatalf("status = %s", m.Status)
	}
	if pl.calls != 1 {
		t.Errorf("planner called %d times after abort", pl.calls)
	}
	var found bool
	for _, e := range cat.events {
		if e == "revoke:"+mis.ID.String() {
			found = true
		}
	}
	if !found {
		t.Errorf("events = %v", cat.events)
	}
}

func TestAutonomousMissionAllowListStateExcludesOtherHosts(t *testing.T) {
	cat := &fakeAgentCat{}
	pl := &scripted{decisions: []Decision{{Action: ActionStop, Rationale: "done"}}}
	r := newAutoRig(pl, cat, autoOptions())
	mis, err := r.m.Start(context.Background(), autoReq(func(s *StartRequest) { s.TargetHost = "canary-02" }))
	if err != nil {
		t.Fatal(err)
	}
	final(t, r, mis.ID)
	if len(pl.seen) == 0 || len(pl.seen[0].AllowedHosts) != 1 || pl.seen[0].AllowedHosts[0].Host != "canary-02" || pl.seen[0].AllowedHosts[0].Platform != "windows" {
		t.Fatalf("allowed = %+v", pl.seen)
	}
}

// ensure fakeAudit satisfies the audit logger interface used by agent.
var _ = auditlog.Entry{}
var _ = uuid.Nil
var _ = storage.ErrNotFound

func TestAutonomousGeneratedBudgetCannotExceedDeploymentLimit(t *testing.T) {
	cat := &fakeAgentCat{}
	pl := &scripted{decisions: []Decision{{Action: ActionStop, Rationale: "done"}}}
	opt := autoOptions()
	opt.Autonomous.MaxGeneratedInjects = 2
	r := newAutoRig(pl, cat, opt)
	_, err := r.m.Start(context.Background(), autoReq(func(s *StartRequest) { s.Budget.MaxGeneratedInjects = 3 }))
	if !errors.Is(err, ErrInvalid) || !strings.Contains(err.Error(), "max_generated_injects") {
		t.Fatalf("err = %v", err)
	}
	if _, err := r.m.Start(context.Background(), autoReq(func(s *StartRequest) { s.Budget.MaxGeneratedInjects = 2 })); err != nil {
		t.Fatalf("within limit rejected: %v", err)
	}
	r.m.Wait()
}
