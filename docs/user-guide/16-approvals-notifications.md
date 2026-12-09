# Approvals & Notifications

Bizlogist keeps every decision in one inbox and tells the right people automatically. Nobody needs to chase a signature by phone, and every approval and rejection is kept with its reason.

## How approvals work

There are two kinds of approval, and both are set up as data by an administrator, never fixed in the program.

| Kind | Example | Where it is set up |
|---|---|---|
| **Document approvals (approval rules)** | A payment above a limit, a Free of Cost sale order, a customer over the credit limit, a change of Lab Nature on a production plan | Admin → Permissions → Approvals. A rule either **holds** the document (it is not posted until approved) or **flags** it (a Sale Order is saved as *Pending Approval* with the rule names as reasons). |
| **Action approvals (built-in)** | Running month-end for sales targets, unlocking an invoiced document, approving payroll | A permission code given to a role. One permission controls the page, the button, the menu and the notifications. |

Rules that always apply:

- **An approver's own save is not sent to them.** If the person saving may approve every reason, the document is saved approved and stamped *Saved by an approver*. A rule someone else approves still holds it.
- **Nobody approves their own request** in the inbox (Super Admin excepted).
- **Stock held by a voucher waiting for approval is spoken for.** Stock checks treat it as already gone, and the stock reports show it as *Pending* so that two people cannot promise the same goods.
- **HR approvals** are decided only by approvers whose HR scope covers the employee.

## The Approvals inbox

**Where:** the **Approvals** button in the top bar (approvers), or Management → Approvals. Address `/dashboard/approvals`.

| Part | What it does |
|---|---|
| **Waiting for me** | Everything you may decide now, newest first. Tick several to **Approve** or **Reject** them together (one reason is used for all rejections). |
| **My requests** | What you sent for approval and where it stands. Re-open a rejected request, correct it and send it again. |
| **Decided** | History: who decided, when and why. |
| Type filter and search | Show only vouchers, sale orders, HR requests, leave and so on. |
| Detail panel | The full document, the reason it was held, the figures that triggered the rule (for example credit limit and outstanding balance), and **Approve / Reject** with remarks. |

Keys: **J/K** or **↑/↓** move, **Enter** opens, **Esc** closes, **R** refreshes, **/** searches.

### Step by step: deciding a held document

1. The **Approvals** badge shows a number; open it.
2. Click a request. Read the reason (for example *Credit limit exceeded*) and the document.
3. Click **Approve** to post it, or **Reject** and type the reason. The requester is notified straight away.
4. A rejected Sale Order shows *Rejected* with your remark in the Sale Order list; the salesperson edits it and it comes back to the inbox.

## Notifications

- The **bell** in the top bar shows your notifications. Click one to open the document it is about. The **Follow-up** tab lists the follow-up items due from you.
- **Built-in events** (a sale order waiting for approval, a voucher approved or rejected, leave requested, payroll posted and many more) are listed on Admin → Notifications, where an administrator chooses who receives each one and edits its text.
- **Alerts** are notifications you create without programming: "when this field on this table changes, tell these people". They work on any table because they read the audit trail. Admin → Notifications → Alerts.
- **Phone notifications.** Turn them on from the bell (**Phone notifications**). Every notification is then also pushed to your phone or computer, even when Bizlogist is closed. Urgent ones stay on the screen until you dismiss them. On an iPhone, add Bizlogist to the Home Screen first (iOS 16.4 or later).
- **Morning summary.** At 08:00 the people chosen on Admin → Notifications receive a summary of their dashboards, with figures limited to their own access.

## Follow-ups

Any question on a BI dashboard can become a follow-up list (for example *Trial orders not converted within 7 days of first dispatch*). Its highlighted rows become follow-up items with a due date.

- Each person sees their own items on **My Follow-ups** (`/dashboard/followups`), on the dashboard row and in the bell.
- Log a remark on an item to record what was done. The approvers of the related approval rule see every item, receive each remark and get escalations when items become overdue.
- A 09:00 digest lists items due today; items are synchronised every 30 minutes.
- A follow-up can block new Free of Cost / Trial sale orders for a customer until the open items are cleared.

## Audit Trail

**Where:** your name → Audit Trail, `/dashboard/audit-trail` (right `audit.view`).

Every create, change and delete of every record is recorded with the user, the time, the document it belongs to and the before and after values. Search by document, user, table or date to answer "who changed this, and when?".

## Switches that affect approvals

| Switch | Effect |
|---|---|
| `saleOrder.creditLimit` = Hold | A Sale Order over the customer's credit limit waits in the inbox with reason *Credit limit exceeded*. *Warn* saves it with a warning; *Not checked* is the default. |
| `saleOrder.overdueCheck` = Hold | A Sale Order for a customer with overdue invoices waits with reason *Overdue invoices*. |
| `production.labNature` | Changing a saved Lab Nature on a production plan goes through the approval rules on *Production Plan*. |
| `hr.pfLoans`, `hr.leavingProcess` | Add PF loan, separation and final settlement requests to the inbox. |

## Tips

- Approvers: keep the Approvals button visible; the soft blink means something new arrived.
- A rejection reason is read by the requester, so write what must change, not just "no".
- Use **Decided** to answer audit questions about who approved a document.
