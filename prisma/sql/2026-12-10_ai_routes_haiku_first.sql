-- AI assistant: "Run a report" and "Everything else" start with the cheapest
-- model (Haiku), then Sonnet, then Opus — the grounding check moves a question
-- up the chain when Haiku's answer cannot be verified (lib/ai/chat.js).
-- Changes a route ONLY while it still has the chain the first install seeded
-- (Sonnet, Opus); a chain an admin changed on Admin → AI → Routing is kept.
-- Re-runnable: after the first run the condition no longer matches.
UPDATE ai_routes r
   SET model_ids = ARRAY[h.id, s.id, o.id]
  FROM ai_providers p
  JOIN ai_models h ON h.provider_id = p.id AND h.model_id = 'claude-haiku-5-5'
  JOIN ai_models s ON s.provider_id = p.id AND s.model_id = 'claude-sonnet-5-5'
  JOIN ai_models o ON o.provider_id = p.id AND o.model_id = 'claude-opus-5-5'
 WHERE p.code = 'anthropic'
   AND r.code IN ('report', 'default')
   AND r.model_ids = ARRAY[s.id, o.id];
