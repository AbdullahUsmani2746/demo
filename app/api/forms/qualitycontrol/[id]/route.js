// /api/forms/qualitycontrol/[id] — the QC sheet of process order [id].
//   GET   the sheet (lib/quality/productionQc.js loadProductionQc), with its
//         history from the audit trail
//   POST  { attempt_no?, parameters?, mfg_date?, expiry_date?, remarks? }  save the open attempt
//         (the screen auto-saves; attempt_no = the attempt it typed into — refused
//         when a decision meanwhile closed it)
//         { status, reason, confirmFail? }   take a decision (Pass / On hold /
//         Back to testing / Re-test / Fail — lib/quality/qc.js nextStatuses)
//         (both in one body: results are saved first, then the decision)
//   A save-only POST answers without the history (`saved_at` for the screen's indicator).
import { NextResponse } from "next/server";
import { authorize, authErrorResponse, guard } from "@/lib/auth/route";
import { decideProductionQc, loadProductionQc, QcError, saveProductionResults } from "@/lib/quality/productionQc";

async function safeJson(req) {
  try {
    return (await req.json()) ?? {};
  } catch {
    return {};
  }
}

const idOf = async (context) => {
  const id = Number((await context.params).id);
  return Number.isInteger(id) && id > 0 ? id : null;
};

function fail(err) {
  if (err instanceof QcError) return NextResponse.json({ error: err.message, ...err.extra }, { status: err.status });
  console.error("Quality control:", err);
  return NextResponse.json({ error: err.message || "Quality control failed" }, { status: 500 });
}

export async function GET(_req, context) {
  try {
    await authorize();
    const id = await idOf(context);
    if (!id) return NextResponse.json({ error: "Invalid process order number" }, { status: 400 });
    const sheet = await loadProductionQc(id);
    if (!sheet) return NextResponse.json({ error: "Process order not found" }, { status: 404 });
    return NextResponse.json(sheet);
  } catch (err) {
    return authErrorResponse(err) || fail(err);
  }
}

export const POST = guard("qualityControl.manage", async (req, context) => {
  const { session } = context;
  try {
    const id = await idOf(context);
    if (!id) return NextResponse.json({ error: "Invalid process order number" }, { status: 400 });
    const body = await safeJson(req);
    const hasSave =
      (Array.isArray(body.parameters) && body.parameters.length > 0) ||
      body.mfg_date !== undefined || body.expiry_date !== undefined || body.remarks !== undefined;
    if (!hasSave && !body.status) return NextResponse.json({ error: "Nothing to save" }, { status: 400 });

    let saved = null;
    if (hasSave) saved = await saveProductionResults(id, body);
    let decided = null;
    if (body.status) decided = await decideProductionQc(id, body, session);

    const sheet = await loadProductionQc(id, undefined, { history: Boolean(decided) });
    const message = decided
      ? decided.status === "APPROVED"
        ? `Passed — batch ${decided.batch_no}`
        : `QC marked ${sheet.master.status_label}`
      : saved?.attempt_no
        ? `Attempt ${saved.attempt_no} saved`
        : "Saved";
    return NextResponse.json({
      ok: true,
      message,
      decided: Boolean(decided),
      saved_at: new Date().toISOString(),
      batch_no: decided?.batch_no ?? sheet.master.batch_no,
      status: sheet.master.status,
      sheet,
    });
  } catch (err) {
    return fail(err);
  }
});
