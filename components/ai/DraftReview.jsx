"use client";
// components/ai/DraftReview.jsx — the review card of an AI draft (bill scan or
// chat): every value with what the ERP matched it to and how sure, the
// document's own figures, and every check (errors red, doubts amber, fine
// green). "Open as draft" puts it into the form (lib/ai/drafts/openClient.js);
// nothing is saved until the person saves the form. A scanned draft can be
// prepared as another form (no second AI call). Phone: one column, the lines as
// cards.
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, ExternalLink, FileText, Loader2, Sparkles, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, CHIP, NativeSelect } from "@/components/HR/shared";
import { DRAFT_FORMS, SCAN_FORM_KEYS } from "@/lib/ai/drafts/forms";
import { openDraftInForm } from "@/lib/ai/drafts/openClient";
import { cn } from "@/lib/utils";

const nf = (v) => (v == null || v === "" ? "—" : Number(v).toLocaleString("en-US", { maximumFractionDigits: 4 }));
const pct = (s) => `${Math.round((Number(s) || 0) * 100)}%`;

function Matched({ match, fallback }) {
  if (!match?.ref) return <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-300"><XCircle className="h-3.5 w-3.5" /> not found{fallback ? ` (“${fallback}”)` : ""}</span>;
  const weak = (match.score ?? 1) < 0.6;
  return (
    <span className="min-w-0">
      <span className={cn("font-medium", weak && "text-amber-800 dark:text-amber-300")}>{match.ref.name}</span>
      <span className="ml-1 text-[11px] text-muted-foreground">#{match.ref.code} · {pct(match.score)} by {match.how}</span>
      {match.candidates?.length > 0 && (
        <span className="block text-[11px] text-muted-foreground">or: {match.candidates.map((c) => `${c.name} (${pct(c.score)})`).join(", ")}</span>
      )}
    </span>
  );
}

