// components/Category/printDocuments.js
//
// The ONE place a voucher / order list decides which printed document a row
// gets. The row's Print button, Bulk Print and Bulk Preview all call
// buildRowDocument, so every list prints the same document whether one row
// or many are printed.
//
//   Sale Order (order_catagory 6)      → Sale Order on the letterhead
//   Purchase Order (order_catagory 4)  → Purchase Order on the letterhead
//   Requisition (req_catagory)         → Requisition note / Production Plan
//   GRN list, tran_code 4              → Goods Receipt Note
//   GRN Return (9) / Dispatch Return (10) → GRN Return / Dispatch Return Note
//   Sale list, tran_code 6             → Sales Tax Invoice
//   Other tran_code 6 (dispatch)       → Delivery Note
//   Everything else                    → the voucher layout (receipt, payment,
//                                        journal, returns, …)
//
// The Bulk Print menu's extra choices (Commercial Invoice, Delivery Note)
// apply to sale documents (tran_code 6) only. Every other row prints its own
// document.

import axios from "axios";
import { PDFDocument } from "pdf-lib";
import { generateVoucherPDF } from "@/components/Template/Payment";
import { generateSalesOrderPDF } from "@/components/Template/SalesOrder";
import { generatePurchaseOrderPDF } from "@/components/Template/PurchaseOrderNew";
import { generateDeliveryNotePDF } from "@/components/Template/DeliveryNote";
import { generateRequisitionNotePDF } from "@/components/Template/RequistNote";
import { generateProductionPlan } from "@/components/Template/ProductionPlan";
import { generateGoodsReturnPDF, generateGRNPDF } from "@/components/Template/Grn";
import { generateSalesTaxInvoicePDF } from "@/components/Template/SalesTaxInvoice";
import { generateCommercialInvoicePDF } from "@/components/Template/CommercialInvoice";
import { companyShortName } from "@/lib/companyName";

const GRN_LISTS = new Set(["grn", "grnEdit"]);
export const SALE_INVOICE_LISTS = new Set(["sale", "saleTax"]);
const PLAN_LISTS = new Set(["productionPlan", "dispatchTransfer"]);
const REQUISITION_LISTS = new Set([
  "requisition", "requisitionTransfer", "requisitionFGTransfer", "dispatchTransfer", "productionPlan",
]);

// Bulk Print menu choices that pick a different sale document.
const SALE_PRINT_CHOICES = new Set(["sales", "commercialInvoice", "deliveryNote"]);

const VOUCHER_NAMES = {
  1: "ReceiptVoucher", 2: "PaymentVoucher", 3: "JournalVoucher", 4: "Purchase",
  9: "PurchaseReturn", 10: "SaleReturn",
};

/**
 * The printed document of one list row.
 * @returns {Promise<{ doc, fileName, title }>}  doc = jsPDF
 */
