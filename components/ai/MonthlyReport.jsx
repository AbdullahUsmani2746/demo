"use client";
// components/ai/MonthlyReport.jsx — the monthly management report
// (/accounting/ai/monthly-report, right ai.monthlyReport.view, features
// ai.assistant + ai.monthlyReport; lib/ai/monthlyReport.js). The figures are
// the ERP's (shown as tables, always); the AI's write-up above them when there
// is one (figure-checked). Holders of ai.monthlyReport.run make a month again
// ("Make now"). Print / PDF = the browser's print with print CSS (only the
// report is printed). Phone: the month list becomes a picker, tables scroll.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, FileBarChart2, Loader2, Printer, RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, CHIP, EmptyState, HR_MAIN, HR_PAGE, NativeSelect, PageHeader } from "@/components/HR/shared";
import Markdown from "@/components/ai/Markdown";
import { useFeatures } from "@/hooks/useFeatures";
import { AI_PHASE4_FEATURES, aiFeatureOn } from "@/lib/ai/catalog";
import { cn } from "@/lib/utils";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (ym) => `${MONTHS[Number(String(ym).slice(5, 7)) - 1] || ""} ${String(ym).slice(0, 4)}`;
const num = (v, d = 0) => (v == null || v === "" ? "—" : Number(v).toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d }));
const pct = (v) => (v == null ? "—" : `${v > 0 ? "+" : ""}${Number(v).toFixed(1)}%`);
const Chip = ({ tone = "muted", children }) => <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold", CHIP[tone])}>{children}</span>;

