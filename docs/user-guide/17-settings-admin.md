# Settings & Admin

This chapter is for administrators and managers who set Bizlogist up for the company: who may sign in and what they may do, which menus they see, how stock and production are configured, and which flows are switched on.

The **Admin** home (`/admin`, Super Admin or anyone holding a `.manage` right of the area) shows the number of logins, active and switched-off logins and those without an employee, and tiles for **Logins & Roles**, **Employees**, **Roles**, **Permissions**, **Notifications**, **POS shifts**, **Menu tree**, **Employee menus** and **Settings**.

## Who does what

| Task | Where | Right needed |
|---|---|---|
| Create logins, reset passwords, deactivate users | Admin → Logins & Roles | `users.manage` |
| Define roles and each role's sidebar | Admin → Roles | `permissions.manage` |
| Give or deny rights to roles and people; approval rules | Admin → Permissions | `permissions.manage` |
| Notification recipients, texts and alerts | Admin → Notifications | `notifications.manage` |
| Company, currency, features, stock checking, production setup, fixed assets, POS | Management → Settings | `settings.manage` |
| Menus and Employee menus | Management → Setup → Menus / Employee Menus | `menus.manage` |
| Period lock | Finance → Period Lock (`/accounting/period-lock`) | `period.lock` (Accounts Manager) |

Only a **Super Admin** can give or take the Super Admin role, and the last Super Admin always keeps it.

## Logins and roles

**Logins & Roles** (Admin → Logins & Roles) lists every login with its employee, roles, status and when it was created. Filter by role, with or without employee, active or switched off; the pencil edits, the key resets the password.

**Create a login**

1. **New login** (**Alt+N**).
2. Enter **Name**, **Username**, **Email** and a **Password** (or **Generate** one). For an employee, start from the Employees page so the login is linked to the employee record (HR, department and Employee menus follow from it).
3. Choose the **Main role** and tick any roles under **Also holds**.
4. For a cashier, choose the **POS shift**. Leave **Active** on.
5. **Create login**. The person signs in and can change the password from their name in the top bar.

**Roles** (Admin → Roles) are a catalogue you maintain: name, group (System, Management, Department heads, Staff, Self-service), whether the role is active, and its **Sidebar** setting:

- **All** shows the whole menu (management, Super Admin).
- **Assigned** shows only the person's Employee menus.

Use **Copy** to start a new role from an existing one. The demo ships one role per job (CEO, CFO, Accounts Manager, Accountant, Sales Manager, Store Keeper, Production Officer, HR Officer, Employee and others) as templates.

Open a role to see its description, group, sidebar setting and status, the **People** who hold it (add a person here), and its permissions (read-only here; change them on Permissions). Super Admin passes every check and may approve every request; only a Super Admin can give it.

## Permissions

Tabs: **Rights & data scope**, **Approvals** (approval rules), **Field visibility** and **Menu access**. Choose who you are editing on the left (a role or a person); each module on the right expands to its rights with **Allow**, **Inherit** and **Deny**.

Each right is a permission code such as `voucher.payment.delete`, `period.lock`, `hr.payroll.approve` or `pos.manage`. Admin → Permissions shows them by module.

The order in which a request is decided:

1. A right **denied to the person**.
2. A right **given to the person**.
3. A right **denied to any of their roles**.
4. A right **given to any of their roles**.
5. A screen on their **Employee menus** (view, add, edit, print only).
6. Otherwise: denied.

**Data scopes** limit which rows a person sees, for example *Work locations (HR) = FACTORY* for a plant time-keeper, or *Employees (HR) = Theirs* for a team leader.