const CHECK_TONE = { error: "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300", warn: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200", ok: "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200" };
const CHECK_ICON = { error: XCircle, warn: AlertTriangle, ok: CheckCircle2 };

export default function DraftReview({ draft, onChanged, onOpened }) {
  const router = useRouter();
  const [busy, setBusy] = useState(null);
  const p = draft.payload || {};
  const h = p.header || {};
  const x = p.extracted || null;
  const lines = p.lines || [];
  const checks = p.checks || [];
  const def = DRAFT_FORMS[draft.form];
  const errors = checks.filter((c) => c.level === "error").length;

  const open = () => {
    const r = openDraftInForm(draft, router.push);
    if (!r.ok) toast.error(r.reason);
    else onOpened?.();
  };
  const discard = async () => {
    setBusy("discard");
    try {
      await api(`/api/ai/drafts/${draft.id}`, { method: "PATCH", body: { status: "discarded" } });
      toast.success("Draft discarded");
      onChanged?.(null);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };
  const retarget = async (form) => {
    if (!form || form === draft.form) return;
    setBusy("retarget");
    try {
      const r = await api(`/api/ai/drafts/${draft.id}/retarget`, { method: "POST", body: { form } });
      onChanged?.(r.draft);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", CHIP.brand)}>
          <Sparkles className="h-3 w-3" /> {draft.kind === "scan" ? "Read by AI, checked by the ERP" : "Prepared from the chat"}
        </span>
        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", CHIP.muted)}>Not saved</span>
        {draft.source?.name && <span className="inline-flex min-w-0 items-center gap-1 truncate text-[11px] text-muted-foreground"><FileText className="h-3 w-3" />{draft.source.name}</span>}
      </div>
      <h3 className="text-base font-semibold">{draft.title}</h3>

      {checks.length > 0 && (
        <ul className="space-y-1.5">
          {checks.map((c, i) => {
            const Icon = CHECK_ICON[c.level] || AlertTriangle;
            return (
              <li key={i} className={cn("flex items-start gap-2 rounded-md border px-2 py-1.5 text-[12.5px]", CHECK_TONE[c.level] || CHECK_TONE.warn)}>
                <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0">
                  {c.message}
                  {c.href && (
                    <Link href={c.href} className="ml-1 inline-flex items-center gap-0.5 font-semibold underline">
                      open <ExternalLink className="h-3 w-3" />
                    </Link>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <dl className="grid gap-x-4 gap-y-1.5 rounded-lg border border-border p-3 text-sm sm:grid-cols-2">
        {(def?.partyField || h.partyMatch) && (
          <div className="min-w-0 sm:col-span-2">
            <dt className="text-[11px] font-semibold uppercase text-muted-foreground">{def?.partyKind === "customer" ? "Customer" : def?.partyKind === "vendor" ? "Vendor" : "Party"}{x?.party?.name ? ` — read “${x.party.name}”${x.party.ntn ? `, NTN ${x.party.ntn}` : ""}` : ""}</dt>
            <dd><Matched match={h.partyMatch} fallback={x?.party?.name} /></dd>
          </div>
        )}
        {h.cashBank && (
          <div className="min-w-0"><dt className="text-[11px] font-semibold uppercase text-muted-foreground">Cash / bank</dt><dd>{h.cashBank.name}</dd></div>
        )}
        {h.godown && (
          <div className="min-w-0"><dt className="text-[11px] font-semibold uppercase text-muted-foreground">Godown (usual)</dt><dd>{h.godown.name}</dd></div>
        )}
        {h.docNo && <div><dt className="text-[11px] font-semibold uppercase text-muted-foreground">Bill / ref no</dt><dd>{h.docNo}</dd></div>}
        {h.docDate && <div><dt className="text-[11px] font-semibold uppercase text-muted-foreground">Document date</dt><dd>{h.docDate}</dd></div>}
        {x && (
          <div className="min-w-0 sm:col-span-2">
            <dt className="text-[11px] font-semibold uppercase text-muted-foreground">On the document</dt>
            <dd className="text-[12.5px]">Subtotal {nf(x.subtotal)} · Tax {nf(x.tax_total)}{x.other_charges ? ` · Charges ${nf(x.other_charges)}` : ""} · Total <b>{nf(x.total)}</b></dd>
          </div>
        )}
      </dl>

      {lines.length > 0 && (
        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i} className="rounded-lg border border-border p-2.5 text-sm">
              <p className="text-[11px] font-semibold uppercase text-muted-foreground">Line {i + 1}{l.description ? ` — read “${l.description}”` : ""}</p>
              <div className="mt-0.5"><Matched match={l.match} fallback={l.description} /></div>
              <p className="mt-1 grid grid-cols-2 gap-x-3 text-[12.5px] sm:grid-cols-4">
                {l.qty != null && <span>Qty <b>{nf(l.qty)}</b>{l.unit ? ` ${l.unit}` : ""}</span>}
                {l.rate != null && <span>Rate <b>{nf(l.rate)}</b>{l.erpRate ? <span className="text-[11px] text-muted-foreground"> ({l.erpRate.how})</span> : null}</span>}
                {l.amount != null && <span>Amount <b>{nf(l.amount)}</b></span>}
                {l.debit != null && <span>Debit <b>{nf(l.debit)}</b></span>}
                {l.credit != null && <span>Credit <b>{nf(l.credit)}</b></span>}
                {l.taxRate != null && <span>Tax {nf(l.taxRate)}%</span>}
              </p>
            </div>
          ))}
        </div>
      )}

      {draft.form === "grn" && lines.some((l) => l.rate != null) && (
        <p className="text-[11.5px] text-muted-foreground">The bill&apos;s rates are not put on the GRN — they are priced on Purchase Invoicing as usual.</p>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        {draft.status === "open" ? (
          <>
            <Button onClick={open} className="gap-1.5">
              <ExternalLink className="h-4 w-4" /> Open as draft{def ? ` (${def.label})` : ""}
            </Button>
            {draft.kind === "scan" && (
              <NativeSelect value="" onChange={(e) => retarget(e.target.value)} disabled={Boolean(busy)} className="h-9 max-w-full">
                <option value="">Prepare as another form…</option>
                {SCAN_FORM_KEYS.filter((k) => k !== draft.form).map((k) => (
                  <option key={k} value={k}>{DRAFT_FORMS[k].label}</option>
                ))}
              </NativeSelect>
            )}
            <Button variant="ghost" size="sm" className="ml-auto gap-1 text-muted-foreground" onClick={discard} disabled={Boolean(busy)}>
              {busy === "discard" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Discard
            </Button>
            {busy === "retarget" && <Loader2 className="h-4 w-4 animate-spin" />}
          </>
        ) : (
          <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize", CHIP.muted)}>{draft.status}</span>
        )}
      </div>
      {errors > 0 && draft.status === "open" && (
        <p className="text-[11.5px] text-muted-foreground">{errors} value(s) above could not be filled in — the form opens with them empty for you to pick.</p>
      )}
    </div>
  );
}
