package storage

import (
	"context"
	"errors"
	"fmt"
)

// llm_settings is a single-row table (id = 1). Get returns nil, nil when no
// row exists: the planner then falls back to the deployment configuration.

func (s *Store) GetLLMSettings(ctx context.Context) (*LLMSettings, error) {
	var l LLMSettings
	err := s.pool.QueryRow(ctx, `
		SELECT base_url, api_key, model, timeout_seconds, updated_at, updated_by
		FROM llm_settings WHERE id = 1`).Scan(
		&l.BaseURL, &l.APIKey, &l.Model, &l.TimeoutSeconds, &l.UpdatedAt, &l.UpdatedBy)
	if errors.Is(err, errNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("storage.GetLLMSettings: %w", err)
	}
	return &l, nil
}

// SaveLLMSettings upserts the single row.
func (s *Store) SaveLLMSettings(ctx context.Context, l *LLMSettings) error {
	if l.TimeoutSeconds <= 0 {
		l.TimeoutSeconds = 30
	}
	_, err := s.pool.Exec(ctx, `
		INSERT INTO llm_settings (id, base_url, api_key, model, timeout_seconds, updated_at, updated_by)
		VALUES (1, $1, $2, $3, $4, now(), $5)
		ON CONFLICT (id) DO UPDATE SET
			base_url = EXCLUDED.base_url, api_key = EXCLUDED.api_key, model = EXCLUDED.model,
			timeout_seconds = EXCLUDED.timeout_seconds, updated_at = now(), updated_by = EXCLUDED.updated_by`,
		l.BaseURL, l.APIKey, l.Model, l.TimeoutSeconds, l.UpdatedBy)
	if err != nil {
		return fmt.Errorf("storage.SaveLLMSettings: %w", err)
	}
	return nil
}

// DeleteLLMSettings removes the override: the planner goes back to the
// deployment configuration.
func (s *Store) DeleteLLMSettings(ctx context.Context) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM llm_settings WHERE id = 1`)
	if err != nil {
		return fmt.Errorf("storage.DeleteLLMSettings: %w", err)
	}
	return nil
}
