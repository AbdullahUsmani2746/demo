-- =====================================================================
-- AI assistant, phase 4 ("Extra" + cost savings) — needs
-- 2026-12-09_ai_assistant.sql, 2026-12-10_ai_phase2.sql and
-- 2026-12-11_ai_phase3.sql first. Each user-facing behaviour is a feature in
-- Settings → Features → AI (all OFF by default, each needs "ai.assistant"):
--   ai.voice          microphone / read aloud in the chat (browser only)
--   ai.forecast       report "Sales Forecast" + chat tool forecast
--   ai.whatIf         report "What-if Estimate" + chat tool what_if
--   ai.monthlyReport  monthly management report (page, PDF, notification)
--   ai.knowledgeBase  company documents searched by the assistant
-- The FIGURES are worked out by the ERP; the AI only words them.
--
--   · ai_routes        tools (the tools a route may use; empty = all),
--                      catalog (full | compact report list), instructions,
--                      private_only (only providers marked is_local)
--   · ai_providers     is_local (a local / private server), batch_discount
--                      (price cut of its batch API, 0.5 = half)
--   · ai_messages      escalations (why a model was passed over),
--                      cache_hit_of (repeat-answer cache), batched
--   · ai_docs          kind guide | company, doc_id, roles
--   · ai_company_docs  the company knowledge base (audited)
--   · ai_monthly_reports  one management report per month (audited)
--   · ai_routes        "monthly" (writes the monthly report; system only)
--   · rights           ai.monthlyReport.view, ai.monthlyReport.run,
--                      ai.knowledge.manage, report.aiForecast.view,
--                      report.aiWhatIf.view
--   · events           aiDailyCost, aiMonthlyReport (Admin → Notifications)
--   · menus            MONTHLY REPORT (next to AI WATCH LIST), SALES FORECAST
--                      (next to STOCK COVER), WHAT-IF ESTIMATE (next to the
--                      Customer Based Gross Margin report)
-- Cost defaults (each changes a row ONLY while it still has what an earlier
-- file seeded, or once — marker in ai_job_state — so an admin's own changes
-- are kept):
--   · routes get their tools: help → search_help; lookup → find_records,
--     get_voucher, list_reports, run_report with the compact report list;
--     report / analysis / default → every tool (unchanged)
--   · Urdu-script keywords added to help / lookup / report / analysis
--   · Claude Haiku's max output 4096 → 1500 (answers are short)
--   · route "analysis" starts on Sonnet (Sonnet, Opus) instead of Opus
--   · Anthropic's batch discount = 0.5
-- Keyed by codes / urls only — never by database ids. Additive, re-runnable.
-- =====================================================================
BEGIN;

ALTER TABLE ai_routes    ADD COLUMN IF NOT EXISTS tools        TEXT[]      NOT NULL DEFAULT '{}';
ALTER TABLE ai_routes    ADD COLUMN IF NOT EXISTS catalog      VARCHAR(10) NOT NULL DEFAULT 'full';
ALTER TABLE ai_routes    ADD COLUMN IF NOT EXISTS instructions TEXT;
ALTER TABLE ai_routes    ADD COLUMN IF NOT EXISTS private_only BOOLEAN     NOT NULL DEFAULT FALSE;

ALTER TABLE ai_providers ADD COLUMN IF NOT EXISTS is_local       BOOLEAN      NOT NULL DEFAULT FALSE;
ALTER TABLE ai_providers ADD COLUMN IF NOT EXISTS batch_discount NUMERIC(5,4) NOT NULL DEFAULT 0;

ALTER TABLE ai_messages  ADD COLUMN IF NOT EXISTS escalations  JSONB;
ALTER TABLE ai_messages  ADD COLUMN IF NOT EXISTS cache_hit_of INTEGER;
ALTER TABLE ai_messages  ADD COLUMN IF NOT EXISTS batched      BOOLEAN NOT NULL DEFAULT FALSE;
-- The repeat-answer cache looks up a person's recent answers by content->>'cacheKey'.
CREATE INDEX IF NOT EXISTS ai_messages_cache_key_idx ON ai_messages (user_id, (content->>'cacheKey')) WHERE content ? 'cacheKey';

ALTER TABLE ai_docs      ADD COLUMN IF NOT EXISTS kind   VARCHAR(10) NOT NULL DEFAULT 'guide';
ALTER TABLE ai_docs      ADD COLUMN IF NOT EXISTS doc_id INTEGER;
ALTER TABLE ai_docs      ADD COLUMN IF NOT EXISTS roles  TEXT[]      NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS ai_docs_kind_idx ON ai_docs (kind, doc_id);

