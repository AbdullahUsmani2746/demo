"use client";
// components/ai/admin/AiAdmin.jsx — Admin → AI (/admin/ai, right ai.manage).
// Everything the assistant runs on is data edited here:
//   Providers  where requests go (kind, address, NAME of the env variable with the key)
//   Models     model ids, tier, prices per 1M tokens, limits, effort
//   Routing    kinds of question: keywords, description (for the classifier), model chain
//   Budgets    monthly USD limits / highest tier per company, role or person
//   Settings   history, rows per tool, retention, masked fields, instructions, suggestions, grounding
//   Help index the user guide indexed for search_help
//   Test       one tiny call per model
// API keys are never shown: a key saved with the key button is stored
// encrypted (ProviderKeyButton.jsx) — only "set · ends with …last4", the source
// in use and "ready" / why not.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, BookOpen, Bot, Loader2, PlayCircle, Plus, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, CHIP, HR_MAIN, HR_PAGE, HR_TABS_LIST, HR_TABS_SCROLL, HR_TABS_TRIGGER, NativeSelect, PageHeader } from "@/components/HR/shared";
import { useFeatures } from "@/hooks/useFeatures";
import { useRoles } from "@/hooks/useRoles";
import { AI_CATALOG_MODES, AI_EFFORTS, AI_PROVIDER_KINDS, AI_TIERS, AI_TOOL_NAMES } from "@/lib/ai/catalog";
import { cn } from "@/lib/utils";
import EntityTab from "@/components/ai/admin/EntityTab";
import PersonPicker from "@/components/ai/admin/PersonPicker";
import ProviderKeyButton, { keyLine } from "@/components/ai/admin/ProviderKeyButton";
import { ApprovalFactsTab, StockCoverTab, SummariesTab, WatchTab } from "@/components/ai/admin/Phase2Tabs";
import { PrepareTab } from "@/components/ai/admin/Phase3Tabs";
import { CostTab, KnowledgeTab } from "@/components/ai/admin/Phase4Tabs";

const Chip = ({ tone = "muted", children }) => <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold", CHIP[tone])}>{children}</span>;
const usd = (n) => `$${Number(n || 0).toFixed(Number(n) < 1 ? 3 : 2)}`;
const toNum = (v) => (v === "" || v == null ? null : Number(v));

function useModels() {
  return useQuery({ queryKey: ["ai-admin", "models"], queryFn: () => api("/api/ai/admin/models") });
}
function useProviders() {
  return useQuery({ queryKey: ["ai-admin", "providers"], queryFn: () => api("/api/ai/admin/providers") });
}

function TestButton({ id, compact }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const r = await api("/api/ai/admin/test-model", { method: "POST", body: { id } });
      if (r.ok) toast.success(`${r.message}${r.reply ? ` Reply: “${r.reply}”` : ""}`);
      else toast.error(r.message, { duration: 10000 });
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant={compact ? "ghost" : "outline"} size={compact ? "icon" : "sm"} className={compact ? "h-8 w-8" : "gap-1.5"} onClick={run} disabled={busy} aria-label="Test model">
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlayCircle className="h-4 w-4" />}
      {!compact && "Test"}
    </Button>
  );
}