**Approval rules** live on the Approvals tab of Admin → Permissions. Each rule names the document, the condition (for example amount above a limit), the approvers and whether it **holds** or **flags** the document. See [Approvals & Notifications](#approvals-notifications).

**Separation of duties.** Keep preparing, approving and posting money as separate rights: for example HR prepares payroll (`hr.payroll.manage`), an approver approves it (`hr.payroll.approve`), finance posts and pays it (`hr.payroll.post`, `hr.payroll.pay`).

## Notifications and POS shifts

**Notifications** lists every built-in event with its text and recipients (switch each on or off, edit the text, choose roles or people), plus **Alerts** you create yourself. **POS shifts** keeps the till shifts given to cashiers.

## Menus and Employee menus

- **Menus** is the tree of modules, groups and screens shown in the sidebar and in All applications. Titles are upper case; a menu with no address is a group heading.
- **Employee menus** give single screens or whole modules to a person. A screen given here lets the person view, add, edit and print there.

On **Employee menus** pick a person (or switch to *By menu*), then tick whole modules or single screens; **Copy from** copies another person's list.

## Management → Settings

| Tab | What you set |
|---|---|
| **Company** | Name, address, tax numbers, logo used on printed documents. |
| **Currency** | Base currency and the currencies in use. |
| **Notifications** | Company-wide notification options. |
| **Features** | The company's switches (full list below). |
| **Stock checking** | Off / Warn / Block per document type when stock would go short. |
| **Production setup** | Which item categories are finished, semi-finished, raw and packing material; production, finished-goods and FG-transfer godowns. |
| **Fixed assets** | Depreciation method and posting rules. |
| **Point of Sale** | Till godown, walk-in account, tax, rounding and receipt layout. |

### Stock checking

For each document type that takes stock out (Dispatch, Dispatch BOM materials, Dispatch packing material, Sale Invoice, Material Issue, Material Issue for landed cost, Process Order send to production, Godown Transfer, FG Transfer, Production Plan, GRN Return, Purchase Return, POS) choose:

- **Off**: no check.
- **Warn**: the user is told that stock will go short but may save.
- **Block**: the save is refused.

**Set all to** applies one mode to every type. Godowns listed under **Allow negative** are never checked. Available stock always deducts quantities held by vouchers waiting for approval.

### Production setup

Tell the system which item categories are finished goods, semi-finished, raw material and packing material, and which godowns are the production floor, the finished-goods store and the FG transfer destination. Production screens, QC rules, costing and dispatch planning all read these values, so nothing is hard-coded for a particular company.

## Setup lists

All setup lists (Companies, Currencies, Godowns, Bond locations, Financial years, Seasons, Cities, Branches, Item categories, Main categories, Product groups, Delivery modes and terms, Commission terms, Tax setup, Tax laws and others) share the same screen: a searchable list with **New**, **Edit** and **Delete**.

**Closed godowns.** Untick *Active* to close a godown. It disappears from entry forms but stays in reports and on documents already saved.

## Period lock

Holders of `period.lock` lock a month (or a date range) per document type so nobody can add, change or delete documents dated in it. Exceptions can be given to named users for a limited time. Locking a month also calculates that month's **opening stock** for the next month.

## Settings → Features (all switches)

Every switch is listed below with its default. A company that changes nothing gets the defaults. Turning a switch off never deletes saved data.

### Production

How process orders are planned and posted.

| Switch | Default | What it does |
|---|---|---|
| **New process orders are made from**<br>`production.processOrderSource` | BOM (optional) | BOM: the issuances come from the item's bill of materials (optional — lines may be typed freely). Recipe: every new process order must name a recipe; its materials and instructions become the issuances. |
| **A process order must name a BOM**<br>`production.bomRequired` | Off | When process orders are made from a BOM, every production item of a new process order must name its BOM (the issuances still come from it and may be adjusted). Off: the BOM is optional and lines may be typed freely. Orders saved without a BOM keep it that way on edit. |
| **Several production items on one process order**<br>`production.multiOutput` | On | A process order may produce more than one item, each with its own issuances. Off: one production item per order — the "Add item" button is hidden and the server refuses a second one; orders already saved with several items stay as saved. |
| **Load the item's BOM when it is picked**<br>`production.autoLoadBom` | Off | Picking the production item of a new process order loads its active BOM into the issuances straight away. Off: the BOM is loaded with the Load button (Alt+B) or by choosing it. |
| **QC must pass a process order before Send to Production**<br>`production.qcBeforeSend` | Off | A process order of a finished good (Settings → Production setup) can be sent to production only after Quality Control has passed it (Quality Assurance → Production QC), so its batch number comes from QC. Off: an order may be sent without QC. Either way an order whose QC is Failed, On hold or Re-test is not sent. |
| **Material issue and production vouchers are dated**<br>`production.postingDate` | The day it is sent | The date the issue (7) and production (8) vouchers of a process order carry when it is sent to production (and when a reprocessing order posts). The period lock is checked for that date. |
| **Actual yield of a posted order may change**<br>`production.yieldEditWindow` | For 24 hours | How long after posting the actual yield (and so the production voucher's quantity) may still be corrected. |
| **Lab marks each plan line Finished / Process / Manufacturing**<br>`production.labNature` | Off | Every Production Plan line carries the Lab's Nature: FINISHED (dispatch from stock), PROCESS or MANUFACTURING (a Process Order is needed — it can be started from the plan line). Changing a Nature already saved goes through the approval rules on "Production Plan" (Admin → Permissions → Approvals). The Pending Report lists Process / Manufacturing lines whose Process Order is not posted. Off: no Nature column; Natures already saved are kept. |
| **Reprocessing may wait for Send to Production**<br>`processOrder.batchRequiredReprocessing` | Off | A reprocessing order can be saved with "Wait for Send to Production": it is then saved like a new production order and posts its material issue and production only on Send to Production. Off: a reprocessing order posts when it is saved; orders already waiting can still be sent. |
| **FG transfer: accept part, reject the balance**<br>`fgTransfer.partialAcceptance` | Off | On FG Transfer Acceptance a requisition can be accepted in parts (each acceptance posts its own transfer) and the remaining balance rejected; the requisition is Partial until every quantity is accepted or rejected (then Accepted, Rejected or Closed). Off: a requisition is accepted or rejected as a whole; partial ones keep their quantities. |

### Bill of materials

What a BOM must add up to and how many may be active.

| Switch | Default | What it does |
|---|---|---|
| **BOM material percentages must total**<br>`bom.percentRule` | SMS rule (finished up to 110 %) | SMS: a finished good's BOM totals 100 % when it is made (99–111 % when edited, up to 110 % may be typed); any other BOM exactly 100 %. Exactly 100 %: every BOM, always. No check: any total. Checked by the server on every save. |
| **One active BOM per item**<br>`bom.oneActivePerItem` | Off | Saving a BOM as Active makes any other active BOM of the same item Inactive (they are kept), the way recipes work. Off: a second active BOM of an item is only warned about on the screen. |

### Sale Order

What a Sale Order may contain and what is checked when it is saved.

| Switch | Default | What it does |
|---|---|---|
| **Trial and Rate Negotiation per Sale Order line**<br>`orders.trialLineBilling` | Off | Each Sale Order line is Normal, Trial or Rate Negotiation (an order with such a line may not list an item twice). Trial lines are rate 0. A dispatch line remembers the type its order line had and is priced 0 on Sale Invoicing. When the client approves, the Sale Order line is changed to Normal with its rate; Sale Invoicing → Approved trial items then moves those goods into a part of the dispatch (1234-2, same date, stock unchanged), invoiced like any dispatch. Off: the Order Type applies to the whole order; lines and dispatches already typed keep their type. |
| **No second Free of Cost / Trial of the same item**<br>`saleOrder.focTrialWarning` | Off | When an item on a Free of Cost order (or a Trial line) was already given to this customer as Free of Cost or Trial on an earlier Sale Order (rejected ones aside), the form says so and cannot be saved, and the server refuses it. |
| **The same item twice on one Sale Order**<br>`saleOrder.duplicateItems` | Allowed | Allowed: an item may be on several lines. Refused: the form and the server ask for one line per item. |
| **Customer over the credit limit**<br>`saleOrder.creditLimit` | Not checked | Checked when a Sale Order is saved: the customer's outstanding balance plus this order (with tax) against the credit limit on the customer. Warn: saved with a warning. Hold: saved waiting for approval (reason "Credit limit exceeded", decided on Approvals by Sale Order approvers). A customer with no credit limit is not checked. |
| **Customer with overdue invoices**<br>`saleOrder.overdueCheck` | Not checked | Checked when a Sale Order is saved: any amount past the customer's credit days (the Customer Aging figures). Warn: saved with a warning. Hold: saved waiting for approval (reason "Overdue invoices"). |
| **Only items on the customer's price list**<br>`saleOrder.priceListOnly` | Off | Every Sale Order item must be on the customer's Sales Items list and ticked there (Free of Cost and Trial orders included); the product list offers only those and the server refuses others. Items already on an order may stay when it is edited. Off: Normal orders offer the price list, Free of Cost / Trial orders every item, and the server does not check. |
| **Order and dispatch in litres (LTR)**<br>`saleOrder.litreUnits` | On | A Sale Order or dispatch line may be in LTR; the KG that moves stock is worked out from the item's LTR Rate. Off: lines are KG only — the Unit and Qty (LTR) columns are hidden and the server refuses new LTR lines; lines already saved in LTR (and dispatches of them) stay in LTR. |
| **Plan production from the Sale Order line**<br>`saleOrder.planFromOrder` | Off | Each Sale Order line has a Plan Date and Plan Qty with a Create button that adds it to that day's dispatch Production Plan (a new plan when the day has none; godowns from Settings → Production setup). A new order marked this way is planned as soon as it is approved. The plan qty may not exceed the ordered qty (over every plan), an item is planned from its order once, and an item already dispatched is not planned. The Sale Order To Invoice Time Tracking report follows each line from order to invoice. Off: no plan cells; plans and plan dates already made are kept. |

### Dispatch

What a dispatch does besides moving finished goods out.

| Switch | Default | What it does |
|---|---|---|
| **Produce on dispatch from the BOM**<br>`dispatch.produceOnDispatch` | On | A dispatch line may carry the materials it is made from: saving the dispatch issues them (Material Issue) and produces the finished good (Production) automatically. Off: a dispatch only takes finished goods already in stock. |
| **A dispatch without a Sale Order**<br>`dispatch.withoutSaleOrder` | Allowed | Allowed: a dispatch may be made for a customer with no Sale Order ("New Dispatch"). Refused: every new dispatch must name its Sale Order — the form makes it required and the server refuses one without. Dispatches already saved without an order can still be edited. |
| **Dispatch may exceed the Sale Order by**<br>`dispatch.overDispatchTolerance` | 10 % | How far the quantity dispatched against a Sale Order line (all its dispatches together) may go over the ordered quantity. More is refused by the form and the server. A line also counts as fully dispatched once it is within this band of the ordered quantity (either side). |
| **Issue packing material automatically**<br>`dispatch.packingConsumption` | On | A dispatch line's packs of its packing material are issued from stock by an automatic Material Issue kept in step with the dispatch. Off: new dispatches issue no packing material (issue it by hand); a dispatch that already has its automatic packing issue keeps it up to date when edited. |
| **Every dispatch line needs a Batch No**<br>`dispatch.batchRequired` | Off | Each item line of a dispatch must carry its batch no — the form and the server refuse a line without one. Off: Batch No is optional. On an edit, an item saved without a batch may stay so. |
| **Manual DC No, City and Route on the dispatch**<br>`dispatch.extraFields` | On | The dispatch form has the paper book's Manual DC No, the destination City and the Route. Off: the fields are hidden and nothing new is saved in them; values already on dispatches are kept. |
| **No dispatch before the Process Order is posted**<br>`dispatch.requirePostedProcessOrder` | Off | A dispatch line is refused while its Production Plan line's Nature is PROCESS or MANUFACTURING and no Process Order for that Sale Order item is posted, or while the Lab has not marked the Nature yet (only plan lines made after the Lab started marking). Each dispatch line records the Plan No and Process Order No it came from. Works with "Lab marks each plan line". Off: dispatch as usual; numbers already recorded on dispatch lines are kept. |
| **Fulfilment check on dispatch and transfer lines**<br>`dispatch.fulfilmentPanel` | Off | Dispatch and transfer forms show, per item, the Sale Order / requisition balance (ordered, already moved, this voucher, left after) and the warehouse stock before and after the voucher, with a status per line. Read-only — the save checks are unchanged. Off: not shown. |

### Documents

Extra panels on GRN and dispatch.

| Switch | Default | What it does |
|---|---|---|
| **Services panel on GRN and dispatch**<br>`documents.servicesPanel` | On | Freight, loading and other services are entered on the GRN / dispatch itself and booked as linked Service Invoices. Off: service invoices are entered on their own. |
| **Warn when a batch no is used again**<br>`documents.batchReuseWarning` | Off | Creating a dispatch or a process order with a batch no that is already on another one shows a warning (it never stops the save). |

### Invoice knock-off

What the automatic knock-off matches against open invoices.

| Switch | Default | What it does |
|---|---|---|
| **Knock off returns that name no invoice**<br>`knockoff.matchReturns` | Off | A Sale Return / Purchase Return whose goods cannot be traced to an invoice is settled against the party's oldest open invoices (first in, first out), like a receipt or payment. The return itself is never changed. Off: such a return lowers the party's balance but stays unmatched; existing matches are kept. |

### Vouchers

Extra fields on receipt, payment and journal vouchers.

| Switch | Default | What it does |
|---|---|---|
| **Sub Accounts on voucher lines**<br>`vouchers.subAccounts` | Off | Receipt, payment and journal lines may name a Sub Account of their account (e.g. FUEL under Vehicle Expenses), kept on Finance → Sub Accounts. Accounts whose main account is listed in Account Settings → "Accounts that need a Sub Account" must name one. The Account Ledger gets a Sub Account column, filter and a Summary by Sub Account view. Off: the field, screen and ledger view are hidden and nothing new is saved; sub accounts already on vouchers are kept. |

### Reports

Extra views and the screens that feed them.

| Switch | Default | What it does |
|---|---|---|
| **RMC input rates ("Input Based" view)**<br>`reports.rmcInputRates` | Off | A screen to type your own rate per raw / packing material (Production → Costing → RMC Input Rates), and an "Input Based" summary type on the Raw Material Cost (RMC) report that prices with those rates — an item with no input rate keeps its monthly rate. Monthly opening rates are never changed. Off: the screen and the option are hidden; rates already typed are kept. |

### GRN & purchasing

How goods received are priced.

| Switch | Default | What it does |
|---|---|---|
| **Rate typed on the GRN for chosen items**<br>`grn.directRateByItem` | Off | Items (or whole item categories) ticked "Rate entered on the GRN" get a Rate box on the GRN line, prefilled with the PO rate; Purchase Invoicing then proposes that typed rate instead of the PO rate (e.g. wood, priced at receipt). The GRN still posts nothing to the ledger until it is invoiced. Off: every GRN is quantity only and invoicing proposes the PO rate; rates already typed on GRNs and the ticks on items are kept. |

### Costing

How issue rates and conversion cost are worked out at month end, and the costing check screens.

| Switch | Default | What it does |
|---|---|---|
| **Materials are issued and costed at**<br>`costing.method` | Weighted average | Weighted average: production costing values raw materials at the month's opening + purchase average and semi-finished inputs at their own production cost; only the conversion cost (CC) added at a finished good's own stage is split out. Blended issue rate: every material is valued at the one rate the Stock Activity With Rate report issues it at — opening + purchases − purchase returns + production value + returns of earlier months — so the COGM journal credits each material exactly what the stock report issues, and the CC carried in by semi-finished / finished inputs is tracked through every stage (RM / CC split of stock, COGS, COGM and the opening rates written when a month is locked). Months already costed keep their figures until they are costed again. |
| **Semi-finished goods receive conversion cost**<br>`costing.semiFinishedCC` | Off | From the month chosen on Costing → Production costing ("Semi-finished CC from"), production costing spreads the month's CC pool over finished AND semi-finished production (categories from Settings → Production setup), so a semi-finished item carries its own CC into the goods made from it. Months before it, and every month while this is off, give CC to finished goods only. The start month cannot move across a locked costing month. |
| **Stock ↔ GL reconciliation and item cost trace**<br>`costing.reconciliation` | Off | Two read-only check screens under Production → Costing: the month's stock value per stock account against the general ledger, with the difference split into its causes, and a step-by-step trace of one item's cost (opening, purchases, production, issues, sales, journals). Off: the screens are hidden. |

### Sale returns

What a sale return must name and the cost its stock comes back at.

| Switch | Default | What it does |
|---|---|---|
| **A sale return must name its dispatch**<br>`saleReturn.requireDispatchLink` | Off | Every new sale return names the Dispatch it returns and holds only items of that dispatch — the server refuses anything else. A return of a dispatch from before the system started gives the Old Dispatch No and the warehouse instead, and each line carries its cost rate (the system-start opening rate, or typed when the item has none). Off: the form asks for the dispatch but the server does not check it; old dispatch numbers already saved are kept. |
| **Returns of earlier months come back at their original cost**<br>`saleReturn.costAtOriginalMonth` | Off | A return of an earlier month's dispatch brings the stock back at the cost rate of the month it was sold in (the system-start rate for old dispatches): it enters that month's average cost at that rate, and the COGS report and COGS journal reverse it at that cost in its own columns, netting only same-month returns against this month's sales. Off: every return nets against this month's sales at this month's rate. |

### Tax

Withholding tax on voucher lines.

| Switch | Default | What it does |
|---|---|---|
| **Withholding tax per payment / receipt line**<br>`tax.lineWht` | Off | A payment or receipt line may name a Tax Law: the server sets its WHT rate from the line account's filer status (filer / non-filer rate of the law) and books the withholding as a deduction line on the law's payable account (Setup → Tax Laws → Payable account) — the bank moves the net. Off: the Tax Law column is hidden, deductions are typed by hand; tax laws already on saved lines are kept. |

### Fixed assets

Asset register, depreciation, relocation and disposal postings (the rules: Settings → Fixed assets).

| Switch | Default | What it does |
|---|---|---|
| **Fixed Assets GRN registers the assets**<br>`fixedAssets.autoRegisterFromGrn` | Off | Saving a Fixed Assets GRN puts every asset unit in the Fixed Asset Register (cost, in-service date, holder) and, per Settings → Fixed assets, posts the capitalisation journal (Dr asset cost, Cr vendor). A GRN whose assets are registered can no longer be edited or deleted. Off: the GRN only numbers the assets, as before; assets already registered stay in the register. |
| **Monthly depreciation**<br>`fixedAssets.depreciation` | Off | The Depreciation run screen (choose a month, preview per asset, post one journal: Dr depreciation expense, Cr accumulated depreciation) and the Depreciation Schedule report. Off: the screen and the report are hidden and no run can be posted or reversed; runs already posted stay in the books. |
| **A disposal posts its gain / loss journal**<br>`fixedAssets.disposalPosting` | Off | Saving a Fixed Asset Disposal posts a system journal: Dr accumulated depreciation, Dr the customer / bank with the proceeds, Cr asset cost, and the gain or loss to the gain / loss account. Off: the disposal only records that the asset is gone (as in Accounting) — the books are adjusted by your own voucher. |
| **Fixed Asset Relocation voucher**<br>`fixedAssets.relocation` | Off | A voucher that moves assets to a new department / employee / location, kept as history (Fixed Asset Movement report). Off: the voucher is hidden and refused; the holder is changed on the asset itself (also kept as history). |

### HR & payroll

Extra payroll flows. Their rules: HR → Payroll → Rules; their accounts: Finance → Account Settings → Payroll.

| Switch | Default | What it does |
|---|---|---|
| **Bank transfer files & advice letters**<br>`hr.bankDisbursement` | Off | A posted payroll gives one salary transfer file per bank (CSV or Excel, laid out as each bank wants — HR → Payroll → Bank files) and a printable bank advice letter; cash-paid employees are listed separately. Off: only the plain bank sheet export. |
| **Pay history**<br>`hr.payHistory` | Off | One screen per employee with every payslip month by month (gross, deductions, tax, net), salary changes, advances / loans and settlements, and the Pay history report. Off: the screen and report are hidden and refused. |
| **Salary tax certificates**<br>`hr.taxCertificate` | Off | A yearly certificate of salary paid and income tax deducted per employee (tax year from HR → Payroll → Rules), from posted payslips, printable; employees print their own on My payslips. Off: hidden and refused. |
| **Provident fund**<br>`hr.providentFund` | Off | Payroll deducts the employee share and adds the employer share (percentages, basic or gross, eligibility: HR → Payroll → Rules) and the payroll journal posts both to Provident Fund Payable; the fund is paid out in the final settlement. PF ledger report. Off: no PF on new payrolls; posted payrolls keep theirs. |
| **Provident fund loans & withdrawals**<br>`hr.pfLoans` | Off | Needs Provident fund on. On Advances & loans an employee (or HR for them) applies for a PF loan — paid back through payroll in instalments — or a PF withdrawal — paid once, never paid back, it reduces the fund. At most a set % of the employee's PF balance and a set number of instalments (HR → Payroll → Rules). Approved in Approvals (PF loan approvers), paid out by finance as a payment voucher Dr Provident Fund Payable / Cr cash-bank; recoveries credit PF Payable in the payroll journal; shown in the PF ledger. Off: no new PF loans or withdrawals; existing ones keep running. |
| **Gratuity**<br>`hr.gratuity` | Off | Gratuity on last basic or gross × days per year of service (HR → Payroll → Rules), provided every month in the payroll journal or paid at exit only, and paid in the final settlement. Gratuity provision report. Off: no gratuity on new payrolls or settlements. |
| **Leaving process & final settlement**<br>`hr.leavingProcess` | Off | Resignation / termination requests (by the employee or HR) approved in Approvals, notice period, clearance checklist, then the leaving date and status are set; the full & final settlement (last salary, leave encashment, gratuity, PF, notice pay, loans) is approved, posted as a journal and paid. Off: leaving is recorded on the employee by hand, as today. |

### Point of sale

What the till allows. Its choices (godown, walk-in account, tax, rounding, receipt): Settings → Point of Sale.

| Switch | Default | What it does |
|---|---|---|
| **Sell on credit to a customer account**<br>`pos.creditSales` | Off | The till offers "Credit" as a payment: the unpaid part of the bill is debited to the customer account picked on the bill (needs the pos.credit right). Off: every POS bill is paid in full in cash or by card. |
| **Selling needs an open shift**<br>`pos.requireShift` | Off | A cashier opens a shift (with the opening float) before the first sale and closes it with the cash counted (Z report). Off: shifts are optional — a sale made with no open shift is still in the day's figures. |

## Tips

- Change switches outside working hours and tell the users concerned; every change is in the Audit Trail.
- Give rights to roles, not to people, and use a person-level deny only for exceptions.
- Test a new role by signing in with a test login that holds only that role.
