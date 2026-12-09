# Production

The Production module plans what to make, issues the materials, records what was produced and works out what it cost. A process order posts its material issue and its production together, so raw-material stock, finished-goods stock and cost always move in step.

## The production flow

| Step | Who | Screen | Result |
|---|---|---|---|
| 1. Plan | Planner / Production Manager | Production Plan, Planned Quantities, Sale Order Production Plans | What to make, when, and for which order |
| 2. Lab Nature (optional) | Lab | Production Plan | Each plan line marked Finished, Process or Manufacturing (switch `production.labNature`) |
| 3. Process Order | Production Officer | Process Order | Products to make with their materials (from BOM or Recipe) |
| 4. QC (optional) | QC | Quality Assurance → Quality Control | The batch is passed before it is sent (switch `production.qcBeforeSend`) |
| 5. Send to Production | Production Manager | Process Order → Send to Production | Material Issue (7) and Production (8) vouchers posted |
| 6. Actual yield | Production Officer | Process Order | Actual quantity corrected within the allowed window |
| 7. FG transfer | Production → Store | FG Transfer Requisition → FG Transfer Acceptance | Finished goods move to the despatch store |
| 8. Costing | Accounts / Costing | Costing | Month's issue rates, conversion cost and product cost |

## Process Order

**Where:** Production → Process Order. Address `/accounting/material?tab=production`.

The list shows every order with its plan date, products, batch and status (Draft, In Progress, Posted). Search with **/**; **Alt+N** starts a new order.

**Create a process order**

1. Click **New** (**Alt+N**). Choose **New production** or **Reprocessing**.
2. **Left panel, production items:** product, quantity, unit, godown, **batch no** and, optionally, its **BOM** (or **Recipe**).
3. **Right panel, issuances** of the selected product: each raw or packing material, issue godown, quantity and the stock available. **Alt+B** loads the BOM scaled to the quantity; lines remain editable.
4. Add more products with **Add item** when several items are made on one order (switch `production.multiOutput`).
5. Save. A new order waits; a reprocessing order posts at once (unless `processOrder.batchRequiredReprocessing` lets it wait).
6. **Send to Production** posts the Material Issue and the Production voucher, dated the day sent or the plan date (`production.postingDate`). Stock is checked per Settings → Stock checking.

## Production Plan

**Where:** Production → Production Plan. Daily plans: which products, how much, from and to which godowns. With `production.labNature` on, the Lab marks each line **Finished** (dispatch from stock), **Process** or **Manufacturing** (a process order is needed, and can be started from the line). Changing a saved Nature goes through approval.

**Planned Quantities** holds the planned quantity per item per month or quarter; the Production Planning report compares it with actual production.

**Sale Order Production Plans** lists the plans created from Sale Order lines (switch `saleOrder.planFromOrder`).

## Material Consumption, Material Input and Material Transactions

- **Material Consumption** issues materials to production outside a process order (Material Issue, tran 7).
- **Material Input** records production into stock outside a process order (Production, tran 8).
- **Material Transactions** lists both together for review.

## FG Transfer

1. **FG Transfer Requisition**: production asks to move finished goods to the despatch store.
2. **FG Transfer Acceptance**: the store accepts (posting the transfer) or rejects. With `fgTransfer.partialAcceptance` on, part can be accepted and the balance rejected.

## Factory Scan

**Where:** Production → Factory Scan. Scan the barcode on a batch sticker or document to open it, record a movement or check its status without typing.

## Costing

**Where:** Production → Costing. A guided month-end sequence:

| Screen | What it does |
|---|---|
| **Costing Overview** | The steps of the month and their status |
| **Cost Rates** | Each material's issue rate for the month with its breakdown (opening + purchases ...) |
| **Issuance Costing** | Values every material issue at the month's rate |
| **Production Costing** | Values every production: materials plus conversion cost, compared with the BOM |
| **Cost Variance** | Actual against BOM per production plan |
| **Costing Check** | Checks before closing the month |
| Stock ↔ GL Reconciliation, Item Cost Trace | Read-only checks (switch `costing.reconciliation`) |
| RMC Input Rates | Your own rate per material for the *Input Based* RMC view (switch `reports.rmcInputRates`) |

## Switches that change Production

| Switch | Default | Effect |
|---|---|---|
| `production.processOrderSource` | BOM | *Recipe*: every new order names a recipe |
| `production.bomRequired` | Off | Every production item must name a BOM |
| `production.multiOutput` | On | Off: one product per order |
| `production.autoLoadBom` | Off | The BOM loads as soon as the product is picked |
| `production.qcBeforeSend` | Off | A finished-goods order is sent only after QC passes it |
| `production.postingDate` | Day sent | *Plan date*: vouchers carry the order's plan date |
| `production.yieldEditWindow` | 24 hours | 72 hours, always or never |
| `production.labNature` | Off | Lab Nature per plan line; Pending Report |
| `processOrder.batchRequiredReprocessing` | Off | Reprocessing orders can wait for Send to Production |
| `fgTransfer.partialAcceptance` | Off | Accept part, reject the balance |
| `costing.method` | Weighted average | *Blended issue rate, CC through stages* |
| `costing.semiFinishedCC` | Off | Semi-finished goods receive conversion cost |
| `documents.batchReuseWarning` | Off | Warn when a batch no is used again |

## Production reports

| Report | Use it to |
|---|---|
| Production Planning | Plan against actual |
| Process Order Reconciliation / Timing | Materials planned against issued; time from plan to post |
| Pending Report | Plan lines still waiting for a posted process order |
| Material Production / Material Issuance / Daily Production | What was made and used |
| Raw Material Cost, Batch Costing, Batch Balance, Batch Ledger | Cost and stock per batch |
| Finished Goods Stock / Daily Stock | Finished goods on hand |
| Cost of Goods Manufactured, Direct Material Issuance Cost, RM Costing, RM Moving Average | Month-end cost |
| Discarded Material | Waste |

## Tips

- Enter the batch number on every process order; QC, stickers, dispatch and complaints all follow it.
- Run the costing steps in order at month-end, then lock the month.
- Use Process Order Reconciliation weekly to catch over-issues early.
