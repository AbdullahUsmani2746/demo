# AI assistant

The AI assistant answers questions from your own reports, explains figures and — when the company switches it on — **prepares** documents for you. It never saves, posts, approves or deletes anything: whatever it prepares opens in the normal form, and you check it and press **Save** yourself, so every usual check (your rights, period lock, approval rules, stock checks) applies.

Each part below is a switch in **Settings → Features → AI** (all off until the company switches them on, and each needs **AI assistant** on too). Their settings are on **Admin → AI → Drafts & scans**.

## Scan a bill into a draft

Switch: **Scan a bill into a draft** (`ai.billScan`). Right: `ai.scan`, plus the right to create the form it becomes.

Where: the **Scan bill** button next to **Create** on GRN, Service Invoice, Payment, Receipt and Sale Order; the scan button (left of the question box) in the AI chat; **Scan a bill** on **My AI drafts**.

1. Choose what the document is — a vendor bill / invoice, a customer purchase order, or a payment / deposit slip or cheque — and which form it should become (GRN, Service Invoice, Payment, Receipt or Sale Order).
2. **Take a photo** (on a phone the camera opens) or **Choose image or PDF**.
3. The AI reads the document. Then the ERP — not the AI — finds the vendor or customer (by NTN / STRN first, then by name), the items (by the item code printed, then among the items this party dealt in before, then by name) or services, and checks the bill's own arithmetic: quantity × rate = amount, the lines add up to the subtotal, subtotal + tax = total. It also warns when the same bill number of the same vendor is already entered.
4. The review shows every value read, what it was matched to and how sure (with the next-best matches), and every doubt: red = could not be found (pick it yourself on the form), amber = please check, green = fine.
5. **Open as draft** opens the form filled in, with a banner "Prepared by the AI — not saved yet". Check every field, complete what is empty, and save. The draft is then marked as used.

Notes:

- The file is read once and **not kept**; only its name, kind and size stay on the draft.
- On a GRN the bill's rates are not put on the lines — they are priced on Purchase Invoicing as usual. The bill number goes to "Vendor DC / Challan No".
- On a Sale Order the rate is the customer's price list rate when there is one; a different rate on the customer's PO is listed as a doubt.
- **Prepare as another form** turns the same reading into another form (e.g. a bill read as a GRN into a Service Invoice or a Payment) without reading the file again.
- The form's date is today's date; the document's own date is written into the narration.

## Prepare documents from the chat

Switch: **Prepare documents from the chat** (`ai.draftFromChat`). Right: `ai.draft`, plus the right to create that form.

Ask in the chat, for example: "make a sale order for Ali Traders, 200 kg of Red Ink at the last rate", "prepare a payment of 50,000 to Khan Chemicals from Meezan Bank", or "journal: debit rent 30,000, credit cash 30,000". It can prepare a **Sale Order, Purchase Order, Journal, Payment or Receipt**.

The ERP finds the customer / vendor / items / accounts, takes the rate from the customer's price list or the last order when you do not give one, and checks it (for a journal: that debits equal credits). The answer shows an **Open draft** button: the form opens filled in for you to check and save. "checks" next to it opens the draft's review. Nothing is saved from the chat.

## My AI drafts

**My AI drafts** (`/accounting/ai/drafts`, linked from the chat panel's **Drafts** button and from the scan window) lists your own drafts: open, saved from, or discarded. Only you see your drafts. Open drafts are dropped after the number of days set on Admin → AI → Drafts & scans (7 by default).

## Suggestions while filling forms

Switch: **Suggestions while filling forms** (`ai.formSuggest`). No AI is used and it costs nothing.

On GRN, Dispatch, Service Invoice, Payment, Receipt, Journal, Sale Order and Purchase Order forms, once the party and an item (or account) are chosen, a small strip **From this party's history** under the lines shows:

- the party's **last rate** for the item (with its date) — **Use** copies it into the line;
- the **usual quantity**;
- the **usual godown** and the **last narration** — **Use** copies them into the header;
- for payments / receipts / journals, the last amount and narration for that account;
- a link to the document the figure came from.

It reads only documents you may see. Nothing changes unless you press **Use**. The strip can be folded away.

## Writing help

Switch: **Writing help on long text fields** (`ai.writingHelp`). Right: `ai.chat`.

The **✨ Help** button next to narration / remarks boxes on vouchers, HR letter texts (Employee → Documents → Letters and Letter texts) and notification message texts offers **Improve**, **Shorter**, **Formal**, **To Urdu** and **To English**. The AI's version is shown as a suggestion: **Use this** puts it in, **Keep mine** leaves your text as it is. The AI may not add a figure that was not in your text; if it does, the suggestion is marked so you can check it.

## For administrators

- **Admin → AI → Drafts & scans**: largest file, file kinds accepted (PDF needs a Claude model), the amount difference flagged, how close a name must match before it is "please check", how long drafts are kept, how much history the suggestions read, the longest text for writing help.
- **Admin → AI → Routing**: route **scan** reads documents (only models marked "Reads images" on Models are used — the cheapest first), route **writing** writes the writing help. Both count toward the budgets and appear on the AI Usage report.
- Rights: `ai.scan` (scan bills), `ai.draft` (drafts from the chat) on Admin → Permissions.