function Table({ head, rows }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[480px] text-sm">
        <thead className="bg-muted/60 text-xs text-muted-foreground">
          <tr>{head.map((h, i) => <th key={i} className={cn("px-3 py-2 font-semibold", i ? "text-right" : "text-left")}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-border">
              {r.map((c, j) => <td key={j} className={cn("px-3 py-1.5", j ? "text-right tabular-nums" : "text-left")}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Movers({ title, m }) {
  if (!m) return null;
  const rows = [...(m.up || []).map((x) => [x.name, num(x.sales_before), num(x.sales), `+${num(x.change)}`]), ...(m.down || []).map((x) => [x.name, num(x.sales_before), num(x.sales), num(x.change)])];
  if (!rows.length) return null;
  return (
    <section className="space-y-1.5">
      <h3 className="text-sm font-semibold">{title}</h3>
      <Table head={["Name", "Month before", "This month", "Change"]} rows={rows} />
    </section>
  );
}

function Facts({ f }) {
  const s = f.sales || {};
  const t = s.this_month || {};
  const b = s.month_before || {};
  const l = s.same_month_last_year || {};
  const p = f.production || {};
  return (
    <div className="space-y-4">
      <section className="space-y-1.5">
        <h3 className="text-sm font-semibold">Sales and margin</h3>
        <Table
          head={["", f.month, f.compared_with?.month_before, f.compared_with?.same_month_last_year]}
          rows={[
            ["Sales", num(t.sales), num(b.sales), num(l.sales)],
            ["Cost", num(t.cost), num(b.cost), num(l.cost)],
            ["Gross margin", num(t.margin), num(b.margin), num(l.margin)],
            ["Margin % on cost", pct(t.margin_pct_on_cost).replace("+", ""), pct(b.margin_pct_on_cost).replace("+", ""), pct(l.margin_pct_on_cost).replace("+", "")],
            ["Sales qty", num(t.qty), num(b.qty), num(l.qty)],
            ["Production qty", num(p.this_month?.qty), num(p.month_before?.qty), num(p.same_month_last_year?.qty)],
          ]}
        />
        <p className="text-[11px] text-muted-foreground">
          Sales vs month before {pct(s.vs_month_before?.change_pct)} · vs last year {pct(s.vs_last_year?.change_pct)}. {s.note}
        </p>
      </section>
      <section className="space-y-1.5">
        <h3 className="text-sm font-semibold">Month end</h3>
        <Table
          head={["", `End of ${f.month}`, `End of ${f.compared_with?.month_before}`]}
          rows={[
            ["Receivables", num(f.receivables?.month_end?.total), num(f.receivables?.month_before_end?.total)],
            ["of which overdue", num(f.receivables?.month_end?.overdue), num(f.receivables?.month_before_end?.overdue)],
            ["Payables", num(f.payables?.month_end), num(f.payables?.month_before_end)],
            ["Stock value", num(f.stock_value?.month_end), num(f.stock_value?.month_before_end)],
          ]}
        />
        {f.stock_value?.note && <p className="text-[11px] text-muted-foreground">Stock value: {f.stock_value.note}.</p>}
      </section>
      <Movers title="Biggest movers — customers" m={f.biggest_movers_vs_month_before?.customers} />
      <Movers title="Biggest movers — items" m={f.biggest_movers_vs_month_before?.items} />
      {f.watch_findings && (
        <p className="text-sm">
          <b>Watch list:</b> {f.watch_findings.total} finding(s) — {f.watch_findings.high} high, {f.watch_findings.medium} medium, {f.watch_findings.low} low.
        </p>
      )}
    </div>
  );
}

export default function MonthlyReport() {
  const features = useFeatures();
  const qc = useQueryClient();
  const on = aiFeatureOn(features, AI_PHASE4_FEATURES.monthlyReport);
  const list = useQuery({ queryKey: ["ai-monthly"], queryFn: () => api("/api/ai/monthly-reports"), enabled: on });
  const [id, setId] = useState(null);
  const [month, setMonth] = useState("");
  const [busy, setBusy] = useState(false);
  const reports = list.data?.reports || [];
  useEffect(() => {
    if (!id && reports.length) setId(reports[0].id);
  }, [reports, id]);
  useEffect(() => {
    if (!month && list.data?.lastMonth) setMonth(list.data.lastMonth);
  }, [list.data, month]);
  const one = useQuery({ queryKey: ["ai-monthly", id], queryFn: () => api(`/api/ai/monthly-reports/${id}`), enabled: on && Boolean(id) });
  const r = one.data?.report;

  const make = async () => {
    setBusy(true);
    try {
      const res = await api("/api/ai/monthly-reports", { method: "POST", body: { month } });
      toast.success(`Report for ${monthName(month)} made`);
      await qc.invalidateQueries({ queryKey: ["ai-monthly"] });
      setId(res.report.id);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!features.isLoading && !on) {
    return (
      <div className={HR_PAGE}>
        <PageHeader icon={FileBarChart2} title="Monthly report" subtitle="Monthly management report" />
        <main className={HR_MAIN}>
          <EmptyState icon={FileBarChart2} title="Switched off" hint="“Monthly management report” is off (Settings → Features → AI)." />
        </main>
      </div>
    );
  }

  return (
    <div className={HR_PAGE}>
      <div className="print:hidden">
        <PageHeader
          icon={FileBarChart2}
          title="Monthly report"
          subtitle="Last month against the month before and the same month last year — figures worked out by the ERP, written up by the AI (every figure checked)."
          actions={
            r && (
              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print / PDF
              </Button>
            )
          }
        />
      </div>
      <main className={cn(HR_MAIN, "grid gap-4 md:grid-cols-[240px_minmax(0,1fr)] print:block print:p-0")}>
        <aside className="space-y-3 print:hidden">
          {list.data?.can?.run && (
            <div className="space-y-2 rounded-xl border border-border bg-background p-3">
              <p className="text-xs font-semibold">Make a month now</p>
              <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
              <Button size="sm" className="w-full gap-1.5" onClick={make} disabled={busy || !month}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Make now
              </Button>
              <p className="text-[11px] text-muted-foreground">Takes a minute; replaces that month&apos;s report.</p>
            </div>
          )}
          {list.isLoading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
          ) : reports.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">No report yet — the first is made on the day set on Admin → AI → Cost &amp; extras.</p>
          ) : (
            <>
              <NativeSelect className="w-full md:hidden" value={id || ""} onChange={(e) => setId(Number(e.target.value))}>
                {reports.map((x) => <option key={x.id} value={x.id}>{monthName(x.month)}</option>)}
              </NativeSelect>
              <ul className="hidden divide-y divide-border rounded-xl border border-border bg-background md:block">
                {reports.map((x) => (
                  <li key={x.id}>
                    <button type="button" onClick={() => setId(x.id)} className={cn("flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted", x.id === id && "bg-primary/5 font-semibold text-primary")}>
                      <CalendarDays className="h-4 w-4 shrink-0" />
                      <span className="flex-1">{monthName(x.month)}</span>
                      {x.status === "pending" && <Chip tone="warn">writing</Chip>}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
        <section className="min-w-0 rounded-xl border border-border bg-background p-3 sm:p-5 print:border-0 print:p-0">
          {one.isLoading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
          ) : !r ? (
            <p className="text-sm text-muted-foreground">Pick a month.</p>
          ) : (
            <article className="space-y-5">
              <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-2">
                <h2 className="text-lg font-bold text-[#800000]">Management report — {one.data.report.title}</h2>
                <span className="text-[11px] text-muted-foreground">Made {new Date(r.updated_at).toLocaleString("en-GB")}{r.model ? ` · written by ${r.model}` : ""}{r.via_batch ? " (batch)" : ""}</span>
              </header>
              {r.status === "pending" ? (
                <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">The write-up is on its way (batch); the figures are below.</p>
              ) : r.text ? (
                <div className="space-y-1">
                  <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary"><Sparkles className="h-3 w-3" /> Written by the AI from the figures below — every figure checked</p>
                  <Markdown text={r.text} />
                </div>
              ) : (
                <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">No write-up (the AI is not connected, the budget was used up or its text did not check out) — the figures are below.</p>
              )}
              <Facts f={r.facts || {}} />
            </article>
          )}
        </section>
      </main>
    </div>
  );
}
