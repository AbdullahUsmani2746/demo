// lib/ai/tools/approvals.js — approval_context: the facts of one approval
// request worked out by the ERP (lib/ai/approvalContext.js), as the person —
// only requests they may open on Approvals. Feature ai.approvalSummary.
import { z } from "zod";
import { approvalContext } from "@/lib/ai/approvalContext";
import { aiFeature } from "@/lib/ai/features";
import { AI_PHASE2_FEATURES } from "@/lib/ai/catalog";
import { mask, ToolError } from "@/lib/ai/tools/shared";

const Input = z.object({ id: z.string().regex(/^(so-\d+|\d+)$/i).max(30) }).strict();

export const approvalContextTool = {
  name: "approval_context",
  description:
    "Facts of one approval request on the Approvals page, worked out by the ERP: for a customer their balance, overdue, days to pay, credit limit and " +
    "this document against their usual size; for a vendor this rate against their usual rate; for an advance / loan the employee's balance and repayments. " +
    "Give the request id as shown on Approvals (a number, or so-<order no> for a sale order).",
  input_schema: {
    type: "object",
    properties: { id: { type: "string", description: "Approval id, e.g. 73 or so-1204" } },
    required: ["id"],
    additionalProperties: false,
  },
  validate: (input) => Input.parse({ id: String(input?.id ?? "") }),
  async run({ id }, ctx) {
    if (!(await aiFeature(AI_PHASE2_FEATURES.approvalSummary))) throw new ToolError("Approval facts are switched off (Settings → Features → AI).");
    const facts = await approvalContext(ctx, id);
    ctx.sources?.push({ type: "approval", label: `Approval ${id}`, href: `/dashboard/approvals?id=${encodeURIComponent(id)}` });
    return mask(facts, ctx.settings.maskFields);
  },
};
