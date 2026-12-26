package agent

import (
	"context"
	"sync"
)

// SwapPlanner is a Planner that delegates to the current planner and can be
// swapped at runtime (the settings page reconfigures the LLM without a
// restart). The fallback planner is the deployment configuration and is what
// Reset restores. Swaps are atomic; a Next call in flight keeps running
// against the planner it captured.
type SwapPlanner struct {
	mu       sync.RWMutex
	fallback Planner
	current  Planner
}

// NewSwapPlanner wraps the deployment-configured planner.
func NewSwapPlanner(p Planner) *SwapPlanner {
	return &SwapPlanner{fallback: p, current: p}
}

// Swap installs p as the active planner.
func (s *SwapPlanner) Swap(p Planner) {
	s.mu.Lock()
	s.current = p
	s.mu.Unlock()
}

// Reset returns to the deployment-configured planner.
func (s *SwapPlanner) Reset() {
	s.mu.Lock()
	s.current = s.fallback
	s.mu.Unlock()
}

// Current returns the active planner.
func (s *SwapPlanner) Current() Planner {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.current
}

// Name implements Planner.
func (s *SwapPlanner) Name() string { return s.Current().Name() }

// Next implements Planner.
func (s *SwapPlanner) Next(ctx context.Context, st State) (Decision, error) {
	return s.Current().Next(ctx, st)
}

// UsesLLM forwards to the current planner so the daily token quota follows
// swaps between the LLM pool and the deterministic fallback.
func (s *SwapPlanner) UsesLLM() bool {
	if lp, ok := s.Current().(interface{ UsesLLM() bool }); ok {
		return lp.UsesLLM()
	}
	return false
}
