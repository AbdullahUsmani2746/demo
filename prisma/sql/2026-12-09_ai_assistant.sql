-- =====================================================================
-- AI assistant (lib/ai/*) — a chat inside the ERP that answers from the
-- company's own reports, read-only. Feature ai.assistant (Settings →
-- Features, default OFF). Everything an administrator may change is data
-- edited on Admin → AI (/admin/ai) — never code:
--   · ai_providers   where requests go (Anthropic, OpenAI or any
--                    OpenAI-compatible server). The API key is NOT stored:
--                    api_key_env names the server environment variable
--                    that holds it.
--   · ai_models      the models of each provider, their tier and price per
--                    1M tokens (used for the cost of every answer)
--   · ai_routes      kinds of question (help, lookup, report, analysis …),
--                    their keywords and the ordered model chain (fallback /
--                    escalation order)
--   · ai_budgets     monthly spend limits per company / role / user and the
--                    highest tier allowed
--   · ai_conversations / ai_messages / ai_feedback   the chats, each answer's
--                    tokens, cost, tools used, sources and grounding check
--   · ai_docs        the user guide split by heading, Postgres full-text
--                    search (no extension needed)
--   · rights ai.chat (use the assistant), ai.manage (Admin → AI),
--     ai.usage.view (AI Usage report)
--       ai.chat       ← every active role (the feature is off by default)
--       ai.manage     ← every role holding settings.manage
--       ai.usage.view ← every role holding settings.manage
--   · menus: AI ASSISTANT (/admin/ai) and AI USAGE report, next to the
--     company Settings menu, given to employees who have Settings.
-- Keyed by codes / urls only — never by database ids. Additive and re-runnable.
-- =====================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS ai_providers (
  id          SERIAL PRIMARY KEY,
  code        VARCHAR(40)  NOT NULL UNIQUE,
  name        VARCHAR(100) NOT NULL,
  kind        VARCHAR(30)  NOT NULL DEFAULT 'anthropic',      -- anthropic | openai_compatible
  base_url    TEXT,                                           -- NULL = the provider's default endpoint
  api_key_env VARCHAR(80)  NOT NULL,                          -- NAME of the env variable holding the key
  is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ai_models (
  id                      SERIAL PRIMARY KEY,
  provider_id             INTEGER      NOT NULL REFERENCES ai_providers(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  model_id                VARCHAR(120) NOT NULL,              -- the string sent to the API
  label                   VARCHAR(100) NOT NULL,
  tier                    VARCHAR(20)  NOT NULL DEFAULT 'standard', -- basic | standard | advanced
  input_cost_per_m        NUMERIC(12,4) NOT NULL DEFAULT 0,
  output_cost_per_m       NUMERIC(12,4) NOT NULL DEFAULT 0,
  cached_input_cost_per_m NUMERIC(12,4) NOT NULL DEFAULT 0,
  max_output_tokens       INTEGER      NOT NULL DEFAULT 4096,
  context_tokens          INTEGER,
  supports_tools          BOOLEAN      NOT NULL DEFAULT TRUE,
  supports_vision         BOOLEAN      NOT NULL DEFAULT FALSE,
  effort                  VARCHAR(20),                        -- sent only when set (low / medium / high …)
  is_active               BOOLEAN      NOT NULL DEFAULT TRUE,
  sort_order              INTEGER      NOT NULL DEFAULT 0,
  created_at              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (provider_id, model_id)
);

CREATE TABLE IF NOT EXISTS ai_routes (
  id              SERIAL PRIMARY KEY,
  code            VARCHAR(40)  NOT NULL UNIQUE,                -- help | lookup | report | analysis | classifier | default | …
  label           VARCHAR(100) NOT NULL,
  description     TEXT         NOT NULL DEFAULT '',            -- read by the classifier
  keywords        TEXT[]       NOT NULL DEFAULT '{}',          -- rule match (lower case words / phrases)
  priority        INTEGER      NOT NULL DEFAULT 100,           -- lower = checked first
  model_ids       INTEGER[]    NOT NULL DEFAULT '{}',          -- ai_models.id, in fallback order
  max_tool_rounds INTEGER      NOT NULL DEFAULT 6,
  is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ai_budgets (
  id            SERIAL PRIMARY KEY,
  scope         VARCHAR(10)  NOT NULL,                         -- company | role | user
  scope_value   VARCHAR(100),                                  -- role code / user id; NULL for company
  monthly_limit NUMERIC(12,2),                                 -- USD per calendar month; NULL = no limit
  max_tier      VARCHAR(20),                                   -- highest tier allowed; NULL = any
  is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ai_budgets_scope_idx ON ai_budgets (scope, scope_value);

CREATE TABLE IF NOT EXISTS ai_conversations (
  id         SERIAL PRIMARY KEY,
  user_id    VARCHAR(50)  NOT NULL,
  title      VARCHAR(200) NOT NULL DEFAULT 'New chat',
  page       VARCHAR(300),
  archived   BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ai_conversations_user_idx ON ai_conversations (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS ai_messages (
  id              SERIAL PRIMARY KEY,
  conversation_id INTEGER      NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  user_id         VARCHAR(50)  NOT NULL,
  role            VARCHAR(20)  NOT NULL,                       -- user | assistant
  content         JSONB        NOT NULL DEFAULT '{}',
  route_code      VARCHAR(40),
  model_row_id    INTEGER,                                     -- ai_models.id (kept when the model is removed)
  tokens_in       INTEGER      NOT NULL DEFAULT 0,
  tokens_out      INTEGER      NOT NULL DEFAULT 0,
  tokens_cached   INTEGER      NOT NULL DEFAULT 0,
  cost            NUMERIC(14,6) NOT NULL DEFAULT 0,            -- USD
  latency_ms      INTEGER,
  tool_calls      JSONB,
  sources         JSONB,
  verified        BOOLEAN,
  error           TEXT,
  created_at      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ai_messages_conversation_idx ON ai_messages (conversation_id, id);
CREATE INDEX IF NOT EXISTS ai_messages_user_created_idx ON ai_messages (user_id, created_at);
CREATE INDEX IF NOT EXISTS ai_messages_created_idx ON ai_messages (created_at);

CREATE TABLE IF NOT EXISTS ai_feedback (
  id         SERIAL PRIMARY KEY,
  message_id INTEGER     NOT NULL REFERENCES ai_messages(id) ON DELETE CASCADE,
  user_id    VARCHAR(50) NOT NULL,
  rating     SMALLINT    NOT NULL,                             -- +1 / -1
  comment    TEXT,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (message_id, user_id)
);

CREATE TABLE IF NOT EXISTS ai_docs (
  id         SERIAL PRIMARY KEY,
  source     VARCHAR(200) NOT NULL,                            -- file name (docs/user-guide/…)
  title      VARCHAR(300) NOT NULL,
  section    VARCHAR(300) NOT NULL DEFAULT '',
  body       TEXT         NOT NULL,
  tsv        TSVECTOR GENERATED ALWAYS AS (
               setweight(to_tsvector('english', coalesce(title, '') || ' ' || coalesce(section, '')), 'A') ||
               setweight(to_tsvector('english', coalesce(body, '')), 'B')
             ) STORED,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ai_docs_tsv_idx ON ai_docs USING GIN (tsv);
CREATE INDEX IF NOT EXISTS ai_docs_source_idx ON ai_docs (source);

-- ── Seed: providers (keys are read from the environment, never stored) ──
INSERT INTO ai_providers (code, name, kind, base_url, api_key_env, is_active) VALUES
  ('anthropic', 'Anthropic (Claude)', 'anthropic',         NULL, 'ANTHROPIC_API_KEY', TRUE),
  ('openai',    'OpenAI',             'openai_compatible', NULL, 'OPENAI_API_KEY',    TRUE)
ON CONFLICT (code) DO NOTHING;

-- Claude models, prices in USD per 1M tokens (input / output / cache read).
-- OpenAI models are added on Admin → AI → Models (no ids / prices seeded).
INSERT INTO ai_models (provider_id, model_id, label, tier, input_cost_per_m, output_cost_per_m, cached_input_cost_per_m,
                       max_output_tokens, context_tokens, supports_tools, supports_vision, effort, is_active, sort_order)
SELECT p.id, m.model_id, m.label, m.tier, m.inp, m.outp, m.cached, m.max_out, m.ctx, TRUE, TRUE, m.effort, TRUE, m.sort
  FROM ai_providers p
  JOIN (VALUES
    ('claude-haiku-5-5',  'Claude Haiku 5.5',  'basic',    0.10,  0.50, 0.01,  4096, 200000, NULL,     10),
    ('claude-sonnet-5-5', 'Claude Sonnet 5.5', 'standard', 2.00, 10.00, 0.10,  8192, 200000, NULL,     20),
    ('claude-opus-5-5',   'Claude Opus 5.5',   'advanced', 4.00, 20.00, 0.20, 16000, 200000, 'medium', 30)
  ) AS m(model_id, label, tier, inp, outp, cached, max_out, ctx, effort, sort) ON TRUE
 WHERE p.code = 'anthropic'
ON CONFLICT (provider_id, model_id) DO NOTHING;

-- Routes: keywords are matched first (lower priority number first); when
-- none fits, the classifier route's model picks one from the descriptions.
INSERT INTO ai_routes (code, label, description, keywords, priority, model_ids, max_tool_rounds, is_active)
SELECT r.code, r.label, r.description, r.keywords, r.priority,
       ARRAY(SELECT m.id FROM unnest(r.models) WITH ORDINALITY AS u(mid, ord)
               JOIN ai_models m ON m.model_id = u.mid
               JOIN ai_providers p ON p.id = m.provider_id AND p.code = 'anthropic'
              ORDER BY u.ord),
       r.rounds, TRUE
  FROM (VALUES
    ('help', 'How to use the ERP',
     'Questions about how to do something in the ERP: where a screen is, how to enter a voucher, what a setting or button does. Answered from the user guide.',
     ARRAY['how do i','how to','where is','where do i','kaise','kese','kahan','steps','guide','help','what does','meaning of','screen','button','setting'],
     10, ARRAY['claude-haiku-5-5'], 4),
    ('lookup', 'Look up a record',
     'Find one record or a short fact: an account, customer, vendor, item or godown code, one voucher, a balance of one party, the stock of one item.',
     ARRAY['code of','find','search','lookup','look up','which account','voucher no','invoice no','balance of','stock of','kitna','kitni','batao'],
     20, ARRAY['claude-haiku-5-5','claude-sonnet-5-5'], 5),
    ('report', 'Run a report',
     'Questions answered by running one or a few ERP reports for a period: sales, purchases, stock, ledgers, receivables, payables, production, HR figures, and explaining a report on screen.',
     ARRAY['report','sales','sale','purchase','stock','ledger','outstanding','receivable','payable','dispatch','grn','production','trial balance','total','this month','last month','today','explain'],
     30, ARRAY['claude-haiku-5-5','claude-sonnet-5-5','claude-opus-5-5'], 6),
    ('analysis', 'Analysis and comparison',
     'Deeper analysis across several reports or periods: trends, comparisons, why a figure changed, margins, forecasts, ranking and recommendations.',
     ARRAY['why','compare','comparison','trend','analyse','analyze','analysis','increase','decrease','margin','forecast','growth','reason','insight'],
     25, ARRAY['claude-opus-5-5','claude-sonnet-5-5'], 8),
    ('classifier', 'Question classifier',
     'Internal: picks the route for a question no keyword matched. Not offered to users.',
     ARRAY[]::text[], 900, ARRAY['claude-haiku-5-5'], 1),
    ('default', 'Everything else',
     'Any question about the company''s ERP data that fits no other route.',
     ARRAY[]::text[], 1000, ARRAY['claude-haiku-5-5','claude-sonnet-5-5','claude-opus-5-5'], 6)
  ) AS r(code, label, description, keywords, priority, models, rounds)
ON CONFLICT (code) DO NOTHING;

-- ── Rights ──
INSERT INTO "Permission" (code, module, label, sort) VALUES
  ('ai.chat',       'Administration', 'Use the AI assistant (answers only from reports and records the person may open)', 190),
  ('ai.manage',     'Administration', 'Set up the AI assistant: providers, models, routing, budgets, settings (Admin → AI)', 191),
  ('ai.usage.view', 'Administration', 'View the AI Usage report (questions, tokens and cost per user / model / route)', 192)
ON CONFLICT (code) DO NOTHING;

-- ai.chat → every active role (the feature itself is off until switched on)
INSERT INTO "PermissionGrant" ("permissionId", "role", "allow", "createdAt", "updatedAt")
SELECT np.id, r.code, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM app_roles r
  JOIN "Permission" np ON np.code = 'ai.chat'
 WHERE r.is_active
ON CONFLICT ("permissionId", "role") DO NOTHING;

-- ai.manage / ai.usage.view → the roles that manage company settings
INSERT INTO "PermissionGrant" ("permissionId", "role", "allow", "createdAt", "updatedAt")
SELECT DISTINCT np.id, g.role, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM (VALUES ('ai.manage', 'settings.manage'), ('ai.usage.view', 'settings.manage')) AS m(new_code, from_code)
  JOIN "Permission" fp ON fp.code = m.from_code
  JOIN "PermissionGrant" g ON g."permissionId" = fp.id AND g.allow AND g.role IS NOT NULL AND g."userId" IS NULL
  JOIN "Permission" np ON np.code = m.new_code
ON CONFLICT ("permissionId", "role") DO NOTHING;

-- ── Menus: next to the company Settings menu (same parent) ──
INSERT INTO "menus" (title, url, parent_id, order_no, icon, is_active)
SELECT 'AI ASSISTANT', '/admin/ai', m.parent_id, m.order_no, m.icon, true
  FROM "menus" m
 WHERE m.url = '/accounting/settings'
   AND NOT EXISTS (SELECT 1 FROM "menus" WHERE url = '/admin/ai')
 LIMIT 1;

INSERT INTO "menus" (title, url, parent_id, order_no, icon, is_active)
SELECT 'AI USAGE', '/accounting/reports/aiUsage', m.parent_id, m.order_no, m.icon, true
  FROM "menus" m
 WHERE m.url = '/accounting/settings'
   AND NOT EXISTS (SELECT 1 FROM "menus" WHERE url = '/accounting/reports/aiUsage')
 LIMIT 1;

INSERT INTO employee_menu (employee_id, menu_id)
SELECT DISTINCT em.employee_id, nm.id
  FROM employee_menu em
  JOIN "menus" om ON om.id = em.menu_id AND om.url = '/accounting/settings'
  JOIN "menus" nm ON nm.url IN ('/admin/ai', '/accounting/reports/aiUsage')
ON CONFLICT DO NOTHING;

COMMIT;
