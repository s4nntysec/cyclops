package agent

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"log/slog"
	"regexp"
	"strings"

	"github.com/google/uuid"
	"github.com/soow-sigma/cyclops/internal/catalog"
	"github.com/soow-sigma/cyclops/internal/storage"
)

var agentIDRe = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{1,62}$`)

var allowedTactics = map[string]bool{
	"reconnaissance": true, "resource_development": true, "initial_access": true, "execution": true,
	"persistence": true, "privilege_escalation": true, "defense_evasion": true, "credential_access": true,
	"discovery": true, "lateral_movement": true, "collection": true, "command_and_control": true,
	"exfiltration": true, "impact": true,
}

// allowedHostsFor builds the host allow-list shown to the autonomous planner
// and returns a map (lowercase host -> platform) for validation. A fixed
// mission target host narrows the list to that host.
func (m *Manager) allowedHostsFor(ctx context.Context, mis *storage.Mission) ([]AllowedHost, map[string]string) {
	platforms := map[string]string{}
	out := make([]AllowedHost, 0, len(m.opt.Scope.CanaryHosts))
	fixed := strings.ToLower(strings.TrimSpace(mis.TargetHost))
	seen := map[string]bool{}
	for _, raw := range m.opt.Scope.CanaryHosts {
		h := strings.TrimSpace(raw)
		if h == "" {
			continue
		}
		key := strings.ToLower(h)
		if seen[key] || (fixed != "" && key != fixed) {
			continue
		}
		seen[key] = true
		platform := ""
		if m.opt.HostPlatform != nil {
			if p, err := m.opt.HostPlatform(ctx, h); err == nil {
				platform = strings.ToLower(strings.TrimSpace(p))
			} else {
				slog.WarnContext(ctx, "agent: host platform unavailable", "mission", mis.ID, "host", h, "err", err)
			}
		}
		platforms[key] = platform
		out = append(out, AllowedHost{Host: h, Platform: platform})
	}
	return out, platforms
}

// resolveTarget validates a planner-chosen host against the canary allow-list
// (and the mission's fixed host, when set) and returns the canonical host and
// its known platform (may be empty when the platform lookup failed).
func resolveTarget(mis *storage.Mission, requested string, hosts []AllowedHost) (string, string, error) {
	req := strings.ToLower(strings.TrimSpace(requested))
	if fixed := strings.ToLower(strings.TrimSpace(mis.TargetHost)); fixed != "" {
		if req == "" {
			req = fixed
		}
		if req != fixed {
			return "", "", fmt.Errorf("target_host %q is not the mission host %q", requested, mis.TargetHost)
		}
	}
	if req == "" {
		return "", "", fmt.Errorf("target_host is required")
	}
	for _, h := range hosts {
		if strings.ToLower(strings.TrimSpace(h.Host)) == req {
			return h.Host, strings.ToLower(strings.TrimSpace(h.Platform)), nil
		}
	}
	return "", "", fmt.Errorf("target_host %q is outside the canary allow-list", requested)
}

func executionContracts() []ExecutionContract {
	out := []ExecutionContract{}
	for _, p := range []string{"windows", "linux", "macos"} {
		out = append(out, ExecutionContract{Platform: p, Interpreters: catalog.AllowedInterpreters(p)})
	}
	return out
}

// assignInjectID keeps a valid unused id proposed by the planner, or derives a
// deterministic mission-scoped one. Collisions are always resolved in code.
func (m *Manager) assignInjectID(mis *storage.Mission, proposed string, seq int) string {
	ext, _ := m.cat.(AgentCatalog)
	short := strings.ReplaceAll(mis.ID.String(), "-", "")
	if len(short) > 8 {
		short = short[:8]
	}
	base := strings.TrimSpace(proposed)
	if !agentIDRe.MatchString(base) {
		base = fmt.Sprintf("gen-%s-%d", short, seq)
	}
	if len(base) > 63 {
		base = strings.TrimRight(base[:63], "._-")
	}
	free := func(id string) bool {
		if ext == nil {
			return true
		}
		_, err := ext.Get(id)
		return err != nil
	}
	if free(base) {
		return base
	}
	for i := 1; i < 1000; i++ {
		suffix := fmt.Sprintf("-%d", i)
		stem := base
		if len(stem)+len(suffix) > 63 {
			stem = strings.TrimRight(stem[:63-len(suffix)], "._-")
		}
		if id := stem + suffix; free(id) {
			return id
		}
	}
	return fmt.Sprintf("gen-%s-%d", short, seq)
}

// buildGeneratedSpec validates an untrusted InjectDraft in code and turns it
// into a catalog spec. Every limit, platform/interpreter pair, technique,
// tactic, blast ceiling, host and timeout is checked here, never in the prompt.
func (m *Manager) buildGeneratedSpec(mis *storage.Mission, d Decision, draft *InjectDraft, host, hostPlatform string, b Budget, seq int) (catalog.InjectSpec, error) {
	if draft == nil {
		return catalog.InjectSpec{}, fmt.Errorf("inject definition is required")
	}
	if strings.TrimSpace(m.opt.CommandContractID) == "" {
		return catalog.InjectSpec{}, fmt.Errorf("command contract is not configured (CYCLOPS_OPENAEV_COMMAND_CONTRACT_ID)")
	}
	if hostPlatform == "" {
		return catalog.InjectSpec{}, fmt.Errorf("host %q platform is unknown; cannot validate a generated inject", host)
	}
	tactic := strings.ToLower(strings.TrimSpace(draft.Tactic))
	if !allowedTactics[tactic] {
		return catalog.InjectSpec{}, fmt.Errorf("unknown tactic %q", draft.Tactic)
	}
	platform := strings.ToLower(strings.TrimSpace(draft.Platform))
	if platform != "windows" && platform != "linux" && platform != "macos" {
		return catalog.InjectSpec{}, fmt.Errorf("platform must be windows, linux or macos")
	}
	if hostPlatform != platform {
		return catalog.InjectSpec{}, fmt.Errorf("platform %q does not match target host platform %q", platform, hostPlatform)
	}
	if len(draft.Command) > m.opt.Autonomous.MaxScriptBytes {
		return catalog.InjectSpec{}, fmt.Errorf("command exceeds %d bytes", m.opt.Autonomous.MaxScriptBytes)
	}
	if len(draft.CleanupCommand) > m.opt.Autonomous.MaxScriptBytes {
		return catalog.InjectSpec{}, fmt.Errorf("cleanup_command exceeds %d bytes", m.opt.Autonomous.MaxScriptBytes)
	}
	if draft.TimeoutSeconds > m.opt.Autonomous.MaxTimeoutSeconds {
		return catalog.InjectSpec{}, fmt.Errorf("timeout_seconds exceeds %d", m.opt.Autonomous.MaxTimeoutSeconds)
	}
	blast := strings.ToLower(strings.TrimSpace(draft.BlastRadius))
	rank, ceil := blastRank[blast], blastRank[b.MaxBlast]
	if rank == 0 || ceil == 0 || rank > ceil {
		return catalog.InjectSpec{}, fmt.Errorf("blast_radius %q exceeds mission max_blast_radius %q", draft.BlastRadius, b.MaxBlast)
	}
	tech := strings.TrimSpace(draft.TechniqueID)
	if len(tech) > 5 {
		// e.g. T1059.001 -> template family T1059; kept for compatibility.
	}
	tmpl := tech
	if len(tmpl) > 5 {
		tmpl = tmpl[:5]
	}
	events := make([]string, len(draft.ExpectedEventIDs))
	for i, e := range draft.ExpectedEventIDs {
		events[i] = strings.TrimSpace(e)
	}
	dataSources := make([]string, len(draft.DataSources))
	for i, e := range draft.DataSources {
		dataSources[i] = strings.TrimSpace(e)
	}
	spec := catalog.InjectSpec{
		ID:                     m.assignInjectID(mis, draft.ID, seq),
		TechniqueID:            tech,
		TechniqueName:          strings.TrimSpace(draft.TechniqueName),
		Tactic:                 tactic,
		Description:            strings.TrimSpace(draft.Description),
		DataSources:            dataSources,
		ExpectedEventIDs:       events,
		DetectionWindowSeconds: draft.DetectionWindowSeconds,
		BlastRadius:            blast,
		CostEstimate:           "low",
		SigmaTemplate:          tmpl,
		InjectorContractID:     strings.TrimSpace(m.opt.CommandContractID),
		Platform:               platform,
		Interpreter:            strings.ToLower(strings.TrimSpace(draft.Interpreter)),
		Command:                draft.Command,
		CleanupCommand:         draft.CleanupCommand,
		TimeoutSeconds:         draft.TimeoutSeconds,
		MissionID:              mis.ID.String(),
		AutoApproved:           m.opt.Autonomous.AutoApprove,
	}
	if err := catalog.CheckAgent(spec); err != nil {
		return catalog.InjectSpec{}, err
	}
	return spec, nil
}

// auditInject records an audit entry about a generated inject under the
// "inject" entity, carrying the mission id and never the full script.
func (m *Manager) auditInject(ctx context.Context, missionID uuid.UUID, injectID, action, actor string, payload map[string]any) {
	if m.au == nil {
		return
	}
	p := map[string]any{"mission_id": missionID.String()}
	for k, v := range payload {
		p[k] = v
	}
	if _, err := m.au.Log(ctx, "inject", injectID, action, actor, p); err != nil {
		slog.WarnContext(ctx, "agent: inject audit failed", "mission", missionID, "inject", injectID, "action", action, "err", err)
	}
}

func scriptHash(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

// auditGenerated records inject_generated (and inject_auto_approved when
// applicable) with the script hash and bounded metadata, never secrets.
func (m *Manager) auditGenerated(ctx context.Context, mis *storage.Mission, spec catalog.InjectSpec, host, rationale string, dryRun bool) {
	actor := "agent:" + mis.ID.String()
	m.auditInject(ctx, mis.ID, spec.ID, "inject_generated", actor, map[string]any{
		"target_host": host, "technique_id": spec.TechniqueID, "tactic": spec.Tactic,
		"platform": spec.Platform, "interpreter": spec.Interpreter, "blast_radius": spec.BlastRadius,
		"timeout_seconds": spec.TimeoutSeconds, "detection_window_seconds": spec.DetectionWindowSeconds,
		"script_sha256": scriptHash(spec.Command), "script_bytes": len(spec.Command),
		"cleanup_sha256": scriptHash(spec.CleanupCommand), "cleanup_bytes": len(spec.CleanupCommand),
		"auto_approved": spec.Approved, "dry_run": dryRun, "rationale": truncate(rationale, 300),
	})
	if spec.Approved && !dryRun {
		m.auditInject(ctx, mis.ID, spec.ID, "inject_auto_approved", actor, map[string]any{
			"target_host": host, "approver": catalog.AgentInterpreterAutoApproved,
			"technique_id": spec.TechniqueID, "blast_radius": spec.BlastRadius,
		})
	}
}

// catalogSpecMap persists the base inject fields (the command fields are also
// stored in dedicated columns for easy review/querying).
func catalogSpecMap(s catalog.InjectSpec) map[string]any {
	return map[string]any{
		"ID": s.ID, "TechniqueID": s.TechniqueID, "TechniqueName": s.TechniqueName, "Tactic": s.Tactic,
		"Description": s.Description, "DataSources": s.DataSources, "ExpectedEventIDs": s.ExpectedEventIDs,
		"DetectionWindowSeconds": s.DetectionWindowSeconds, "BlastRadius": s.BlastRadius, "CostEstimate": s.CostEstimate,
		"SigmaTemplate": s.SigmaTemplate, "Platform": s.Platform, "InjectorContractID": s.InjectorContractID,
	}
}

// persistGenerated stores a validated agent inject in the catalog and database
// with auto-approval (only when configured). The database insert failure rolls
// the in-memory catalog back so the two never drift.
func (m *Manager) persistGenerated(ctx context.Context, mis *storage.Mission, spec catalog.InjectSpec) (*catalog.InjectSpec, error) {
	ext, ok := m.cat.(AgentCatalog)
	if !ok {
		return nil, fmt.Errorf("catalog does not support autonomous injects")
	}
	as, ok := m.st.(autonomousStore)
	if !ok {
		return nil, fmt.Errorf("store does not support autonomous injects")
	}
	createdBy := "agent:" + mis.ID.String()
	added, err := ext.AddAgent(spec, createdBy, mis.ID.String(), m.opt.Autonomous.AutoApprove)
	if err != nil {
		return nil, err
	}
	c := &storage.CatalogInject{
		ID: added.ID, Spec: catalogSpecMap(*added), Source: catalog.SourceAgent, MissionID: mis.ID.String(),
		AutoApproved: added.AutoApproved, Interpreter: added.Interpreter, Command: added.Command,
		CleanupCommand: added.CleanupCommand, TimeoutSeconds: added.TimeoutSeconds,
		CreatedBy: createdBy, Approved: added.Approved,
	}
	if added.Approved && added.ApprovedBy != "" {
		by := added.ApprovedBy
		c.ApprovedBy = &by
	}
	if err := as.InsertCatalogInject(ctx, c); err != nil {
		_ = ext.RemoveAgent(added.ID)
		return nil, err
	}
	return added, nil
}
