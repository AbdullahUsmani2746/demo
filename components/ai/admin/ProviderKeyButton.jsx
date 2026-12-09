"use client";
// components/ai/admin/ProviderKeyButton.jsx — Admin → AI → Providers: the
// write-only API key box. A key typed here is sent once to
// PUT /api/ai/admin/providers/[id]/key, stored encrypted on the server
// (lib/ai/secrets.js) and never shown again — only "set · ends with …last4 ·
// by · when" and the source in use. Save / Replace / Remove. Needs the
// server's AI_SECRETS_KEY (GET /api/ai/admin/secrets says whether it is set).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/components/HR/shared";

const SOURCE_TEXT = { auto: "saved key, else the env variable", database: "saved key only", env: "env variable only" };

/** "set · ends with …abcd · by Ali · 10 Dec 2026" or "no key saved". */
export function keyLine(p) {
  if (!p?.key_saved) return "no key saved";
  const when = p.api_key_set_at ? new Date(p.api_key_set_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "";
  return ["set", `ends with …${p.api_key_last4 || "????"}`, p.api_key_set_by_name ? `by ${p.api_key_set_by_name}` : null, when || null].filter(Boolean).join(" · ");
}

export default function ProviderKeyButton({ provider, compact }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(null);
  const secrets = useQuery({ queryKey: ["ai-admin", "secrets"], queryFn: () => api("/api/ai/admin/secrets"), enabled: open });

  const close = () => {
    setKey("");
    setOpen(false);
  };
  const send = async (body, what) => {
    setBusy(what);
    try {
      const r = await api(`/api/ai/admin/providers/${provider.id}/key`, { method: "PUT", body });
      toast.success(body.remove ? "Key removed" : `Key saved — ends with …${r.api_key_last4}${r.ready ? " · ready" : ""}`);
      qc.invalidateQueries({ queryKey: ["ai-admin"] });
      close();
    } catch (e) {
      toast.error(e.message, { duration: 10000 });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <Button variant={compact ? "ghost" : "outline"} size={compact ? "icon" : "sm"} className={compact ? "h-8 w-8" : "gap-1.5"} onClick={() => setOpen(true)} aria-label="API key" title="API key">
        <KeyRound className="h-4 w-4" />
        {!compact && "API key"}
      </Button>
      <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
        <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>API key — {provider.name}</DialogTitle>
            <DialogDescription>
              Stored encrypted on the server and never shown again. In use now: {provider.ready ? `${provider.source === "database" ? "the saved key" : `env ${provider.api_key_env}`}` : provider.reason}.
              Key source: {SOURCE_TEXT[provider.key_source] || SOURCE_TEXT.auto} (change it with Edit).
            </DialogDescription>
          </DialogHeader>
          <p className="rounded-md bg-muted px-3 py-2 text-sm">{keyLine(provider)}</p>
          {secrets.data && !secrets.data.ready && (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              Keys cannot be saved yet: {secrets.data.reason}. Set {secrets.data.env} (32 random bytes, base64) in the server environment and restart once.
            </p>
          )}
          <form
            className="space-y-2"
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              if (key.trim()) send({ key }, "save");
            }}
          >
            <Label htmlFor="ai-provider-key" className="text-xs font-semibold">{provider.key_saved ? "New key (replaces the saved one)" : "API key"}</Label>
            <Input id="ai-provider-key" type="password" autoComplete="new-password" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste the key" />
          </form>
          <DialogFooter className="gap-2">
            {provider.key_saved && (
              <Button variant="outline" className="text-red-700" disabled={Boolean(busy)} onClick={() => window.confirm("Remove the saved key?") && send({ remove: true }, "remove")}>
                {busy === "remove" && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Remove
              </Button>
            )}
            <Button variant="outline" onClick={close}>Cancel</Button>
            <Button disabled={!key.trim() || Boolean(busy)} onClick={() => send({ key }, "save")}>
              {busy === "save" && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              {provider.key_saved ? "Replace" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
