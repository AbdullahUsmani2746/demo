// lib/ai/explainCompare.js — the Explain button's arithmetic, worked out by the
// ERP (no AI). Pure: takes a report's columns / layout and the rows of this
// period and the one before, returns what changed and who moved it most.
//
//   compareReportRows({ columns, layout, current, previous, top, row })
//     → { identity, measures, totals, contributors, row }
//
// Identity (what a row IS): the layout's pinned non-figure columns
// (components/Reports/config.js → layout.pinned), else the first text column.
// Measures: the figure columns marked showTotal, else the first figure column.
// Group / total rows of a grouped report (row_type other than a plain line)
// are left out so nothing is counted twice.

const NUMERIC_TYPES = new Set(["number", "currency", "amount", "float", "int", "integer", "decimal", "percent", "qty", "quantity"]);
const SKIP_ROW_TYPES = /total|subtotal|header|group|summary|opening|closing/i;

const num = (v) => {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const pct = (cur, prev) => (prev ? r2(((cur - prev) / Math.abs(prev)) * 100) : null);
const fieldOf = (c) => c?.field ?? c?.colId ?? null;
const labelOf = (c) => (typeof c?.headerName === "string" ? c.headerName : fieldOf(c));

function isNumericCol(c, rows) {
  if (NUMERIC_TYPES.has(String(c?.type || "").toLowerCase())) return true;
  if (c?.showTotal) return true;
  const f = fieldOf(c);
  const sample = rows.slice(0, 20).map((r) => r?.[f]).filter((v) => v != null && v !== "");
  return sample.length > 0 && sample.every((v) => typeof v === "number");
}

const plainRow = (r) => r && (!r.row_type || !SKIP_ROW_TYPES.test(String(r.row_type)));

/** The columns that say what a row is, and the figures to compare. */
export function pickColumns(columns, layout, rows) {
  const cols = (columns || []).filter((c) => fieldOf(c) && c.hide !== true);
  const numeric = cols.filter((c) => isNumericCol(c, rows));
  const numericSet = new Set(numeric.map(fieldOf));
  const pinned = Array.isArray(layout?.pinned) ? layout.pinned.filter((f) => typeof f === "string" && !numericSet.has(f)) : [];
  const identity = (pinned.length ? pinned : [fieldOf(cols.find((c) => !numericSet.has(fieldOf(c))))]).filter(Boolean)
    // a date alone does not identify a party / item; keep it only when nothing else is pinned
    .filter((f, _, all) => all.length === 1 || !/date|dated/i.test(f));
  const totalled = numeric.filter((c) => c.showTotal);
  const measures = (totalled.length ? totalled : numeric).slice(0, 4);
  return {
    identity: identity.map((f) => ({ field: f, label: labelOf(cols.find((c) => fieldOf(c) === f)) || f })),
    measures: measures.map((c) => ({ field: fieldOf(c), label: labelOf(c) })),
  };
}

const keyOf = (identity, r) => identity.map((i) => String(r?.[i.field] ?? "").trim()).join(" · ");

function sumBy(rows, identity, field) {
  const map = new Map();
  for (const r of rows) {
    if (!plainRow(r)) continue;
    const k = keyOf(identity, r);
    if (!k.replace(/[\s·]/g, "")) continue;
    const v = num(r[field]);
    if (v === null) continue;
    map.set(k, (map.get(k) || 0) + v);
  }
  return map;
}

/**
 * @param {object} a
 *   columns   the report's columns (API config.columns, else config.js)
 *   layout    the report's layout object (already resolved for the filters)
 *   current   rows of this period
 *   previous  rows of the period before (null = no comparison)
 *   top       contributors named each way
 *   row       the row the person picked (optional)
 */
export function compareReportRows({ columns, layout, current = [], previous = null, top = 5, row = null }) {
  const all = [...current, ...(previous || [])];
  const { identity, measures } = pickColumns(columns, layout, all);
  const cur = current.filter(plainRow);
  const prev = previous ? previous.filter(plainRow) : null;

  const totals = measures.map((m) => {
    const c = r2(cur.reduce((s, r) => s + (num(r[m.field]) || 0), 0));
    if (!prev) return { measure: m.label, current: c };
    const p = r2(prev.reduce((s, r) => s + (num(r[m.field]) || 0), 0));
    return { measure: m.label, current: c, previous: p, change: r2(c - p), change_pct: pct(c, p) };
  });

  let contributors = null;
  const main = measures[0];
  if (main && identity.length) {
    const a = sumBy(cur, identity, main.field);
    if (prev) {
      const b = sumBy(prev, identity, main.field);
      const keys = new Set([...a.keys(), ...b.keys()]);
      const moves = [...keys]
        .map((k) => ({ name: k, current: r2(a.get(k) || 0), previous: r2(b.get(k) || 0) }))
        .map((x) => ({ ...x, change: r2(x.current - x.previous), change_pct: pct(x.current, x.previous) }))
        .filter((x) => x.change !== 0);
      contributors = {
        by: identity.map((i) => i.label).join(" · "),
        measure: main.label,
        rises: moves.filter((x) => x.change > 0).sort((x, y) => y.change - x.change).slice(0, top),
        falls: moves.filter((x) => x.change < 0).sort((x, y) => x.change - y.change).slice(0, top),
        new_this_period: moves.filter((x) => x.previous === 0 && x.current !== 0).length,
        gone_this_period: moves.filter((x) => x.current === 0 && x.previous !== 0).length,
      };
    } else {
      const ranked = [...a.entries()].map(([name, v]) => ({ name, current: r2(v) })).sort((x, y) => Math.abs(y.current) - Math.abs(x.current));
      const total = ranked.reduce((s, x) => s + x.current, 0);
      contributors = {
        by: identity.map((i) => i.label).join(" · "),
        measure: main.label,
        largest: ranked.slice(0, top).map((x) => ({ ...x, share_pct: total ? r2((x.current / total) * 100) : null })),
      };
    }
  }

  let picked = null;
  if (row && identity.length) {
    const k = keyOf(identity, row);
    const match = (rows) => rows.filter((r) => keyOf(identity, r) === k);
    const nowRows = match(cur);
    const beforeRows = prev ? match(prev) : [];
    picked = {
      name: k,
      figures: measures.map((m) => {
        const c = r2(nowRows.reduce((s, r) => s + (num(r[m.field]) || 0), 0) || num(row[m.field]) || 0);
        if (!prev) return { measure: m.label, current: c };
        const p = r2(beforeRows.reduce((s, r) => s + (num(r[m.field]) || 0), 0));
        return { measure: m.label, current: c, previous: p, change: r2(c - p), change_pct: pct(c, p) };
      }),
      found_in_previous: prev ? beforeRows.length > 0 : null,
    };
  }

  return { identity: identity.map((i) => i.label), measures: measures.map((m) => m.label), totals, contributors, row: picked };
}

/** Numeric entries of two report summaries side by side. */
export function compareSummaries(cur, prev) {
  if (!cur || typeof cur !== "object") return [];
  const out = [];
  for (const [k, v] of Object.entries(cur)) {
    const c = num(v);
    if (c === null) continue;
    const p = prev && typeof prev === "object" ? num(prev[k]) : null;
    out.push(p === null ? { key: k, current: r2(c) } : { key: k, current: r2(c), previous: r2(p), change: r2(c - p), change_pct: pct(c, p) });
    if (out.length >= 12) break;
  }
  return out;
}