function ProvidersTab() {
  return (
    <EntityTab
      entity="providers"
      title="Providers"
      blank={{ code: "", name: "", kind: "openai_compatible", base_url: "", api_key_env: "", key_source: "auto", is_local: false, batch_discount: 0, is_active: true }}
      toBody={({ id, code, name, kind, base_url, api_key_env, key_source, is_local, batch_discount, is_active }) => ({ id, code, name, kind, base_url: base_url || null, api_key_env: api_key_env || "", key_source: key_source || "auto", is_local: Boolean(is_local), batch_discount: Number(batch_discount || 0), is_active })}
      actions={(r) => <ProviderKeyButton provider={r} compact />}
      fields={[
        { name: "code", label: "Code", placeholder: "e.g. openrouter" },
        { name: "name", label: "Name", placeholder: "e.g. OpenRouter" },
        { name: "kind", label: "Kind", type: "select", options: AI_PROVIDER_KINDS },
        { name: "base_url", label: "Address (blank = the provider's own)", placeholder: "e.g. https://openrouter.ai/api/v1", hint: "For OpenAI-compatible servers: OpenRouter, Groq, a local Ollama (http://host:11434/v1) …" },
        {
          name: "key_source",
          label: "Key from",
          type: "select",
          options: [
            { value: "auto", label: "Saved key, else the env variable" },
            { value: "database", label: "Saved key only (key button)" },
            { value: "env", label: "Env variable only" },
          ],
          hint: "Save the key itself with the key button on the list — it is stored encrypted and never shown again.",
        },
        { name: "api_key_env", label: "Env variable holding the API key (optional with “Saved key only”)", placeholder: "e.g. OPENROUTER_API_KEY", hint: "Set on the server (.env) when the key is kept there. Ends with _API_KEY, _KEY or _TOKEN." },
        { name: "is_local", label: "Local / private server (runs on the company's own machine — e.g. Ollama, vLLM)", type: "switch" },
        { name: "batch_discount", label: "Batch API price cut (0.5 = half price; 0 = none)", type: "number", step: "0.05", hint: "Used for the cost of background texts sent as a batch (Cost & extras → Batch). Only Anthropic has a batch API here." },
        { name: "is_active", label: "Active", type: "switch" },
      ]}
      columns={[
        { key: "code", label: "Code" },
        { key: "name", label: "Name" },
        { key: "kind", label: "Kind", render: (r) => <>{r.kind}{r.is_local && <p><Chip tone="ok">local / private</Chip></p>}</> },
        { key: "base_url", label: "Address", render: (r) => r.base_url || <span className="text-muted-foreground">default</span> },
        { key: "api_key_env", label: "Key", render: (r) => <><p className="text-xs">{keyLine(r)}</p>{r.api_key_env && <code className="text-[11px] text-muted-foreground">env {r.api_key_env}</code>}<p className="text-[11px] text-muted-foreground">from: {r.key_source || "auto"}{r.ready ? ` · using ${r.source === "database" ? "saved key" : "env"}` : ""}</p></> },
        { key: "ready", label: "Status", render: (r) => (r.ready ? <Chip tone="ok">ready</Chip> : <Chip tone="warn">{r.reason}</Chip>) },
        { key: "is_active", label: "Active", render: (r) => (r.is_active ? "Yes" : "No") },
      ]}
      card={(r) => (
        <>
          <p className="font-semibold">{r.name} <span className="text-xs text-muted-foreground">({r.code})</span></p>
          <p className="text-xs text-muted-foreground">{r.kind}{r.api_key_env ? ` · env ${r.api_key_env}` : ""} · {keyLine(r)}</p>
          <p className="mt-1">{r.ready ? <Chip tone="ok">ready</Chip> : <Chip tone="warn">{r.reason}</Chip>}</p>
        </>
      )}
    />
  );
}

