"use client";
// components/ai/admin/Phase2Tabs.jsx — Admin → AI tabs of phase 2 (right ai.manage).
// Every threshold / schedule / recipient here is DATA: Settings "aiSettings"
// sub-keys (lib/ai/settingsDefs.js) and the ai_watch_rules table. Who receives
// the notifications is set on Admin → Notifications. Each tab says when its
// feature (Settings → Features → AI) is off.
//   SummariesTab      Explain (rows compared, contributors) + morning summary
//                     (hour, language, length, per-person overrides)
//   WatchTab          watch settings (interval, working hours / days, AI
//                     explanation) + the rules (kind + parameters) + Run now
//   StockCoverTab     days looked back, warning days, daily time, per godown, Send now
//   ApprovalFactsTab  history looked at for "usual"
import { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, PlayCircle, Plus, Send, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { api, CHIP, NativeSelect } from "@/components/HR/shared";
import { useFeatures } from "@/hooks/useFeatures";
import { aiFeatureOn, FINDING_SEVERITIES } from "@/lib/ai/catalog";
import { WATCH_KINDS, WATCH_TRAN_CODES, resolveWatchParams, watchKind } from "@/lib/ai/watch/kinds";
import { cn } from "@/lib/utils";
import EntityTab from "@/components/ai/admin/EntityTab";
import PersonPicker from "@/components/ai/admin/PersonPicker";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The whole aiSettings object, one sub-key edited, saved as a whole (the server checks every value). */
export function useAiSettings() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["ai-admin", "settings"], queryFn: () => api("/api/ai/admin/settings") });
  const [v, setV] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (q.data?.values) setV(q.data.values);
  }, [q.data]);
  const setSub = (sub, patch) => setV((o) => ({ ...o, [sub]: { ...o[sub], ...patch } }));
  const save = async () => {
    setSaving(true);
    try {
      const r = await api("/api/ai/admin/settings", { method: "PUT", body: { values: v } });
      setV(r.values);
      toast.success("Settings saved");
      qc.invalidateQueries({ queryKey: ["ai-admin", "settings"] });
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };
  return { v, setV, setSub, save, saving, defaults: q.data?.defaults };
}

export function FeatureNote({ featureKey, label }) {
  const features = useFeatures();
  if (features.isLoading || aiFeatureOn(features, featureKey)) return null;
  return (
    <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      “{label}” is switched off (Settings → Features → AI). These settings are kept and apply once it is on.
    </p>
  );
}

export function Num({ label, value, onChange, hint, step }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs font-semibold">{label}</Label>
      <Input type="number" step={step || "1"} value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))} />
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}
function Text({ label, value, onChange, hint, placeholder }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs font-semibold">{label}</Label>
      <Input value={value ?? ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}
export function Toggle({ label, checked, onChange }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
      <Label className="text-sm">{label}</Label>
      <Switch checked={Boolean(checked)} onCheckedChange={onChange} />
    </div>
  );
}
export function SaveBar({ s }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button onClick={s.save} disabled={s.saving}>{s.saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Save</Button>
    </div>
  );
}
export const Loading = () => <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>;

