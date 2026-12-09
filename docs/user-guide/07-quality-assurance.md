# Quality Assurance

Quality Assurance makes sure that only tested material enters stock and only tested product leaves the factory. Incoming goods are checked before their GRN is posted; production batches are checked before they are released; every result is kept against its batch.

## Two quality flows

**Incoming material (Order QC)**

| Step | Who | Screen |
|---|---|---|
| 1. Goods arrive against a purchase order | Store | Quality Assurance → QA Entry |
| 2. Sample tested against the item's quality parameters | QC | Quality Assurance → Order Quality Control |
| 3. Passed: GRN posted automatically. Failed: goods kept out of stock | System | Stores → GRN |

**Production batches (Production QC)**

| Step | Who | Screen |
|---|---|---|
| 1. A finished-goods process order waits for QC | Production | Production → Process Order |
| 2. Batch tested; status Pending, On hold, Re-test, Passed or Failed | QC | Quality Assurance → Quality Control |
| 3. Passed: the order can be sent to production and gets its batch number from QC | Production Manager | Process Order → Send to Production |

## QA Entry

**Where:** Quality Assurance → QA Entry. **Who:** Store.

The store records goods received against an open purchase order line. Each line shows what is **ordered**, already **passed**, **waiting in QC** and still **open**; a receipt can never exceed what is open. Each receipt goes to Order QC for testing.

## Order Quality Control

**Where:** Quality Assurance → Order Quality Control. **Who:** QC officer.

Receipts waiting for QC, passed (with their GRN) and failed. The search box also takes a scanned QA / QC barcode: scan and press **Enter** to open that receipt. Open a receipt to fill its QC sheet: each quality parameter with its standard and the result, then **Pass** or **Fail**.

## Quality Control (production)

**Where:** Quality Assurance → Quality Control. Every finished-goods process order waiting for QC and every QC record by status. A row opens the QC sheet of its process order.

## QC Master Sticker

**Where:** Quality Assurance → QC Master Sticker. Choose a date range to pull batches from the quality master; the right side shows the A4 sheets (18 stickers each) exactly as they print. **Print** prints the sheets.

## Quality Parameters

**Where:** Quality Assurance → Quality Parameters. The tests (viscosity, pH, colour, solids and so on) with their unit and acceptable range, used on every QC sheet.

## Switches

| Switch | Default | Effect |
|---|---|---|
| `production.qcBeforeSend` | Off | A finished-goods process order can be sent to production only after QC has passed it. Either way, an order whose QC is Failed, On hold or Re-test is not sent |

## Reports

| Report | Use it to |
|---|---|
| QC Report | Production QC results by batch and date |
| Order QC Report | Incoming material results by vendor and item |
| QC Parameters Report | Results per parameter over time |

## Tips

- Scan the QC barcode instead of searching; it opens the right receipt every time.
- Use *On hold* when a result needs a second opinion, and *Re-test* when a new sample is needed.
- Order QC Report by vendor is the quickest supplier quality scorecard.
