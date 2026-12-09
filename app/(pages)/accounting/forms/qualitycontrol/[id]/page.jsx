"use client";
// Quality Assurance → Production QC → the QC sheet of one process order.
//   /accounting/forms/qualitycontrol/<id>            Record results: the open attempt
//                                                    against each standard (pass /
//                                                    out-of-standard as you type),
//                                                    auto-saved, then the decision
//                                                    on the page
//   /accounting/forms/qualitycontrol/<id>?mode=view  View: read only, with history
// Only the open attempt takes results; earlier attempts stay read-only. The
// decisions offered are exactly what the server allows (lib/quality/qc.js
// nextStatuses: Pass / On hold / Back to testing / Re-test / Fail, within the
// attempt limit of Settings → Features "quality.maxAttempts"). History = the
// QC's audit trail + factory scans. Results auto-save a moment after typing
// (Ctrl+S saves at once); Enter moves to the next result. Works down to 320px.
// Server rules: lib/quality/productionQc.js via /api/forms/qualitycontrol/[id].
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import {
  AlertTriangle, ArrowLeft, CheckCircle2, ClipboardList, Cloud, CloudOff, Eye, FlaskConical, History, Info, Loader2, PauseCircle,
  Pencil, Printer, RotateCcw, ScanLine, ShieldAlert, Undo2, XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, CHIP, CODE_CHIP, EmptyState, HR_MAIN, HR_PAGE, PageHeader, PageLoading, Panel, TH, TH_ROW } from "@/components/HR/shared";
import { Fact, fmtDay, fmtQty, printProductionQc, QcStatusChip, ResultMark, resultTone } from "@/components/Quality/qcUi";
import { checkResult, DECISIONS, NEEDS_REASON, QC_STATUS, sheetVerdict } from "@/lib/quality/qc";
import { usePermissions } from "@/hooks/usePermissions";
import { useFeatures } from "@/hooks/useFeatures";
import { useCompany } from "@/context/CompanyContext";
import { cn } from "@/lib/utils";

const SAVE_DELAY = 1200;

const DECISION_LOOK = {
  APPROVED: { icon: CheckCircle2, className: "border-[#2f5139] bg-[#2f5139] text-white hover:bg-[#25412d]" },
  HOLD: { icon: PauseCircle, className: "border-border bg-background text-foreground hover:bg-muted" },
  DRAFT: { icon: Undo2, className: "border-border bg-background text-foreground hover:bg-muted" },
  REWORK: { icon: RotateCcw, className: "border-[#d9c79c] bg-[#f5f0e6] text-[#5f4b1f] hover:bg-[#ede4d0] dark:bg-amber-950/30 dark:text-amber-200" },
  REJECTED: { icon: XCircle, className: "border-red-700 bg-red-700 text-white hover:bg-red-800" },
};
const OUTCOME = {
  REWORK: { label: "Re-test", tone: "warn" },
  REJECTED: { label: "Failed", tone: "bad" },
  APPROVED: { label: "Passed", tone: "ok" },
  HOLD: { label: "On hold", tone: "warn" },
};
const HISTORY_DOT = { approved: "bg-[#2f5139]", rejected: "bg-red-600", hold: "bg-[#8a6a1f]", rework: "bg-[#8a6a1f]", draft: "bg-primary", start: "bg-primary" };

export default function QcSheetPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <QcSheet />
    </Suspense>
  );
}

