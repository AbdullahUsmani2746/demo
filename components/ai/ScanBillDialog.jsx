"use client";
// components/ai/ScanBillDialog.jsx — "Scan bill" (feature ai.billScan, right
// ai.scan): choose what the document is and which form it becomes, take a photo
// (phone camera) or pick an image / PDF → POST /api/ai/scan → the review card
// (components/ai/DraftReview.jsx) → "Open as draft". The file is read once and
// not kept. Used on the voucher lists' toolbar (components/Category/Modal.jsx),
// in the chat panel and on the drafts page. Scrolls on a phone.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, FileUp, Loader2, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/HR/shared";
import { DRAFT_FORMS, SCAN_FORM_KEYS } from "@/lib/ai/drafts/forms";
import DraftReview from "@/components/ai/DraftReview";

const DOC_KINDS = [
  { value: "vendor_bill", label: "Vendor bill / invoice" },
  { value: "customer_po", label: "Customer purchase order" },
  { value: "payment_slip", label: "Payment / deposit slip, cheque" },
];
const DEFAULT_KIND = { grn: "vendor_bill", serviceInvoice: "vendor_bill", payment: "vendor_bill", receipt: "payment_slip", saleOrder: "customer_po" };
const firstFormFor = (kind) => SCAN_FORM_KEYS.find((k) => DRAFT_FORMS[k].scan.includes(kind));

export default function ScanBillDialog({ open, onOpenChange, defaultForm = null }) {
  const [kind, setKind] = useState(DEFAULT_KIND[defaultForm] || "vendor_bill");
  const [form, setForm] = useState(defaultForm && DRAFT_FORMS[defaultForm]?.scan.length ? defaultForm : firstFormFor("vendor_bill"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [draft, setDraft] = useState(null);
  const fileRef = useRef(null);
  const cameraRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setDraft(null);
    setError(null);
    const k = DEFAULT_KIND[defaultForm] || "vendor_bill";
    setKind(k);
    setForm(defaultForm && DRAFT_FORMS[defaultForm]?.scan.includes(k) ? defaultForm : firstFormFor(k));
  }, [open, defaultForm]);

  const forms = SCAN_FORM_KEYS.filter((k) => DRAFT_FORMS[k].scan.includes(kind));

  const send = async (file) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    setDraft(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("form", form);
      fd.append("docKind", kind);
      const res = await fetch("/api/ai/scan", { method: "POST", body: fd });
      let body = {};
      try {
        body = await res.json();
      } catch {
        body = {};
      }
      if (!res.ok) throw new Error(body.error || `The scan failed (${res.status}).`);
      setDraft(body.draft);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
      if (cameraRef.current) cameraRef.current.value = "";
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] w-[calc(100vw-1rem)] max-w-2xl overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ScanLine className="h-5 w-5 text-primary" /> Scan a bill into a draft</DialogTitle>
          <DialogDescription>The AI reads the document; the ERP finds the party and items and checks the figures. You check the draft and save it yourself — nothing is saved before that, and the file is not kept.</DialogDescription>
        </DialogHeader>

        {!draft && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">The document is a</Label>
                <NativeSelect
                  value={kind}
                  onChange={(e) => {
                    setKind(e.target.value);
                    if (!DRAFT_FORMS[form]?.scan.includes(e.target.value)) setForm(firstFormFor(e.target.value));
                  }}
                  className="w-full"
                  disabled={busy}
                >
                  {DOC_KINDS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Prepare it as</Label>
                <NativeSelect value={form} onChange={(e) => setForm(e.target.value)} className="w-full" disabled={busy}>
                  {forms.map((k) => <option key={k} value={k}>{DRAFT_FORMS[k].label}</option>)}
                </NativeSelect>
              </div>
            </div>
            <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => send(e.target.files?.[0])} />
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => send(e.target.files?.[0])} />
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => cameraRef.current?.click()} disabled={busy} className="gap-1.5">
                <Camera className="h-4 w-4" /> Take a photo
              </Button>
              <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={busy} className="gap-1.5">
                <FileUp className="h-4 w-4" /> Choose image or PDF
              </Button>
            </div>
            {busy && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Reading the document and checking it against your records…</p>
            )}
            {error && <p className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
            <p className="text-[11.5px] text-muted-foreground">
              Earlier drafts: <Link href="/accounting/ai/drafts" className="font-semibold text-primary underline" onClick={() => onOpenChange(false)}>My AI drafts</Link>
            </p>
          </div>
        )}

        {draft && (
          <DraftReview
            draft={draft}
            onChanged={(d) => (d ? setDraft(d) : onOpenChange(false))}
            onOpened={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
