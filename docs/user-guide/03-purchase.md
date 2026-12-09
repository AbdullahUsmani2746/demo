# Purchase & Supply Chain

This module buys materials and services at the right price and makes sure only what was ordered, received and passed by quality is paid for. Requisitions, purchase orders, receipts, quality checks, invoices and payments are linked, so the balance of every order is always visible.

## The purchase flow

| Step | Who | Screen | Result |
|---|---|---|---|
| 1. Purchase Requisition | Department / Store | Purchase & Supply Chain → Purchase Requisition | Request for items with the quantity needed; approved quantity recorded |
| 2. Purchase Order | Purchase Officer | Purchase & Supply Chain → Purchase Order | Order to a supplier with rates, terms and due date |
| 3. Receipt | Store | Quality Assurance → QA Entry, or Stores → Goods Receipt Note | Goods received against the order |
| 4. Quality check | QC | Quality Assurance → Order Quality Control | Passed goods get their GRN posted; failed goods are kept out |
| 5. Purchase Invoicing | Accounts | Finance → Invoicing → Purchase Invoicing | The GRN is priced (PO rate proposed), the vendor's bill no and date recorded, and the vendor credited |
| 6. Payment | Accounts / Cashier | Finance → Payment Voucher or Outstanding | Vendor paid |
| 7. Knock-off | Automatic or Accounts | Finance → Knock-off Review | Payment matched to the oldest open bills |

Returns follow the same path: **GRN Return** (quantity only, Stores) → **Purchase Return Invoicing** (Finance).

## Purchase Requisition

**Where:** Purchase & Supply Chain → Purchase Requisition.

1. **Create** a requisition: date, godown, the items and quantities needed, and a remark on why.
2. The approver records the **Approved Qty**.
3. The list shows **Pending** until the whole approved quantity has been ordered, then **Fully Issued**.

## Purchase Order

**Where:** Purchase & Supply Chain → Purchase Order. **Who:** Purchase Officer, Purchase Manager.

1. Click **Create Purchase Order**.
2. **Header:** **Supplier**, the **Material Requisition No** it fulfils (optional), **Godown**, **Due Date**, **Free of Cost** (for samples), **Delivery Terms**, **Payment Terms**, **Delivery Location**, **Instructions**.
3. **Lines:** **Product**, **No of Packs**, **Qty Per Pack**, **Unit**, **Rate**; the amount is calculated.
4. **Ctrl+S** to save, **Alt+P** to print and send to the supplier. Approval rules on purchase orders (for example by amount) hold the order in the Approvals inbox.

## Vendors

**Where:** Purchase & Supply Chain → Vendors. Each vendor has an account under Vendors / Creditors, contact details, tax registration, filer status (used for withholding tax) and payment terms.

## Services

Freight, loading, repairs and other services are bought through their own flow:

| Screen | What it does |
|---|---|
| **Service Order** | Order a service from a vendor with an agreed rate |
| **Service Entry** | Record that the service was performed |
| **Service Invoice** | The vendor's bill for the service; credits the vendor and debits the expense |
| Services / Service Categories | The list of services you buy and how they are grouped |

With `documents.servicesPanel` on (default), freight and loading can also be entered directly on the GRN or dispatch in its **Services** panel (**Alt+V**); they are booked as linked Service Invoices, one per vendor and bill number.

## Switches that change purchasing

| Switch | Default | Effect |
|---|---|---|
| `grn.directRateByItem` | Off | Items ticked *Rate entered on the GRN* get a rate box on the GRN line; Purchase Invoicing proposes that rate instead of the PO rate (for example wood priced at receipt) |
| `documents.servicesPanel` | On | Services panel on GRN and dispatch |
| `knockoff.matchReturns` | Off | Purchase returns that name no bill are settled against the oldest open bills |

## Purchase reports

| Report | Use it to |
|---|---|
| Purchase Register | Bills by date, vendor and item |
| Purchase Order Report / Purchase Order Balance | What is ordered and still to receive |
| Purchase Return Report | Returns to vendors |
| Material Procurement / Procurement Enquiry | Requisition to order to receipt for each material |
| Service Order / Service Entry / Service Invoice reports | The service flow |
| Purchasing File | Export for the principal company |

## Tips

- Always link the purchase order to its requisition, so the requisition closes itself.
- Use Purchase Order Balance before chasing a supplier: it shows exactly what is still due.
- Vendor bill details are entered at Purchase Invoicing, not on the GRN, so the stock is never posted twice.
