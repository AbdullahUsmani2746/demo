// lib/reports/stockCover.js — Stock Cover report (/accounting/reports/stockCover,
// feature ai.stockCover): days of stock cover per item (or item + godown),
// worked out by lib/ai/stockCover.js — no AI. Defaults (days looked back,
// warning days) come from Admin → AI → Stock cover; the filters may override
// them for one run.
import { getAiSettings } from "@/lib/ai/settings";
import { stockCoverRows, stockCoverSummary } from "@/lib/ai/stockCover";

const val = (v) => (v && typeof v === "object" && !(v instanceof Date) ? v.value : v);
const int = (v, d, min, max) => {
  const n = Math.round(Number(val(v)));
  return Number.isFinite(n) && val(v) !== "" && val(v) != null ? Math.min(max, Math.max(min, n)) : d;
};
const yes = (v) => val(v) === true || val(v) === "true";

export async function getStockCoverReport(filters = {}) {
  const s = (await getAiSettings()).stockCover;
  const godown = Number(val(filters.godown)) || null;
  const view = String(val(filters.view) || (s.byGodown ? "godown" : "item"));
  return stockCoverRows({
    lookbackDays: int(filters.lookbackDays, s.lookbackDays, 1, 730),
    warnDays: int(filters.warnDays, s.warnDays, 0, 365),
    byGodown: view === "godown" || Boolean(godown),
    godown,
    category: Number(val(filters.category)) || null,
    items: String(val(filters.item) || "")
      .split(",")
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0),
    onlyShort: yes(filters.onlyShort),
  });
}

export { stockCoverSummary };