// ── Explain & morning summary ────────────────────────────────────────────────
export function SummariesTab() {
  const s = useAiSettings();
  const [person, setPerson] = useState("");
  const names = useQuery({
    queryKey: ["ai-admin", "people-ids", Object.keys(s.v?.morningSummary?.people || {}).join(",")],
    queryFn: () => api(`/api/ai/admin/people?ids=${encodeURIComponent(Object.keys(s.v.morningSummary.people).join(","))}`),
    enabled: Boolean(s.v && Object.keys(s.v.morningSummary?.people || {}).length),
  });
  if (!s.v) return <Loading />;
  const ex = s.v.explain;
  const ms = s.v.morningSummary;
  const nameOf = new Map((names.data?.people || []).map((p) => [p.id, p.name || p.email]));
  const setPersonPref = (id, patch) => s.setSub("morningSummary", { people: { ...ms.people, [id]: { ...(ms.people[id] || {}), ...patch } } });
  const dropPerson = (id) => {
    const people = { ...ms.people };
    delete people[id];
    s.setSub("morningSummary", { people });
  };
  return (
    <section className="space-y-6">
      <div className="space-y-3">
        <h2 className="text-base font-semibold">Explain button</h2>
        <FeatureNote featureKey="ai.explain" label="Explain button on reports and dashboards" />
        <p className="text-sm text-muted-foreground">
          The ERP re-runs the report for the period before and works out the totals and the biggest movers; the assistant only puts them into words.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Num label="Rows of each period compared" value={ex.maxRows} onChange={(x) => s.setSub("explain", { maxRows: x })} hint="More rows = slower; the rest stay on the report" />
          <Num label="Contributors named each way" value={ex.topContributors} onChange={(x) => s.setSub("explain", { topContributors: x })} />
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">Morning summary written by the AI</h2>
        <FeatureNote featureKey="ai.morningSummary" label="Morning summary written by the AI" />
        <p className="text-sm text-muted-foreground">
          Who gets it: Admin → Notifications → “Morning summary”. Each person&apos;s figures are worked out under their own access; the AI only writes them up, and
          every figure is checked — otherwise the usual one-line summary is sent. Time zone: {s.v.timeZone}.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Num label="Hour it is sent (0–23)" value={ms.hour} onChange={(x) => s.setSub("morningSummary", { hour: x })} />
          <Text label="Language" value={ms.language} onChange={(x) => s.setSub("morningSummary", { language: x })} placeholder="English, Urdu, Roman Urdu" />
          <Num label="At most … words" value={ms.maxWords} onChange={(x) => s.setSub("morningSummary", { maxWords: x })} />
          <Text label="Company time zone" value={s.v.timeZone} onChange={(x) => s.setV((o) => ({ ...o, timeZone: x }))} hint="e.g. Asia/Karachi — also for watch hours and the stock warning" />
        </div>
        <div className="space-y-2">
          <Label className="text-xs font-semibold">Per person (overrides the above)</Label>
          {Object.entries(ms.people || {}).map(([id, p]) => (
            <div key={id} className="grid items-end gap-2 rounded-md border border-border p-2 sm:grid-cols-[minmax(0,1fr)_7rem_9rem_7rem_auto_auto]">
              <p className="truncate text-sm font-medium">{nameOf.get(id) || id}</p>
              <Num label="Hour" value={p.hour ?? ""} onChange={(x) => setPersonPref(id, { hour: x === "" ? undefined : x })} />
              <Text label="Language" value={p.language ?? ""} onChange={(x) => setPersonPref(id, { language: x || undefined })} />
              <Num label="Words" value={p.maxWords ?? ""} onChange={(x) => setPersonPref(id, { maxWords: x === "" ? undefined : x })} />
              <label className="flex items-center gap-2 pb-2 text-sm">
                <input type="checkbox" checked={Boolean(p.off)} onChange={(e) => setPersonPref(id, { off: e.target.checked || undefined })} /> Usual summary only
              </label>
              <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Remove" onClick={() => dropPerson(id)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-full sm:w-80"><PersonPicker value={person} onChange={setPerson} /></div>
            <Button variant="outline" size="sm" disabled={!person} onClick={() => { setPersonPref(person, { hour: ms.hour }); setPerson(""); }}>
              <Plus className="mr-1 h-4 w-4" /> Add person
            </Button>
          </div>
        </div>
      </div>
      <SaveBar s={s} />
    </section>
  );
}

// ── Watch rules ──────────────────────────────────────────────────────────────
function ParamsEditor({ kind, value, onChange }) {
  const def = watchKind(kind);
  if (!def) return <p className="text-xs text-muted-foreground">Pick a kind first.</p>;
  const params = resolveWatchParams(kind, value);
  const set = (k, x) => onChange({ ...params, [k]: x });
  return (
    <div className="space-y-2 rounded-md border border-border p-2">
      <p className="text-[11px] text-muted-foreground">{def.description}</p>
      {def.params.map((p) =>
        p.type === "codes" ? (
          <div key={p.key} className="space-y-1">
            <Label className="text-xs font-semibold">{p.label}</Label>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {WATCH_TRAN_CODES.map((c) => (
                <label key={c.value} className="flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={params[p.key].includes(c.value)}
                    onChange={(e) => set(p.key, e.target.checked ? [...params[p.key], c.value] : params[p.key].filter((x) => x !== c.value))}
                  />
                  {c.label}
                </label>
              ))}
            </div>
          </div>
        ) : p.type === "choice" ? (
          <div key={p.key} className="space-y-1">
            <Label className="text-xs font-semibold">{p.label}</Label>
            <NativeSelect value={params[p.key]} onChange={(e) => set(p.key, e.target.value)} className="w-full">
              {p.options.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </NativeSelect>
          </div>
        ) : (
          <Num key={p.key} label={p.label} value={params[p.key]} onChange={(x) => set(p.key, x)} step="any" />
        ),
      )}
    </div>
  );
}

function JobsLine({ prefix }) {
  const q = useQuery({ queryKey: ["ai-admin", "jobs"], queryFn: () => api("/api/ai/admin/jobs") });
  const jobs = (q.data?.jobs || []).filter((j) => j.code.startsWith(prefix));
  if (!jobs.length) return <p className="text-xs text-muted-foreground">Not run yet.</p>;
  const last = jobs.reduce((a, b) => (new Date(b.last_run_at) > new Date(a.last_run_at) ? b : a));
  return <p className="text-xs text-muted-foreground">Last run {last.last_run_at ? new Date(last.last_run_at).toLocaleString() : "—"}.</p>;
}

export function WatchTab() {
  const s = useAiSettings();
  const qc = useQueryClient();
  const [running, setRunning] = useState(false);
  if (!s.v) return <Loading />;
  const w = s.v.watch;
  const runNow = async () => {
    setRunning(true);
    try {
      const r = await api("/api/ai/admin/watch-rules/run", { method: "POST", body: {} });
      const found = (r.rules || []).reduce((n, x) => n + (x.found || 0), 0);
      const errs = (r.rules || []).filter((x) => x.error);
      if (errs.length) toast.error(`${errs.length} rule(s) failed: ${errs.map((x) => `${x.code}: ${x.error}`).join("; ")}`, { duration: 10000 });
      else toast.success(`${found} new finding(s).`);
      qc.invalidateQueries({ queryKey: ["ai-admin", "jobs"] });
    } catch (e) {
      toast.error(e.message);
    } finally {
      setRunning(false);
    }
  };
  return (
    <section className="space-y-6">
      <FeatureNote featureKey="ai.watch" label="Unusual entries (watch list)" />
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Watch settings</h2>
          <div className="flex flex-wrap items-center gap-2">
            <JobsLine prefix="watch:" />
            <Button variant="outline" size="sm" className="gap-1.5" onClick={runNow} disabled={running}>
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlayCircle className="h-4 w-4" />} Run now
            </Button>
            <Button variant="outline" size="sm" asChild><Link href="/accounting/ai/watch">Watch list</Link></Button>
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          The rules look only at entries made since their last run. Who is told: Admin → Notifications → “Unusual entries found”.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Num label="Run every … minutes" value={w.everyMinutes} onChange={(x) => s.setSub("watch", { everyMinutes: x })} />
          <Text label="Working hours from (HH:MM)" value={w.workStart} onChange={(x) => s.setSub("watch", { workStart: x })} />
          <Text label="Working hours to (HH:MM)" value={w.workEnd} onChange={(x) => s.setSub("watch", { workEnd: x })} />
          <Num label="Most findings per rule per run" value={w.maxFindingsPerRun} onChange={(x) => s.setSub("watch", { maxFindingsPerRun: x })} />
        </div>
        <div className="flex flex-wrap gap-3">
          {DAYS.map((d, i) => (
            <label key={d} className="flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                checked={w.workDays.includes(i)}
                onChange={(e) => s.setSub("watch", { workDays: e.target.checked ? [...w.workDays, i] : w.workDays.filter((x) => x !== i) })}
              />
              {d}
            </label>
          ))}
        </div>
        <div className="max-w-md">
          <Toggle label="AI writes a short explanation of each finding (needs an API key)" checked={w.aiExplain} onChange={(c) => s.setSub("watch", { aiExplain: c })} />
        </div>
        <SaveBar s={s} />
      </div>

      <EntityTab
        entity="watch-rules"
        title="Watch rules"
        blank={{ code: "", label: "", kind: "rate_jump", params: {}, severity: "medium", description: "", is_active: false }}
        toBody={(r) => ({ id: r.id, code: r.code, label: r.label, kind: r.kind, params: resolveWatchParams(r.kind, r.params), severity: r.severity, description: r.description || null, is_active: Boolean(r.is_active) })}
        fields={[
          { name: "code", label: "Code", placeholder: "e.g. big_cash_payment" },
          { name: "label", label: "Name", placeholder: "e.g. Large cash payment" },
          { name: "kind", label: "Kind", type: "select", options: WATCH_KINDS.map((k) => ({ value: k.kind, label: k.label })) },
          { name: "severity", label: "Severity", type: "select", options: FINDING_SEVERITIES.map((x) => ({ value: x, label: x })) },
          { name: "params", label: "Parameters", type: "custom", wide: true, render: ({ value, onChange, row }) => <ParamsEditor kind={row.kind} value={value} onChange={onChange} /> },
          { name: "description", label: "Note (shown here only)", type: "textarea", wide: true },
          { name: "is_active", label: "Active", type: "switch" },
        ]}
        columns={[
          { key: "label", label: "Rule", render: (r) => <><p className="font-medium">{r.label}</p><p className="text-[11px] text-muted-foreground">{r.code}</p></> },
          { key: "kind", label: "Kind", render: (r) => r.kind_label },
          { key: "params", label: "Parameters", render: (r) => <code className="break-all text-[11px]">{JSON.stringify(r.params)}</code> },
          { key: "severity", label: "Severity", render: (r) => <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize", CHIP[r.severity === "high" ? "bad" : r.severity === "medium" ? "warn" : "muted"])}>{r.severity}</span> },
          { key: "is_active", label: "Active", render: (r) => (r.is_active ? "Yes" : "No") },
        ]}
        card={(r) => (
          <>
            <p className="font-semibold">{r.label} <span className="text-xs text-muted-foreground">({r.code})</span></p>
            <p className="text-xs">{r.kind_label} · {r.severity} · {r.is_active ? "active" : "off"}</p>
          </>
        )}
      />
    </section>
  );
}

// ── Stock cover ──────────────────────────────────────────────────────────────
export function StockCoverTab() {
  const s = useAiSettings();
  const qc = useQueryClient();
  const [sending, setSending] = useState(false);
  if (!s.v) return <Loading />;
  const c = s.v.stockCover;
  const sendNow = async () => {
    setSending(true);
    try {
      const r = await api("/api/ai/admin/jobs", { method: "POST", body: { job: "stockCover" } });
      toast.success(r.items ? `${r.items} item(s) short — sent to ${r.sent} person(s).` : "No item is short of stock.");
      qc.invalidateQueries({ queryKey: ["ai-admin", "jobs"] });
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSending(false);
    }
  };
  return (
    <section className="space-y-4">
      <FeatureNote featureKey="ai.stockCover" label="Stock-out warning (days of cover)" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Days of cover = stock available now (less what approvals hold) ÷ average daily use. Worked out by the ERP — the AI is used only by Explain. Who is told:
          Admin → Notifications → “Stock running out”.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <JobsLine prefix="stockCover:" />
          <Button variant="outline" size="sm" className="gap-1.5" onClick={sendNow} disabled={sending}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send now
          </Button>
          <Button variant="outline" size="sm" asChild><Link href="/accounting/reports/stockCover">Stock Cover report</Link></Button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Num label="Average use over the last … days" value={c.lookbackDays} onChange={(x) => s.setSub("stockCover", { lookbackDays: x })} />
        <Num label="Warn under … days of cover" value={c.warnDays} onChange={(x) => s.setSub("stockCover", { warnDays: x })} />
        <Text label="Daily warning at (HH:MM)" value={c.dailyAt} onChange={(x) => s.setSub("stockCover", { dailyAt: x })} />
        <Num label="Most items named in a warning" value={c.maxItemsInWarning} onChange={(x) => s.setSub("stockCover", { maxItemsInWarning: x })} />
      </div>
      <div className="max-w-md">
        <Toggle label="Warn per godown (not only for all godowns together)" checked={c.byGodown} onChange={(x) => s.setSub("stockCover", { byGodown: x })} />
      </div>
      <SaveBar s={s} />
    </section>
  );
}

// ── Approval facts ───────────────────────────────────────────────────────────
export function ApprovalFactsTab() {
  const s = useAiSettings();
  if (!s.v) return <Loading />;
  return (
    <section className="space-y-4">
      <FeatureNote featureKey="ai.approvalSummary" label="Facts box on approvals" />
      <p className="text-sm text-muted-foreground">
        On Approvals each request shows facts worked out by the ERP (balance, overdue, days to pay, usual size, usual rates, an employee&apos;s loans) — only what the
        approver may see. “Summarise” asks the AI for two lines from those facts.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Num label="“Usual” = the last … days" value={s.v.approvalSummary.lookbackDays} onChange={(x) => s.setSub("approvalSummary", { lookbackDays: x })} />
      </div>
      <SaveBar s={s} />
    </section>
  );
}
