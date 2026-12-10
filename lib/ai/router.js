// lib/ai/router.js — which route (and so which model chain) answers a question.
//   1. keyword rules: each active route's keywords (Admin → AI → Routing) are
//      matched against the question plus words for the page the person is on
//      (a report page adds "report"); most matches wins, ties → lower priority
//   2. no keyword fits → the `classifier` route's model picks one code from the
//      routes' descriptions (one short call, its cost is counted)
//   3. otherwise `default` (or the first route that has a usable model)
// The cheapest capable model answers: routes list their models cheapest first
// where that is enough (help → a basic model), and the chain is the fallback /
// escalation order (lib/ai/chat.js).
import { CLASSIFIER_ROUTE, DEFAULT_ROUTE, EXPLAIN_ROUTE, MONTHLY_ROUTE, SCAN_ROUTE, SUMMARY_ROUTE, WRITING_ROUTE } from "@/lib/ai/catalog";

// Routes only the system picks: Explain (lib/ai/chat.js), short written texts
// (lib/ai/write.js), bill scans (lib/ai/extract.js), writing help (lib/ai/writing.js)
// and the monthly report (lib/ai/monthlyReport.js).
const SYSTEM_ROUTES = new Set([CLASSIFIER_ROUTE, EXPLAIN_ROUTE, SUMMARY_ROUTE, SCAN_ROUTE, WRITING_ROUTE, MONTHLY_ROUTE]);
import { routeChain } from "@/lib/ai/registry";
import { adapterFor, costOf } from "@/lib/ai/providers";
import { classifierPrompt } from "@/lib/ai/prompt";

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Words the page adds to the question for keyword matching. */
function pageWords(page) {
  const p = String(page || "");
  const words = [];
  if (p.startsWith("/accounting/reports/")) words.push("report");
  if (p.startsWith("/accounting/hr") || p.startsWith("/dashboard/my-hr")) words.push("hr");
  return words.join(" ");
}

export function keywordScore(route, text) {
  let score = 0;
  for (const raw of route.keywords || []) {
    const kw = String(raw || "").trim().toLowerCase();
    if (!kw) continue;
    // Whole words / phrases only ("sale" must not match "wholesale"; Urdu script has no \b, so plain contains there).
    const ascii = /^[\x20-\x7e]+$/.test(kw);
    const hit = ascii ? new RegExp(`(^|[^a-z0-9])${escape(kw)}($|[^a-z0-9])`, "i").test(text) : text.includes(kw);
    if (hit) score += kw.includes(" ") ? 2 : 1;
  }
  return score;
}

export async function pickRoute({ registry, question, page, maxTier, signal }) {
  // A "private only" route stays a candidate even with no usable (local) model:
  // its questions must then be refused (lib/ai/chat.js), never passed to another route.
  const usable = registry.routes.filter((r) => !SYSTEM_ROUTES.has(r.code) && (r.private_only || routeChain(registry, r, { maxTier }).length));
  if (!usable.length) return { route: null, how: "none", usage: null };

  const text = `${String(question || "").toLowerCase()} ${pageWords(page)}`;
  let best = null;
  let bestScore = 0;
  for (const r of usable) {
    const s = keywordScore(r, text);
    if (s > bestScore || (s === bestScore && s > 0 && r.priority < best.priority)) {
      best = r;
      bestScore = s;
    }
  }
  if (best) return { route: best, how: "keywords", usage: null };

  // Classifier: the cheapest model of the classifier route, no tools.
  const classifier = registry.routes.find((r) => r.code === CLASSIFIER_ROUTE);
  const cModel = classifier ? routeChain(registry, classifier, { needTools: false })[0] : null;
  const choices = usable.filter((r) => r.code !== DEFAULT_ROUTE);
  if (cModel && choices.length) {
    try {
      const res = await adapterFor(cModel.provider).chat({
        model: cModel,
        system: classifierPrompt(usable),
        messages: [{ role: "user", content: String(question).slice(0, 1500) }],
        maxTokens: 512,
        signal,
      });
      const answer = String(res.text || "").toLowerCase();
      const picked = usable.find((r) => new RegExp(`(^|[^a-z0-9_])${escape(r.code.toLowerCase())}($|[^a-z0-9_])`).test(answer));
      const usage = { ...res.usage, cost: costOf(cModel, res.usage), model: cModel };
      if (picked) return { route: picked, how: "classifier", usage };
      return { route: usable.find((r) => r.code === DEFAULT_ROUTE) || usable[0], how: "default", usage };
    } catch (error) {
      console.error("[ai] classifier failed:", error?.message);
    }
  }
  return { route: usable.find((r) => r.code === DEFAULT_ROUTE) || usable[usable.length - 1], how: "default", usage: null };
}
