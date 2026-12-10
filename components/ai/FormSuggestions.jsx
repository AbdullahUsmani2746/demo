"use client";
// components/ai/FormSuggestions.jsx — "Suggestions while filling forms"
// (feature ai.formSuggest; GET /api/ai/suggest; no AI, no tokens). Under a
// voucher / order form's lines, once the party and an item (or account) are
// chosen: this party's last rate, usual qty and godown, the last narration,
// with "Use" to copy a value in and a link to the document it came from.
// Collapsible and small so it never gets in the way; nothing changes unless
// the person presses "Use". Which forms / fields: lib/ai/suggestForms.js.
import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, History } from "lucide-react";
import { useFeatures } from "@/hooks/useFeatures";
import { AI_PHASE3_FEATURES, aiFeatureOn } from "@/lib/ai/catalog";
import { pickedId, SUGGEST_FORMS } from "@/lib/ai/suggestForms";

const nf = (v) => Number(v).toLocaleString("en-US", { maximumFractionDigits: 4 });
const labelOf = (v) => (v && typeof v === "object" ? v.label : v);
const godownValue = (g) => (g ? { value: String(g.code), label: `${g.code} - ${g.name}` } : null);

function Use({ onClick }) {
  return (
    <button type="button" onClick={onClick} className="ml-1 rounded border border-primary/30 px-1.5 text-[10.5px] font-semibold text-primary hover:bg-primary/10">
      Use
    </button>
  );
}

export default function FormSuggestions({ type, mode, masterData, mainLines, setMasterField, setLineField }) {
  const features = useFeatures();
  const cfg = SUGGEST_FORMS[type];
  const on = Boolean(cfg) && mode !== "view" && aiFeatureOn(features, AI_PHASE3_FEATURES.formSuggest);
  const [open, setOpen] = useState(true);
  const party = cfg?.partyField ? pickedId(masterData?.[cfg.partyField]) : null;
  const keys = useMemo(
    () => (on ? [...new Set((mainLines || []).map((l) => pickedId(l?.[cfg.lineKey])).filter(Boolean))].sort((a, b) => a - b) : []),
    [on, mainLines, cfg],
  );
  const ready = on && (!cfg.partyField || party) && (keys.length > 0 || party);
  const q = useQuery({
    queryKey: ["ai-suggest", type, party, keys.join(",")],
    queryFn: async () => {
      const res = await fetch(`/api/ai/suggest?form=${type}&party=${party || ""}&keys=${keys.join(",")}`);
      if (!res.ok) return null;
      return res.json();
    },
    enabled: Boolean(ready),
    staleTime: 60_000,
    retry: false,
  });
  if (!ready || !q.data) return null;
  const s = q.data;
  const rows = (mainLines || [])
    .map((l, i) => ({ i, line: l, key: pickedId(l?.[cfg.lineKey]) }))
    .filter((r) => r.key && s.lines?.[r.key]);
  const p = s.party;
  if (!rows.length && !(p && (p.godown || p.narration))) return null;

  return (
    <div className="rounded-lg border border-primary/20 bg-primary/[0.03] px-3 py-2 text-[12px]">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-1.5 text-left font-semibold text-primary">
        <History className="h-3.5 w-3.5" /> From this party&apos;s history
        <span className="ml-auto">{open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}</span>
      </button>
      {open && (
        <ul className="mt-1.5 space-y-1">
          {p?.godown && cfg.godownField && (
            <li>
              Usual godown <b>{p.godown.name}</b>
              {pickedId(masterData?.[cfg.godownField]) !== p.godown.code && <Use onClick={() => setMasterField(cfg.godownField, godownValue(p.godown))} />}
            </li>
          )}
          {p?.narration && cfg.narrationField && (
            <li className="min-w-0">
              Last narration <span className="italic">“{String(p.narration).slice(0, 120)}”</span>
              {masterData?.[cfg.narrationField] !== p.narration && <Use onClick={() => setMasterField(cfg.narrationField, p.narration)} />}
            </li>
          )}
          {rows.map(({ i, line, key }) => {
            const x = s.lines[key];
            return (
              <li key={`${i}-${key}`} className="min-w-0">
                <span className="font-semibold">Line {i + 1}</span> <span className="text-muted-foreground">{String(labelOf(line[cfg.lineKey]) || "").slice(0, 50)}</span>
                {x.lastRate != null && (
                  <span className="ml-2">
                    last rate <b>{nf(x.lastRate)}</b>{x.lastRateDate ? ` (${x.lastRateDate})` : ""}
                    {cfg.rateField && Number(line[cfg.rateField]) !== x.lastRate && <Use onClick={() => setLineField(i, cfg.rateField, x.lastRate)} />}
                  </span>
                )}
                {x.usualQty != null && cfg.qtyField && (
                  <span className="ml-2">
                    usual qty <b>{nf(x.usualQty)}</b>
                  </span>
                )}
                {x.lastAmount != null && cfg.amountField && (
                  <span className="ml-2">
                    last amount <b>{nf(x.lastAmount)}</b>
                    {!Number(line[cfg.amountField]) && <Use onClick={() => setLineField(i, cfg.amountField, x.lastAmount)} />}
                  </span>
                )}
                {x.lastNarration && cfg.lineNarrationField && (
                  <span className="ml-2">
                    “{String(x.lastNarration).slice(0, 60)}”
                    {!line[cfg.lineNarrationField] && <Use onClick={() => setLineField(i, cfg.lineNarrationField, x.lastNarration)} />}
                  </span>
                )}
                {x.lastDoc?.href && (
                  <Link href={x.lastDoc.href} target="_blank" className="ml-2 text-primary underline">
                    {x.lastDoc.label}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