export async function buildRowDocument(entry, {
  listType, printType = "document", session, company, currency,
}) {
  const short = companyShortName(company?.name);

  // Orders
  if (entry.order_catagory === 6 || entry.order_catagory === 4) {
    const sale = entry.order_catagory === 6;
    const res = await axios.get(
      `/api/orders/${sale ? "saleOrder" : "purchaseOrder"}?orderNo=${encodeURIComponent(entry.order_no)}&order_catagory=${entry.order_catagory}`,
    );
    const order = res.data?.data?.[0];
    if (!order) throw new Error(`${sale ? "Sale" : "Purchase"} Order ${entry.order_no} not found`);
    const make = sale ? generateSalesOrderPDF : generatePurchaseOrderPDF;
    const doc = await make({ data: [order] }, session, currency, company, "preview");
    const name = sale ? "Sales Order" : "Purchase Order";
    return { doc, fileName: `${name.replace(" ", "")}_${order.order_no}.pdf`, title: `${name} - ${order.order_no}` };
  }

  const tranId = entry.tran_id;
  if (!tranId) throw new Error("This row has no document number");

  // Requisitions / production plans
  if (entry.req_catagory) {
    const res = await axios.get(`/api/material/requisition/${tranId}`);
    if (PLAN_LISTS.has(listType)) {
      const doc = await generateProductionPlan(res.data, session, company, currency, "preview");
      return { doc, fileName: `ProductionPlan_${tranId}.pdf`, title: `Production Plan - ${tranId}` };
    }
    const doc = await generateRequisitionNotePDF(res.data, session, company, currency, "preview");
    return { doc, fileName: `RequisitionNote_${tranId}.pdf`, title: `Material Requisition - ${tranId}` };
  }

  // Goods Receipt Note
  if (GRN_LISTS.has(listType) && Number(entry.tran_code) === 4) {
    const doc = await generateGRNPDF(tranId, session, currency, company);
    const no = entry.vr_no || tranId;
    return { doc, fileName: `GRN_${no}.pdf`, title: `Goods Receipt Note - ${no}` };
  }

  const res = await axios.get(`/api/voucher/getById?id=${tranId}`);
  const data = res.data?.data;
  if (!data) throw new Error(`Voucher ${tranId} not found`);
  if ("tran_no" in data) delete data.tran_no;
  const no = data.vr_no || data.dispatch_no || tranId;

  // Returns are quantity-only goods documents, like the GRN / dispatch they return.
  if ([9, 10].includes(Number(data.tran_code))) {
    const doc = await generateGoodsReturnPDF(data, session, currency, company);
    const name = Number(data.tran_code) === 9 ? "GRN Return" : "Dispatch Return";
    const retNo = data.vr_no || tranId;
    return { doc, fileName: `${name.replace(" ", "")}_${retNo}.pdf`, title: `${name} - ${retNo}` };
  }

  if (Number(data.tran_code) === 6 || listType === "dispatch") {
    const choice = SALE_PRINT_CHOICES.has(printType) ? printType
      : SALE_INVOICE_LISTS.has(listType) ? "sales" : "deliveryNote";
    if (choice === "sales") {
      const doc = await generateSalesTaxInvoicePDF({ voucher: data, session, companyData: company, currencyData: currency });
      return { doc, fileName: `${short}_SALES_TAX_INVOICE_${no}.pdf`, title: `Sales Tax Invoice - ${no}` };
    }
    if (choice === "commercialInvoice") {
      const doc = await generateCommercialInvoicePDF(data, session, currency, company);
      return { doc, fileName: `${short}_COMMERCIAL_INVOICE_${no}.pdf`, title: `Commercial Invoice - ${no}` };
    }
    const doc = await generateDeliveryNotePDF(data, session, currency, company, "preview");
    return { doc, fileName: `${short}_DELIVERY_NOTE_${no}.pdf`, title: `${short} Delivery Note - ${no}` };
  }

  if (REQUISITION_LISTS.has(listType)) {
    const doc = await generateRequisitionNotePDF(data, session, company, currency, "preview");
    return { doc, fileName: `RequisitionNote_${tranId}.pdf`, title: `Material Requisition - ${tranId}` };
  }

  const doc = await generateVoucherPDF(data, company, currency, "preview");
  const name = VOUCHER_NAMES[data.tran_code] || "Voucher";
  return { doc, fileName: `${name}_${no}.pdf`, title: `${name} - ${no}` };
}

/** Several jsPDF documents → one PDF Blob, in order. */
export async function mergeDocuments(docs) {
  const merged = await PDFDocument.create();
  for (const doc of docs) {
    const src = await PDFDocument.load(doc.output("arraybuffer"));
    const pages = await merged.copyPages(src, src.getPageIndices());
    pages.forEach((p) => merged.addPage(p));
  }
  return new Blob([await merged.save()], { type: "application/pdf" });
}

/** Opens a PDF Blob in a new window and prints it; saves it when pop-ups are blocked. */
export function printBlob(blob, fallbackName) {
  const url = URL.createObjectURL(blob);
  const win = window.open(url, "_blank");
  if (!win) {
    const a = document.createElement("a");
    a.href = url;
    a.download = fallbackName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return false;
  }
  win.onload = () => {
    win.focus();
    win.print();
  };
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
  return true;
}
