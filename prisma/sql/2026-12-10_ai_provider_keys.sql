-- =====================================================================
-- AI provider API keys kept ENCRYPTED in the database, set on Admin → AI →
-- Providers (write-only box) — no .env edit, no restart. Needs
-- 2026-12-09_ai_assistant.sql first.
--   api_key_enc     AES-256-GCM "v1:<iv>:<tag>:<ciphertext>" (lib/ai/secrets.js);
--                   the master key is ONLY the server env AI_SECRETS_KEY.
--                   Never returned by any API, written to the audit trail as
--                   "[redacted]" (lib/audit/catalog.js AUDIT_REDACTED_FIELDS).
--   api_key_last4   the only part ever shown
--   api_key_set_at / api_key_set_by   when and by whom (User.id — a text id
--                   in this system, so VARCHAR(50), not INT)
--   key_source      auto (database key if set, else the env variable named in
--                   api_key_env) · database · env
-- The env-variable path (api_key_env) keeps working. Additive, re-runnable.
-- =====================================================================
BEGIN;

ALTER TABLE ai_providers ADD COLUMN IF NOT EXISTS api_key_enc    TEXT;
ALTER TABLE ai_providers ADD COLUMN IF NOT EXISTS api_key_last4  VARCHAR(8);
ALTER TABLE ai_providers ADD COLUMN IF NOT EXISTS api_key_set_at TIMESTAMPTZ;
ALTER TABLE ai_providers ADD COLUMN IF NOT EXISTS api_key_set_by VARCHAR(50);
ALTER TABLE ai_providers ADD COLUMN IF NOT EXISTS key_source     VARCHAR(10) NOT NULL DEFAULT 'auto';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_providers_key_source_chk') THEN
    ALTER TABLE ai_providers ADD CONSTRAINT ai_providers_key_source_chk CHECK (key_source IN ('auto', 'database', 'env'));
  END IF;
END $$;

COMMIT;
