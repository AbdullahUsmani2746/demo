import { poRefSql } from "@/lib/manufacturing/processOrderRefSql";
import { jsPDF } from "jspdf";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { getCompany } from "@/lib/company";
import { getProductionSetup } from "@/lib/production/setup";

// Dedicated renderer intentionally kept isolated from generic report PDF export
// because this layout requires strict, screenshot-faithful grouping/pagination.
const REPORT_TITLE = "PROCESS ORDER RECONCILIATION";
const CATEGORY_LABEL = "CATEGORY";
const CATEGORY_VALUE = "ALL CATEGORIES";

function normalizeDateRange(dateFrom, dateTo) {
  const start = dateFrom ? new Date(dateFrom) : new Date("2000-01-01");
  const end = dateTo ? new Date(dateTo) : new Date();

  // Ensure start is at the beginning of the day
  if (!Number.isNaN(start.getTime())) {
    start.setHours(0, 0, 0, 0);
  }

  // Ensure end is at the very end of the day
  if (!Number.isNaN(end.getTime())) {
    end.setHours(23, 59, 59, 999);
  }

  const safeStart = Number.isNaN(start.getTime()) ? new Date("2000-01-01") : start;
  const safeEnd = Number.isNaN(end.getTime()) ? new Date() : end;
  return { start: safeStart, end: safeEnd };
}

function formatDateShort(date) {
  if (!date) return "";
  return new Date(date)
    .toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit" })
    .replace(/\s/g, "-")
    .toUpperCase();
}

