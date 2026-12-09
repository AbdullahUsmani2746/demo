# Stores

The Stores module is the single record of what you hold and where. Every receipt, issue, transfer and return moves stock in a named godown, so stock by item, godown and batch is always current, and every figure can be traced to the document that moved it.

## How stock moves

| Movement | Document | Stock |
|---|---|---|
| Goods received from a vendor | Goods Receipt Note (GRN) | In |
| Goods returned to a vendor | GRN Return | Out |
| Materials asked for by a department | Material Requisition | No movement until issued |
| Materials issued to production | Material Consumption / Process Order | Out |
| Finished goods produced | Process Order / Material Input | In |
| Between godowns | Transfer Requisition → Godown Transfer | Out of one, into the other |
| Goods sold | Dispatch (Despatch module) | Out |
| Goods returned by a customer | Dispatch Return | In |

Documents in Stores carry **quantities only**. They are priced in Finance → Invoicing, so a GRN posts nothing to the ledger until it is invoiced.

## Goods Receipt Note (GRN)

**Where:** Stores → Goods Receipt Note. **Who:** Store Keeper, Store Manager.

1. Click **Create GRN**.
2. **Header:** **Vendor**, **PO No** (optional; picks up the open lines of the purchase order), **Godown**, **Vehicle No**, **Vendor DC / Challan No**, **Manual GRN No** (the number in your paper book) and **Narration**.
3. **Lines:** **Item**, **Batch No**, **No of Packs**, **Qty per Pack**, **Qty (KG)**. A received quantity can never exceed what is open on the purchase order beyond the allowed tolerance.
4. **Services** (**Alt+V**): freight and off-loading paid on this delivery, with the service vendor and bill no. They are booked as Service Invoices linked to this GRN.
5. **Save Only** (**Ctrl+S**) or **Print & Save**. The GRN appears in Purchase Invoicing as *Ready*.

Where goods go through quality control first, the store records them on **QA Entry** (Quality Assurance) and the GRN is posted automatically when QC passes them.

A GRN with service invoices, or one that has been invoiced, cannot be deleted. Correct it with a GRN Return.

## GRN Return

**Where:** Stores → GRN Return. Choose the GRN, the items and quantities going back and the reason. The return is priced in Finance → Invoicing → Purchase Return Invoicing.

## Material Requisition and Transfer Requisition

- **Material Requisition**: a department asks the store for materials. The store issues against it, and the requisition shows what is still open.
- **Transfer Requisition**: a godown asks another godown for stock. The **Godown Transfer** made against it moves the stock.

## Godown Transfer

**Where:** Stores → Godown Transfer. Pick the **from** and **to** godowns, the items, batches and quantities. Stock leaves one godown and enters the other on the same date; the total stock of the company does not change.

## Items

**Where:** Stores → Items. The item master: code (MM#), name, category, unit, pack size, re-order level, density (**LTR Rate**, used to convert litres to KG), packing material, whether it is returnable, sales tax and accounts. Tick *Rate entered on the GRN* for items priced at receipt (switch `grn.directRateByItem`).

## Printing

- **Sticker Printing** prints a batch's details (batch, item code, weights, packing, colour) on the pre-printed A4 production sticker, with a live preview.
- **Tag Printing** prints item tags.

## Stock checks

Settings → Stock checking decides, per document type, whether a save that would take stock below zero is allowed (**Off**), allowed with a warning (**Warn**) or refused (**Block**). Stock already promised to vouchers waiting for approval counts as gone.

## Closed godowns

A godown marked inactive disappears from entry forms but stays in reports and on old documents.

## Stores reports

| Report | Use it to |
|---|---|
| Stock | Quantity per item and godown on a date; items below re-order level are highlighted. Click a row to open its Stock Ledger |
| Stock Ledger | Every movement of one item with running balance; each row opens its voucher |
| Stock Activity (and With Rate) | Opening, in, out and closing per item for a period, with values |
| Stock With Cost / Monthly Stock Valuation | Stock value |
| Monthly Stock | Month-end quantities |
| GRN Report / GRN Return Report | Receipts and returns |
| Returnable Packing | Drums and containers held by customers |
| Material Transfer | Godown transfers |

Opening stock for each month is calculated when the month is locked (Finance → Period Lock) and is held per item and godown.

## Tips

- Always enter the vendor's DC number: it is the first thing a vendor asks for in a dispute.
- Use **Stock → Stock Ledger → voucher** to answer "where did this quantity go?" in three clicks.
- Batch numbers on receipts make quality complaints traceable to the delivery.
