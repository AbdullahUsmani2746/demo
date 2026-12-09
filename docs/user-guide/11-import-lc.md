# Import / LC

The Import module follows imported material from the letter of credit to the warehouse. Each LC has its own account, so every cost (bank charges, duties, freight, clearing) collects against it, and the landed cost of the goods is known before they are used.

## The import flow

| Step | Who | Screen |
|---|---|---|
| 1. Beneficiary and LC set up | Purchase / Accounts | Import → Beneficiaries, LC Setup |
| 2. Letter of Credit opened | Purchase Manager | Import → Letter of Credit |
| 3. Shipment and documents tracked | Purchase / Accounts | Letter of Credit (Shipment and Documents bands) |
| 4. LC costs paid | Accounts | Payment / Journal vouchers against the LC account |
| 5. Goods placed in bond (if bonded) | Store | Import → In-Bond Entry |
| 6. Goods received / released from bond | Store | GRN / Ex-bond |
| 7. Landed cost issued | Accounts | Import → Material Issue for Landed Cost |

## Letter of Credit

**Where:** Import → Letter of Credit. **Who:** Purchase Manager, Accounts.

The form has many fields, so they are grouped in full-width bands:

| Band | Fields |
|---|---|
| **L/C** | L/C No, Import Type (LC, Contract, Advance), L/C GL account, Contract No, Bank, L/C Date, L/C Expiry Date, Beneficiary |
| **Terms & invoice** | Terms, Currency, Exchange Rate, Max Ship Date, P.I No and Date, MCN No, ROI No |
| **Shipment** | Vessel, Voyage, ETD, ETA, Vessel Intimation No, Container No and Seal No, BL No and Date, Shipping Company, Agent |
| **Documents** | Document Arrival Date, Documents Retired Due Date and Date |
| **Remarks** | Free text |
| **Lines** | Item, Qty, FC Rate, FC Amount, PKR Amount |

## In-Bond Entry

**Where:** Import → In-Bond Entry. Goods held in a bonded warehouse before duty is paid: L/C reference, BL No, **Bond Location**, date, bond reference and limit, and the items and quantities from the LC.

## Material Issue for Landed Cost

**Where:** Import → Material Issue for Landed Cost. Issues imported material at its landed rate (FC cost plus all LC charges), optionally to an outsourced processor or customer, with date, godown, product, quantity and rate. Stock checks follow Settings → Stock checking (type *Material Issue (landed cost)*).

## Setup

- **LC Setup**: LC master data.
- **Beneficiaries**: overseas suppliers named on LCs.
- **Bond Locations** (Management → Setup): bonded warehouses.

## Reports

| Report | Use it to |
|---|---|
| Imported Material Stock | Imported stock by LC, item and location |
| Imported Material in Transit | Goods shipped and not yet received |
| Imported Material Deals | Every LC with its value and status |

## Tips

- Post every LC charge to the LC's own account; the landed cost is then complete.
- Watch *Doc Rtd Due Date* to retire documents on time and avoid bank penalties.
- Use In Transit weekly in purchase meetings.
