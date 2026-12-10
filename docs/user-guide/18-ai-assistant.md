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

On GRN, Dispatch, Service Invoice, Payment, Receipt, Journal, Sale Order and Purchase Order forms, once the party and an item (or account) are chosen, the party's history shows **inside the boxes themselves** — nothing is added to the page:

- an empty **Rate** box shows the party's **last rate** for the item, faded like a placeholder, with a small **↵**;
- an empty **Qty** box shows the **usual quantity**; on payments / receipts / journals an empty amount or narration box shows the last one for that account;
- click **↵**, or press **Tab** in that box, to take the value; hover **↵** to see its date and the document it came from;
- an empty header **Godown** or **Narration** shows one small line under it, **Usual: … Use**.

It reads only documents you may see. Nothing changes unless you take a value; type your own and the hint disappears. A read-only box (e.g. the rate of a Free of Cost order) shows no hint.

## Writing help

Switch: **Writing help on long text fields** (`ai.writingHelp`). Right: `ai.chat`.

The **✨ Help** button next to narration / remarks boxes on vouchers, HR letter texts (Employee → Documents → Letters and Letter texts) and notification message texts offers **Improve**, **Shorter**, **Formal**, **To Urdu** and **To English**. The AI's version is shown as a suggestion: **Use this** puts it in, **Keep mine** leaves your text as it is. The AI may not add a figure that was not in your text; if it does, the suggestion is marked so you can check it.

## For administrators

- **Admin → AI → Drafts & scans**: largest file, file kinds accepted (PDF needs a Claude model), the amount difference flagged, how close a name must match before it is "please check", how long drafts are kept, how much history the suggestions read, the longest text for writing help.
- **Admin → AI → Routing**: route **scan** reads documents (only models marked "Reads images" on Models are used — the cheapest first), route **writing** writes the writing help. Both count toward the budgets and appear on the AI Usage report.
- Rights: `ai.scan` (scan bills), `ai.draft` (drafts from the chat) on Admin → Permissions.

## Voice and Urdu

Switch: **Voice and Urdu in the chat** (`ai.voice`).

In the chat panel the **microphone** button (left of Send) turns what you say into the question — check it in the box and press Send. Pick **EN** or **اردو** with the switch under the box (the language the microphone listens in); the choice is remembered on that browser. A question spoken in Urdu is answered **in Urdu** (Urdu script, right to left, in an Urdu font) and the answer is **read aloud by itself** when the browser has an Urdu voice — Microsoft Edge has one; Chrome usually does not, and then a line under the box says so and the answer stays as text. The **speaker** button under any answer reads it aloud. Both are done by your browser itself — nothing is recorded and there is no AI cost. Chrome and Edge (and Safari on a phone) support it; other browsers show a line saying what is missing. You may also type in Urdu or Roman Urdu: the assistant answers in the language you wrote in.

## Repeated questions and short answers

If you ask exactly the same first question on the same page again within a short time (30 minutes unless the administrator changed it), the assistant gives you the same checked answer again at once, marked "Same answer as 10:42 — no AI cost". Press **Ask again fresh** (or write "refresh" / "latest" in the question) to have it worked out again. Answers are kept short (about 150 words) unless a table is needed.

## Sales forecast

Switch: **Sales forecast** (`ai.forecast`). Report: **Sales Forecast** (right `report.aiForecast.view`).

Per item (quantity) or per customer (amount): the next 1–3 months, each with a low–high range (about 80 % sure), next to last month, the 3-month and 12-month averages and the same months last year. The ERP works it out from the monthly sales history (sale invoices + POS less sale returns): the average of the last 3 months, the trend over the last 12 months, and — with two years of history — the month's seasonal pattern. The column **How it was worked out** shows the figures used. A row opens the sales behind it. In the chat you can ask "what will we sell of Red Ink in the next 3 months?" — the assistant quotes this report, it never makes up a forecast. You only see the sales you may see.

## What-if questions

Switch: **What-if questions** (`ai.whatIf`). Report: **What-if Estimate** (right `report.aiWhatIf.view`).

