-- =====================================================================
-- AI assistant, phase 3 ("Prepare") — needs 2026-12-09_ai_assistant.sql and
-- 2026-12-10_ai_phase2.sql first. The AI PREPARES, it never saves: a draft
-- opens in the normal form and a person checks it and presses Save, so every
-- usual check (rights, period lock, approval rules, stock policy, scope,
-- audit) applies to that save unchanged.
-- Each behaviour is a feature in Settings → Features → AI (all OFF by
-- default, each needs "ai.assistant" on too):
--   ai.billScan       scan a bill / customer PO / payment slip into a draft
--   ai.draftFromChat  the chat's prepare_draft tool (Sale / Purchase Order,
--                     Journal, Payment, Receipt drafts)
--   ai.formSuggest    last rate / usual qty / godown / narration on forms
--                     (company history only — no AI call)
--   ai.writingHelp    Improve / Shorter / Formal / Urdu ↔ English on long
--                     text fields (a suggestion the person accepts)
--
--   · ai_drafts   the drafts: owner, form, payload (what was read / asked,
--                 what the ERP matched, its checks), the form's unsaved
--                 state, source file name / type / size (never the file),
--                 status open / used / discarded, expiry
--   · ai_routes   "scan" (reads the document: a basic model that reads
--                 images first, then a standard one) and "writing" (writing
--                 help) — picked only by the system, never by the chat router
--   · rights      ai.scan (scan bills), ai.draft (drafts from the chat) —
--                 given to the roles that hold ai.chat; a draft of a form
--                 also needs that form's own <type>.create right
-- No menu: the drafts page (/accounting/ai/drafts) is opened from the chat
-- panel and the scan dialog. Keyed by codes only. Additive, re-runnable.
-- =====================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS ai_drafts (
  id              SERIAL PRIMARY KEY,
  user_id         VARCHAR(50)  NOT NULL,
  kind            VARCHAR(10)  NOT NULL,                 -- scan | chat
  form            VARCHAR(40)  NOT NULL,                 -- VOUCHER_CONFIG key: grn, serviceInvoice, payment, receipt, journal, saleOrder, purchaseOrder
  tran_code       INTEGER,
  title           VARCHAR(200) NOT NULL,
  payload         JSONB        NOT NULL DEFAULT '{}',
  ui_state        JSONB        NOT NULL DEFAULT '{}',
  source_name     VARCHAR(200),
  source_type     VARCHAR(60),
  source_size     INTEGER,
  conversation_id INTEGER,
  status          VARCHAR(12)  NOT NULL DEFAULT 'open',  -- open | used | discarded
  used_at         TIMESTAMP(3),
  created_at      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at      TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS ai_drafts_user_idx ON ai_drafts (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_drafts_expires_idx ON ai_drafts (expires_at);

-- ── Routes picked only by the system ──
INSERT INTO ai_routes (code, label, description, keywords, priority, model_ids, max_tool_rounds, is_active)
SELECT r.code, r.label, r.description, ARRAY[]::text[], r.priority,
       ARRAY(SELECT m.id FROM unnest(r.models) WITH ORDINALITY AS u(mid, ord)
               JOIN ai_models m ON m.model_id = u.mid
               JOIN ai_providers p ON p.id = m.provider_id AND p.code = 'anthropic'
              ORDER BY u.ord),
       r.rounds, TRUE
  FROM (VALUES
    ('scan', 'Read a scanned document',
     'Internal: reads a photo / PDF of a bill, customer PO or payment slip into JSON; the ERP matches and checks it. Only models marked "Reads images" are used. Not offered to the chat.',
     820, ARRAY['claude-haiku-5-5','claude-sonnet-5-5'], 1),
    ('writing', 'Writing help',
     'Internal: Improve / Shorter / Formal / Urdu ↔ English on long text fields; no new figures allowed. Not offered to the chat.',
     830, ARRAY['claude-haiku-5-5','claude-sonnet-5-5'], 1)
  ) AS r(code, label, description, priority, models, rounds)
ON CONFLICT (code) DO NOTHING;

-- ── Rights ──
INSERT INTO "Permission" (code, module, label, sort) VALUES
  ('ai.scan',  'Administration', 'Scan a bill / customer PO / payment slip into a draft form (the person still checks and saves it)', 195),
  ('ai.draft', 'Administration', 'Let the AI assistant prepare draft documents from the chat (the person still checks and saves them)', 196)
ON CONFLICT (code) DO NOTHING;

-- → the roles that may use the assistant (the features are off until switched on;
--   each draft also needs the form's own <type>.create right).
INSERT INTO "PermissionGrant" ("permissionId", "role", "allow", "createdAt", "updatedAt")
SELECT DISTINCT np.id, g.role, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM (VALUES ('ai.scan', 'ai.chat'), ('ai.draft', 'ai.chat')) AS m(new_code, from_code)
  JOIN "Permission" fp ON fp.code = m.from_code
  JOIN "PermissionGrant" g ON g."permissionId" = fp.id AND g.allow AND g.role IS NOT NULL AND g."userId" IS NULL
  JOIN "Permission" np ON np.code = m.new_code
ON CONFLICT ("permissionId", "role") DO NOTHING;

COMMIT;
