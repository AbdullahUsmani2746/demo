"use client";
// components/ai/admin/Phase4Tabs.jsx — Admin → AI tabs of phase 4 (right ai.manage;
// Knowledge base: ai.knowledge.manage). Everything here is DATA:
//   CostTab       Settings "aiSettings" sub-keys answerWords, answerCache, batch,
//                 dailyCost, forecast, whatIf, monthlyReport (lib/ai/settingsDefs.js)
//                 + today's spend and the batches kept (GET /api/ai/admin/jobs).
//                 Which tools each kind of question gets, the compact report
//                 list and "private only" are on Routing; a local / private
//                 provider and its batch discount on Providers.
//   KnowledgeTab  the company's own documents (ai_company_docs, lib/ai/knowledge.js):
//                 typed or uploaded as .txt / .md, optionally only for some roles.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookText, FileUp, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, CHIP, NativeSelect } from "@/components/HR/shared";
import { useRoles } from "@/hooks/useRoles";
import { cn } from "@/lib/utils";
import { FeatureNote, Loading, Num, SaveBar, Toggle, useAiSettings } from "@/components/ai/admin/Phase2Tabs";

const Chip = ({ tone = "muted", children }) => <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold", CHIP[tone])}>{children}</span>;
const usd = (n) => `$${Number(n || 0).toFixed(Number(n) < 1 ? 4 : 2)}`;