Ask in the chat, for example "what if we raise the price of Red Ink by 5%?", "what if purchase rates go up 10%?", "what if we sell 20% less?" or "what if customers pay 15 days later?". The ERP takes an average month of the last months' Customer Based Gross Margin figures (sales, cost, margin per item) and shows them before and after the change, with the assumption (e.g. "the quantity sold stays the same"). For payment days it shows the cash tied up (or freed). It is an estimate — nothing is changed. The same figures are on the report, with a row per item or customer.

## Monthly management report

Switch: **Monthly management report** (`ai.monthlyReport`). Page: **Monthly report** (`/accounting/ai/monthly-report`, right `ai.monthlyReport.view`).

On the day and hour set on Admin → AI → Cost & extras (the 1st at 07:00 by default) the ERP gathers last month's figures — sales, cost and gross margin, production, receivables and overdue, payables, stock value, the biggest movers by customer and item, watch-list findings — against the month before and the same month last year. The AI writes them up (every figure checked); the figures are always shown as tables below its text. **Print / PDF** prints only the report. Holders of `ai.monthlyReport.run` can **Make now** for any month that has ended. The people set on Admin → Notifications → "Monthly management report ready" are told. The figures are company-wide (not limited to one person's data), which is why the report has its own right. Stock value appears once the next month's opening stock is calculated (period lock).

## Company knowledge base

Switch: **Company knowledge base** (`ai.knowledgeBase`). Admin → AI → **Knowledge base** (right `ai.knowledge.manage`).

Write or upload (.txt / .md) the company's own documents — credit policy, SOPs, price rules, FAQs. Headings (`##`) split a document into sections. Tick roles to show a document only to people holding them (none ticked = everyone who may use the assistant). The assistant searches them together with the user guide and names the document it used ("Company document: Credit policy"). For a PDF, copy its text in. Rebuilding the Help index never removes them.

## For administrators — cost and privacy

- **Admin → AI → Routing**: each kind of question can be limited to the tools it needs ("Tools this route may use"). Fewer tools = fewer tokens on every question: how-to questions need only `search_help`; look-ups can use the **compact** report list (key and title only — the assistant asks `list_reports` for a report's filters when it needs them). New installs start like that. A route may also carry a few words of its own instructions, and **Private only** (below).
- **Admin → AI → Cost & extras**: answer length, the repeat-answer window, **batches** (morning summaries, the monthly report and watch explanations sent as one batch at the provider's batch price — Anthropic: half price, set on Providers → batch discount; morning summaries are then read an hour before they are sent), the **daily spend alert** (event "AI spend today passed the daily limit"), forecast / what-if / monthly report settings, and today's spend.
- **AI Usage report**: "Answered by" shows repeats (no AI call) and batch texts; "Escalated because" shows why a cheaper model's answer was passed to the next model (figures that did not check out, an answer cut off, an error).
- The analysis route starts on Sonnet and moves to Opus only when Sonnet's answer does not check out; Claude Haiku's longest answer is 1,500 tokens (Models).

### A local / private model (Ollama, vLLM)

Questions you do not want to leave the company's own server can be answered by a model running there:

1. Install Ollama on a server the ERP server can reach, and pull a model that can use tools (for example `ollama pull qwen2.5:14b`).
2. Admin → AI → **Providers** → add: kind **OpenAI or OpenAI-compatible**, address `http://<server>:11434/v1`, key from **Saved key only** and save any text as the key with the key button (Ollama ignores it), and tick **Local / private server**.
3. **Models** → add the model id exactly as Ollama names it (e.g. `qwen2.5:14b`), tier basic, prices 0, "Can use tools" on.
4. **Routing** → on the routes that must stay private, put that model in the chain and switch on **Private only**: those questions are then answered only by models of local / private providers — never sent outside. A route with no local model then says no model is set up.
5. Use **Test** to check it answers. A small local model may fail the figure check more often; keep its routes simple.
6. A question finds its route by its keywords first; only when no keyword fits does the **classifier** route's model read it to choose one. Give private routes clear keywords — or put the local model on the classifier route too and mark it **Private only** — so a private question never reaches an outside model. A private route whose local model is down refuses the question instead of passing it to another route.
