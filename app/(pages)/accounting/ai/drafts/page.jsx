"use client";
// /accounting/ai/drafts — the person's own AI drafts (bill scans, chat):
// open / used / discarded, each opening its review card; "Scan a bill" here too.
// Features ai.assistant + ai.billScan or ai.draftFromChat (the API refuses
// otherwise). Phone: one card per draft.
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, FileText, ScanLine, Sparkles, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, CHIP, EmptyState, HR_MAIN, HR_PAGE, NativeSelect, PageHeader } from "@/components/HR/shared";
import { useFeatures } from "@/hooks/useFeatures";
import { usePermissions } from "@/hooks/usePermissions";
import { AI_PERMS, AI_PHASE3_FEATURES, aiFeatureOn } from "@/lib/ai/catalog";
import ScanBillDialog from "@/components/ai/ScanBillDialog";
import { cn } from "@/lib/utils";

const when = (d) => (d ? new Date(d).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

export default function AiDraftsPage() {
  const features = useFeatures();
  const { can } = usePermissions();
  const [status, setStatus] = useState("open");
  const [scan, setScan] = useState(false);
  const q = useQuery({ queryKey: ["ai-drafts", status], queryFn: () => api(`/api/ai/drafts?status=${status}`), retry: false });
  const canScan = aiFeatureOn(features, AI_PHASE3_FEATURES.billScan) && can(AI_PERMS.scan);
  const drafts = q.data?.drafts || [];
  return (
    <div className={HR_PAGE}>
      <PageHeader
        icon={Sparkles}
        title="My AI drafts"
        subtitle="Documents the AI prepared for you — from a scanned bill or the chat. Nothing here is saved to the books until you open it in its form and save it."
        actions={
          canScan ? (
            <Button size="sm" className="gap-1.5" onClick={() => setScan(true)}>
              <ScanLine className="h-4 w-4" /> Scan a bill
            </Button>
          ) : null
        }
      />
      <main className={HR_MAIN}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="open">Open</option>
            <option value="used">Saved from</option>
            <option value="discarded">Discarded</option>
            <option value="all">All</option>
          </NativeSelect>
          <span className="text-xs text-muted-foreground">Drafts are kept for a few days (Admin → AI → Drafts & scans).</span>
        </div>
        {q.error && <p className="text-sm text-red-700">{q.error.message}</p>}
        {!q.isLoading && !q.error && drafts.length === 0 && <EmptyState icon={FileText} title="No drafts" hint="Scan a bill, or ask the assistant to prepare a document." />}
        <div className="grid gap-3 md:grid-cols-2">
          {drafts.map((d) => (
            <Link key={d.id} href={d.href} className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-border bg-background p-3 hover:border-primary/40">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", CHIP.brand)}>{d.form_label}</span>
                <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize", CHIP[d.status === "open" ? "warn" : "muted"])}>{d.status === "used" ? "saved from" : d.status}</span>
                <span className="text-[11px] text-muted-foreground">{d.kind === "scan" ? "scan" : "chat"} · {when(d.created_at)}</span>
              </div>
              <p className="truncate text-sm font-semibold">{d.title}</p>
              <p className="flex flex-wrap gap-3 text-[12px] text-muted-foreground">
                <span>{d.lines} line(s)</span>
                {d.errors > 0 && <span className="inline-flex items-center gap-1 text-red-700"><XCircle className="h-3.5 w-3.5" />{d.errors} to pick</span>}
                {d.warnings > 0 && <span className="inline-flex items-center gap-1 text-amber-700"><AlertTriangle className="h-3.5 w-3.5" />{d.warnings} to check</span>}
                {d.source?.name && <span className="truncate">{d.source.name}</span>}
              </p>
            </Link>
          ))}
        </div>
      </main>
      {canScan && <ScanBillDialog open={scan} onOpenChange={setScan} />}
    </div>
  );
}