function formatQty(value) {
  const num = Number(value || 0);
  return num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const r2 = (n) => Math.round(n * 100) / 100;

// A picker sends { value, label }; a date filter arrives as a Date (keep it)
const val = (f) => (f && typeof f === "object" && !(f instanceof Date) ? f.value : f);

// Issues (7) and productions (8) of REAL process orders only: the order is
// read through processOrderRef (TRANSACTIONS_MASTER.process_order_id, else
// rmk5 on non-automatic vouchers) and must exist in productionPlanMaster.
// (The old query also took any digits in the remark, so every dispatch's
// "Materials issued for dispatch no: …" became a process order of that number,
// and an imported voucher's old number counted as an order.)
// Packing material (Settings → Production setup) is left out, as before.
export async function getProcessOrderReconciliationData(filters = {}) {
  const { start, end } = normalizeDateRange(val(filters.dateFrom), val(filters.dateTo));
  const item = Number(val(filters.item)) || null;
  const processOrder = Number(val(filters.processOrder)) || null;
  // Category of the item produced on the order: an ItemCategory id (the
  // report's picker); its name heads the PDF
  const categoryId = Number(val(filters.category)) || null;
  const category = categoryId
    ? (await prisma.itemCategory.findUnique({ where: { id: categoryId }, select: { ic_name: true } }))?.ic_name || null
    : null;

  // Packing material (Settings → Production setup) is left out
  const { packingCategoryIds } = await getProductionSetup();
  const notPacking = packingCategoryIds.length
    ? Prisma.sql`AND (i.ic_id IS NULL OR i.ic_id NOT IN (${Prisma.join(packingCategoryIds)}))`
    : Prisma.empty;

  const rowsRaw = await prisma.$queryRaw`
    WITH lines AS (
      SELECT p.id AS process_order_no, p.status, p.finished_id, p.batch_no AS po_batch,
             tm.dated, tm.tran_code, t.itcd AS mm, t.batch_no, COALESCE(t.qty, 0) AS qty
        FROM "TRANSACTIONS_MASTER" tm
        JOIN "Transactions" t ON t.tran_id = tm.tran_id AND t.sub_tran_id = 1
        JOIN "productionPlanMaster" p ON p.id::text = ${poRefSql("tm")}
        LEFT JOIN "Item" i ON i.itcd = t.itcd
       WHERE tm.tran_code IN (7, 8)
         AND tm.dated >= ${start} AND tm.dated <= ${end}
         ${notPacking}
         ${processOrder ? Prisma.sql`AND p.id = ${processOrder}` : Prisma.empty}
    ),
    orders AS (
      SELECT DISTINCT l.process_order_no
        FROM lines l
        LEFT JOIN "Item" i ON i.itcd = l.mm
        LEFT JOIN "ItemCategory" ic ON ic.id = i.ic_id
       WHERE TRUE
         ${item ? Prisma.sql`AND l.mm = ${item}` : Prisma.empty}
         ${categoryId ? Prisma.sql`AND l.tran_code = 8 AND ic.id = ${categoryId}` : Prisma.empty}
    )
    SELECT l.process_order_no, MAX(l.status) AS status, MAX(l.finished_id) AS finished_id,
           MAX(l.po_batch) AS po_batch, MIN(d.process_date) AS process_date,
           l.mm, COALESCE(i.item, '') AS material_description, COALESCE(i.code, '') AS code,
           COALESCE(ic.ic_name, '') AS category,
           MAX(CASE WHEN l.tran_code = 8 THEN l.batch_no END) AS batch_no,
           SUM(CASE WHEN l.tran_code = 7 THEN l.qty ELSE 0 END)::float8 AS issuance,
           SUM(CASE WHEN l.tran_code = 8 THEN l.qty ELSE 0 END)::float8 AS production
      FROM lines l
      JOIN orders o ON o.process_order_no = l.process_order_no
      JOIN (SELECT process_order_no, MIN(dated) AS process_date FROM lines GROUP BY 1) d
        ON d.process_order_no = l.process_order_no
      LEFT JOIN "Item" i ON i.itcd = l.mm
      LEFT JOIN "ItemCategory" ic ON ic.id = i.ic_id
     GROUP BY l.process_order_no, l.mm, i.item, i.code, ic.ic_name
  `;

  const groupedMap = new Map();
  for (const row of rowsRaw) {
    const po = String(row.process_order_no);
    if (!groupedMap.has(po)) {
      groupedMap.set(po, {
        category: category ? category.toUpperCase().split("(")[0].trim() : CATEGORY_VALUE,
        processOrder: po,
        date: row.process_date,
        status: row.status || "",
        finishedId: row.finished_id != null ? Number(row.finished_id) : null,
        poBatch: row.po_batch || "",
        byItem: new Map(),
      });
    }
    const g = groupedMap.get(po);
    if (row.process_date && (!g.date || new Date(row.process_date) < new Date(g.date))) g.date = row.process_date;
    const k = Number(row.mm);
    const it = g.byItem.get(k) || {
      mm: k, materialDescription: row.material_description || "", code: row.code || "",
      category: row.category || "", batch_no: "", issuance: 0, production: 0,
    };
    it.issuance += Number(row.issuance || 0);
    it.production += Number(row.production || 0);
    if (row.batch_no) it.batch_no = row.batch_no;
    g.byItem.set(k, it);
  }

  const grouped = [...groupedMap.values()]
    .map((g) => {
      // what was made first, then what was issued — each by item code
      const items = [...g.byItem.values()]
        .map((it) => ({ ...it, issuance: r2(it.issuance), production: r2(it.production), variance: r2(it.production - it.issuance) }))
        .sort((a, b) => (b.production > 0) - (a.production > 0) || a.mm - b.mm);
      const totals = items.reduce(
        (acc, it) => ({ issuance: r2(acc.issuance + it.issuance), production: r2(acc.production + it.production) }),
        { issuance: 0, production: 0 },
      );
      totals.variance = r2(totals.production - totals.issuance);
      return { ...g, items, totals };
    })
    .filter((g) => g.items.length > 0)
    .sort((a, b) => Number(b.processOrder) - Number(a.processOrder));

  const pct = (t) => (t.issuance > 0 ? r2((t.variance / t.issuance) * 100) : 0);
  // Row stream for the report screen (components/Reports/config.js —
  // layout.groupRows): the order (its header = its totals), then every
  // material issued and item produced on it, so nothing needs a click.
  const rows = [];
  for (const g of grouped) {
    const made = g.items.find((it) => it.mm === g.finishedId) || g.items.find((it) => it.production > 0) || g.items[0];
    rows.push({
      row_type: "po_header",
      dated: g.date,
      process_order_no: g.processOrder,
      status: g.status,
      mm: made?.mm || "",
      code: made?.code || "",
      material_description: made?.materialDescription || "",
      batch_no: made?.batch_no || g.poBatch || "",
      issuance: g.totals.issuance,
      production: g.totals.production,
      var: g.totals.variance,
      var_percent: pct(g.totals),
    });
    for (const it of g.items) {
      rows.push({
        row_type: "line",
        process_order_no: g.processOrder,
        kind: it.production > 0 && it.issuance === 0 ? "Produced" : it.issuance > 0 && it.production === 0 ? "Issued" : "Issued & produced",
        mm: it.mm,
        code: it.code,
        material_description: it.materialDescription,
        category: it.category,
        batch_no: it.batch_no,
        issuance: it.issuance || null,
        production: it.production || null,
      });
    }
  }

  const summary = grouped.reduce(
    (acc, g) => {
      acc.total_process_orders += 1;
      acc.total_issuance = r2(acc.total_issuance + g.totals.issuance);
      acc.total_production = r2(acc.total_production + g.totals.production);
      acc.total_variance = r2(acc.total_variance + g.totals.variance);
      return acc;
    },
    { total_process_orders: 0, total_issuance: 0, total_production: 0, total_variance: 0, total_variance_percent: 0 },
  );
  summary.total_variance_percent = pct({ issuance: summary.total_issuance, variance: summary.total_variance });

  return {
    reportTitle: REPORT_TITLE,
    companyName: (await getCompany()).name,
    categoryLabel: CATEGORY_LABEL,
    categoryValue: category ? category.toUpperCase().split("(")[0].trim() : CATEGORY_VALUE,
    dateRangeLabel: `${formatDateShort(start)} TO ${formatDateShort(end)}`,
    generatedBy: filters.generatedBy || "System",
    grouped,
    rows,
    summary,
  };
}

export async function getSingleProcessOrderReconciliationData(processOrderId, filters = {}) {
  const id = Number(processOrderId);
  if (!id) return null;
  const payload = await getProcessOrderReconciliationData({ ...filters, processOrder: id });
  const selected = payload.grouped.find((g) => Number(g.processOrder) === id);
  if (!selected) return null;
  return {
    ...payload,
    grouped: [selected],
    rows: payload.rows.filter((r) => Number(r.process_order_no) === id),
    summary: {
      total_process_orders: 1,
      total_issuance: selected.totals.issuance,
      total_production: selected.totals.production,
      total_variance: selected.totals.variance,
      total_variance_percent: selected.totals.issuance > 0 ? r2((selected.totals.variance / selected.totals.issuance) * 100) : 0,
    },
    selectedProcessOrder: selected,
  };
}

function drawPageHeader(doc, payload, pageNumber, totalPages) {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(128, 0, 0);
  doc.rect(5, 5, pageWidth - 10, 10, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(payload.companyName, pageWidth / 2, 11.7, { align: "center" });

  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.text(formatDateShort(new Date()), 6, 18);
  doc.text(`User: ${payload.generatedBy || "System"}`, pageWidth / 2, 18, {
    align: "center",
  });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text(payload.reportTitle, pageWidth / 2, 21.5, { align: "center" });
  doc.setFontSize(8);
  doc.text(payload.dateRangeLabel, pageWidth / 2, 25.5, { align: "center" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.text(`Page ${pageNumber} of ${totalPages}`, pageWidth - 6, 18, { align: "right" });

  doc.setFillColor(150, 150, 150);
  doc.rect(5, 27, pageWidth - 10, 7, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text(payload.categoryLabel, 6, 31.7);
  doc.text(payload.categoryValue, pageWidth / 2, 31.7, { align: "center" });
}

function drawProcessHeader(doc, group, y) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const x = 5;
  doc.setDrawColor(180, 180, 180);
  doc.setFillColor(230, 230, 230);
  doc.rect(x, y, pageWidth - 10, 6, "FD");
  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.text("Process Order", x + 2, y + 4.1);
  doc.text(String(group.processOrder), x + 35, y + 4.1);
  doc.text("Date", pageWidth - 35, y + 4.1);
  doc.text(formatDateShort(group.date), pageWidth - 6, y + 4.1, { align: "right" });
  return y + 6;
}

function drawColumnHeader(doc, y) {
  const x = 5;
  const printableWidth = doc.internal.pageSize.getWidth() - 10;
  const widths = [
    printableWidth * 0.08,
    printableWidth * 0.37,
    printableWidth * 0.12,
    printableWidth * 0.11,
    printableWidth * 0.11,
    printableWidth * 0.11,
    printableWidth * 0.10,
  ];
  const labels = ["MM#", "Material Description", "Ink Code", "Qty Issued", "Qty Produced", "Variance", "Var %"];
  let cursor = x;
  doc.setDrawColor(190, 190, 190);
  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  labels.forEach((label, index) => {
    doc.setFillColor(235, 235, 235);
    doc.rect(cursor, y, widths[index], 5.5, "F");
    doc.rect(cursor, y, widths[index], 5.5, "S");
    doc.text(label, cursor + widths[index] / 2, y + 3.7, { align: "center" });
    cursor += widths[index];
  });
  return { y: y + 5.5, widths };
}

function drawItemRow(doc, item, y, widths) {
  const x = 5;
  const rowH = 5;
  const cells = [
    String(item.mm || ""),
    String(item.materialDescription || ""),
    String(item.code || ""),
    formatQty(item.issuance),
    formatQty(item.production),
    formatQty(item.variance),
    "" // Variance % is only shown in total row
  ];
  let cursor = x;
  doc.setDrawColor(205, 205, 205);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.3);
  cells.forEach((text, index) => {
    doc.rect(cursor, y, widths[index], rowH);
    const align = index >= 2 ? "right" : index === 1 ? "left" : "center";
    const tx = align === "right" ? cursor + widths[index] - 1.5 : align === "left" ? cursor + 1.5 : cursor + widths[index] / 2;
    doc.text(text, tx, y + 3.4, { align, maxWidth: widths[index] - 3 });
    cursor += widths[index];
  });
  return y + rowH;
}

function drawTotalRow(doc, totals, y, widths) {
  const x = 5;
  const rowH = 5.5;
  const cells = [
    "",
    "Process Order Total:",
    "",
    formatQty(totals.issuance),
    formatQty(totals.production),
    formatQty(totals.variance),
    formatQty(totals.issuance > 0 ? r2((totals.variance / totals.issuance) * 100) : 0) + "%",
  ];
  let cursor = x;
  doc.setDrawColor(180, 180, 180);
  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.8);
  cells.forEach((text, index) => {
    doc.setFillColor(240, 240, 240);
    doc.rect(cursor, y, widths[index], rowH, "F");
    doc.rect(cursor, y, widths[index], rowH, "S");
    const align = index >= 3 ? "right" : index === 1 ? "left" : "center";
    const tx = align === "right" ? cursor + widths[index] - 1.5 : align === "left" ? cursor + 1.5 : cursor + widths[index] / 2;
    doc.text(text, tx, y + 3.8, { align, maxWidth: widths[index] - 3 });
    cursor += widths[index];
  });
  return y + rowH;
}

export function generateProcessOrderReconciliationPDF(payload) {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape", compress: false });
  const pageHeight = doc.internal.pageSize.getHeight();
  const bottomMargin = 8;
  let y = 36;

  const startNewPage = () => {
    doc.addPage();
    y = 36;
  };

  for (const group of payload.grouped) {
    const estimatedBlock = 6 + 5.5 + Math.max(group.items.length, 1) * 5 + 5.5 + 2;
    if (y + estimatedBlock > pageHeight - bottomMargin) startNewPage();

    y = drawProcessHeader(doc, group, y);
    const header = drawColumnHeader(doc, y);
    y = header.y;

    if (!group.items.length) {
      y = drawItemRow(doc, { mm: "", materialDescription: "", issuance: 0, production: 0, variance: 0 }, y, header.widths);
    }

    for (let i = 0; i < group.items.length; i++) {
      if (y + 11 > pageHeight - bottomMargin) {
        startNewPage();
        y = drawProcessHeader(doc, group, y);
        const repeatedHeader = drawColumnHeader(doc, y);
        y = repeatedHeader.y;
        y = drawItemRow(doc, group.items[i], y, repeatedHeader.widths);
      } else {
        y = drawItemRow(doc, group.items[i], y, header.widths);
      }
    }

    if (y + 6 > pageHeight - bottomMargin) {
      startNewPage();
      y = drawProcessHeader(doc, group, y);
      const repeatedHeader = drawColumnHeader(doc, y);
      y = repeatedHeader.y;
      y = drawTotalRow(doc, group.totals, y, repeatedHeader.widths);
    } else {
      y = drawTotalRow(doc, group.totals, y, header.widths);
    }

    y += 2;
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawPageHeader(doc, payload, p, totalPages);
  }

  return doc;
}
