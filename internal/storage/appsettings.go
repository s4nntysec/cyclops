package storage

import (
	"context"
	"errors"
	"fmt"
)

// GetAppSettings returns nil, nil when no persisted settings row exists.
func (s *Store) GetAppSettings(ctx context.Context) (*AppSettings, error) {
	var settings AppSettings
	err := s.pool.QueryRow(ctx, `
		SELECT siem_config, openaev_config, scope_config, updated_at, updated_by
		FROM app_settings WHERE id = 1`).Scan(
		&settings.SIEMConfig, &settings.OpenAEVConfig, &settings.ScopeConfig,
		&settings.UpdatedAt, &settings.UpdatedBy)
	if errors.Is(err, errNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("storage.GetAppSettings: %w", err)
	}
	return &settings, nil
}

// SaveAppSettings upserts the single persisted settings row.
func (s *Store) SaveAppSettings(ctx context.Context, settings *AppSettings) error {
	_, err := s.pool.Exec(ctx, `
		INSERT INTO app_settings (id, siem_config, openaev_config, scope_config, updated_at, updated_by)
		VALUES (1, COALESCE($1::jsonb, '{}'::jsonb), COALESCE($2::jsonb, '{}'::jsonb),
			COALESCE($3::jsonb, '{}'::jsonb), now(), $4)
		ON CONFLICT (id) DO UPDATE SET
			siem_config = EXCLUDED.siem_config, openaev_config = EXCLUDED.openaev_config,
			scope_config = EXCLUDED.scope_config, updated_at = now(), updated_by = EXCLUDED.updated_by`,
		settings.SIEMConfig, settings.OpenAEVConfig, settings.ScopeConfig, settings.UpdatedBy)
	if err != nil {
		return fmt.Errorf("storage.SaveAppSettings: %w", err)
	}
	return nil
}
