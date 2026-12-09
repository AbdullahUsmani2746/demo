"use client";
// components/ai/admin/Phase3Tabs.jsx — Admin → AI tab of phase 3 ("Prepare",
// right ai.manage): bill scan limits, how long drafts are kept, how much
// history the form suggestions read, the longest text the writing help takes.
// All DATA: Settings "aiSettings" sub-keys scan / drafts / formSuggest /
// writing (lib/ai/settingsDefs.js). Which models read the scans and write the
// texts: the routes "scan" and "writing" on Routing (models marked "Reads
// images" for scans).
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { SCAN_FILE_TYPES } from "@/lib/ai/settingsDefs";
import { FeatureNote, Loading, Num, SaveBar, useAiSettings } from "@/components/ai/admin/Phase2Tabs";

const TYPE_LABEL = { "image/jpeg": "JPEG photo", "image/png": "PNG", "image/webp": "WebP", "image/gif": "GIF", "application/pdf": "PDF (Claude models only)" };

export function PrepareTab() {
  const s = useAiSettings();
  if (!s.v) return <Loading />;
  const sc = s.v.scan;
  const toggleType = (t, on) => s.setSub("scan", { types: on ? [...new Set([...sc.types, t])] : sc.types.filter((x) => x !== t) });
  return (
    <section className="space-y-5">
      <FeatureNote featureKey="ai.billScan" label="Scan a bill into a draft" />
      <p className="text-sm text-muted-foreground">
        The AI only <b>prepares</b>: a scanned bill or a chat request becomes a draft that opens in the normal form, and the person checks it and presses Save — every
        usual check applies to that save. The ERP, not the AI, matches the party / items and checks the figures. Models: routes “scan” (models marked “Reads
        images”) and “writing” on Routing.
      </p>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Bill scan</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Num label="Largest file (MB)" value={sc.maxFileMb} onChange={(x) => s.setSub("scan", { maxFileMb: x })} />
          <Num label="Amount difference flagged above" step="0.01" value={sc.amountTolerance} onChange={(x) => s.setSub("scan", { amountTolerance: x })} hint="Lines × rate, subtotal and total checks" />
          <Num label="Name match below this is “please check” (0–1)" step="0.05" value={sc.minMatchScore} onChange={(x) => s.setSub("scan", { minMatchScore: x })} />
          <Num label="Drafts kept for … days" value={s.v.drafts.keepDays} onChange={(x) => s.setSub("drafts", { keepDays: x })} />
        </div>
        <div className="flex flex-wrap gap-3">
          {SCAN_FILE_TYPES.map((t) => (
            <label key={t} className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm">
              <Checkbox checked={sc.types.includes(t)} onCheckedChange={(v) => toggleType(t, Boolean(v))} />
              {TYPE_LABEL[t] || t}
            </label>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground">The file is read once and not kept; only its name, kind and size stay on the draft.</p>
      </div>

      <div className="space-y-2">
        <FeatureNote featureKey="ai.formSuggest" label="Suggestions while filling forms" />
        <h3 className="text-sm font-semibold">Suggestions on forms (no AI cost)</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Num label="History looked at (days)" value={s.v.formSuggest.lookbackDays} onChange={(x) => s.setSub("formSuggest", { lookbackDays: x })} />
          <Num label="“Usual” = the last … documents" value={s.v.formSuggest.documents} onChange={(x) => s.setSub("formSuggest", { documents: x })} />
        </div>
      </div>

      <div className="space-y-2">
        <FeatureNote featureKey="ai.writingHelp" label="Writing help on long text fields" />
        <h3 className="text-sm font-semibold">Writing help</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Num label="Longest text (characters)" value={s.v.writing.maxChars} onChange={(x) => s.setSub("writing", { maxChars: x })} />
        </div>
        <Label className="block text-[11px] font-normal text-muted-foreground">A suggestion only — never put in by itself; a version with a figure not in the text is marked.</Label>
      </div>

      <SaveBar s={s} />
    </section>
  );
}
