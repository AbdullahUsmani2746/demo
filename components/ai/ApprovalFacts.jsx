"use client";
// components/ai/ApprovalFacts.jsx — the facts box on one approval request
// (feature ai.approvalSummary + ai.assistant; hidden when off). The figures are
// worked out by the ERP (GET /api/ai/approvals/[id]/context — only what the
// approver may see) and shown without AI. "Summarise" (right ai.chat) asks the
// AI for two lines from exactly those facts, every figure checked; with no key
// it says so and the box stays as it is.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Calculator, Loader2, Sparkles } from "lucide-react";
import { api } from "@/components/HR/shared";
import { useFeatures } from "@/hooks/useFeatures";
import { usePermissions } from "@/hooks/usePermissions";
import { aiFeatureOn } from "@/lib/ai/catalog";
import { cn } from "@/lib/utils";

const fmt = (v) => (typeof v === "number" ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : v == null || v === "" ? "–" : String(v));
const pct = (v) => (v == null ? "–" : `${v > 0 ? "+" : ""}${fmt(v)}%`);

export default function ApprovalFacts({ id }) {
  const features = useFeatures();
  const { can, loading } = usePermissions();
  const on = aiFeatureOn(features, "ai.approvalSummary");
  const [summary, setSummary] = useState(null);
  const [busy, setBusy] = useState(false);
  const q = useQuery({
    queryKey: ["ai-approval-context", String(id)],
    queryFn: () => api(`/api/ai/approvals/${encodeURIComponent(id)}/context`),
    enabled: on && Boolean(id),
    retry: false,
    staleTime: 60_000,
  });
  if (!on || !id) return null;

  const summarise = async () => {
    setBusy(true);
    try {
      setSummary(await api(`/api/ai/approvals/${encodeURIComponent(id)}/summary`, { method: "POST" }));
    } catch (e) {
      setSummary({ error: e?.data?.error || e.message });
    } finally {
      setBusy(false);
    }
  };

  const d = q.data;
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Calculator className="h-4 w-4 text-[#800000]" />
        <h3 className="min-w-0 flex-1 text-sm font-semibold text-slate-900">{d?.title || "Facts"}</h3>
        {d?.supported && !loading && can("ai.chat") && (
          <button
            type="button"
            onClick={summarise}
            disabled={busy}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#800000]/30 px-2.5 text-xs font-semibold text-[#800000] hover:bg-[#800000]/5 disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Summarise
          </button>
        )}
      </div>
      {q.isLoading ? (
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Working out the figures…
        </p>
      ) : q.error ? (
        <p className="text-sm text-slate-500">{q.error?.data?.error || q.error.message}</p>
      ) : (
        <>
          {d?.items?.length > 0 && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
              {d.items.map((f) => (
                <div key={f.label} className="min-w-0">
                  <dt className="text-[11px] uppercase tracking-wide text-slate-500">{f.label}</dt>
                  <dd className={cn("font-semibold tabular-nums", f.tone === "bad" ? "text-red-700" : f.tone === "warn" ? "text-amber-700" : "text-slate-900")}>{fmt(f.value)}</dd>
                </div>
              ))}
            </dl>
          )}
          {d?.rows?.length > 0 && (
            <div className="mt-3 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Rates against the usual ({d.lookbackDays} days)</p>
              {d.rows.map((r) => (
                <div key={r.item} className="rounded-lg border border-slate-200 p-2 text-xs">
                  <p className="font-semibold text-slate-800">{r.item}</p>
                  <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-4">
                    <span>Rate <b className="tabular-nums">{fmt(r.rate)}</b></span>
                    <span>
                      Vendor avg <b className="tabular-nums">{fmt(r.vendor_average)}</b> <span className={cn(Math.abs(r.vs_vendor_pct ?? 0) > 10 && "text-amber-700")}>{pct(r.vs_vendor_pct)}</span>
                    </span>
                    <span>
                      All vendors <b className="tabular-nums">{fmt(r.all_vendors_average)}</b> <span className={cn(Math.abs(r.vs_all_pct ?? 0) > 10 && "text-amber-700")}>{pct(r.vs_all_pct)}</span>
                    </span>
                    <span className="text-slate-500">{r.vendor_lines} earlier lines</span>
                  </div>
                </div>
              ))}
            </div>
          )}
          {summary?.text && (
            <div className="mt-3 rounded-lg bg-[#800000]/[0.04] p-3 text-sm text-slate-800">
              <p className="whitespace-pre-wrap">{summary.text}</p>
              {summary.verified === false && <p className="mt-1 text-[11px] text-amber-700">Some figures could not be checked — rely on the box above.</p>}
            </div>
          )}
          {summary?.error && (
            <p className="mt-3 flex items-start gap-1.5 text-xs text-amber-800">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {summary.error}
            </p>
          )}
          <p className="mt-2 text-[11px] text-slate-500">Worked out by the ERP from the books — only what you may see.</p>
        </>
      )}
    </section>
  );
}
