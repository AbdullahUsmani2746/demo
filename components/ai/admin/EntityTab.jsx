"use client";
// components/ai/admin/EntityTab.jsx — one Admin → AI table (providers, models,
// routes, budgets): list (cards on a phone), add / edit in a dialog built from
// a field list, delete. The server (lib/ai/admin.js) validates everything.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, EmptyState, NativeSelect, TH, TH_ROW } from "@/components/HR/shared";
import { cn } from "@/lib/utils";

/** One form field. type: text | number | select | switch | textarea | list (comma separated) | custom */
function Field({ f, value, onChange, row }) {
  const id = `ai-f-${f.name}`;
  if (f.type === "switch") {
    return (
      <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
        <Label htmlFor={id} className="text-sm">{f.label}</Label>
        <Switch id={id} checked={Boolean(value)} onCheckedChange={onChange} />
      </div>
    );
  }
  return (
    <div className={cn("space-y-1", f.wide && "sm:col-span-2")}>
      <Label htmlFor={id} className="text-xs font-semibold">{f.label}</Label>
      {f.type === "select" ? (
        <NativeSelect id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
          {(typeof f.options === "function" ? f.options(row) : f.options).map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </NativeSelect>
      ) : f.type === "textarea" ? (
        <Textarea id={id} rows={f.rows || 3} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />
      ) : f.type === "list" ? (
        <Textarea id={id} rows={f.rows || 3} value={Array.isArray(value) ? value.join(", ") : value ?? ""} onChange={(e) => onChange(e.target.value)} />
      ) : f.type === "custom" ? (
        f.render({ value, onChange, row })
      ) : (
        <Input id={id} type={f.type === "number" ? "number" : "text"} step={f.step || "any"} value={value ?? ""} onChange={(e) => onChange(e.target.value)} placeholder={f.placeholder} />
      )}
      {f.hint && <p className="text-[11px] text-muted-foreground">{f.hint}</p>}
    </div>
  );
}

export default function EntityTab({ entity, title, fields, columns, blank, toBody, actions, card }) {
  const qc = useQueryClient();
  const key = ["ai-admin", entity];
  const q = useQuery({ queryKey: key, queryFn: () => api(`/api/ai/admin/${entity}`) });
  const [edit, setEdit] = useState(null); // { id?, ...values }
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const body = toBody ? toBody(edit) : edit;
      const { id, ...rest } = body;
      if (id) await api(`/api/ai/admin/${entity}?id=${id}`, { method: "PUT", body: rest });
      else await api(`/api/ai/admin/${entity}`, { method: "POST", body: rest });
      toast.success("Saved");
      setEdit(null);
      qc.invalidateQueries({ queryKey: ["ai-admin"] });
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (row) => {
    if (!window.confirm(`Delete ${row.label || row.name || row.code || "this row"}?`)) return;
    try {
      await api(`/api/ai/admin/${entity}?id=${row.id}`, { method: "DELETE" });
      toast.success("Deleted");
      qc.invalidateQueries({ queryKey: ["ai-admin"] });
    } catch (e) {
      toast.error(e.message);
    }
  };

  const rows = q.data?.rows || [];
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        <Button size="sm" className="gap-1.5" onClick={() => setEdit({ ...blank })}>
          <Plus className="h-4 w-4" /> Add
        </Button>
      </div>
      {q.isLoading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
      ) : q.error ? (
        <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{q.error.message}</p>
      ) : rows.length === 0 ? (
        <EmptyState title="Nothing here yet" hint="Add the first one." />
      ) : (
        <>
          {/* Phone: cards */}
          <div className="space-y-2 md:hidden">
            {rows.map((r) => (
              <div key={r.id} className="rounded-lg border border-border bg-background p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">{card(r)}</div>
                  <div className="flex shrink-0 gap-1">
                    {actions?.(r)}
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEdit({ ...r })} aria-label="Edit"><Pencil className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-red-600" onClick={() => remove(r)} aria-label="Delete"><Trash2 className="h-4 w-4" /></Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
          {/* Desktop: table */}
          <div className="hidden overflow-x-auto rounded-lg border border-border md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className={TH_ROW}>
                  {columns.map((c) => (
                    <th key={c.key} className={cn(TH, c.right && "text-right")}>{c.label}</th>
                  ))}
                  <th className={TH} />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-border align-top hover:bg-muted/40">
                    {columns.map((c) => (
                      <td key={c.key} className={cn("px-3 py-2", c.right && "text-right tabular-nums")}>{c.render ? c.render(r) : String(r[c.key] ?? "")}</td>
                    ))}
                    <td className="whitespace-nowrap px-2 py-1.5 text-right">
                      {actions?.(r)}
                      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEdit({ ...r })} aria-label="Edit"><Pencil className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-red-600" onClick={() => remove(r)} aria-label="Delete"><Trash2 className="h-4 w-4" /></Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <Dialog open={Boolean(edit)} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{edit?.id ? "Change" : "Add"} {title.replace(/s$/, "").toLowerCase()}</DialogTitle>
            <DialogDescription>Saved as data — no code change or restart needed.</DialogDescription>
          </DialogHeader>
          {edit && (
            <div className="grid gap-3 sm:grid-cols-2">
              {fields.map((f) => (
                <Field key={f.name} f={f} row={edit} value={edit[f.name]} onChange={(v) => setEdit((e) => ({ ...e, [f.name]: v }))} />
              ))}
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button>
            <Button onClick={save} disabled={saving}>{saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
