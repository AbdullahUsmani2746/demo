"use client";
// components/ai/ScanBillButton.jsx — "Scan bill" next to a form's Create
// button (components/Category/Modal.jsx). Shown only on the forms a scan can
// fill (lib/ai/drafts/forms.js SCAN_FORM_KEYS), while features ai.assistant +
// ai.billScan are on and the person holds ai.scan and the form's <type>.create
// (the server checks all of them again).
import { useState } from "react";
import { ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useFeatures } from "@/hooks/useFeatures";
import { usePermissions } from "@/hooks/usePermissions";
import { AI_PERMS, AI_PHASE3_FEATURES, aiFeatureOn } from "@/lib/ai/catalog";
import { DRAFT_FORMS, draftPermission } from "@/lib/ai/drafts/forms";
import ScanBillDialog from "@/components/ai/ScanBillDialog";

export default function ScanBillButton({ form }) {
  const features = useFeatures();
  const { can, loading } = usePermissions();
  const [open, setOpen] = useState(false);
  if (!DRAFT_FORMS[form]?.scan.length) return null;
  if (!aiFeatureOn(features, AI_PHASE3_FEATURES.billScan) || loading || !can(AI_PERMS.scan) || !can(draftPermission(form))) return null;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} className="gap-2 border-primary/40 text-primary hover:bg-primary/5" title="Read a bill / PO / slip with the AI into a draft of this form">
        <ScanLine className="h-4 w-4" />
        <span className="hidden sm:inline">Scan bill</span>
      </Button>
      <ScanBillDialog open={open} onOpenChange={setOpen} defaultForm={form} />
    </>
  );
}
