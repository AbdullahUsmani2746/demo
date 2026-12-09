# Despatch

Despatch moves finished goods to the customer. A dispatch is made against a Sale Order (or directly, where allowed), takes stock out of the despatch godown, issues the packing material automatically and can even produce the goods from their BOM as they leave. Pricing happens later in Sale Invoicing, so the warehouse never needs to know prices.

## The despatch flow

| Step | Who | Screen |
|---|---|---|
| 1. Pick the order to dispatch | Store / despatch | Despatch → Dispatch from Sale Order |
| 2. Dispatch Note | Store / despatch | Dispatch form: products, batches, packs, vehicle |
| 3. Automatic postings | System | Packing material issue; optional BOM material issue and production |
| 4. Gate pass and printout | Security / despatch | Print the dispatch (**Alt+P**) |
| 5. Sale Invoicing | Accounts | Finance → Invoicing → Sale Invoicing |
| 6. Returns | Store | Despatch → Dispatch Return, priced in Sale Return Invoicing |

## Dispatch from Sale Order

**Where:** Despatch → Dispatch from Sale Order. Lists approved Sale Orders with what is ordered, dispatched and still to dispatch. Open an order and click dispatch to start a dispatch with its open lines.

## Dispatch Note

**Where:** Despatch → Dispatch Note. The list of saved dispatches, with **New Dispatch** for a dispatch without a Sale Order (when allowed).

**Create a dispatch**

1. **Header:** **Sale Order No** (or none, for a direct dispatch), **Customer**, **Warehouse** (the despatch godown), **Vehicle No**, **Manual DC No**, **City**, **Route**, **Narration**.
2. **Lines:** **Product**, **Packing Material**, **Returnable?**, **Batch No**, **No of Packs**, **Qty Per Pack**, quantity in KG (and LTR where the order line is in litres).
3. **Materials (produce on dispatch):** where a product is made as it is dispatched, its BOM materials are listed under the line with the godown they are issued from (the line's godown, or the header's *Issue Materials From*).
4. **Services** (**Alt+V**): freight and loading paid for this delivery.
5. **Ctrl+S**. The server checks the order balance and tolerance, stock, batch and the switches below, then posts:
   - the dispatch (stock out of the warehouse);
   - one automatic **packing material issue** for the packs used;
   - for produce-on-dispatch lines, one automatic **Material Issue** per issue godown and one **Production** into the dispatch godown.
   These automatic vouchers are kept in step when the dispatch is edited or deleted.

A dispatch that has been invoiced, has service invoices, or has trial parts cannot be edited or deleted; correct it with a Dispatch Return.

## Dispatch Return

**Where:** Despatch → Dispatch Return. Name the dispatch, the items and quantities coming back and the reason. Stock returns to the godown; the value is set in Finance → Invoicing → Sale Return Invoicing.

## Switches that change Despatch

| Switch | Default | Effect |
|---|---|---|
| `dispatch.withoutSaleOrder` | Allowed | *Refused*: every new dispatch names its Sale Order |
| `dispatch.overDispatchTolerance` | 10 % | 0, 5, 10 or 20 % over the ordered quantity |
| `dispatch.produceOnDispatch` | On | Off: only finished goods already in stock |
| `dispatch.packingConsumption` | On | Off: packing material issued by hand |
| `dispatch.batchRequired` | Off | Every line needs a batch no |
| `dispatch.extraFields` | On | Off: Manual DC No, City and Route hidden |
| `dispatch.requirePostedProcessOrder` | Off | No dispatch before the line's process order is posted (with Lab Nature) |
| `dispatch.fulfilmentPanel` | Off | Shows order balance and stock before and after on each line |
| `documents.servicesPanel` | On | Services panel on the dispatch |
| `saleReturn.requireDispatchLink` | Off | A return must name its dispatch |

## Reports

| Report | Use it to |
|---|---|
| Dispatch Report | Dispatches by date, customer, item, vehicle |
| Daily Dispatch | Today's loading sheet |
| Dispatch Return Report | Returns by reason |

## Tips

- Dispatch from the Sale Order rather than directly: the order balance closes itself.
- Enter the Manual DC No from the paper book so the two always match.
- Check Daily Dispatch at the end of each shift against the gate register.