function QcSheet() {
  const { id } = useParams();
  const sp = useSearchParams();
  const viewOnly = sp.get("mode") === "view";
  const qc = useQueryClient();
  const { data: session } = useSession();
  const { company } = useCompany();
  const { can } = usePermissions();
  const features = useFeatures();
  const canManage = can("qualityControl.manage");

  const { data: sheet, isLoading, error } = useQuery({
    queryKey: ["production-qc-sheet", id],
    queryFn: () => api(`/api/forms/qualitycontrol/${id}`),
  });

  const [values, setValues] = useState({});
  const [dates, setDates] = useState({ mfg_date: "", expiry_date: "" });
  const [remarks, setRemarks] = useState("");
  const [shownAttempt, setShownAttempt] = useState(null);
  const [save, setSave] = useState({ state: "idle", at: null, error: "" }); // idle | dirty | saving | saved | error
  const [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState(null); // { status, reason, confirm?: string[] }
  const inputs = useRef([]);
  const timer = useRef(null);
  const pending = useRef(false);
  const latest = useRef(null);

  // Load the sheet into the form (on open and after a decision — an auto-save never reloads it).
  useEffect(() => {
    if (!sheet) return;
    const cur = sheet.attempts.find((a) => a.attempt_no === sheet.current_attempt);
    setValues(Object.fromEntries((cur?.rows || []).map((r) => [r.parameter_name, r.quality_realized || ""])));
    setDates({ mfg_date: sheet.master.mfg_date || "", expiry_date: sheet.master.expiry_date || "" });
    setRemarks(sheet.master.remarks || "");
    setShownAttempt(sheet.current_attempt);
    pending.current = false;
    setSave({ state: "idle", at: null, error: "" });
  }, [sheet]);

  const editable = Boolean(sheet?.editable && canManage && !viewOnly);
  const current = sheet?.attempts.find((a) => a.attempt_no === sheet.current_attempt);
  const shown = sheet?.attempts.find((a) => a.attempt_no === shownAttempt) || current;
  const shownIsCurrent = shown?.attempt_no === sheet?.current_attempt;

  const liveRows = useMemo(
    () =>
      (shown?.rows || []).map((r) => {
        const v = shownIsCurrent ? values[r.parameter_name] ?? "" : r.quality_realized;
        return { ...r, quality_realized: v, check: checkResult(r.quality_standard, v) };
      }),
    [shown, shownIsCurrent, values],
  );
  const live = sheetVerdict(liveRows);

  // What a save sends: the open attempt's results, dates and remarks.
  useEffect(() => {
    latest.current = sheet
      ? {
          attempt_no: sheet.current_attempt,
          parameters: (current?.rows || []).map((r) => ({ parameter_name: r.parameter_name, quality_realized: values[r.parameter_name] ?? "" })),
          mfg_date: dates.mfg_date || null,
          expiry_date: dates.expiry_date || null,
          remarks,
        }
      : null;
  }, [sheet, current, values, dates, remarks]);

  /** Send what is not saved yet. true = saved (or nothing to save). */
  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (!pending.current || !latest.current) return true;
    pending.current = false;
    setSave((s) => ({ ...s, state: "saving", error: "" }));
    try {
      const res = await api(`/api/forms/qualitycontrol/${id}`, { method: "POST", body: latest.current });
      setSave({ state: pending.current ? "dirty" : "saved", at: res.saved_at, error: "" });
      qc.invalidateQueries({ queryKey: ["production-qc"] });
      return true;
    } catch (e) {
      pending.current = true;
      setSave({ state: "error", at: null, error: e.message });
      if (e.status === 409) toast.error(e.message);
      return false;
    }
  }, [id, qc]);

  const touch = () => {
    pending.current = true;
    setSave((s) => ({ ...s, state: "dirty" }));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY);
  };

  // Ctrl/Cmd+S saves now; leaving with unsaved results asks first.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (editable) flush();
      }
    };
    const onLeave = (e) => {
      if (pending.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onLeave);
    };
  }, [flush, editable]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const pick = (status) => setDecision((d) => (d?.status === status ? null : { status, reason: "" }));

  const decide = async () => {
    const d = decision;
    if (!d) return;
    if (NEEDS_REASON.has(d.status) && !d.reason.trim()) {
      toast.error("Write the reason first.");
      return;
    }
    setBusy(true);
    try {
      if (editable && !(await flush())) throw new Error("The results could not be saved — fix that first.");
      const res = await api(`/api/forms/qualitycontrol/${id}`, {
        method: "POST",
        body: { status: d.status, reason: d.reason.trim(), confirmFail: Boolean(d.confirm) },
      });
      qc.setQueryData(["production-qc-sheet", id], res.sheet);
      qc.invalidateQueries({ queryKey: ["production-qc"] });
      setDecision(null);
      toast.success(res.message);
    } catch (e) {
      if (e.data?.needsConfirm) setDecision((x) => ({ ...(x || { status: "APPROVED", reason: "" }), confirm: e.data.failed || [] }));
      else toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const print = async () => {
    try {
      await printProductionQc(sheet, { company, userName: session?.user?.name });
    } catch (e) {
      toast.error(e.message || "Could not print");
    }
  };

  if (isLoading) return <PageLoading label="Loading QC sheet…" />;
  if (error || !sheet)
    return (
      <div className={HR_PAGE}>
        <main className={HR_MAIN}>
          <EmptyState icon={ShieldAlert} title="QC sheet not found" hint={error?.message} action={<Button asChild variant="outline"><Link href="/accounting/forms/qualitycontrol">Back to Production QC</Link></Button>} />
        </main>
      </div>
    );

  const m = sheet.master;
  const limit = sheet.attempt_limit;
  const gate = features.on("production.qcBeforeSend") && m.status !== "APPROVED" && !m.posted;
  const leavesOrder = features.on("quality.leaveOrderStatus");
  const showDecisions = sheet.allowed.length > 0 && canManage && !viewOnly;
  const history = mergeHistory(sheet.history, sheet.scans);
  const helpOf = (s) => (DECISIONS[s]?.help || "").replace("{next}", String((sheet.current_attempt || 1) + 1));
  let otherMode = null;
  if (!viewOnly) otherMode = { href: `/accounting/forms/qualitycontrol/${id}?mode=view`, label: "View", icon: Eye };
  else if (sheet.editable && canManage) otherMode = { href: `/accounting/forms/qualitycontrol/${id}`, label: "Record results", icon: Pencil };
  const OtherIcon = otherMode?.icon;

  return (
    <div className={HR_PAGE}>
      <PageHeader
        icon={FlaskConical}
        breadcrumb={
          <Link href="/accounting/forms/qualitycontrol" className="inline-flex items-center gap-1 hover:text-primary">
            <ArrowLeft className="h-3 w-3" /> Production QC
          </Link>
        }
        title={`QC · Process order #${m.proc_ord_no}`}
        subtitle={[m.item_code, m.item_name].filter(Boolean).join(" · ")}
        actions={
          <>
            {editable && <SaveIndicator save={save} onRetry={flush} />}
            {otherMode && (
              <Button asChild variant="outline">
                <Link href={otherMode.href}>
                  <OtherIcon className="h-4 w-4" /> {otherMode.label}
                </Link>
              </Button>
            )}
            {(m.status === "APPROVED" || m.status === "REJECTED") && (
              <Button variant="outline" onClick={print}>
                <Printer className="h-4 w-4" /> {m.status === "REJECTED" ? "NCR" : "Certificate"}
              </Button>
            )}
          </>
        }
      />

      <main className={cn(HR_MAIN, "space-y-4")}>
        {/* Status strip */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-background px-4 py-3">
          <QcStatusChip status={m.status} className="text-sm" />
          <span className="text-[13px] text-muted-foreground">{QC_STATUS[m.status]?.hint}</span>
          <span className="text-[13px]">
            Attempt <b>{sheet.current_attempt}</b>
            {limit ? ` of ${limit}` : ""}
          </span>
          {m.batch_no && (
            <span className="text-[13px]">
              Batch <span className="font-mono font-bold text-primary">{m.batch_no}</span>
            </span>
          )}
          {m.approved_by && <span className="text-[13px] text-muted-foreground">by {m.approved_by}</span>}
          {viewOnly && <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", CHIP.muted)}>View — read only</span>}
          {!viewOnly && !canManage && sheet.editable && (
            <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", CHIP.muted)}>Read only — needs QC rights</span>
          )}
        </div>

        {m.status === "HOLD" && m.hold_reason && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#d9c79c] bg-[#f5f0e6] px-4 py-3 text-[13px] text-[#5f4b1f] dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <PauseCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="min-w-0 break-words">
              <span className="font-semibold">On hold:</span> {m.hold_reason}
            </p>
          </div>
        )}

        {gate && (
          <div className="flex items-start gap-2.5 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-[13px]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <p>This process order cannot be sent to production until QC passes it.</p>
          </div>
        )}

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-4">
            {/* Results */}
            <Panel
              title="Results"
              icon={ClipboardList}
              actions={
                sheet.attempts.length > 1 && (
                  <div className="flex flex-wrap gap-1" role="tablist" aria-label="Attempts">
                    {sheet.attempts.map((a) => (
                      <button
                        key={a.attempt_no}
                        type="button"
                        role="tab"
                        aria-selected={a.attempt_no === shown?.attempt_no}
                        onClick={() => setShownAttempt(a.attempt_no)}
                        className={cn(
                          "h-8 rounded-md border px-2.5 text-xs font-semibold",
                          a.attempt_no === shown?.attempt_no ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        Attempt {a.attempt_no}
                        {a.closed ? ` · ${OUTCOME[a.outcome]?.label || "closed"}` : a.attempt_no === sheet.current_attempt && editable ? " · open" : ""}
                      </button>
                    ))}
                  </div>
                )
              }
            >
              {liveRows.length === 0 ? (
                <EmptyState
                  icon={Info}
                  title="This item has no quality parameters"
                  hint="Add its parameters and standards on the item (Setup → Items → Quality). QC can still pass or fail the batch."
                />
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border/70 px-4 py-2 text-xs text-muted-foreground sm:px-5">
                    <span>
                      Attempt <b className="text-foreground">{shown?.attempt_no}</b>
                      {shown?.attempt_date && ` · ${fmtDay(shown.attempt_date)}`}
                    </span>
                    <span className="tabular-nums">
                      <b className="text-foreground">{live.filled}</b> of {live.total} entered
                    </span>
                    {live.failed > 0 && <span className="font-semibold text-red-700 dark:text-red-400">{live.failed} out of standard</span>}
                    {live.verdict === "pass" && <span className="font-semibold text-[#2f5139] dark:text-emerald-400">All within standard</span>}
                    {!shownIsCurrent && <span className={cn("rounded px-1.5 py-0.5", CHIP.muted)}>Earlier attempt — read only</span>}
                  </div>
                  {shown?.closed && shown.reject_reason && (
                    <p className={cn("mx-4 mt-3 break-words rounded-lg px-3 py-2 text-[13px] sm:mx-5", OUTCOME[shown.outcome]?.tone === "bad" ? CHIP.bad : CHIP.warn)}>
                      <span className="font-semibold">{OUTCOME[shown.outcome]?.label || "Closed"}:</span> {shown.reject_reason}
                    </p>
                  )}
                  {(shown?.notes || []).filter((n) => n.kind === "REWORK" && n.reason).map((n, i) => (
                    <p key={i} className={cn("mx-4 mt-3 break-words rounded-lg px-3 py-2 text-[13px] sm:mx-5", CHIP.warn)}>
                      <span className="font-semibold">Re-test of the failed batch:</span> {n.reason}
                    </p>
                  ))}
                  {/* Table from md */}
                  <table className="hidden w-full text-sm md:table">
                    <thead>
                      <tr className={TH_ROW}>
                        <th className={cn(TH, "w-[32%]")}>Parameter</th>
                        <th className={TH}>Standard</th>
                        <th className={cn(TH, "w-[26%]")}>Result</th>
                        <th className={TH}>Check</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {liveRows.map((r, i) => (
                        <tr key={r.parameter_name} className={cn(r.check === "fail" && "bg-red-50/50 dark:bg-red-950/10")}>
                          <td className="px-3 py-2 font-semibold">{r.parameter_name}</td>
                          <td className="px-3 py-2 font-mono text-[13px] text-muted-foreground">{r.quality_standard || "—"}</td>
                          <td className="px-3 py-1.5">
                            {editable && shownIsCurrent ? (
                              <ResultInput r={r} i={i} inputs={inputs} onChange={(v) => { setValues((s) => ({ ...s, [r.parameter_name]: v })); touch(); }} />
                            ) : (
                              <span className="font-mono tabular-nums">{r.quality_realized || "—"}</span>
                            )}
                          </td>
                          <td className="px-3 py-2"><ResultMark check={r.check} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {/* Cards under md */}
                  <div className="divide-y divide-border/70 md:hidden">
                    {liveRows.map((r, i) => (
                      <div key={r.parameter_name} className={cn("px-4 py-3", r.check === "fail" && "bg-red-50/50 dark:bg-red-950/10")}>
                        <div className="flex items-center justify-between gap-2">
                          <p className="min-w-0 break-words font-semibold">{r.parameter_name}</p>
                          <ResultMark check={r.check} />
                        </div>
                        <p className="mt-0.5 break-words text-xs text-muted-foreground">
                          Standard <span className="font-mono">{r.quality_standard || "—"}</span>
                        </p>
                        <div className="mt-2">
                          {editable && shownIsCurrent ? (
                            <ResultInput r={r} i={i + 100} inputs={inputs} onChange={(v) => { setValues((s) => ({ ...s, [r.parameter_name]: v })); touch(); }} />
                          ) : (
                            <p className="font-mono">{r.quality_realized || "—"}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </Panel>

            {/* Decision — on the page: pick one, give the reason, confirm */}
            {showDecisions && (
              <Panel title="Decision" icon={CheckCircle2} bodyClassName="space-y-3 p-4 sm:p-5">
                <p className="text-[13px] text-muted-foreground">
                  {m.status === "REJECTED"
                    ? "A failed batch can only be sent for re-test (rework, then a new attempt)."
                    : "Pass gives the batch its number and is final. Re-test, On hold and Fail need a reason."}
                  {limit && !sheet.allowed.includes("REWORK") ? ` Attempt ${sheet.current_attempt} is the last of ${limit} — no further re-test.` : ""}
                  {leavesOrder
                    ? " The process order's status is not changed by QC; passing writes the batch number onto it."
                    : " The process order's status follows the decision."}
                </p>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                  {sheet.allowed.map((s) => {
                    const D = DECISION_LOOK[s] || DECISION_LOOK.HOLD;
                    const Icon = D.icon;
                    const active = decision?.status === s;
                    return (
                      <Button
                        key={s}
                        variant="outline"
                        aria-pressed={active}
                        className={cn("h-10 border", D.className, active && "ring-2 ring-primary ring-offset-1", decision && !active && "opacity-60")}
                        disabled={busy}
                        onClick={() => pick(s)}
                      >
                        <Icon className="h-4 w-4" /> {DECISIONS[s]?.label || s}
                      </Button>
                    );
                  })}
                </div>
                {decision && (
                  <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3 sm:p-4">
                    <p className="text-[13px]">{helpOf(decision.status)}</p>
                    {decision.confirm && (
                      <div className={cn("rounded-lg px-3 py-2 text-[13px]", CHIP.bad)}>
                        <p className="font-semibold">Out of standard:</p>
                        <ul className="mt-1 list-disc pl-5">
                          {decision.confirm.map((f) => <li key={f} className="break-words">{f}</li>)}
                        </ul>
                        <p className="mt-1">Pass it anyway?</p>
                      </div>
                    )}
                    {decision.status === "APPROVED" && !decision.confirm && live.failed > 0 && (
                      <p className={cn("flex items-start gap-2 rounded-lg px-3 py-2 text-[13px]", CHIP.warn)}>
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {live.failed} result(s) are out of standard.
                      </p>
                    )}
                    {NEEDS_REASON.has(decision.status) && (
                      <label className="block space-y-1">
                        <span className="text-sm font-medium">Reason</span>
                        <Textarea rows={3} maxLength={255} value={decision.reason} onChange={(e) => setDecision((d) => ({ ...d, reason: e.target.value }))} placeholder="Why?" />
                        <span className="block text-right text-[11px] tabular-nums text-muted-foreground">{decision.reason.length}/255</span>
                      </label>
                    )}
                    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                      <Button variant="outline" onClick={() => setDecision(null)} disabled={busy}>Cancel</Button>
                      <Button
                        className={cn("border", DECISION_LOOK[decision.status]?.className)}
                        onClick={decide}
                        disabled={busy || (NEEDS_REASON.has(decision.status) && !decision.reason.trim())}
                      >
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        {decision.confirm ? "Pass anyway" : `Confirm: ${DECISIONS[decision.status]?.label}`}
                      </Button>
                    </div>
                  </div>
                )}
              </Panel>
            )}
          </div>

          {/* Side column */}
          <div className="min-w-0 space-y-4">
            <Panel title="Batch" icon={FlaskConical} bodyClassName="grid grid-cols-2 gap-x-4 gap-y-3 p-4">
              <Fact label="Process order">
                <Link href={`/accounting/material?tab=production&search=${m.proc_ord_no}`} className={cn(CODE_CHIP, "hover:underline")}>#{m.proc_ord_no}</Link>
              </Fact>
              <Fact label="Order status">{m.plan_status}</Fact>
              <Fact label="Plan date">{fmtDay(m.plan_date)}</Fact>
              <Fact label="Batch size" mono>{fmtQty(m.batch_size)}</Fact>
              <Fact label="Batch no" mono>{m.batch_no}</Fact>
              <Fact label="QC barcode" mono>{m.qc_barcode}</Fact>
              <div className="col-span-2">
                <Fact label="Customer">{m.customer_name}{m.sale_ord_no ? ` · SO ${m.sale_ord_no}` : ""}</Fact>
              </div>
              <div className="col-span-2 grid grid-cols-1 gap-3 border-t border-border/70 pt-3 min-[380px]:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Mfg date</span>
                  <Input type="date" value={dates.mfg_date} disabled={!editable} onChange={(e) => { setDates((d) => ({ ...d, mfg_date: e.target.value })); touch(); }} className="h-9" />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Expiry date</span>
                  <Input type="date" value={dates.expiry_date} disabled={!editable} onChange={(e) => { setDates((d) => ({ ...d, expiry_date: e.target.value })); touch(); }} className="h-9" />
                </label>
              </div>
              <label className="col-span-2 space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Remarks</span>
                <Textarea value={remarks} maxLength={255} disabled={!editable} rows={2} onChange={(e) => { setRemarks(e.target.value); touch(); }} placeholder="Notes for this batch" />
              </label>
            </Panel>

            <Panel title="History" icon={History} bodyClassName="p-4">
              {history.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
              ) : (
                <ol className="space-y-3 text-sm">
                  {history.map((h, i) =>
                    h.scan ? (
                      <li key={`s${i}`} className="flex gap-2.5">
                        <ScanLine className={cn("mt-0.5 h-4 w-4 shrink-0", h.is_late ? "text-red-600" : "text-muted-foreground")} />
                        <div className="min-w-0">
                          <p className="font-semibold">{h.stage}{h.is_late && <span className="ml-1.5 text-xs font-normal text-red-600">late</span>}</p>
                          <p className="text-[12px] text-muted-foreground">{fmtWhen(h.when)}{h.who && ` · ${h.who}`}</p>
                        </div>
                      </li>
                    ) : (
                      <li key={`h${i}`} className="flex gap-2.5">
                        <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", HISTORY_DOT[h.kind] || "bg-muted-foreground/60")} />
                        <div className="min-w-0">
                          <p className="font-semibold">{h.what}</p>
                          {h.note && <p className="break-words text-[13px] text-muted-foreground">{h.note}</p>}
                          <p className="text-[12px] text-muted-foreground">{fmtWhen(h.when)}{h.who && ` · ${h.who}`}</p>
                        </div>
                      </li>
                    ),
                  )}
                </ol>
              )}
            </Panel>
          </div>
        </div>
      </main>
    </div>
  );
}

/** Audit-trail events and factory scans, newest first. */
function mergeHistory(events = [], scans = []) {
  const list = [
    ...events,
    ...scans.map((s) => ({ scan: true, stage: s.stage, is_late: s.is_late, who: s.scanned_by || "", when: s.scanned_at })),
  ];
  return list.sort((a, b) => new Date(b.when) - new Date(a.when));
}

const fmtWhen = (d) => {
  if (!d) return "";
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? "" : x.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

/** Auto-save state in the header: Unsaved / Saving… / Saved hh:mm / Not saved (retry). */
function SaveIndicator({ save, onRetry }) {
  if (save.state === "idle") return null;
  if (save.state === "error")
    return (
      <Button variant="outline" onClick={onRetry} className="border-red-300 text-red-700 hover:bg-red-50 dark:text-red-300" title={save.error}>
        <CloudOff className="h-4 w-4" /> Not saved — retry
      </Button>
    );
  let label = "Unsaved changes";
  if (save.state === "saving") label = "Saving…";
  else if (save.state === "saved") label = `Saved ${save.at ? new Date(save.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : ""}`;
  return (
    <span className="inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-[13px] text-muted-foreground" role="status" aria-live="polite">
      {save.state === "saving" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Cloud className={cn("h-4 w-4", save.state === "saved" && "text-[#2f5139]")} />}
      {label}
    </span>
  );
}

/** One result box: Enter / ↓ moves to the next, ↑ to the previous. */
function ResultInput({ r, i, inputs, onChange }) {
  const move = (e, step) => {
    const list = inputs.current.filter(Boolean).filter((el) => el.offsetParent !== null);
    const at = list.indexOf(e.currentTarget);
    const next = list[at + step];
    if (next) {
      e.preventDefault();
      next.focus();
      next.select();
    }
  };
  return (
    <Input
      ref={(el) => (inputs.current[i] = el)}
      value={r.quality_realized}
      maxLength={50}
      inputMode={/\d/.test(r.quality_standard || "") ? "decimal" : "text"}
      aria-label={`${r.parameter_name} result`}
      placeholder={r.quality_standard ? `e.g. ${r.quality_standard}` : "Result"}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === "ArrowDown") move(e, 1);
        if (e.key === "ArrowUp") move(e, -1);
      }}
      className={cn("h-9 font-mono", resultTone(r.check))}
    />
  );
}