CREATE TABLE IF NOT EXISTS ai_company_docs (
  id          SERIAL PRIMARY KEY,
  title       VARCHAR(300) NOT NULL,
  body        TEXT         NOT NULL,
  roles       TEXT[]       NOT NULL DEFAULT '{}',
  source_name VARCHAR(200),
  is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
  created_by  VARCHAR(50),
  created_at  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ai_monthly_reports (
  id           SERIAL PRIMARY KEY,
  month        VARCHAR(7)   NOT NULL UNIQUE,              -- YYYY-MM
  status       VARCHAR(12)  NOT NULL DEFAULT 'pending',   -- pending | ready | failed
  facts        JSONB        NOT NULL DEFAULT '{}',
  text         TEXT,
  verified     BOOLEAN,
  model        VARCHAR(100),
  via_batch    BOOLEAN      NOT NULL DEFAULT FALSE,
  generated_by VARCHAR(50),
  notified_at  TIMESTAMP(3),
  created_at   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ── Route picked only by the system: the monthly report ──
INSERT INTO ai_routes (code, label, description, keywords, priority, model_ids, max_tool_rounds, is_active)
SELECT 'monthly', 'Monthly management report',
       'Internal: writes the monthly management report from the figures the ERP worked out (no tools). Not offered to the chat.',
       ARRAY[]::text[], 840,
       ARRAY(SELECT m.id FROM unnest(ARRAY['claude-sonnet-5-5','claude-haiku-5-5']) WITH ORDINALITY AS u(mid, ord)
               JOIN ai_models m ON m.model_id = u.mid
               JOIN ai_providers p ON p.id = m.provider_id AND p.code = 'anthropic'
              ORDER BY u.ord),
       1, TRUE
ON CONFLICT (code) DO NOTHING;

-- ── Cost defaults, applied once (marker) — later admin changes are kept ──
UPDATE ai_routes SET tools = ARRAY['search_help']
 WHERE code = 'help' AND tools = '{}'
   AND NOT EXISTS (SELECT 1 FROM ai_job_state WHERE code = 'seed:ai_phase4');
UPDATE ai_routes SET tools = ARRAY['find_records','get_voucher','list_reports','run_report'], catalog = 'compact'
 WHERE code = 'lookup' AND tools = '{}'
   AND NOT EXISTS (SELECT 1 FROM ai_job_state WHERE code = 'seed:ai_phase4');

-- Urdu-script words, so Urdu questions find their route without the classifier.
UPDATE ai_routes r SET keywords = r.keywords || k.words
  FROM (VALUES
    ('help',     ARRAY['کیسے','کہاں','طریقہ','مدد']),
    ('lookup',   ARRAY['کتنا','کتنی','بتاؤ','بیلنس','کوڈ']),
    ('report',   ARRAY['رپورٹ','فروخت','سیل','خرید','اسٹاک','اس مہینے','پچھلے مہینے','آج']),
    ('analysis', ARRAY['کیوں','موازنہ','اضافہ','کمی','پیشگوئی','مارجن'])
  ) AS k(code, words)
 WHERE r.code = k.code
   AND NOT (r.keywords && k.words)
   AND NOT EXISTS (SELECT 1 FROM ai_job_state WHERE code = 'seed:ai_phase4');

-- Anthropic's Message Batches cost half the normal price.
UPDATE ai_providers SET batch_discount = 0.5
 WHERE code = 'anthropic' AND kind = 'anthropic' AND batch_discount = 0
   AND NOT EXISTS (SELECT 1 FROM ai_job_state WHERE code = 'seed:ai_phase4');

INSERT INTO ai_job_state (code, last_run_at, info)
VALUES ('seed:ai_phase4', CURRENT_TIMESTAMP, '{"note":"prisma/sql/2026-12-12_ai_phase4.sql cost defaults applied"}')
ON CONFLICT (code) DO NOTHING;

-- Claude Haiku: shorter answers cost less — max output 1500 while it is still the seeded 4096.
UPDATE ai_models m SET max_output_tokens = 1500
  FROM ai_providers p
 WHERE p.id = m.provider_id AND p.code = 'anthropic'
   AND m.model_id = 'claude-haiku-5-5' AND m.max_output_tokens = 4096;

-- "Analysis and comparison" starts on Sonnet, Opus only when Sonnet's answer
-- does not check out — only while it still has the seeded chain (Opus, Sonnet).
UPDATE ai_routes r
   SET model_ids = ARRAY[s.id, o.id]
  FROM ai_providers p
  JOIN ai_models s ON s.provider_id = p.id AND s.model_id = 'claude-sonnet-5-5'
  JOIN ai_models o ON o.provider_id = p.id AND o.model_id = 'claude-opus-5-5'
 WHERE p.code = 'anthropic'
   AND r.code = 'analysis'
   AND r.model_ids = ARRAY[o.id, s.id];

-- ── Rights ──
INSERT INTO "Permission" (code, module, label, sort) VALUES
  ('ai.monthlyReport.view',  'Administration', 'See the monthly management report written from the company''s figures (company-wide figures)', 197),
  ('ai.monthlyReport.run',   'Administration', 'Make the monthly management report for a month now', 198),
  ('ai.knowledge.manage',    'Administration', 'Write / upload the company documents the AI assistant searches (Admin → AI → Knowledge base)', 199),
  ('report.aiForecast.view', 'Reports · Sales', 'View Sales Forecast report', 5001),
  ('report.aiWhatIf.view',   'Reports · Sales', 'View What-if Estimate report', 5002)
ON CONFLICT (code) DO NOTHING;

-- monthly report / knowledge base → the roles that manage company settings
-- (like ai.manage); forecast → the roles that may open the Sale report;
-- what-if → the roles that may open Customer Based Gross Margin.
INSERT INTO "PermissionGrant" ("permissionId", "role", "allow", "createdAt", "updatedAt")
SELECT DISTINCT np.id, g.role, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM (VALUES ('ai.monthlyReport.view', 'settings.manage'),
               ('ai.monthlyReport.run', 'settings.manage'),
               ('ai.knowledge.manage', 'ai.manage'),
               ('report.aiForecast.view', 'report.sale.view'),
               ('report.aiWhatIf.view', 'report.customerMargin.view')) AS m(new_code, from_code)
  JOIN "Permission" fp ON fp.code = m.from_code
  JOIN "PermissionGrant" g ON g."permissionId" = fp.id AND g.allow AND g.role IS NOT NULL AND g."userId" IS NULL
  JOIN "Permission" np ON np.code = m.new_code
ON CONFLICT ("permissionId", "role") DO NOTHING;

-- ── Notification events: who hears is data (Admin → Notifications) ──
INSERT INTO "NotificationEvent" (code, category, label, description, is_active, notify_actor, updated_at) VALUES
  ('aiDailyCost', 'AI', 'AI spend today passed the daily limit',
   'Today''s AI assistant spend passed the early-warning percent or the daily limit set on Admin → AI → Cost (once a day each)', TRUE, FALSE, CURRENT_TIMESTAMP),
  ('aiMonthlyReport', 'AI', 'Monthly management report ready',
   'Last month''s management report (sales, margin, receivables, payables, stock, production, movers) is ready on Monthly report', TRUE, FALSE, CURRENT_TIMESTAMP)
ON CONFLICT (code) DO NOTHING;

INSERT INTO "NotificationRule" (event_code, role, enabled, created_at)
SELECT DISTINCT m.event_code, g.role, TRUE, CURRENT_TIMESTAMP
  FROM (VALUES ('aiDailyCost', 'ai.usage.view'), ('aiMonthlyReport', 'ai.monthlyReport.view')) AS m(event_code, perm)
  JOIN "Permission" p ON p.code = m.perm
  JOIN "PermissionGrant" g ON g."permissionId" = p.id AND g.allow AND g.role IS NOT NULL AND g."userId" IS NULL
 WHERE NOT EXISTS (SELECT 1 FROM "NotificationRule" x WHERE x.event_code = m.event_code AND x.role = g.role);

-- ── Menus ──
INSERT INTO "menus" (title, url, parent_id, order_no, icon, is_active)
SELECT 'MONTHLY REPORT', '/accounting/ai/monthly-report', m.parent_id, m.order_no, m.icon, true
  FROM "menus" m
 WHERE m.url = '/accounting/ai/watch'
   AND NOT EXISTS (SELECT 1 FROM "menus" WHERE url = '/accounting/ai/monthly-report')
 LIMIT 1;

INSERT INTO "menus" (title, url, parent_id, order_no, icon, is_active)
SELECT 'SALES FORECAST', '/accounting/reports/aiForecast', m.parent_id, m.order_no, m.icon, true
  FROM "menus" m
 WHERE m.url = '/accounting/reports/stockCover'
   AND NOT EXISTS (SELECT 1 FROM "menus" WHERE url = '/accounting/reports/aiForecast')
 LIMIT 1;

INSERT INTO "menus" (title, url, parent_id, order_no, icon, is_active)
SELECT 'WHAT-IF ESTIMATE', '/accounting/reports/aiWhatIf', m.parent_id, m.order_no, m.icon, true
  FROM "menus" m
 WHERE m.url = '/accounting/reports/customerMargin'
   AND NOT EXISTS (SELECT 1 FROM "menus" WHERE url = '/accounting/reports/aiWhatIf')
 LIMIT 1;

-- Given to the employees who already have the menu next to it.
INSERT INTO employee_menu (employee_id, menu_id)
SELECT DISTINCT em.employee_id, nm.id
  FROM (VALUES ('/accounting/ai/watch', '/accounting/ai/monthly-report'),
               ('/accounting/reports/stockCover', '/accounting/reports/aiForecast'),
               ('/accounting/reports/customerMargin', '/accounting/reports/aiWhatIf')) AS x(from_url, new_url)
  JOIN "menus" om ON om.url = x.from_url
  JOIN employee_menu em ON em.menu_id = om.id
  JOIN "menus" nm ON nm.url = x.new_url
ON CONFLICT DO NOTHING;

COMMIT;
