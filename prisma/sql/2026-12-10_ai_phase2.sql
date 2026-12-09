-- =====================================================================
-- AI assistant, phase 2 ("Explain") — needs 2026-12-09_ai_assistant.sql first.
-- Every behaviour is a feature in Settings → Features → AI (all OFF by
-- default, each needs "ai.assistant" on too):
--   ai.explain          Explain button on reports / dashboard figures
--   ai.morningSummary   the morning summary written by the AI
--   ai.watch            watch rules → findings → Watch list / AI Findings report
--   ai.stockCover       Stock Cover report + daily stock-out warning
--   ai.approvalSummary  facts box (and "Summarise") on Approvals
-- The FACTS are worked out by the ERP; the AI only puts them into words.
--
--   · ai_watch_rules   the rules: kind (code) + params (data) + severity
--   · ai_findings      what they found; seen / dismissed / resolved with a
--                      note (audited)
--   · ai_job_state     watermark / last run of the AI background jobs
--   · ai_routes        "explain" (Explain button) and "summary" (short texts:
--                      morning summary, watch explanations, approval summary)
--   · rights           ai.watch.view, ai.watch.decide, report.stockCover.view
--   · events           aiWatchFinding, aiStockCover (Admin → Notifications)
--   · menus            WATCH LIST, AI FINDINGS (next to AI ASSISTANT /
--                      AI USAGE), STOCK COVER (next to STOCK)
-- Keyed by codes / urls only — never by database ids. Additive, re-runnable.
-- =====================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS ai_watch_rules (
  id          SERIAL PRIMARY KEY,
  code        VARCHAR(60)  NOT NULL UNIQUE,
  label       VARCHAR(150) NOT NULL,
  kind        VARCHAR(30)  NOT NULL,                  -- rate_jump | duplicate_bill | odd_hours | big_amount | wastage_jump
  params      JSONB        NOT NULL DEFAULT '{}',
  severity    VARCHAR(10)  NOT NULL DEFAULT 'medium', -- low | medium | high
  description TEXT,
  is_active   BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ai_findings (
  id                SERIAL PRIMARY KEY,
  rule_id           INTEGER      NOT NULL REFERENCES ai_watch_rules(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  ref_key           VARCHAR(120) NOT NULL,             -- line:<id> · tran:<id> · pair:<a>:<b> · plan:<id>:item:<itcd>
  tran_id           INTEGER,
  tran_code         INTEGER,
  record_ref        VARCHAR(120),
  dated             TIMESTAMP(3),
  found_at          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  severity          VARCHAR(10)  NOT NULL DEFAULT 'medium',
  facts             JSONB        NOT NULL DEFAULT '{}',
  facts_text        TEXT,
  explanation       TEXT,
  explanation_model VARCHAR(100),
  status            VARCHAR(12)  NOT NULL DEFAULT 'open', -- open | seen | dismissed | resolved
  decided_by        VARCHAR(50),
  decided_at        TIMESTAMP(3),
  note              VARCHAR(500),
  UNIQUE (rule_id, ref_key)
);
CREATE INDEX IF NOT EXISTS ai_findings_status_idx ON ai_findings (status, found_at DESC);
CREATE INDEX IF NOT EXISTS ai_findings_tran_idx ON ai_findings (tran_id);

CREATE TABLE IF NOT EXISTS ai_job_state (
  code        VARCHAR(60) PRIMARY KEY,
  last_run_at TIMESTAMP(3),
  watermark   BIGINT,
  info        JSONB,
  updated_at  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ── Routes picked only by the system (never offered to the chat's router) ──
INSERT INTO ai_routes (code, label, description, keywords, priority, model_ids, max_tool_rounds, is_active)
SELECT r.code, r.label, r.description, ARRAY[]::text[], r.priority,
       ARRAY(SELECT m.id FROM unnest(r.models) WITH ORDINALITY AS u(mid, ord)
               JOIN ai_models m ON m.model_id = u.mid
               JOIN ai_providers p ON p.id = m.provider_id AND p.code = 'anthropic'
              ORDER BY u.ord),
       r.rounds, TRUE
  FROM (VALUES
    ('explain', 'Explain button',
     'Internal: answers the Explain button on reports and dashboards, starting from the comparison the ERP worked out. Not offered to the chat.',
     800, ARRAY['claude-sonnet-5-5','claude-opus-5-5'], 4),
    ('summary', 'Short written texts',
     'Internal: morning summaries, watch-finding explanations and approval summaries written from facts the ERP worked out. Not offered to the chat.',
     810, ARRAY['claude-haiku-5-5','claude-sonnet-5-5'], 1)
  ) AS r(code, label, description, priority, models, rounds)
ON CONFLICT (code) DO NOTHING;

-- ── Watch rules (the feature is off until switched on) ──
INSERT INTO ai_watch_rules (code, label, kind, params, severity, description, is_active) VALUES
  ('purchase_rate_jump', 'Purchase / sale rate far from average', 'rate_jump',
   '{"tranCodes":[4,6],"days":90,"percent":25,"minLines":3}', 'medium',
   'A GRN or dispatch line whose rate is more than 25% away from the item''s 90-day average on the same kind of voucher.', TRUE),
  ('duplicate_bill', 'Same vendor bill twice', 'duplicate_bill',
   '{"tranCodes":[4,21],"days":30,"matchBy":"either"}', 'high',
   'Two GRNs or service invoices of the same vendor within 30 days with the same vendor bill no. or the same amount.', TRUE),
  ('odd_hours', 'Entered outside working hours', 'odd_hours',
   '{"tranCodes":[]}', 'low',
   'A voucher entered by a person outside the working hours / days set on Admin → AI → Watch rules. Switch on after setting the hours.', FALSE),
  ('big_amount', 'Unusually large voucher', 'big_amount',
   '{"tranCodes":[1,2,3,4,6],"amount":0,"times":5,"days":180,"minHistory":3}', 'medium',
   'A voucher more than 5 times the party''s usual voucher of the same kind over 180 days (set a fixed amount too if wanted).', TRUE),
  ('wastage_jump', 'Material issued above the plan', 'wastage_jump',
   '{"percent":10}', 'medium',
   'On a process order, a material issued more than 10% above the quantity its plan lists.', TRUE)
ON CONFLICT (code) DO NOTHING;

-- ── Rights ──
INSERT INTO "Permission" (code, module, label, sort) VALUES
  ('ai.watch.view',          'Administration',  'See the AI watch list and the AI Findings report (unusual entries found by the watch rules)', 193),
  ('ai.watch.decide',        'Administration',  'Mark AI watch findings as seen, dismissed or resolved (with a note)', 194),
  ('report.stockCover.view', 'Reports · Stock', 'View Stock Cover report', 5000)
ON CONFLICT (code) DO NOTHING;

-- ai.watch.view / ai.watch.decide → the roles that manage company settings
-- (like ai.manage); report.stockCover.view → the roles that may open Stock.
INSERT INTO "PermissionGrant" ("permissionId", "role", "allow", "createdAt", "updatedAt")
SELECT DISTINCT np.id, g.role, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM (VALUES ('ai.watch.view', 'settings.manage'), ('ai.watch.decide', 'settings.manage'), ('report.stockCover.view', 'report.stock.view')) AS m(new_code, from_code)
  JOIN "Permission" fp ON fp.code = m.from_code
  JOIN "PermissionGrant" g ON g."permissionId" = fp.id AND g.allow AND g.role IS NOT NULL AND g."userId" IS NULL
  JOIN "Permission" np ON np.code = m.new_code
ON CONFLICT ("permissionId", "role") DO NOTHING;

-- ── Notification events: who hears is data (Admin → Notifications). Seeded
--    for the roles holding ai.watch.view (watch list) / report.stockCover.view
--    (stock warning); never touched again once they exist. ──
INSERT INTO "NotificationEvent" (code, category, label, description, is_active, notify_actor, updated_at) VALUES
  ('aiWatchFinding', 'AI', 'Unusual entries found (watch list)',
   'A watch rule (Admin → AI → Watch rules) found new unusual entries — rate jumps, same bill twice, odd hours, large amounts, material over plan', TRUE, FALSE, CURRENT_TIMESTAMP),
  ('aiStockCover', 'AI', 'Stock running out (days of cover)',
   'Once a day: items with fewer days of stock left than set on Admin → AI → Stock cover', TRUE, FALSE, CURRENT_TIMESTAMP)
ON CONFLICT (code) DO NOTHING;

INSERT INTO "NotificationRule" (event_code, role, enabled, created_at)
SELECT DISTINCT m.event_code, g.role, TRUE, CURRENT_TIMESTAMP
  FROM (VALUES ('aiWatchFinding', 'ai.watch.view'), ('aiStockCover', 'report.stockCover.view')) AS m(event_code, perm)
  JOIN "Permission" p ON p.code = m.perm
  JOIN "PermissionGrant" g ON g."permissionId" = p.id AND g.allow AND g.role IS NOT NULL AND g."userId" IS NULL
 WHERE NOT EXISTS (SELECT 1 FROM "NotificationRule" x WHERE x.event_code = m.event_code AND x.role = g.role);

-- ── Menus ──
INSERT INTO "menus" (title, url, parent_id, order_no, icon, is_active)
SELECT 'AI WATCH LIST', '/accounting/ai/watch', m.parent_id, m.order_no, m.icon, true
  FROM "menus" m
 WHERE m.url = '/admin/ai'
   AND NOT EXISTS (SELECT 1 FROM "menus" WHERE url = '/accounting/ai/watch')
 LIMIT 1;

INSERT INTO "menus" (title, url, parent_id, order_no, icon, is_active)
SELECT 'AI FINDINGS', '/accounting/reports/aiFindings', m.parent_id, m.order_no, m.icon, true
  FROM "menus" m
 WHERE m.url = '/accounting/reports/aiUsage'
   AND NOT EXISTS (SELECT 1 FROM "menus" WHERE url = '/accounting/reports/aiFindings')
 LIMIT 1;

INSERT INTO "menus" (title, url, parent_id, order_no, icon, is_active)
SELECT 'STOCK COVER', '/accounting/reports/stockCover', m.parent_id, m.order_no, m.icon, true
  FROM "menus" m
 WHERE m.url = '/accounting/reports/stock'
   AND NOT EXISTS (SELECT 1 FROM "menus" WHERE url = '/accounting/reports/stockCover')
 LIMIT 1;

-- Given to the employees who already have the menu next to it.
INSERT INTO employee_menu (employee_id, menu_id)
SELECT DISTINCT em.employee_id, nm.id
  FROM (VALUES ('/admin/ai', '/accounting/ai/watch'),
               ('/accounting/reports/aiUsage', '/accounting/reports/aiFindings'),
               ('/accounting/reports/stock', '/accounting/reports/stockCover')) AS x(from_url, new_url)
  JOIN "menus" om ON om.url = x.from_url
  JOIN employee_menu em ON em.menu_id = om.id
  JOIN "menus" nm ON nm.url = x.new_url
ON CONFLICT DO NOTHING;

COMMIT;