function ModelsTab() {
  const providers = useProviders();
  const providerOptions = (providers.data?.rows || []).map((p) => ({ value: String(p.id), label: `${p.name} (${p.code})` }));
  return (
    <EntityTab
      entity="models"
      title="Models"
      blank={{ provider_id: providerOptions[0]?.value || "", model_id: "", label: "", tier: "standard", input_cost_per_m: 0, output_cost_per_m: 0, cached_input_cost_per_m: 0, max_output_tokens: 4096, context_tokens: "", supports_tools: true, supports_vision: false, effort: "", is_active: true, sort_order: 0 }}
      toBody={(m) => ({
        id: m.id,
        provider_id: Number(m.provider_id),
        model_id: m.model_id,
        label: m.label,
        tier: m.tier,
        input_cost_per_m: Number(m.input_cost_per_m || 0),
        output_cost_per_m: Number(m.output_cost_per_m || 0),
        cached_input_cost_per_m: Number(m.cached_input_cost_per_m || 0),
        max_output_tokens: Number(m.max_output_tokens || 4096),
        context_tokens: toNum(m.context_tokens),
        supports_tools: Boolean(m.supports_tools),
        supports_vision: Boolean(m.supports_vision),
        effort: m.effort || null,
        is_active: Boolean(m.is_active),
        sort_order: Number(m.sort_order || 0),
      })}
      fields={[
        { name: "provider_id", label: "Provider", type: "select", options: providerOptions },
        { name: "model_id", label: "Model id (sent to the API)", placeholder: "e.g. claude-haiku-5-5" },
        { name: "label", label: "Label", placeholder: "e.g. Claude Haiku 5.5" },
        { name: "tier", label: "Tier", type: "select", options: AI_TIERS.map((t) => ({ value: t, label: t })) },
        { name: "input_cost_per_m", label: "Input price (USD per 1M tokens)", type: "number" },
        { name: "output_cost_per_m", label: "Output price (USD per 1M tokens)", type: "number" },
        { name: "cached_input_cost_per_m", label: "Cached input price (USD per 1M)", type: "number" },
        { name: "max_output_tokens", label: "Max output tokens", type: "number" },
        { name: "context_tokens", label: "Context window (tokens, optional)", type: "number" },
        { name: "effort", label: "Effort (only if the model supports it)", type: "select", options: [{ value: "", label: "— not sent —" }, ...AI_EFFORTS.map((e) => ({ value: e, label: e }))] },
        { name: "sort_order", label: "Order", type: "number" },
        { name: "supports_tools", label: "Can use tools (needed for answers from reports)", type: "switch" },
        { name: "supports_vision", label: "Reads images", type: "switch" },
        { name: "is_active", label: "Active", type: "switch" },
      ]}
      columns={[
        { key: "label", label: "Model", render: (r) => <><p className="font-medium">{r.label}</p><code className="text-[11px] text-muted-foreground">{r.model_id}</code></> },
        { key: "provider", label: "Provider", render: (r) => <>{r.provider?.name}<p>{r.provider_ready ? <Chip tone="ok">ready</Chip> : <Chip tone="warn">{r.provider_reason || "key not set"}</Chip>}</p></> },
        { key: "tier", label: "Tier", render: (r) => <Chip tone="brand">{r.tier}</Chip> },
        { key: "price", label: "In / Out / Cached per 1M", right: true, render: (r) => `${usd(r.input_cost_per_m)} / ${usd(r.output_cost_per_m)} / ${usd(r.cached_input_cost_per_m)}` },
        { key: "max_output_tokens", label: "Max out", right: true },
        { key: "effort", label: "Effort", render: (r) => r.effort || "—" },
        { key: "supports_tools", label: "Tools", render: (r) => (r.supports_tools ? "Yes" : "No") },
        { key: "is_active", label: "Active", render: (r) => (r.is_active ? "Yes" : "No") },
      ]}
      actions={(r) => <TestButton id={r.id} compact />}
      card={(r) => (
        <>
          <p className="font-semibold">{r.label} <Chip tone="brand">{r.tier}</Chip></p>
          <p className="text-xs text-muted-foreground">{r.provider?.name} · {r.model_id}</p>
          <p className="text-xs">{usd(r.input_cost_per_m)} in / {usd(r.output_cost_per_m)} out per 1M</p>
          {!r.provider_ready && <p className="mt-1"><Chip tone="warn">{r.provider_reason || "key not set"}</Chip></p>}
        </>
      )}
    />
  );
}

/** The tools a route may use (none ticked = every tool), from the fixed tool list. */
function ToolPicker({ value, onChange }) {
  const set = new Set(value || []);
  const toggle = (name, on) => onChange(AI_TOOL_NAMES.map((t) => t.name).filter((n) => (n === name ? on : set.has(n))));
  return (
    <div className="grid gap-1.5 sm:grid-cols-2">
      {AI_TOOL_NAMES.map((t) => (
        <label key={t.name} className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5 text-sm">
          <input type="checkbox" checked={set.has(t.name)} onChange={(e) => toggle(t.name, e.target.checked)} />
          <span className="min-w-0"><code className="text-[11px]">{t.name}</code> <span className="text-xs text-muted-foreground">{t.label}</span></span>
        </label>
      ))}
      <p className="text-[11px] text-muted-foreground sm:col-span-2">{set.size ? `${set.size} tool(s)` : "Every tool"} — a tool switched off by its feature is never sent.</p>
    </div>
  );
}

