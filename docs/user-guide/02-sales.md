# Sales

The Sales module takes a customer's order from the first call to cash in the bank. Sale Orders carry the customer's terms, prices and tax; the system checks credit, price lists and free samples before an order goes out; and every order can be followed to its dispatch, invoice and receipt.

## The sales flow

| Step | Who | Screen | Result |
|---|---|---|---|
| 1. Customer and price list | Sales Manager | Sales → Customers | Customer with credit limit, credit days, region and the items they may buy at agreed rates |
| 2. Sale Order | Sales officer | Sales → Sale Order | Order with lines, rates, sales tax and due date |
| 3. Approval (when a rule applies) | Sales Manager / approver | Approvals inbox | Free of Cost, Trial, rate under negotiation, credit limit or overdue orders are approved or rejected |
| 4. Production plan (optional) | Planner | Sale Order line → Plan | The line is added to that day's production plan (switch `saleOrder.planFromOrder`) |
| 5. Dispatch | Store / despatch | Despatch → Dispatch from Sale Order | Goods leave the warehouse against the order |
| 6. Sale Invoicing | Accounts | Finance → Invoicing → Sale Invoicing | The dispatch is priced and posted to the customer's account |
| 7. Receipt | Cashier / accounts | Finance → Receipt Voucher or Outstanding | Money received |
| 8. Knock-off | Automatic (nightly) or Accounts | Finance → Knock-off Review | The receipt is matched to the oldest open invoices |

## Sale Order

**Where:** Sales → Sale Order. **Who:** Sales, Sales Manager.

The list shows every order with its status:

| Status | Meaning |
|---|---|
| Pending | Approved; still to be fully dispatched |
| Pending Approval | Waiting in the Approvals inbox; the reasons are shown (for example *Free of Cost*, *Credit limit exceeded*) |
| Rejected | The approver's remark is shown; edit the order to send it again |
| Fully Dispatched | Every line dispatched within the allowed tolerance; the order is locked |
| Over Dispatched | More than the tolerance has gone out (only possible on older data) |

### Create a Sale Order

1. Click **Create Sale Order** (**Alt+N**).
2. **Header.** Pick the **Customer** (name and main account fill in), the **Purchase Order No** the customer gave you, the **Due Date**, **Region**, **Delivery Terms**, **Payment Terms**, **Delivery Location**, **Instructions** and the **Godown** the goods will come from. Under **Details** choose the **Order Type** (Normal, Free of Cost, Trial) and tick **Urgent** if needed.
3. **Lines.** For each product: **Product** (MM#), **Qty Per Pack** and **No of Packs** (the quantity is worked out), **Rate** (proposed from the customer's price list), **ST Rate %**. Amount, sales tax and net amount are calculated. Where litres are on, a line can be entered in **LTR** and the KG is worked out from the item's density.
4. **Totals** at the bottom: total quantity in KG and LTR, total amount, total sales tax, grand total.
5. Press **Ctrl+S**. The server checks the switches below. If an approval rule applies, the order is saved as *Pending Approval* and the approvers are notified; if you may approve every reason yourself, it is saved approved.

**Editing.** An order can be edited until it is fully dispatched. Editing an order that is Pending Approval or Rejected sends it back for approval unless you are its approver.

### Trial and rate negotiation lines

With `orders.trialLineBilling` on, each line is **Normal**, **Trial** (rate 0) or **Rate Negotiation**. A trial line is dispatched at zero value. When the customer accepts the trial, change the line to Normal with its agreed rate; Sale Invoicing → **Approved trial items** then moves those goods into a part of the dispatch (for example `1234-2`) that is invoiced like any dispatch, without moving stock again.

## Customers

**Where:** Sales → Customers. **Who:** Sales Manager, Accounts.

Each customer has an account in the chart of accounts (under Customers / Debtors), contact details, region, sales person, **credit limit**, **credit days**, tax registration and filer status, and a **Sales Items** list: the products the customer buys with their agreed rates. Tick an item on the list to allow it on Sale Orders when `saleOrder.priceListOnly` is on.

## Sales Targets

**Where:** Sales → Sales Targets. **Who:** Sales Manager; month-end by holders of `salesTarget.monthEnd`.

| Figure | Who sets it |
|---|---|
| **Target Qty** | Entered by the sales manager per customer and month |
| **Target Recovery** | Set by the system only: the customer's minimum recovery from the opening overdue (100 %, or 40 % for *Bad payments*, 25 % for *Bad debts*). Recalculated when the page opens, on the 1st and at month-end |
| **Locked Recovery / Locked OverDue** | Frozen at month-end (automatic on the 1st, or **Run Month-End**) |

## Sales Loans

**Where:** Sales → Sales Loans. Records goods or containers lent to customers and their return. The **Drum Loan Ledger** (Returnable Packing report) shows what each customer still holds.

## Switches that change Sales

| Switch | Default | Effect when changed |
|---|---|---|
| `saleOrder.creditLimit` | Not checked | *Warn*: saved with a warning. *Hold*: saved Pending Approval, reason *Credit limit exceeded* |
| `saleOrder.overdueCheck` | Not checked | *Warn* / *Hold* when the customer has invoices past their credit days |
| `saleOrder.priceListOnly` | Off | Only items ticked on the customer's Sales Items list can be ordered |
| `saleOrder.duplicateItems` | Allowed | *Refused*: one line per item |
| `saleOrder.focTrialWarning` | Off | The same item cannot be given free or on trial to the same customer twice |
| `saleOrder.litreUnits` | On | Off: KG only; Unit and Qty (LTR) columns hidden |
| `orders.trialLineBilling` | Off | Normal / Trial / Rate Negotiation per line |
| `saleOrder.planFromOrder` | Off | Plan Date, Plan Qty and **Create** on each line add it to the production plan; the *Sale Order to Invoice Time Tracking* report follows each line |

## Sales reports

All reports open through the standard report viewer (see [Reports & BI dashboards](#reports-bi-dashboards)).

| Report | Use it to |
|---|---|
| Sales Register | List invoices by date, customer, item |
| Sale Order Report / Sale Order Balance | See what is ordered and still to dispatch |
| Sale Order to Dispatch | Compare ordered and dispatched per line |
| Sale Order to Invoice Time Tracking | Days from order to plan, production, dispatch and invoice |
| Customer Aging | Overdue balances by age bucket |
| Customer Margin | Profit per customer |
| Sales Team MIS / Weekly Sales Performance | Targets against achievement by salesperson |
| Month-wise Sales Matrix | Quantity and value by month |
| Sales Forecast | Trend-based forecast |
| Distributor files (Customer, IL, PC, PR) | Data files a principal company asks its distributor for |

## Tips

- Keep each customer's Sales Items list up to date; it fills rates on orders and invoices.
- Use the Sale Order Balance report every morning to plan dispatches.
- A rejected order keeps its number: edit and save it to send it back for approval.
