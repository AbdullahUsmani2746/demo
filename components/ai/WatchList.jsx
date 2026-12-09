"use client";
// components/ai/WatchList.jsx — the AI watch list (/accounting/ai/watch, right
// ai.watch.view; features ai.assistant + ai.watch). What the watch rules found
// (lib/ai/watch/*): the facts worked out by the ERP, the AI's explanation when
// there is one, a link to the voucher (voucherHref). Holders of ai.watch.decide
// mark a finding seen, dismissed or resolved (with a note) or open it again.
// Phone: one card per finding; md and up the same cards in two columns.
import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Eye, FileText, Loader2, RotateCcw, ScanSearch, Search, Sparkles, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, CHIP, EmptyState, HR_MAIN, HR_PAGE, NativeSelect, PageHeader } from "@/components/HR/shared";
import { useFeatures } from "@/hooks/useFeatures";
import { aiFeatureOn } from "@/lib/ai/catalog";
import { cn } from "@/lib/utils";

const STATUS_TONE = { open: "bad", seen: "warn", dismissed: "muted", resolved: "ok" };
const SEVERITY_TONE = { high: "bad", medium: "warn", low: "muted" };
const when = (d) => (d ? new Date(d).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const Chip = ({ tone = "muted", children }) => <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize", CHIP[tone])}>{children}</span>;

function FindingCard({ f, canDecide, onDecide }) {
  return (
    <article className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-background p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip tone={SEVERITY_TONE[f.severity]}>{f.severity}</Chip>
        <Chip tone={STATUS_TONE[f.status]}>{f.status}</Chip>
        <span className="min-w-0 truncate text-xs font-semibold text-muted-foreground">{f.rule}</span>
        <span className="ml-auto text-[11px] text-muted-foreground">{when(f.found_at)}</span>
      </div>
      <p className="text-sm text-foreground">{f.facts_text}</p>
      {f.explanation && (
        <p className="rounded-lg bg-primary/[0.04] p-2 text-[13px] text-foreground">
          <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold text-primary">
            <Sparkles className="h-3 w-3" /> AI
          </span>
          {f.explanation}
        </p>
      )}
      {(f.decided_by || f.note) && (
        <p className="text-xs text-muted-foreground">
          {f.decided_by ? `${f.status} by ${f.decided_by} · ${when(f.decided_at)}` : ""}
          {f.note ? ` — “${f.note}”` : ""}
        </p>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-1.5">
        {f.href && (
          <Button variant="outline" size="sm" className="h-8 gap-1.5" asChild>
            <Link href={f.href}>
              <FileText className="h-3.5 w-3.5" /> {f.record_ref || "Open"}
            </Link>
          </Button>
        )}
        {canDecide && (
          <span className="ml-auto flex flex-wrap gap-1">
            {f.status === "open" && (
              <Button variant="ghost" size="sm" className="h-8 gap-1" onClick={() => onDecide(f, "seen")}>
                <Eye className="h-3.5 w-3.5" /> Seen
              </Button>
            )}
            {(f.status === "open" || f.status === "seen") && (
              <>
                <Button variant="ghost" size="sm" className="h-8 gap-1" onClick={() => onDecide(f, "dismissed")}>
                  <XCircle className="h-3.5 w-3.5" /> Dismiss
                </Button>
                <Button variant="ghost" size="sm" className="h-8 gap-1" onClick={() => onDecide(f, "resolved")}>
                  <CheckCircle2 className="h-3.5 w-3.5" /> Resolved
                </Button>
              </>
            )}
            {(f.status === "dismissed" || f.status === "resolved") && (
              <Button variant="ghost" size="sm" className="h-8 gap-1" onClick={() => onDecide(f, "open")}>
                <RotateCcw className="h-3.5 w-3.5" /> Open again
              </Button>
            )}
          </span>
        )}
      </div>
    </article>
  );
}

export default function WatchList() {
  const features = useFeatures();
  const on = aiFeatureOn(features, "ai.watch");
  const qc = useQueryClient();
  const [status, setStatus] = useState("active");
  const [rule, setRule] = useState("");
  const [severity, setSeverity] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [ask, setAsk] = useState(null); // { f, status }
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const params = new URLSearchParams({ status, rule, severity, search, page: String(page) }).toString();
  const list = useQuery({ queryKey: ["ai-watch", params], queryFn: () => api(`/api/ai/watch/findings?${params}`), enabled: on, retry: false });
  const rules = useQuery({ queryKey: ["ai-watch-rules"], queryFn: () => api("/api/ai/watch/rules"), enabled: on, retry: false });

  const decide = async (f, next, text = "") => {
    setSaving(true);
    try {
      await api(`/api/ai/watch/findings/${f.id}`, { method: "PATCH", body: { status: next, note: text } });
      toast.success(next === "open" ? "Opened again" : `Marked ${next}`);
      setAsk(null);
      setNote("");
      qc.invalidateQueries({ queryKey: ["ai-watch"] });
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };
  const onDecide = (f, next) => (next === "dismissed" || next === "resolved" ? (setNote(""), setAsk({ f, status: next })) : decide(f, next));

  if (!features.isLoading && !on) {
    return (
      <div className={HR_PAGE}>
        <PageHeader icon={ScanSearch} title="AI watch list" subtitle="Unusual entries found by the watch rules" />
        <main className={HR_MAIN}>
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">The watch list is switched off (Settings → Features → AI → Unusual entries).</p>
        </main>
      </div>
    );
  }

  const rows = list.data?.rows || [];
  const total = list.data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / (list.data?.pageSize || 50)));
  return (
    <div className={HR_PAGE}>
      <PageHeader
        icon={ScanSearch}
        title="AI watch list"
        subtitle="Unusual entries found by the watch rules — the facts are worked out by the ERP; the AI only explains them."
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link href="/accounting/reports/aiFindings">AI Findings report</Link>
          </Button>
        }
      />
      <main className={HR_MAIN}>
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <NativeSelect value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))} aria-label="Status" className="w-full sm:w-44">
            <option value="active">Open or seen</option>
            <option value="open">Open</option>
            <option value="seen">Seen</option>
            <option value="dismissed">Dismissed</option>
            <option value="resolved">Resolved</option>
            <option value="">All</option>
          </NativeSelect>
          <NativeSelect value={rule} onChange={(e) => (setRule(e.target.value), setPage(1))} aria-label="Rule" className="w-full sm:w-60">
            <option value="">Every rule</option>
            {(rules.data?.data || []).map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </NativeSelect>
          <NativeSelect value={severity} onChange={(e) => (setSeverity(e.target.value), setPage(1))} aria-label="Severity" className="w-full sm:w-36">
            <option value="">Any severity</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </NativeSelect>
          <form
            className="flex w-full gap-2 sm:w-auto"
            onSubmit={(e) => {
              e.preventDefault();
              setSearch(searchInput.trim());
              setPage(1);
            }}
          >
            <Input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search entry or text" className="min-w-0 flex-1 sm:w-56" />
            <Button type="submit" variant="outline" size="icon" aria-label="Search">
              <Search className="h-4 w-4" />
            </Button>
          </form>
          <span className="ml-auto text-xs text-muted-foreground">{total.toLocaleString()} found</span>
        </div>

        {list.isLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
        ) : list.error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{list.error.message}</p>
        ) : rows.length === 0 ? (
          <EmptyState icon={ScanSearch} title="Nothing here" hint="No findings match these filters." />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {rows.map((f) => (
              <FindingCard key={f.id} f={f} canDecide={Boolean(list.data?.can?.decide)} onDecide={onDecide} />
            ))}
          </div>
        )}
        {pages > 1 && (
          <div className="mt-4 flex items-center justify-center gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <span className="text-xs text-muted-foreground">Page {page} of {pages}</span>
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        )}
      </main>

      <Dialog open={Boolean(ask)} onOpenChange={(o) => !o && setAsk(null)}>
        <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{ask?.status === "dismissed" ? "Dismiss this finding" : "Mark as resolved"}</DialogTitle>
            <DialogDescription>{ask?.f?.facts_text}</DialogDescription>
          </DialogHeader>
          <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={ask?.status === "dismissed" ? "Why is it fine?" : "What was done?"} maxLength={500} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setAsk(null)}>Cancel</Button>
            <Button disabled={!note.trim() || saving} onClick={() => decide(ask.f, ask.status, note)}>
              {saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
