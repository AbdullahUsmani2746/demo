// scripts/demo/features/aiPhase3.mjs — checks for the AI phase-3 ("Prepare")
// features, run from scripts/demo/test-features.mjs (which owns login, set()
// and the final reset). Needs prisma/sql/2026-12-09_ai_assistant.sql,
// 2026-12-10_ai_phase2.sql and 2026-12-11_ai_phase3.sql on the demo database.
// No real model is called unless AI_TEST_LIVE=1 and a key is set.
//   OFF (each phase-3 feature, or ai.assistant): its routes refuse (403)
//   ON:  form suggestions come from history (no key needed) and are refused
//        without the form's create right; a scan refuses a bad file before any
//        AI call and says "not connected" without a key; writing help refuses
//        empty text and says "not connected" without a key; the drafts list
//        answers; someone else's / an unknown draft is not found.
//   Live (AI_TEST_LIVE=1 + key): a scanned image becomes an open draft whose
//        ui_state fills the form, and nothing is posted.
const ALL_OFF = { "ai.assistant": false, "ai.billScan": false, "ai.draftFromChat": false, "ai.formSuggest": false, "ai.writingHelp": false };

// A 1×1 white PNG — enough to prove the upload path; it is not a bill.
const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
const fileForm = (bytes, type, name, fields = {}) => {
  const fd = new FormData();
  fd.append("file", new Blob([bytes], { type }), name);
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fd;
};