// ── Cost & extras ────────────────────────────────────────────────────────────
export function CostTab() {
  const s = useAiSettings();
  const jobs = useQuery({ queryKey: ["ai-admin", "jobs"], queryFn: () => api("/api/ai/admin/jobs") });
  if (!s.v) return <Loading />;
  const v = s.v;
  return (
    <section className="space-y-6">
      <div className="space-y-3">
        <h2 className="text-base font-semibold">Cost savings</h2>
        <p className="text-sm text-muted-foreground">
          The biggest saving is on <b>Routing</b>: give each kind of question only the tools it needs (a how-to question needs only the user guide) and a
          compact report list where filters are not needed up front — every question then sends far fewer tokens. Short answers, the repeat-answer cache and
          batches below save the rest.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Num label="Answers: at most … words (0 = no limit)" value={v.answerWords} onChange={(x) => s.setV((o) => ({ ...o, answerWords: x }))} hint="Unless a table is needed. The model's max output is on Models." />
          <Num label="Repeat the same answer within … minutes (0 = off)" value={v.answerCache.minutes} onChange={(x) => s.setSub("answerCache", { minutes: x })} hint="Same person, same first question, same page — no AI call. “Ask again fresh” always asks." />
          <Num label="Daily spend alert at USD (0 = off)" step="0.01" value={v.dailyCost.limit} onChange={(x) => s.setSub("dailyCost", { limit: x })} hint="Event “AI spend today passed the daily limit” — who: Admin → Notifications" />
          <Num label="Early warning at … % of it (0 = none)" value={v.dailyCost.warnPercent} onChange={(x) => s.setSub("dailyCost", { warnPercent: x })} />
        </div>
        {jobs.data && <p className="text-xs text-muted-foreground">Spent today: <b>{usd(jobs.data.spentToday)}</b> (AI Usage report for the detail).</p>}
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">Batches for background texts</h2>
        <p className="text-sm text-muted-foreground">
          Morning summaries, the monthly report and watch explanations can go as one batch at the provider&apos;s batch price (Anthropic: half price — set
          on Providers → batch discount) and are picked up a little later. Morning summaries are then sent an hour after their figures are read. A
          provider without a batch API, or a batch not back in time, gets the normal call.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Toggle label="Use batches" checked={v.batch.enabled} onChange={(c) => s.setSub("batch", { enabled: c })} />
          <Toggle label="Morning summaries" checked={v.batch.morningSummary} onChange={(c) => s.setSub("batch", { morningSummary: c })} />
          <Toggle label="Monthly report" checked={v.batch.monthlyReport} onChange={(c) => s.setSub("batch", { monthlyReport: c })} />
          <Toggle label="Watch explanations" checked={v.batch.watch} onChange={(c) => s.setSub("batch", { watch: c })} />
          <Num label="Give up on a batch after … minutes" value={v.batch.maxWaitMinutes} onChange={(x) => s.setSub("batch", { maxWaitMinutes: x })} />
        </div>
        {jobs.data?.batches?.length > 0 && (
          <ul className="divide-y divide-border rounded-lg border border-border text-sm">
            {jobs.data.batches.map((b) => (
              <li key={b.code} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <Chip tone={b.status === "submitted" ? "warn" : b.status === "ended" ? "ok" : "muted"}>{b.status}</Chip>
                <span className="font-medium">{b.job}</span>
                <span className="text-xs text-muted-foreground">{b.items} text(s) · sent {b.submitted_at ? new Date(b.submitted_at).toLocaleString("en-GB") : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">Forecast and what-if</h2>
        <FeatureNote featureKey="ai.forecast" label="Sales forecast" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Num label="Forecast: months of history (12–36)" value={v.forecast.historyMonths} onChange={(x) => s.setSub("forecast", { historyMonths: x })} hint="A seasonal pattern needs 24" />
          <Num label="Forecast: months ahead (1–3)" value={v.forecast.months} onChange={(x) => s.setSub("forecast", { months: x })} />
          <Num label="What-if: base = average of the last … months" value={v.whatIf.months} onChange={(x) => s.setSub("whatIf", { months: x })} />
        </div>
        <p className="text-[11px] text-muted-foreground">Worked out by the ERP (reports Sales Forecast and What-if Estimate); the chat only quotes them.</p>
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">Monthly management report</h2>
        <FeatureNote featureKey="ai.monthlyReport" label="Monthly management report" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Num label="Made on day … of the month (1–28)" value={v.monthlyReport.day} onChange={(x) => s.setSub("monthlyReport", { day: x })} />
          <Num label="From hour (0–23, company time zone)" value={v.monthlyReport.hour} onChange={(x) => s.setSub("monthlyReport", { hour: x })} />
          <div className="space-y-1">
            <Label className="text-xs font-semibold">Language</Label>
            <NativeSelect className="w-full" value={v.monthlyReport.language} onChange={(e) => s.setSub("monthlyReport", { language: e.target.value })}>
              {["English", "Urdu", "Roman Urdu"].map((l) => <option key={l} value={l}>{l}</option>)}
            </NativeSelect>
          </div>
          <Num label="Length (words)" value={v.monthlyReport.maxWords} onChange={(x) => s.setSub("monthlyReport", { maxWords: x })} />
        </div>
        <p className="text-[11px] text-muted-foreground">Who sees it: right ai.monthlyReport.view; who is told: Admin → Notifications → “Monthly management report ready”. Route “monthly” on Routing writes it.</p>
      </div>
      <SaveBar s={s} />
    </section>
  );
}

// ── Knowledge base ───────────────────────────────────────────────────────────
const BLANK = { id: null, title: "", body: "", roles: [], source_name: null, is_active: true };

function DocEditor({ doc, onDone }) {
  const { activeRoles } = useRoles();
  const [d, setD] = useState(doc);
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setD((o) => ({ ...o, [k]: v }));
  const readFile = (file) => {
    if (!file) return;
    if (!/\.(txt|md|markdown)$/i.test(file.name) && !/^text\//.test(file.type)) {
      toast.error("Text or Markdown files only (.txt, .md). For a PDF, copy its text in.");
      return;
    }
    if (file.size > 400_000) {
      toast.error("The file is too large (400 KB at most).");
      return;
    }
    const r = new FileReader();
    r.onload = () => setD((o) => ({ ...o, body: String(r.result || ""), source_name: file.name, title: o.title || file.name.replace(/\.[^.]+$/, "") }));
    r.readAsText(file);
  };
  const save = async () => {
    setSaving(true);
    try {
      const body = { title: d.title, body: d.body, roles: d.roles, source_name: d.source_name || null, is_active: d.is_active };
      await api(d.id ? `/api/ai/admin/knowledge?id=${d.id}` : "/api/ai/admin/knowledge", { method: d.id ? "PUT" : "POST", body });
      toast.success("Document saved and indexed");
      onDone(true);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };
  const roles = new Set(d.roles || []);
  return (
    <div className="space-y-3 rounded-xl border border-border p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-xs font-semibold">Title</Label>
          <Input value={d.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Credit policy for distributors" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs font-semibold">Load from a file (.txt / .md)</Label>
          <label className="flex h-10 cursor-pointer items-center gap-2 rounded-md border border-dashed border-border px-3 text-sm text-muted-foreground hover:bg-muted">
            <FileUp className="h-4 w-4" /> {d.source_name || "Choose a file…"}
            <input type="file" accept=".txt,.md,.markdown,text/plain,text/markdown" className="hidden" onChange={(e) => readFile(e.target.files?.[0])} />
          </label>
        </div>
      </div>
      <div className="space-y-1">
        <Label className="text-xs font-semibold">Text (Markdown headings ## split it into sections the assistant finds)</Label>
        <Textarea rows={12} value={d.body} onChange={(e) => set("body", e.target.value)} />
        <p className="text-[11px] text-muted-foreground">{d.body.length.toLocaleString()} characters</p>
      </div>
      <div className="space-y-1">
        <Label className="text-xs font-semibold">Only for these roles (none ticked = everyone who may use the assistant)</Label>
        <div className="flex flex-wrap gap-2">
          {activeRoles.map((r) => (
            <label key={r.code} className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs">
              <input type="checkbox" checked={roles.has(r.code)} onChange={(e) => set("roles", e.target.checked ? [...roles, r.code] : [...roles].filter((x) => x !== r.code))} />
              {r.name}
            </label>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={Boolean(d.is_active)} onCheckedChange={(c) => set("is_active", c)} /> Searched by the assistant
        </label>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => onDone(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving || !d.title.trim() || !d.body.trim()}>
            {saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Save
          </Button>
        </div>
      </div>
    </div>
  );
}

export function KnowledgeTab() {
  const qc = useQueryClient();
  const { roleName } = useRoles();
  const q = useQuery({ queryKey: ["ai-admin", "knowledge"], queryFn: () => api("/api/ai/admin/knowledge"), retry: false });
  const [editing, setEditing] = useState(null);
  const open = async (id) => {
    try {
      const r = await api(`/api/ai/admin/knowledge?id=${id}`);
      setEditing({ ...BLANK, ...r.doc });
    } catch (e) {
      toast.error(e.message);
    }
  };
  const remove = async (doc) => {
    if (!window.confirm(`Delete “${doc.title}”? The assistant will no longer find it.`)) return;
    try {
      await api(`/api/ai/admin/knowledge?id=${doc.id}`, { method: "DELETE" });
      qc.invalidateQueries({ queryKey: ["ai-admin", "knowledge"] });
    } catch (e) {
      toast.error(e.message);
    }
  };
  const done = (saved) => {
    setEditing(null);
    if (saved) qc.invalidateQueries({ queryKey: ["ai-admin", "knowledge"] });
  };
  const docs = q.data?.docs || [];
  return (
    <section className="space-y-4">
      <FeatureNote featureKey="ai.knowledgeBase" label="Company knowledge base" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-sm text-muted-foreground">
          The company&apos;s own policies, SOPs, price rules and FAQs. The assistant searches them together with the user guide (search_help) and names the
          document it used. Rebuilding the Help index never removes them. Right ai.knowledge.manage.
        </p>
        {!editing && (
          <Button size="sm" className="gap-1.5" onClick={() => setEditing({ ...BLANK })} disabled={Boolean(q.error)}>
            <Plus className="h-4 w-4" /> New document
          </Button>
        )}
      </div>
      {editing && <DocEditor doc={editing} onDone={done} />}
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <p className="text-sm text-muted-foreground">{q.error.message}</p>
      ) : docs.length === 0 ? (
        <p className="rounded-md border border-dashed border-border p-4 text-center text-sm text-muted-foreground">No company documents yet.</p>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2">
          {docs.map((d) => (
            <li key={d.id} className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-border bg-background p-3">
              <div className="flex items-start gap-2">
                <BookText className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <p className="min-w-0 flex-1 font-semibold">{d.title}</p>
                <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Edit" onClick={() => open(d.id)}><Pencil className="h-3.5 w-3.5" /></Button>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-red-700" aria-label="Delete" onClick={() => remove(d)}><Trash2 className="h-3.5 w-3.5" /></Button>
              </div>
              <p className="line-clamp-2 text-xs text-muted-foreground">{d.preview}</p>
              <div className="flex flex-wrap gap-1.5">
                {d.is_active ? <Chip tone="ok">{d.sections} section(s)</Chip> : <Chip>not searched</Chip>}
                <Chip>{d.roles?.length ? d.roles.map(roleName).join(", ") : "everyone"}</Chip>
                {d.source_name && <Chip>{d.source_name}</Chip>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
