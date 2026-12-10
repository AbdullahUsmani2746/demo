"use client";
// components/ai/WritingHelpButton.jsx — the ✨ next to a long text box
// (feature ai.writingHelp, right ai.chat; POST /api/ai/writing): Improve,
// Shorter, Formal, To Urdu, To English. The AI's version is shown as a
// suggestion — "Use this" puts it in, otherwise nothing changes. A version
// with a figure that was not in the text is marked. Hidden while the feature
// is off or the person lacks the right; the server checks both again.
import { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { useFeatures } from "@/hooks/useFeatures";
import { usePermissions } from "@/hooks/usePermissions";
import { AI_PERMS, AI_PHASE3_FEATURES, aiFeatureOn } from "@/lib/ai/catalog";
import { cn } from "@/lib/utils";

const MODES = [
  ["improve", "Improve"],
  ["shorter", "Shorter"],
  ["formal", "Formal"],
  ["urdu", "To Urdu"],
  ["english", "To English"],
];

export default function WritingHelpButton({ value, onAccept, disabled = false, className }) {
  const features = useFeatures();
  const { can, loading } = usePermissions();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  if (!aiFeatureOn(features, AI_PHASE3_FEATURES.writingHelp) || loading || !can(AI_PERMS.chat)) return null;
  const text = String(value ?? "");

  const run = async (mode) => {
    setBusy(mode);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/ai/writing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, mode }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
      setResult(body);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setResult(null); setError(null); } }}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled || !text.trim()}
          title={text.trim() ? "Writing help (AI)" : "Type some text first"}
          aria-label="Writing help"
          className={cn("inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-semibold text-primary hover:bg-primary/10 disabled:opacity-40", className)}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Help</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,24rem)] space-y-2 p-3">
        <div className="flex flex-wrap gap-1">
          {MODES.map(([m, label]) => (
            <Button key={m} type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={Boolean(busy)} onClick={() => run(m)}>
              {busy === m && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
              {label}
            </Button>
          ))}
        </div>
        {error && <p className="rounded-md bg-red-50 p-2 text-xs text-red-800 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
        {result && (
          <div className="space-y-2">
            <p className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-md border border-border bg-muted/40 p-2 text-sm" dir="auto">{result.text}</p>
            {result.verified === false && (
              <p className="text-[11px] text-amber-800 dark:text-amber-300">
                It has figures that were not in your text{result.unverified?.length ? ` (${result.unverified.slice(0, 4).join(", ")})` : ""} — check before using it.
              </p>
            )}
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                className="h-7 px-3 text-xs"
                onClick={() => {
                  onAccept(result.text);
                  setOpen(false);
                  setResult(null);
                }}
              >
                Use this
              </Button>
              <Button type="button" size="sm" variant="ghost" className="h-7 px-3 text-xs" onClick={() => setResult(null)}>
                Keep mine
              </Button>
            </div>
          </div>
        )}
        {!result && !error && !busy && <p className="text-[11px] text-muted-foreground">A suggestion only — your text stays until you choose “Use this”.</p>}
      </PopoverContent>
    </Popover>
  );
}