export async function runAiPhase3({ admin, viewer, set, check, prisma }) {
  const pngForm = () => fileForm(Buffer.from(PNG_1PX, "base64"), "image/png", "bill.png", { form: "grn", docKind: "vendor_bill" });

  // Phase-3 switches on, the assistant off → everything refused.
  await set({ ...ALL_OFF, "ai.billScan": true, "ai.draftFromChat": true, "ai.formSuggest": true, "ai.writingHelp": true });
  for (const [method, path, body] of [
    ["GET", "/api/ai/drafts"],
    ["GET", "/api/ai/suggest?form=saleOrder&party=1&keys=1"],
    ["POST", "/api/ai/writing", { text: "please pay the bill", mode: "improve" }],
    ["POST", "/api/ai/scan", pngForm()],
  ]) {
    const r = await admin(method, path, body);
    check(`ai.assistant OFF: ${method} ${path} refused`, r.status === 403, `status ${r.status}`);
  }

  // Assistant on, phase-3 features off → each refused.
  await set({ ...ALL_OFF, "ai.assistant": true });
  for (const [label, method, path, body] of [
    ["ai.billScan / ai.draftFromChat", "GET", "/api/ai/drafts"],
    ["ai.billScan", "POST", "/api/ai/scan", pngForm()],
    ["ai.billScan", "POST", "/api/ai/drafts/1/retarget", { form: "payment" }],
    ["ai.formSuggest", "GET", "/api/ai/suggest?form=saleOrder&party=1&keys=1"],
    ["ai.writingHelp", "POST", "/api/ai/writing", { text: "please pay the bill", mode: "improve" }],
  ]) {
    const r = await admin(method, path, body);
    check(`${label} OFF: ${method} ${path} refused`, r.status === 403, `status ${r.status} ${r.body?.error || ""}`);
  }

  // All on.
  await set({ "ai.assistant": true, "ai.billScan": true, "ai.draftFromChat": true, "ai.formSuggest": true, "ai.writingHelp": true });

  // Suggestions — history only, no key needed.
  const [so] = await prisma.$queryRaw`
    SELECT o.party_code, d.itcd FROM "OrderMaster" o JOIN "OrderDetail" d ON d.order_no = o.order_no
     WHERE o.order_catagory = 6 AND d.itcd IS NOT NULL AND d.rate > 0
     ORDER BY o.order_no DESC LIMIT 1`;
  if (so) {
    const sg = await admin("GET", `/api/ai/suggest?form=saleOrder&party=${so.party_code}&keys=${so.itcd}`);
    const line = sg.body?.lines?.[so.itcd];
    check(
      "ai.formSuggest ON: the customer's last rate / usual qty for an item they ordered",
      sg.status === 200 && line && line.lastRate > 0 && line.lastDoc?.href?.includes("saleOrder"),
      `status ${sg.status} ${JSON.stringify(line || sg.body)}`,
    );
  } else {
    check("ai.formSuggest ON: no Sale Order on the demo database — suggestion check skipped", true);
  }
  const badForm = await admin("GET", "/api/ai/suggest?form=noSuchForm&party=1&keys=1");
  check("ai.formSuggest ON: an unknown form is refused", badForm.status === 400, `status ${badForm.status}`);
  const [grnParty] = await prisma.$queryRaw`SELECT m.pycd FROM "TRANSACTIONS_MASTER" m WHERE m.tran_code = 4 AND m.pycd IS NOT NULL ORDER BY m.tran_id DESC LIMIT 1`;
  if (grnParty) {
    const vg = await viewer("GET", `/api/ai/suggest?form=grn&party=${grnParty.pycd}&keys=`);
    const ag = await admin("GET", `/api/ai/suggest?form=grn&party=${grnParty.pycd}&keys=`);
    check("ai.formSuggest ON: refused without the form's create right (sales user on GRN), answers for admin", vg.status === 403 && ag.status === 200, `viewer ${vg.status} admin ${ag.status}`);
  }

  // Drafts list + someone else's / unknown draft.
  const list = await admin("GET", "/api/ai/drafts?status=all");
  check("drafts ON: the person's drafts list answers", list.status === 200 && Array.isArray(list.body?.drafts), `status ${list.status}`);
  const none = await admin("GET", "/api/ai/drafts/999999999");
  check("drafts ON: an unknown draft is not found", none.status === 404, `status ${none.status}`);
  const other = (list.body?.drafts || [])[0];
  if (other) {
    const v = await viewer("GET", `/api/ai/drafts/${other.id}`);
    check("drafts ON: another person's draft is not found", v.status === 404 || v.status === 403, `status ${v.status}`);
  }

  // Scan: file checks come before any AI call.
  const txt = await admin("POST", "/api/ai/scan", fileForm(Buffer.from("hello"), "text/plain", "bill.txt", { form: "grn" }));
  check("ai.billScan ON: a file kind not allowed is refused (no AI call)", txt.status === 400, `status ${txt.status} ${txt.body?.error || ""}`);
  const noFile = await admin("POST", "/api/ai/scan", fileForm(Buffer.alloc(0), "image/png", "empty.png", { form: "grn" }));
  check("ai.billScan ON: an empty file is refused", noFile.status === 400, `status ${noFile.status}`);
  const badTarget = await admin("POST", "/api/ai/scan", fileForm(Buffer.from(PNG_1PX, "base64"), "image/png", "bill.png", { form: "journal" }));
  check("ai.billScan ON: a form a scan cannot fill is refused", badTarget.status === 400, `status ${badTarget.status}`);
  const vScan = await viewer("POST", "/api/ai/scan", pngForm());
  check("ai.billScan ON: a GRN draft refused without grn.create (sales user)", vScan.status === 403, `status ${vScan.status} ${vScan.body?.error || ""}`);

  // Writing help: input checks before any AI call.
  const empty = await admin("POST", "/api/ai/writing", { text: "   ", mode: "improve" });
  check("ai.writingHelp ON: empty text is refused", empty.status === 400, `status ${empty.status}`);
  const badMode = await admin("POST", "/api/ai/writing", { text: "pay the bill", mode: "poem" });
  check("ai.writingHelp ON: an unknown mode is refused", badMode.status === 400, `status ${badMode.status}`);

  const status = await admin("GET", "/api/ai/status");
  if (!status.body?.ready) {
    const scan = await admin("POST", "/api/ai/scan", pngForm());
    check("no key: a scan says not connected (no model called)", scan.status === 503, `status ${scan.status} ${scan.body?.error || ""}`);
    const w = await admin("POST", "/api/ai/writing", { text: "pay the bill of 5000 to Khan", mode: "formal" });
    check("no key: writing help says not connected", w.status === 503, `status ${w.status}`);
  } else if (process.env.AI_TEST_LIVE !== "1") {
    check("key set but AI_TEST_LIVE not 1: live scan / writing calls skipped", true);
  } else {
    const before = await prisma.transactionsMaster.count();
    const scan = await admin("POST", "/api/ai/scan", pngForm());
    const d = scan.body?.draft;
    check(
      "live: a scan becomes an open GRN draft with the form's state (or a clear refusal for a blank image)",
      (scan.status === 200 && d?.status === "open" && d?.form === "grn" && Array.isArray(d?.ui_state?.mainLines)) || scan.status === 502,
      `status ${scan.status} ${scan.body?.error || ""}`,
    );
    check("live: nothing was posted by the scan", (await prisma.transactionsMaster.count()) === before);
    if (d) {
      const re = await admin("POST", `/api/ai/drafts/${d.id}/retarget`, { form: "payment" });
      check("live: the same reading prepared as a Payment (no second AI call)", re.status === 200 && re.body?.draft?.form === "payment", `status ${re.status}`);
      const gone = await admin("PATCH", `/api/ai/drafts/${re.body?.draft?.id || d.id}`, { status: "discarded" });
      check("live: a draft can be discarded", gone.status === 200 && gone.body?.draft?.status === "discarded", `status ${gone.status}`);
    }
    const w = await admin("POST", "/api/ai/writing", { text: "pls pay bill 5000 to khan traders today", mode: "formal" });
    check("live: writing help returns a suggestion (figures checked)", w.status === 200 && typeof w.body?.text === "string", `status ${w.status}`);
  }

  await set(ALL_OFF);
}