/** Ordered model chain picker (first = tried first; next = fallback / escalation). */
function ChainPicker({ value, onChange, models }) {
  const ids = (value || []).map(Number);
  const byId = new Map(models.map((m) => [m.id, m]));
  const [add, setAdd] = useState("");
  const move = (i, d) => {
    const next = [...ids];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div className="space-y-1.5">
      {ids.length === 0 && <p className="text-xs text-muted-foreground">No model yet.</p>}
      {ids.map((id, i) => (
        <div key={`${id}-${i}`} className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-sm">
          <span className="w-5 text-xs text-muted-foreground">{i + 1}.</span>
          <span className="min-w-0 flex-1 truncate">{byId.get(id)?.label || `#${id}`} <span className="text-xs text-muted-foreground">{byId.get(id)?.tier}</span></span>
          <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => move(i, -1)} aria-label="Up"><ArrowUp className="h-3.5 w-3.5" /></Button>
          <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => move(i, 1)} aria-label="Down"><ArrowDown className="h-3.5 w-3.5" /></Button>
          <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => onChange(ids.filter((_, k) => k !== i))} aria-label="Remove"><X className="h-3.5 w-3.5" /></Button>
        </div>
      ))}
      <div className="flex gap-2">
        <NativeSelect value={add} onChange={(e) => setAdd(e.target.value)} className="flex-1">
          <option value="">Add a model…</option>
          {models.filter((m) => !ids.includes(m.id)).map((m) => (
            <option key={m.id} value={m.id}>{m.label} ({m.tier})</option>
          ))}
        </NativeSelect>
        <Button type="button" variant="outline" size="sm" disabled={!add} onClick={() => { onChange([...ids, Number(add)]); setAdd(""); }}>
          <Plus className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

function RoutesTab() {
  const models = useModels();
  const list = models.data?.rows || [];
  const label = (id) => list.find((m) => m.id === id)?.label || `#${id}`;
  return (
    <EntityTab
      entity="routes"
      title="Routes"
      blank={{ code: "", label: "", description: "", keywords: [], priority: 100, model_ids: [], max_tool_rounds: 6, tools: [], catalog: "full", instructions: "", private_only: false, is_active: true }}
      toBody={(r) => ({
        id: r.id,
        code: r.code,
        label: r.label,
        description: r.description || "",
        keywords: (Array.isArray(r.keywords) ? r.keywords : String(r.keywords || "").split(",")).map((k) => String(k).trim()).filter(Boolean),
        priority: Number(r.priority || 0),
        model_ids: (r.model_ids || []).map(Number),
        max_tool_rounds: Number(r.max_tool_rounds || 0),
        tools: Array.isArray(r.tools) ? r.tools : [],
        catalog: r.catalog || "full",
        instructions: r.instructions || null,
        private_only: Boolean(r.private_only),
        is_active: Boolean(r.is_active),
      })}
      fields={[
        { name: "code", label: "Code", placeholder: "e.g. stock" },
        { name: "label", label: "Label" },
        { name: "description", label: "What belongs here (read by the classifier when no keyword fits)", type: "textarea", wide: true },
        { name: "keywords", label: "Keywords (comma separated; words or phrases, any language)", type: "list", wide: true, hint: "The route with most matching keywords answers; ties go to the lower priority number." },
        { name: "priority", label: "Priority (lower = first)", type: "number" },
        { name: "max_tool_rounds", label: "Tool rounds per question", type: "number" },
        { name: "model_ids", label: "Models, in order (cheapest that is good enough first; the next ones are the fallback / escalation)", type: "custom", wide: true, render: ({ value, onChange }) => <ChainPicker value={value} onChange={onChange} models={list} /> },
        { name: "tools", label: "Tools this route may use (none ticked = every tool) — fewer tools = fewer tokens on every question", type: "custom", wide: true, render: ({ value, onChange }) => <ToolPicker value={value} onChange={onChange} /> },
        { name: "catalog", label: "Report list given to run_report", type: "select", options: AI_CATALOG_MODES },
        { name: "instructions", label: "Extra instructions for this kind of question (optional, short)", type: "textarea", wide: true },
        { name: "private_only", label: "Private only — answered only by models of providers marked local / private", type: "switch" },
        { name: "is_active", label: "Active", type: "switch" },
      ]}
      columns={[
        { key: "code", label: "Route", render: (r) => <><p className="font-medium">{r.label}</p><code className="text-[11px] text-muted-foreground">{r.code}</code></> },
        { key: "priority", label: "Priority", right: true },
        { key: "keywords", label: "Keywords", render: (r) => <p className="max-w-sm text-xs text-muted-foreground">{(r.keywords || []).join(", ") || "—"}</p> },
        { key: "model_ids", label: "Model chain", render: (r) => <p className="text-xs">{(r.model_ids || []).map(label).join(" → ") || "—"}{r.private_only && <span className="ml-1"><Chip tone="ok">private only</Chip></span>}</p> },
        { key: "tools", label: "Tools", render: (r) => <p className="max-w-xs text-xs text-muted-foreground">{r.tools?.length ? r.tools.join(", ") : "all"}{r.catalog === "compact" ? " · compact report list" : ""}</p> },
        { key: "max_tool_rounds", label: "Rounds", right: true },
        { key: "is_active", label: "Active", render: (r) => (r.is_active ? "Yes" : "No") },
      ]}
      card={(r) => (
        <>
          <p className="font-semibold">{r.label} <span className="text-xs text-muted-foreground">({r.code})</span></p>
          <p className="text-xs">{(r.model_ids || []).map(label).join(" → ") || "no model"}</p>
          <p className="text-[11px] text-muted-foreground">{(r.keywords || []).slice(0, 8).join(", ")}</p>
        </>
      )}
    />
  );
}

