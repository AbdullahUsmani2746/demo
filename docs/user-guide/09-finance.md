# Finance & Invoicing

Finance is where every operational document becomes money in the books. Dispatches and GRNs are priced and posted in Invoicing; cash and bank movements are recorded on vouchers; receipts and payments are matched to invoices automatically; and the trial balance, profit and loss and balance sheet are always up to date.

## The money flow

| Step | Who | Screen |
|---|---|---|
| Price and post dispatches | Accountant | Invoicing → Sale Invoicing |
| Price and post GRNs | Accountant | Invoicing → Purchase Invoicing |
| Price returns | Accountant | Sale Return Invoicing, Purchase Return Invoicing |
| Receive money | Cashier / Accountant | Receipt Voucher, or Outstanding (customer) |
| Pay vendors and expenses | Accountant | Payment Voucher, or Outstanding (vendor) |
| Adjust | Accountant | Journal Voucher, Debit Note, Credit Note |
| Match payments to invoices | Automatic every night; reviewed by Accounts | Knock-off Review |
| Close the month | Accounts Manager | Period Lock |

## Finance setup

**Chart of accounts.** Finance → Show Accounts lists every account under its main account group (Customers, Vendors, Cash & Banks, expenses, income ...). **Add Account** creates one.

**Account Settings.** Every account the system posts to automatically, in one place: item posting defaults, sales tax, freight, costing journals, POS, party / cash / bank / LC groups, voucher rules, payroll and each item category's own accounts. Each setting shows where it is used, on which side (Dr / Cr) and against which account. A dot marks a section that needs attention.

**Sub Accounts** (switch `vouchers.subAccounts`) split an account further, for example *FUEL* under Vehicle Expenses.

## Invoicing

**Where:** Finance → Invoicing. One screen for Sale, Sale Return, Purchase and Purchase Return Invoicing.

| Part | What it does |
|---|---|
| **Stat tiles** | Pending, Ready, Blocked and Invoiced counts; click one to filter (keys 1–4) |
| **Queue** (left) | Documents waiting to be invoiced; move with ↑ ↓ or J K |
| **Detail panel** (right) | The document's lines with **Rate** and **ST %** prefilled from the order, price list, last purchase or original document; invoice number (automatic unless typed); for purchases, the vendor's bill no and date |
| **Batch bar** (bottom) | Documents ticked with **Space**; **Ctrl+Enter** invoices them all |
| **Unlock** | Re-opens an invoiced document for correction, with a reason (needs the unlock right) |
| **Approved trial items** | Moves accepted trial goods into an invoiceable part of the dispatch (switch `orders.trialLineBilling`) |

**Invoice a dispatch**

1. Open Sale Invoicing; the queue shows dispatches *Ready* to invoice. *Blocked* ones explain why (for example no rate).
2. Select a dispatch, check rates and tax. A line can be billed in LTR with its density.
3. Press **Enter** to generate the invoice. The customer is debited, sales and sales tax credited.

## Vouchers

| Voucher | Use |
|---|---|
| **Payment Voucher** | Money out of a cash or bank account |
| **Receipt Voucher** | Money into a cash or bank account |
| **Journal Voucher** | Adjustments with no cash or bank |
| **Debit Note / Credit Note** | Price differences and claims with customers and vendors |

**Create a payment**

1. Payment Voucher → **Create Payment** (**Alt+N**).
2. **Header:** **Paid From** (cash or bank account), **Date**, **Cheque No** and **Cheque Date**, **Narration**, **Attachments** (scan of the bill).
3. **Lines:** **A/c Name** (vendor or expense), **Cost Center**, **Invoice No** (to match a bill), **WHT Rate**, narration, currency and exchange rate for foreign payments, **Amount**.
4. **Deductions** (**Alt+D**): withholding tax and other deductions; the totals show payments, deductions and **Net Payment**.
5. **Ctrl+S**. Approval rules (for example amount limits) may hold it in the Approvals inbox.

**System-posted vouchers** (payroll, loan pay-outs, depreciation, automatic issues) are read-only. Correct them with a reversal from the screen that posted them.

## Checks in Hand

Post-dated cheques received from customers: date, bank, amount, status (in hand, deposited, cleared, bounced) and remarks. Totals are shown in full because they are read to the bank.

## Outstanding

One screen for both sides: choose **Customer** to settle sale invoices with a receipt, or **Vendor** to settle purchase invoices with a payment. Pick the party, tick the open invoices and the voucher is prepared with the matching.

## Knock-off Review

Every night the system matches receipts and payments to the party's oldest open invoices (first in, first out). Knock-off Review shows the runs, what each voucher was matched to and what remains open. With `knockoff.matchReturns` on, returns that name no invoice are matched as well.

## Balance Confirmation Letter

Choose the as-of date, customers, region and auditor; the letters are generated as they print. **Export PDF** or **Print**.

## Period Lock

Holders of `period.lock` lock a month or date range per document type; per-user exceptions can be granted. Every save, edit and delete of a dated document checks it.

## Switches

| Switch | Default | Effect |
|---|---|---|
| `vouchers.subAccounts` | Off | Sub Account on voucher lines and in the ledger |
| `tax.lineWht` | Off | A Tax Law per payment / receipt line sets the WHT rate from the filer status and books the deduction |
| `knockoff.matchReturns` | Off | Returns without an invoice reference are knocked off |
| `saleReturn.costAtOriginalMonth` | Off | Returns of earlier months come back at their original cost |
| `orders.trialLineBilling` | Off | Approved trial items on Sale Invoicing |

## Finance reports

| Report | Use it to |
|---|---|
| Account Ledger | Every entry of an account with running balance; rows open the voucher |
| Cash & Bank Book | Daily cash and bank position |
| Trial Balance / Trial Balance (Period) | Balances of every account |
| Balance Sheet, Profit & Loss, P&L Month on Month | Financial statements |
| Accounts Activity | Movement per account |
| Payment, Receipt, Journal Registers | Voucher lists (grouped by voucher with its lines) |
| Funds Flow, Funds Position | Cash planning |
| Cost of Goods Sold, Cost of Sales, Trading Margin | Margins |
| Withholding Tax, FBR Digital Invoice | Tax returns |
| All Reports | Every report in one searchable page |

## Tips

- Clear the *Ready* queue in Sale Invoicing daily so customer balances are current for credit checks.
- Attach the scanned bill to every payment voucher.
- Lock each month once it is reviewed; it also fixes the opening stock for the next month.
