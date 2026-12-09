// lib/ai/tools/shared.js — helpers every assistant tool uses.
//   ctx = { session, cookie, origin, settings, sources: [], signal }
// Tools call the app's OWN API routes with the person's forwarded cookies
// (internalGet), so permissions, data scope and "Hide off books" apply
// exactly as on screen, and mask() keeps the configured fields
// (Settings → aiSettings.maskFields) on the server.
import { REPORT_CONFIG } from "@/components/Reports/config";
import { hasFullAccess, permissionCodesFor } from "@/lib/auth/permissions";

export class ToolError extends Error {}

const norm = (k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, "");

/** A copy of value with every masked field replaced (deep). */
export function mask(value, maskFields) {
  const keys = (maskFields || []).map(norm).filter(Boolean);
  if (!keys.length) return value;
  const hit = (k) => {
    const n = norm(k);
    return keys.some((m) => n.includes(m));
  };
  const walk = (v, depth) => {
    if (depth > 10 || v == null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1));
    const out = {};
    for (const [k, x] of Object.entries(v)) out[k] = hit(k) && x != null && x !== "" ? "•••" : walk(x, depth + 1);
    return out;
  };
  return walk(value, 0);
}

/** GET one of the app's own API routes as the signed-in person. */
export async function internalGet(ctx, path) {
  return internalFetch(ctx, path);
}

/** GET / POST one of the app's own API routes as the signed-in person (read-only routes only). */
export async function internalFetch(ctx, path, { method = "GET", body: payload } = {}) {
  const res = await fetch(`${ctx.origin}${path}`, {
    redirect: "manual",
    method,
    headers: {
      cookie: ctx.cookie || "",
      accept: "application/json",
      "x-ai-assistant": "1",
      ...(payload !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
    cache: "no-store",
    signal: ctx.signal,
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const msg =
      res.status >= 300 && res.status < 400
        ? "the server sent the request to the sign-in page (session not accepted)"
        : body?.error || body?.message || `request failed (${res.status})`;
    const err = new ToolError(res.status === 403 ? `Not available to you: ${msg}` : msg);
    err.status = res.status;
    throw err;
  }
  return body;
}

/** The permission a report needs (a report may name its own — config.permission). */
export const reportPermission = (key) => REPORT_CONFIG[key]?.permission || `report.${key}.view`;

/** Map key → config of the reports this person may open (cached on ctx). */
export async function allowedReports(ctx) {
  if (ctx._reports) return ctx._reports;
  const full = hasFullAccess(ctx.session);
  const codes = full ? null : await permissionCodesFor(ctx.session);
  const out = new Map();
  for (const [key, cfg] of Object.entries(REPORT_CONFIG)) {
    if (!cfg || !Array.isArray(cfg.filters)) continue;
    if (full || codes.has(reportPermission(key))) out.set(key, cfg);
  }
  ctx._reports = out;
  return out;
}

/** "2026-12-09" / Date → "09-12-2026" (the report pages' filter form). */
export function toDMY(v) {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${String(v.getDate()).padStart(2, "0")}-${String(v.getMonth() + 1).padStart(2, "0")}-${v.getFullYear()}`;
  }
  const s = String(v ?? "").trim();
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[3].padStart(2, "0")}-${m[2].padStart(2, "0")}-${m[1]}`;
  return s;
}

/** Short, plain text of a value for the model. */
export function plain(v) {
  if (v == null) return null;
  if (v instanceof Date) return toDMY(v);
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 10000) / 10000 : null;
  if (typeof v === "object") {
    if ("label" in v) return v.label;
    if ("value" in v) return v.value;
    return JSON.stringify(v).slice(0, 200);
  }
  const s = String(v);
  return s.length > 300 ? `${s.slice(0, 300)}…` : s;
}