function BudgetsTab() {
  const { activeRoles, roleName } = useRoles();
  return (
    <EntityTab
      entity="budgets"
      title="Budgets"
      blank={{ scope: "company", scope_value: "", monthly_limit: "", max_tier: "", is_active: true }}
      toBody={(b) => ({ id: b.id, scope: b.scope, scope_value: b.scope === "company" ? null : b.scope_value || null, monthly_limit: toNum(b.monthly_limit), max_tier: b.max_tier || null, is_active: Boolean(b.is_active) })}
      fields={[
        { name: "scope", label: "Applies to", type: "select", options: [{ value: "company", label: "The whole company" }, { value: "role", label: "Everyone holding a role" }, { value: "user", label: "One person" }] },
        {
          name: "scope_value",
          label: "Role / person",
          type: "custom",
          render: ({ value, onChange, row }) =>
            row.scope === "role" ? (
              <NativeSelect value={value || ""} onChange={(e) => onChange(e.target.value)} className="w-full">
                <option value="">Pick a role…</option>
                {activeRoles.map((r) => (
                  <option key={r.code} value={r.code}>{r.name}</option>
                ))}
              </NativeSelect>
            ) : row.scope === "user" ? (
              <PersonPicker value={value} onChange={onChange} />
            ) : (
              <p className="text-xs text-muted-foreground">Not needed for the whole company.</p>
            ),
        },
        { name: "monthly_limit", label: "Monthly limit (USD; blank = no limit)", type: "number" },
        { name: "max_tier", label: "Highest model tier allowed", type: "select", options: [{ value: "", label: "Any" }, ...AI_TIERS.map((t) => ({ value: t, label: t }))] },
        { name: "is_active", label: "Active", type: "switch" },
      ]}
      columns={[
        { key: "scope", label: "Applies to", render: (r) => (r.scope === "company" ? "Whole company" : r.scope === "role" ? `Role: ${roleName(r.scope_value)}` : `Person: ${r.scope_value}`) },
        { key: "monthly_limit", label: "Monthly limit", right: true, render: (r) => (r.monthly_limit == null ? "No limit" : usd(r.monthly_limit)) },
        { key: "max_tier", label: "Highest tier", render: (r) => r.max_tier || "Any" },
        { key: "is_active", label: "Active", render: (r) => (r.is_active ? "Yes" : "No") },
      ]}
      card={(r) => (
        <>
          <p className="font-semibold">{r.scope === "company" ? "Whole company" : r.scope === "role" ? roleName(r.scope_value) : r.scope_value}</p>
          <p className="text-xs">{r.monthly_limit == null ? "No limit" : `${usd(r.monthly_limit)} / month`} · tier {r.max_tier || "any"}</p>
        </>
      )}
    />
  );
}

function SettingsTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["ai-admin", "settings"], queryFn: () => api("/api/ai/admin/settings") });
  const providers = useProviders();
  const [v, setV] = useState(null);
  const [newPrefix, setNewPrefix] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (q.data?.values) setV(q.data.values);
  }, [q.data]);
  if (!v) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>;
  const set = (k, val) => setV((o) => ({ ...o, [k]: val }));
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
  const num = (k, label, hint) => (
    <div className="space-y-1">
      <Label className="text-xs font-semibold">{label}</Label>
      <Input type="number" value={v[k]} onChange={(e) => set(k, e.target.value)} />
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
  const allowed = new Set(v.allowedProviders || []);
  return (
    <section className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {num("historyTurns", "Earlier turns sent with a question", "0 = every question stands alone")}
        {num("maxRowsPerTool", "Rows of a report given to the model", "The rest stay on the linked report page")}
        {num("retentionDays", "Keep conversations (days)", "0 = keep for ever")}
        {num("maxQuestionChars", "Longest question (characters)")}
      </div>
      <div className="space-y-1">
        <Label className="text-xs font-semibold">Masked fields (comma separated) — values of fields whose name contains one of these never leave the server</Label>
        <Textarea rows={2} value={(v.maskFields || []).join(", ")} onChange={(e) => set("maskFields", e.target.value.split(",").map((s) => s.trim()).filter(Boolean))} />
      </div>
      <div className="space-y-1">
        <Label className="text-xs font-semibold">Providers the assistant may use (none ticked = every active provider)</Label>
        <div className="flex flex-wrap gap-3">
          {(providers.data?.rows || []).map((p) => (
            <label key={p.code} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={allowed.has(p.code)} onChange={(e) => set("allowedProviders", e.target.checked ? [...allowed, p.code] : [...allowed].filter((c) => c !== p.code))} />
              {p.name}
            </label>
          ))}
        </div>
      </div>
      <div className="space-y-1">
        <Label className="text-xs font-semibold">Extra instructions for the assistant (company wording, tone, terms)</Label>
        <Textarea rows={4} value={v.extraInstructions || ""} onChange={(e) => set("extraInstructions", e.target.value)} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
          <Label className="text-sm">Check every figure against the reports (grounding)</Label>
          <Switch checked={Boolean(v.grounding?.enabled)} onCheckedChange={(c) => set("grounding", { ...v.grounding, enabled: c })} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs font-semibold">Rounding tolerance (0.005 = 0.5 %)</Label>
          <Input type="number" step="0.001" value={v.grounding?.tolerance ?? 0.005} onChange={(e) => set("grounding", { ...v.grounding, tolerance: Number(e.target.value) })} />
        </div>
      </div>
      <div className="space-y-2">
        <Label className="text-xs font-semibold">Suggested questions by page (one per line; the longest matching page prefix wins, * = anywhere else)</Label>
        {Object.entries(v.suggestions || {}).map(([prefix, items]) => (
          <div key={prefix} className="rounded-md border border-border p-2">
            <div className="mb-1 flex items-center justify-between gap-2">
              <code className="text-xs">{prefix}</code>
              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Remove page" onClick={() => { const s = { ...v.suggestions }; delete s[prefix]; set("suggestions", s); }}>
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
            <Textarea rows={3} value={(items || []).join("\n")} onChange={(e) => set("suggestions", { ...v.suggestions, [prefix]: e.target.value.split("\n") })} />
          </div>
        ))}
        <div className="flex gap-2">
          <Input placeholder="Page prefix, e.g. /accounting/reports/stock" value={newPrefix} onChange={(e) => setNewPrefix(e.target.value)} />
          <Button variant="outline" size="sm" disabled={!newPrefix.trim()} onClick={() => { set("suggestions", { ...v.suggestions, [newPrefix.trim()]: [""] }); setNewPrefix(""); }}>
            <Plus className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={save} disabled={saving}>{saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Save settings</Button>
        <Button variant="outline" onClick={() => setV(q.data.defaults)}>Back to defaults</Button>
      </div>
    </section>
  );
}

function HelpTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["ai-admin", "docs"], queryFn: () => api("/api/ai/admin/docs/reindex") });
  const [busy, setBusy] = useState(false);
  const reindex = async () => {
    setBusy(true);
    try {
      const r = await api("/api/ai/admin/docs/reindex", { method: "POST" });
      toast.success(r.message);
      qc.invalidateQueries({ queryKey: ["ai-admin", "docs"] });
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };
  const files = q.data?.files || [];
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">The user guide (docs/user-guide) split by heading, searched by the assistant for how-to questions. Rebuild after the guide changes.</p>
        <Button size="sm" className="gap-1.5" onClick={reindex} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Rebuild index
        </Button>
      </div>
      {files.length === 0 ? (
        <p className="rounded-md border border-dashed border-border p-4 text-center text-sm text-muted-foreground">Not indexed yet — press Rebuild index.</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {files.map((f) => (
            <li key={f.source} className="flex items-center justify-between px-3 py-2 text-sm">
              <span className="flex items-center gap-2"><BookOpen className="h-4 w-4 text-muted-foreground" />{f.source}</span>
              <span className="text-xs text-muted-foreground">{f.sections} sections</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TestTab() {
  const models = useModels();
  const [id, setId] = useState("");
  const list = models.data?.rows || [];
  return (
    <section className="space-y-3">
      <p className="text-sm text-muted-foreground">Sends one tiny message to the chosen model and shows whether it answered. Without the provider&apos;s key nothing is sent — you are told which env variable to set.</p>
      <div className="flex flex-wrap gap-2">
        <NativeSelect value={id} onChange={(e) => setId(e.target.value)} className="min-w-[16rem]">
          <option value="">Pick a model…</option>
          {list.map((m) => (
            <option key={m.id} value={m.id}>{m.label} — {m.provider?.name}{m.provider_ready ? "" : " (key not set)"}</option>
          ))}
        </NativeSelect>
        {id && <TestButton id={Number(id)} />}
      </div>
    </section>
  );
}

export default function AiAdmin() {
  const features = useFeatures();
  const providers = useProviders();
  const off = !features.isLoading && !features.on("ai.assistant");
  const ready = (providers.data?.rows || []).filter((p) => p.is_active && p.ready);
  const tabs = useMemo(
    () => [
      { id: "providers", label: "Providers", el: <ProvidersTab /> },
      { id: "models", label: "Models", el: <ModelsTab /> },
      { id: "routes", label: "Routing", el: <RoutesTab /> },
      { id: "budgets", label: "Budgets", el: <BudgetsTab /> },
      { id: "settings", label: "Settings", el: <SettingsTab /> },
      { id: "summaries", label: "Explain & summaries", el: <SummariesTab /> },
      { id: "watch", label: "Watch rules", el: <WatchTab /> },
      { id: "stockCover", label: "Stock cover", el: <StockCoverTab /> },
      { id: "approvalFacts", label: "Approval facts", el: <ApprovalFactsTab /> },
      { id: "prepare", label: "Drafts & scans", el: <PrepareTab /> },
      { id: "cost", label: "Cost & extras", el: <CostTab /> },
      { id: "knowledge", label: "Knowledge base", el: <KnowledgeTab /> },
      { id: "help", label: "Help index", el: <HelpTab /> },
      { id: "test", label: "Test", el: <TestTab /> },
    ],
    [],
  );
  return (
    <div className={HR_PAGE}>
      <PageHeader
        icon={Bot}
        title="AI assistant"
        subtitle="Providers, models, routing, budgets and settings of the AI assistant — all data, changed here without code. API keys stay on the server."
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link href="/accounting/reports/aiUsage">AI Usage report</Link>
          </Button>
        }
      />
      <main className={HR_MAIN}>
        {off && (
          <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            The AI assistant is switched off (Settings → Features → AI). Switch it on to set it up and use it.
          </p>
        )}
        {!off && providers.data && ready.length === 0 && (
          <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            No provider is connected yet: save its API key with the key button on Providers (stored encrypted; needs the server's AI_SECRETS_KEY), or set the env variable named on the provider (e.g. ANTHROPIC_API_KEY) and restart. Until then the chat shows “not connected”.
          </p>
        )}
        <section className="min-w-0 rounded-xl border border-border bg-background p-3 sm:p-5">
          <Tabs defaultValue="providers">
            <div className={HR_TABS_SCROLL}>
              <TabsList className={HR_TABS_LIST}>
                {tabs.map((t) => (
                  <TabsTrigger key={t.id} value={t.id} className={HR_TABS_TRIGGER}>{t.label}</TabsTrigger>
                ))}
              </TabsList>
            </div>
            {tabs.map((t) => (
              <TabsContent key={t.id} value={t.id} className="pt-4">{t.el}</TabsContent>
            ))}
          </Tabs>
        </section>
      </main>
    </div>
  );
}
