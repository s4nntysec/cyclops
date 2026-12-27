package openaev

import (
	"context"
	"encoding/json"
	"errors"
	"time"
)

// Normalized inject execution states.
const (
	StatusQueued    = "queued"
	StatusRunning   = "running"
	StatusCompleted = "completed"
	StatusFailed    = "failed"
)

// Sentinel errors.
var (
	// ErrOutOfScope means the target host or user is not on the canary list.
	// It is returned before any network request is made.
	ErrOutOfScope = errors.New("openaev: target outside approved canary scope")
	// ErrNotFound means OpenAEV does not know the campaign/inject (HTTP 404).
	ErrNotFound = errors.New("openaev: not found")
	// ErrTimeout means WaitForCompletion gave up before a terminal status.
	ErrTimeout = errors.New("openaev: timed out waiting for completion")
)

// InjectResult is the normalized state of one inject execution.
type InjectResult struct {
	CampaignID      string
	InjectID        string
	Status          string // queued|running|completed|failed
	ExecutionStatus string
	StartedAt       *time.Time
	CompletedAt     *time.Time
	Expectations    []ExpectationResult
	TargetHost      string
	// DryRun is true when nothing was sent to OpenAEV (see FireInject).
	DryRun bool
	Raw    map[string]any
}

type ExpectationResult struct {
	Type   string
	Result string
}

type ExecutionTraceSet struct {
	Traces    []ExecutionTrace
	Truncated bool
}

type ExecutionTrace struct {
	Status                    string
	Action                    string
	Time                      *time.Time
	Message                   string
	MessageTruncated          bool
	StructuredOutput          json.RawMessage
	StructuredOutputTruncated bool
}

// Terminal reports whether no further state change is expected.
func (r *InjectResult) Terminal() bool {
	return r.Status == StatusCompleted || r.Status == StatusFailed
}

// InjectContent is the command payload sent via inject_content when running a
// parametrized command contract (autonomous mode). Nil/zero fields mean the
// regular fixed-contract payload ({}).
type InjectContent struct {
	Interpreter    string `json:"interpreter,omitempty"`
	Command        string `json:"command,omitempty"`
	TimeoutSeconds int    `json:"timeout_seconds,omitempty"`
	CleanupCommand string `json:"cleanup_command,omitempty"`
}

// Iface is the contract other packages (orchestrator) depend on, so tests can
// substitute a fake and never touch the network.
type Iface interface {
	ListInjects(ctx context.Context) ([]map[string]any, error)
	FireInject(ctx context.Context, injectID, targetHost string, targetUser *string,
		campaignID string, dryRun bool, content *InjectContent) (*InjectResult, error)
	GetCampaignStatus(ctx context.Context, campaignID string) (*InjectResult, error)
	GetExecutionTraces(ctx context.Context, atomicTestingID string) (*ExecutionTraceSet, error)
	WaitForCompletion(ctx context.Context, campaignID string,
		timeout, pollInterval time.Duration) (*InjectResult, error)
	CancelAtomic(ctx context.Context, campaignID string) error
}

var _ Iface = (*Client)(nil)
