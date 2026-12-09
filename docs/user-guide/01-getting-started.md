# Getting started

Bizlogist ERP is one system for the whole company: sales, purchasing, stores, lab, production, quality, despatch, finance, import, fixed assets, HR and payroll, point of sale, reports and dashboards. Every document you save is connected to the ones before and after it, so a sale order leads to a dispatch, the dispatch to an invoice, the invoice to a receipt, and every figure in a report can be opened back to the voucher it came from.

This guide uses the demo company **Apex Coatings & Chemicals (Pvt) Ltd**, which holds made-up data from June to November 2026.

## Signing in

1. Open the address your administrator gave you (for the demo: `http://localhost:3000`).
2. Type your **username** and **password** and press **Enter**.
3. You land on your dashboard. If you were opening a link when you were asked to sign in, you are taken straight to it.

Bizlogist can also be installed as an app on a computer or phone (the browser offers **Install app**). On a phone, turn on **Phone notifications** from the notification bell to receive alerts even when the app is closed.

### Demo logins

Every demo login uses the password **demo123**.

| Username | Role | Works on |
|---|---|---|
| `admin` | Super Admin | Everything, including Admin |
| `ceo`, `cfo`, `coo`, `director`, `gm` | Management | Every module (sidebar shows all menus) |
| `sysadmin` | System Admin | Management, setup |
| `accounts.manager` | Accounts Manager | Finance, Accounts Desk, Fixed Assets, period lock |
| `accountant`, `accounts.officer` | Accountant / Accounts Officer | Finance, Accounts Desk |
| `cashier` | Cashier | Accounts Desk, Point of Sale |
| `sales.manager`, `sales`, `sales.north` | Sales Manager / Sales | Sales, Despatch |
| `purchase.manager`, `purchase` | Purchase Manager / Officer | Purchase & Supply Chain, Import |
| `store.manager`, `storekeeper` | Store Manager / Store Keeper | Stores, Despatch |
| `production.manager`, `production` | Production Manager / Officer | Production, Lab, Quality Assurance |
| `hr.manager`, `hr` | HR Manager / HR Officer | HR Operations |
| `employee` | Employee | Own HR pages (payslips, leave, attendance) |

## Roles and what you see

What a person may do is decided by **roles**, which are data that an administrator maintains (Admin → Roles), not fixed in the program.

- A person has a **main role** and may hold more roles. The rights of all their roles are combined.
- **Super Admin** passes every check. Everyone else is checked in this order: a right denied to the person, a right given to the person, a right denied to any of their roles, a right given to any of their roles, and finally the screens on their **Employee menus**.
- A screen on your Employee menus lets you **view, add, edit and print** there. **Delete, approve, unlock, post and pay** always need a role right, so that one person cannot prepare and approve the same money.
- The **sidebar** shows either every menu (management roles) or only your assigned menus.
- Some people see only part of the data, for example HR staff of one plant see only that plant's employees. This is called a **data scope**.

If a button you expect is missing, you do not hold the right for it. Ask your administrator rather than a colleague with more access.

## The screen

**Top bar, from left to right**

| Control | What it does |
|---|---|
| Menu button | Hover to peek at the sidebar; click to keep it open (remembered on this computer). **Ctrl+B** also toggles it. |
| All applications (grid icon) | Every module as a tile, with its screens. **Alt+G**. |
| Company name / logo | The company you are working in. |
| Search | Finds any screen or report by name. **Ctrl+K** from anywhere. |
| Off books switch | Shown only to people allowed to use it; hides or shows the unofficial book across the whole system. |
| Approvals | Shown to approvers; the badge counts what waits for you and blinks softly when something new arrives. |
| Notification bell | Your notifications and your **Follow-up** items. |
| Your name | Profile, change password, your personal pages (My HR, My Dashboards, BI Designer, My Follow-ups, Audit Trail), sign out. |

**Sidebar.** Modules in a fixed order (Sales, Lab, Stores, Production, Despatch, Finance, Accounts Desk, Import, HR Operations, Fixed Assets, Management, Quality Assurance, Purchase & Supply Chain). Each opens into its screens, setup and reports. Personal pages such as **My Dashboards** and **My Follow-ups** sit at the top.

## Lists, forms and vouchers

Almost every document screen works the same way:

1. **The list.** Opens with the latest documents first. Use the search box (**/** focuses it), the date filters and the page arrows. Click a row to open it read-only in a side window with **Edit**, **Print** and the document's lines.
2. **New.** The **Create / New** button (or **Alt+N**) opens a blank form.
3. **Header.** Fields are grouped in labelled sections (party, dates, references, godowns). Press **Enter** to move to the next field.
4. **Lines.** Add a row with **Alt+M** (or **Ctrl+Enter** inside the grid), clone the last row with **Alt+C**, delete ticked rows with **Ctrl+D**.
5. **Save** with **Ctrl+S**. The server checks the period lock, stock, credit and approval rules; anything that stops the save is explained in plain words.
6. **Print** with **Alt+P** (preview) or **Ctrl+Shift+P** (print directly).

On a phone, wide tables become cards and voucher lines are shown one card per line.

## Keyboard shortcuts

Press **Shift+?** on any list or form to see the shortcuts that apply there.

| Where | Keys | Action |
|---|---|---|
| Anywhere | Ctrl+K | Search screens and reports |
| Anywhere | Alt+G | All applications |
| Anywhere | Ctrl+B | Pin / unpin the sidebar |
| Lists | Alt+N | New document |
| Lists | / | Focus search |
| Lists | Alt+← / Alt+→ | Previous / next page |
| Lists | Alt+R | Refresh |
| Lists | Esc | Clear search |
| Voucher form | Ctrl+S | Save / update |
| Voucher form | Alt+M | Add a line |
| Voucher form | Alt+C | Clone the last line |
| Voucher form | Alt+D | Add a deduction line (where the voucher has one) |
| Voucher form | Ctrl+Enter | Add a line from inside the grid |
| Voucher form | Ctrl+D | Delete ticked lines |
| Voucher form | Alt+L / Alt+H | Jump to the lines / back to the header |
| Voucher form | Alt+V | Jump to the Services panel (GRN, dispatch) |
| Voucher form | Alt+P / Ctrl+Shift+P | Print preview / print directly |
| Voucher form | Esc | Close a dropdown, then the voucher |
| Process orders | Alt+B | Load the item's BOM |
| Invoicing queues | ↑ ↓ or J K, Enter, Space, A, Ctrl+Enter | Move, invoice one, add to batch, select all ready, invoice the batch |
| Reports | Alt+F / Alt+S | Filters / show or hide the summary strip |

## Settings → Features

Bizlogist serves many companies. Where companies work differently, the difference is a **switch** in **Management → Settings → Features**, never a separate program. Only holders of `settings.manage` can change switches, and every change is recorded in the Audit Trail.

- **The default is the standard behaviour**, so a company that changes nothing gets the standard flow.
- **One switch controls every layer.** When a flow is off, its buttons and fields are hidden and the server refuses it whatever a screen sends; reports, approvals and notifications follow the same switch.
- **Switching off never deletes data.** Documents already saved keep what they were saved with; the switch governs new work.

Each chapter of this guide lists the switches that change its screens. The full list is in [Settings & Admin](#settings-admin).

## Tips

- Bookmark any screen: filters and tabs are kept in the address, so a link opens exactly what you saw.
- Every report row that comes from a voucher opens that voucher read-only. Use the breadcrumb or **Back** to return to the same place in the report.
- If a save is refused because the month is locked, ask the Accounts Manager; locks protect closed months.
